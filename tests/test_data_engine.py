"""Testes automatizados do Data Engine: taxonomia, QC, dedup, COCO validator, split, shards e IAA."""

from __future__ import annotations

from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

from ml.data_engine.coco_validator import validate_coco_dataset
from ml.data_engine.dedup import deduplicate_images
from ml.data_engine.iaa import compute_inter_annotator_agreement
from ml.data_engine.image_qc import evaluate_image_quality
from ml.data_engine.sharding import extract_shards, pack_dataset_shards, verify_shards
from ml.data_engine.splitter import stratified_group_split
from ml.data_engine.taxonomy import load_datasets_registry, load_taxonomy


def _make_textured_image(width: int = 1024, height: int = 1024, seed: int = 7) -> Image.Image:
    rng = np.random.default_rng(seed)
    base = rng.integers(105, 165, size=(height, width, 3), dtype=np.uint8)
    img = Image.fromarray(base, mode="RGB")
    draw = ImageDraw.Draw(img)
    # Desenha uma fissura nítida de alto contraste
    draw.line([(200, 180), (420, 410), (650, 720)], fill=(25, 25, 25), width=5)
    return img


def test_configs_load_cleanly() -> None:
    tax = load_taxonomy()
    assert len(tax.classes) == 16
    assert tax.by_code["crack_structural"].critical_safety is True
    assert tax.decide_zone("crack_structural", 0.85, qc_status="pass") == "confirmed"
    # Com alerta de QC, detecção alta cai para revisão humana obrigatória
    assert tax.decide_zone("crack_structural", 0.85, qc_status="warn") == "needs_review"
    assert tax.decide_zone("crack_structural", 0.20, qc_status="pass") == "rejected"

    registry = load_datasets_registry()
    names = {d.name for d in registry.datasets}
    assert {"dacl10k", "s2ds", "structdamage_2026", "proprietary_brazil_inspections"} <= names


def test_image_qc_detects_pass_blur_dark_and_small() -> None:
    good = _make_textured_image(1024, 1024)
    rep_good = evaluate_image_quality(good)
    assert rep_good.status == "pass"
    assert rep_good.quality_score > 0.6

    blurred = good.filter(ImageFilter.GaussianBlur(radius=9))
    rep_blur = evaluate_image_quality(blurred)
    assert rep_blur.status == "fail"
    assert "severe_blur" in rep_blur.flags

    dark = Image.fromarray(np.full((1024, 1024, 3), 8, dtype=np.uint8))
    rep_dark = evaluate_image_quality(dark)
    assert rep_dark.status == "fail"
    assert "underexposed" in rep_dark.flags

    tiny = _make_textured_image(256, 256)
    rep_tiny = evaluate_image_quality(tiny)
    assert rep_tiny.status == "fail"
    assert "low_resolution" in rep_tiny.flags


def test_dedup_exact_and_perceptual(tmp_path: Path) -> None:
    img_a = _make_textured_image(640, 640, seed=1)
    p1 = tmp_path / "wall_1.png"
    p2 = tmp_path / "wall_1_copy.png"
    p3 = tmp_path / "wall_1_recompressed.jpg"
    p4 = tmp_path / "wall_other.png"

    img_a.save(p1)
    img_a.save(p2)
    img_a.save(p3, format="JPEG", quality=75)

    # Outra imagem com estrutura espacial totalmente diferente
    other = Image.new("RGB", (640, 640), (220, 220, 220))
    draw = ImageDraw.Draw(other)
    draw.rectangle([40, 40, 300, 600], fill=(30, 30, 30))
    other.save(p4)

    report = deduplicate_images([p1, p2, p3, p4], max_hamming_distance=8)
    assert report.total_images == 4
    assert len(report.exact_duplicate_groups) == 1
    sig_map = {Path(s.path).name: s.dedup_group_id for s in report.signatures}
    assert sig_map["wall_1.png"] == sig_map["wall_1_copy.png"] == sig_map["wall_1_recompressed.jpg"]
    assert sig_map["wall_other.png"] != sig_map["wall_1.png"]


def test_coco_validator_and_anti_leakage_splitter() -> None:
    tax = load_taxonomy()
    categories = [{"id": c.id, "name": c.code} for c in tax.classes]
    images = []
    annotations = []
    ann_id = 1

    # Cria 20 obras distintas com múltiplas fotos por obra + 20% hard negatives
    for site_idx in range(20):
        site_id = f"OBRA_{site_idx:02d}"
        for local_i in range(3):
            img_id = site_idx * 3 + local_i + 1
            is_neg = local_i == 2
            images.append(
                {
                    "id": img_id,
                    "file_name": f"{site_id}_{local_i}.jpg",
                    "width": 1000,
                    "height": 1000,
                    "site_id": site_id,
                    "is_negative_verified": is_neg,
                }
            )
            if not is_neg:
                cat_id = site_idx % 4
                annotations.append(
                    {
                        "id": ann_id,
                        "image_id": img_id,
                        "category_id": cat_id,
                        "bbox": [100, 100, 120, 80],
                        "segmentation": [[100, 100, 220, 100, 220, 180, 100, 180]],
                    }
                )
                ann_id += 1

    coco = {"categories": categories, "images": images, "annotations": annotations}
    val_rep = validate_coco_dataset(coco, tax)
    assert val_rep.valid is True
    assert val_rep.num_verified_hard_negatives == 20

    splits, summary = stratified_group_split(coco, train_ratio=0.70, val_ratio=0.15, test_ratio=0.15)
    assert summary.leakage_verified_zero is True
    assert summary.train_images + summary.val_images + summary.test_images == 60

    train_sites = {im["site_id"] for im in splits["train"]["images"]}
    val_sites = {im["site_id"] for im in splits["val"]["images"]}
    test_sites = {im["site_id"] for im in splits["test"]["images"]}
    assert train_sites.isdisjoint(val_sites)
    assert train_sites.isdisjoint(test_sites)
    assert val_sites.isdisjoint(test_sites)

    # Polígono degenerado deve falhar validação
    bad_coco = {
        "categories": categories,
        "images": [{"id": 1, "file_name": "a.jpg", "width": 500, "height": 500, "site_id": "S1"}],
        "annotations": [
            {
                "id": 1,
                "image_id": 1,
                "category_id": 0,
                "bbox": [10, 10, 2, 2],
                "segmentation": [[10, 10, 11, 10, 11, 11]],
            }
        ],
    }
    bad_rep = validate_coco_dataset(bad_coco, tax)
    assert bad_rep.valid is False


def test_sharding_pack_verify_extract_and_corruption_detection(tmp_path: Path) -> None:
    src = tmp_path / "curated"
    (src / "images").mkdir(parents=True)
    for idx in range(5):
        (src / "images" / f"img_{idx}.bin").write_bytes(b"X" * 4096)
    (src / "train.json").write_text('{"images": [], "annotations": []}', encoding="utf-8")

    shards_dir = tmp_path / "shards"
    manifest = pack_dataset_shards(
        src, shards_dir, dataset_version="v1.0.0-test", max_shard_bytes=10_000
    )
    assert manifest.total_files == 6
    assert len(manifest.shards) >= 2

    ok, errors = verify_shards(shards_dir)
    assert ok is True
    assert errors == []

    extracted_dir = tmp_path / "nvme_cache"
    count = extract_shards(shards_dir, extracted_dir)
    assert count == 6
    assert (extracted_dir / "train.json").exists()

    # Simula corrupção de 1 byte no primeiro shard
    first_shard = shards_dir / manifest.shards[0].filename
    raw = bytearray(first_shard.read_bytes())
    raw[0] ^= 0xFF
    first_shard.write_bytes(bytes(raw))

    ok_corrupt, errors_corrupt = verify_shards(shards_dir)
    assert ok_corrupt is False
    assert any("Corrupção detectada" in e for e in errors_corrupt)


def test_iaa_double_review() -> None:
    imgs = [{"id": 1, "width": 200, "height": 200}]
    coco_a = {
        "images": imgs,
        "annotations": [
            {
                "id": 1,
                "image_id": 1,
                "category_id": 0,
                "segmentation": [[20, 20, 120, 20, 120, 120, 20, 120]],
            }
        ],
    }
    coco_b = {
        "images": imgs,
        "annotations": [
            {
                "id": 1,
                "image_id": 1,
                "category_id": 0,
                "segmentation": [[22, 22, 120, 22, 120, 118, 22, 118]],
            }
        ],
    }
    report = compute_inter_annotator_agreement(coco_a, coco_b)
    assert report.passes_golden_threshold is True
    assert report.mean_mask_iou > 0.90
    assert report.class_agreement_rate == 1.0
