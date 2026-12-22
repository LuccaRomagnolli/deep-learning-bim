"""Testes para adaptadores (dacl10k, S2DS, SDNET2018, CrackSeg, StructDamage), HITL exporter e build-release."""

from __future__ import annotations

import base64
import io
import json
from pathlib import Path

import numpy as np
import pytest
from PIL import Image, ImageDraw, ImageFilter

from ml.data_engine.firestore_exporter import export_hitl_records_to_coco
from ml.data_engine.ingestors import (
    ConcreteCrackSegIngestor,
    Dacl10kIngestor,
    S2DSIngestor,
    SDNET2018HardNegativeIngestor,
    StructDamageHardNegativeIngestor,
)
from ml.data_engine.pipeline import build_curated_release
from ml.data_engine.sharding import verify_shards


def _save_sharp_photo(path: Path, seed: int, draw_bar: tuple[int, int, int, int] | None = None) -> None:
    rng = np.random.default_rng(seed)
    arr = rng.integers(110, 175, size=(640, 640, 3), dtype=np.uint8)
    img = Image.fromarray(arr, mode="RGB")
    draw = ImageDraw.Draw(img)
    if draw_bar:
        draw.rectangle(draw_bar, fill=(25, 25, 25))
    else:
        draw.line([(40, 40 + (seed % 50)), (600, 580 - (seed % 50))], fill=(20, 20, 20), width=6)
    path.parent.mkdir(parents=True, exist_ok=True)
    img.save(path, format="PNG")


def test_dacl10k_ingestor_maps_classes_and_ignores_graffiti(tmp_path: Path) -> None:
    src = tmp_path / "dacl10k"
    img_path = src / "images" / "train" / "bridge01_0001.png"
    _save_sharp_photo(img_path, seed=11)

    ann_path = src / "annotations" / "train" / "bridge01_0001.json"
    ann_path.parent.mkdir(parents=True, exist_ok=True)
    ann_path.write_text(
        json.dumps(
            {
                "imageName": "bridge01_0001.png",
                "imageWidth": 640,
                "imageHeight": 640,
                "objects": [
                    {
                        "classTitle": "Crack",
                        "points": {"exterior": [[50, 50], [200, 50], [200, 140], [50, 140]]},
                    },
                    {
                        "classTitle": "Spalling",
                        "points": {"exterior": [[300, 300], [450, 300], [450, 450], [300, 450]]},
                    },
                    {
                        "classTitle": "Graffiti",
                        "points": {"exterior": [[10, 10], [80, 10], [80, 80], [10, 80]]},
                    },
                ],
            }
        ),
        encoding="utf-8",
    )

    coco, report = Dacl10kIngestor().ingest(src)
    assert report.images_ingested == 1
    assert report.annotations_ingested == 2
    assert report.skipped_unmapped_annotations == 1
    assert report.class_counts == {"crack_structural": 1, "spalling": 1}
    assert coco["images"][0]["site_id"] == "dacl10k_bridge01"


def test_s2ds_commercial_lock_and_mask_to_polygons(tmp_path: Path) -> None:
    # S2DS é estritamente acadêmico -> modo commercial_only=True deve bloquear!
    with pytest.raises(PermissionError):
        S2DSIngestor(commercial_only=True)

    # Em modo benchmark acadêmico (commercial_only=False) funciona normalmente
    s2ds_dir = tmp_path / "s2ds"
    _save_sharp_photo(s2ds_dir / "images" / "siteA_01.png", seed=21)
    _save_sharp_photo(s2ds_dir / "images" / "siteB_01.png", seed=22)

    m1 = np.zeros((640, 640), dtype=np.uint8)
    m1[80:160, 100:260] = 1  # crack
    m1[350:480, 320:500] = 2  # spalling
    (s2ds_dir / "masks").mkdir(parents=True, exist_ok=True)
    Image.fromarray(m1, mode="L").save(s2ds_dir / "masks" / "siteA_01.png")
    Image.fromarray(np.zeros((640, 640), dtype=np.uint8), mode="L").save(
        s2ds_dir / "masks" / "siteB_01.png"
    )

    s2ds_coco, s2ds_rep = S2DSIngestor(commercial_only=False).ingest(s2ds_dir)
    assert s2ds_rep.images_ingested == 2
    assert s2ds_rep.annotations_ingested == 2
    assert s2ds_rep.hard_negatives_ingested == 1
    assert set(s2ds_rep.class_counts.keys()) == {"crack_structural", "spalling"}
    assert len(s2ds_coco["annotations"][0]["segmentation"][0]) >= 6

    # Concrete Crack Seg (CC-BY-4.0 comercial)
    crack_dir = tmp_path / "crackseg"
    _save_sharp_photo(crack_dir / "images" / "wall01_a.png", seed=31)
    _save_sharp_photo(crack_dir / "images" / "wall02_neg.png", seed=32)
    (crack_dir / "masks").mkdir(parents=True, exist_ok=True)

    cm1 = np.zeros((640, 640), dtype=np.uint8)
    cm1[120:240, 200:240] = 255
    Image.fromarray(cm1, mode="L").save(crack_dir / "masks" / "wall01_a.png")
    Image.fromarray(np.zeros((640, 640), dtype=np.uint8), mode="L").save(
        crack_dir / "masks" / "wall02_neg.png"
    )

    c_coco, c_rep = ConcreteCrackSegIngestor().ingest(crack_dir)
    assert c_rep.images_ingested == 2
    assert c_rep.annotations_ingested == 1
    assert c_rep.hard_negatives_ingested == 1
    assert c_coco["images"][1]["is_negative_verified"] is True


def test_sdnet2018_and_firestore_active_learning_exporter(tmp_path: Path) -> None:
    sdnet_dir = tmp_path / "sdnet2018"
    _save_sharp_photo(sdnet_dir / "W" / "UW" / "7001-1.jpg", seed=51)
    _save_sharp_photo(sdnet_dir / "D" / "UD" / "7002-1.jpg", seed=52)
    _save_sharp_photo(sdnet_dir / "W" / "CW" / "7003-1.jpg", seed=53)  # Cracked -> ignorada pelo hard-neg ingestor

    coco_sd, rep_sd = SDNET2018HardNegativeIngestor().ingest(sdnet_dir)
    assert rep_sd.hard_negatives_ingested == 2
    assert coco_sd["images"][0]["site_id"].startswith("sdnet2018_")

    # Testa ponte Active Learning Firestore -> COCO-Seg (1 reclassificado + 1 falso positivo -> hard negative)
    buf = io.BytesIO()
    Image.new("RGB", (600, 600), (160, 160, 160)).save(buf, format="PNG")
    data_url = "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode("ascii")

    out_hitl = tmp_path / "hitl_coco"
    hitl_coco = export_hitl_records_to_coco(
        inspections=[{"id": "insp1", "siteId": "OBRA-SP-2026"}],
        images=[
            {"id": "im1", "inspectionId": "insp1", "imageDataUrl": data_url, "width": 600, "height": 600},
            {"id": "im2", "inspectionId": "insp1", "imageDataUrl": data_url, "width": 600, "height": 600},
        ],
        findings=[
            {
                "imageId": "im1",
                "classCode": "water_infiltration",
                "correctedClassCode": "efflorescence",
                "reviewStatus": "reclassified",
                "eligibleForActiveLearning": True,
                "polygonNormJson": json.dumps([[0.1, 0.1], [0.5, 0.1], [0.5, 0.5], [0.1, 0.5]]),
            },
            {
                "imageId": "im2",
                "classCode": "crack_structural",
                "reviewStatus": "false_positive",
                "eligibleForActiveLearning": True,
                "polygonNormJson": json.dumps([[0.2, 0.2], [0.4, 0.2], [0.4, 0.4]]),
            },
        ],
        output_dir=out_hitl,
    )
    assert len(hitl_coco["images"]) == 2
    assert len(hitl_coco["annotations"]) == 1
    assert hitl_coco["annotations"][0]["category_id"] == 7  # efflorescence
    assert hitl_coco["images"][1]["is_negative_verified"] is True


def test_full_build_curated_release_pipeline(tmp_path: Path) -> None:
    dacl_dir = tmp_path / "raw_dacl"
    for i in range(6):
        img_p = dacl_dir / "images" / f"bridge{i:02d}_01.png"
        _save_sharp_photo(img_p, seed=100 + i, draw_bar=(40 + i * 25, 60, 120 + i * 25, 500))
        ann_p = dacl_dir / "annotations" / f"bridge{i:02d}_01.json"
        ann_p.parent.mkdir(parents=True, exist_ok=True)
        ann_p.write_text(
            json.dumps(
                {
                    "imageName": img_p.name,
                    "imageWidth": 640,
                    "imageHeight": 640,
                    "objects": [
                        {
                            "classTitle": "Crack" if i % 2 == 0 else "Spalling",
                            "points": {"exterior": [[60, 60], [220, 60], [220, 220], [60, 220]]},
                        }
                    ],
                }
            ),
            encoding="utf-8",
        )

    # Adiciona 1 foto severamente borrada que deve ser barrada pelo Image QC
    blur_img_p = dacl_dir / "images" / "bridge99_blur.png"
    _save_sharp_photo(blur_img_p, seed=199)
    Image.open(blur_img_p).filter(ImageFilter.GaussianBlur(radius=12)).save(blur_img_p)
    (dacl_dir / "annotations" / "bridge99_blur.json").write_text(
        json.dumps(
            {
                "imageName": "bridge99_blur.png",
                "imageWidth": 640,
                "imageHeight": 640,
                "objects": [
                    {"classTitle": "Crack", "points": {"exterior": [[50, 50], [150, 50], [150, 150], [50, 150]]}}
                ],
            }
        ),
        encoding="utf-8",
    )

    # Adiciona 1 duplicata exata
    dup_p = dacl_dir / "images" / "bridge00_dup.png"
    dup_p.write_bytes((dacl_dir / "images" / "bridge00_01.png").read_bytes())
    (dacl_dir / "annotations" / "bridge00_dup.json").write_text(
        json.dumps({"imageName": "bridge00_dup.png", "imageWidth": 640, "imageHeight": 640, "objects": []}),
        encoding="utf-8",
    )

    # Fonte StructDamage com 4 hard negatives saudáveis
    sd_dir = tmp_path / "raw_structdamage"
    for i in range(4):
        _save_sharp_photo(
            sd_dir / f"healthy_wall_{i}" / f"clean_{i}.png",
            seed=300 + i,
            draw_bar=(10 + i * 70, 10 + i * 70, 90 + i * 70, 580),
        )

    _, sd_rep = StructDamageHardNegativeIngestor().ingest(sd_dir)
    assert sd_rep.hard_negatives_ingested == 4

    out_root = tmp_path / "release_out"
    rel = build_curated_release(
        sources=[("dacl10k", dacl_dir), ("structdamage_2026", sd_dir)],
        output_root=out_root,
        dataset_version="v1.0.0-test",
        drop_qc_fail=True,
        shard_size_mb=1,
    )

    assert rel.rejected_qc_fail == 1
    assert rel.removed_exact_duplicates == 1
    assert rel.validation.valid is True
    assert rel.validation.num_images == 10
    assert rel.validation.num_verified_hard_negatives == 4
    assert rel.split_summary.leakage_verified_zero is True

    ok, errors = verify_shards(out_root / "shards" / "v1.0.0-test")
    assert ok is True
    assert errors == []


def test_export_hitl_cli_and_brazilian_coverage(tmp_path: Path) -> None:
    import base64

    from ml.data_engine.cli import main as cli_main

    img_path = tmp_path / "sample_br.png"
    _save_sharp_photo(img_path, seed=99, draw_bar=(20, 40, 220, 340))
    b64 = base64.b64encode(img_path.read_bytes()).decode("ascii")
    data_url = f"data:image/png;base64,{b64}"

    bundle = {
        "inspections": [
            {"id": "insp-1", "title": "Vistoria Acabamento", "siteId": "OBRA-BR-01"}
        ],
        "images": [
            {
                "id": "img-1",
                "inspectionId": "insp-1",
                "imageDataUrl": data_url,
                "width": 640,
                "height": 640,
            },
            {
                "id": "img-2",
                "inspectionId": "insp-1",
                "imageDataUrl": data_url,
                "width": 640,
                "height": 640,
            },
        ],
        "findings": [
            {
                "id": "f-1",
                "inspectionId": "insp-1",
                "imageId": "img-1",
                "classCode": "crack_structural",
                "correctedClassCode": "tile_detachment_crack",
                "polygonNormJson": json.dumps([[0.1, 0.1], [0.5, 0.1], [0.5, 0.5], [0.1, 0.5]]),
                "reviewStatus": "reclassified",
                "eligibleForActiveLearning": True,
            },
            {
                "id": "f-2",
                "inspectionId": "insp-1",
                "imageId": "img-2",
                "classCode": "paint_blistering_peeling",
                "correctedClassCode": "",
                "polygonNormJson": json.dumps([[0.2, 0.2], [0.4, 0.2], [0.4, 0.4], [0.2, 0.4]]),
                "reviewStatus": "false_positive",
                "eligibleForActiveLearning": True,
            },
        ],
    }

    bundle_path = tmp_path / "hitl_bundle.json"
    bundle_path.write_text(json.dumps(bundle), encoding="utf-8")
    out_dir = tmp_path / "hitl_coco"

    rc = cli_main(["export-hitl", "--bundle-json", str(bundle_path), "--output-dir", str(out_dir)])
    assert rc == 0

    report = json.loads((out_dir / "proprietary_batch_report.json").read_text(encoding="utf-8"))
    assert report["total_images"] == 2
    assert report["total_annotations"] == 1
    assert report["verified_hard_negatives"] == 1
    assert report["brazilian_finishing_annotations"] == 1
    assert report["unique_sites_count"] == 1
    ceramic = next(c for c in report["per_class"] if c["code"] == "tile_detachment_crack")
    assert ceramic["count"] == 1
    assert ceramic["is_brazilian_finishing"] is True

