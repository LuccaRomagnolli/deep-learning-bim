"""Testes para adaptadores de ingestão (dacl10k, S2DS, ConcreteCrackSeg, StructDamage) e build-release."""

from __future__ import annotations

import json
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

from ml.data_engine.ingestors import (
    ConcreteCrackSegIngestor,
    Dacl10kIngestor,
    S2DSIngestor,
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


def test_s2ds_and_concrete_crack_seg_mask_to_polygons(tmp_path: Path) -> None:
    # S2DS com máscara indexada (1=crack, 2=spalling) + imagem limpa (hard negative)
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

    s2ds_coco, s2ds_rep = S2DSIngestor().ingest(s2ds_dir)
    assert s2ds_rep.images_ingested == 2
    assert s2ds_rep.annotations_ingested == 2
    assert s2ds_rep.hard_negatives_ingested == 1
    assert set(s2ds_rep.class_counts.keys()) == {"crack_structural", "spalling"}
    assert len(s2ds_coco["annotations"][0]["segmentation"][0]) >= 6

    # Concrete Crack Seg com máscara binária (0/255)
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


def test_full_build_curated_release_pipeline(tmp_path: Path) -> None:
    # Monta 3 fontes: dacl10k (com 1 foto borrada e 1 duplicata exata), s2ds e structdamage (hard negatives)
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

    # Adiciona 1 duplicata exata (mesmos bytes de bridge00_01.png)
    dup_p = dacl_dir / "images" / "bridge00_dup.png"
    dup_p.write_bytes((dacl_dir / "images" / "bridge00_01.png").read_bytes())
    (dacl_dir / "annotations" / "bridge00_dup.json").write_text(
        json.dumps(
            {
                "imageName": "bridge00_dup.png",
                "imageWidth": 640,
                "imageHeight": 640,
                "objects": [],
            }
        ),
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

    # Valida ingestor StructDamage isolado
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
