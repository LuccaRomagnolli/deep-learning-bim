"""Testes do fatiador SAHI para treino, NMS no avaliador e Transfer Learning Stage-2."""

from __future__ import annotations

import json
from pathlib import Path

from PIL import Image

from ml.data_engine.tiling import tile_coco_split
from ml.evaluation.coco_eval import PredictionRecord, _apply_class_nms
from ml.training.train import run_training_pipeline


def test_tile_coco_split_preserves_polygons_and_hard_negatives(tmp_path: Path) -> None:
    src_imgs = tmp_path / "src_imgs"
    src_imgs.mkdir()
    Image.new("RGB", (1400, 1400), color=(140, 140, 140)).save(src_imgs / "hi_res_crack.jpg")
    Image.new("RGB", (1400, 1400), color=(180, 180, 180)).save(src_imgs / "hi_res_clean.jpg")

    coco = {
        "info": {"version": "v1.1.0"},
        "licenses": [],
        "categories": [{"id": 0, "name": "crack_structural", "supercategory": "structural_concrete"}],
        "images": [
            {
                "id": 1,
                "file_name": "hi_res_crack.jpg",
                "width": 1400,
                "height": 1400,
                "is_negative_verified": False,
            },
            {
                "id": 2,
                "file_name": "hi_res_clean.jpg",
                "width": 1400,
                "height": 1400,
                "is_negative_verified": True,
            },
        ],
        "annotations": [
            {
                "id": 1,
                "image_id": 1,
                "category_id": 0,
                "segmentation": [[100.0, 100.0, 260.0, 100.0, 260.0, 240.0, 100.0, 240.0]],
                "bbox": [100.0, 100.0, 160.0, 140.0],
                "area": 22400.0,
                "iscrowd": 0,
            }
        ],
    }
    split_json = tmp_path / "train.json"
    split_json.write_text(json.dumps(coco), encoding="utf-8")

    out_imgs = tmp_path / "out_imgs"
    out_json = tmp_path / "out_train.json"
    stats = tile_coco_split(
        split_json=split_json,
        images_src_dir=src_imgs,
        output_images_dir=out_imgs,
        output_json=out_json,
        tile_size=672,
        overlap=0.20,
        min_dim_to_tile=900,
        max_empty_tile_ratio=0.50,
    )
    assert stats["tiled_source_images"] == 2
    assert stats["positive_tiles"] >= 2  # global + tile(s) com o polígono
    assert stats["empty_tiles"] >= 1
    out_coco = json.loads(out_json.read_text(encoding="utf-8"))
    assert out_coco["info"]["sahi_tiled"] is True
    assert len(out_coco["annotations"]) >= 2
    from ml.data_engine.coco_validator import validate_coco_dataset
    from ml.data_engine.taxonomy import load_taxonomy

    rep = validate_coco_dataset(out_json, load_taxonomy(), min_hard_negative_ratio=0.10)
    assert rep.valid, [i.model_dump() for i in rep.issues]


def test_apply_class_nms_suppresses_duplicate_queries() -> None:
    preds = [
        PredictionRecord(image_id=1, category_id=0, score=0.92, bbox_xywh=(10, 10, 100, 100)),
        PredictionRecord(image_id=1, category_id=0, score=0.75, bbox_xywh=(12, 12, 98, 98)),
        PredictionRecord(image_id=1, category_id=1, score=0.80, bbox_xywh=(10, 10, 100, 100)),
    ]
    kept = _apply_class_nms(preds, iou_threshold=0.55)
    assert len(kept) == 2
    assert {p.category_id for p in kept} == {0, 1}


def test_train_dry_run_records_transfer_learning_overrides(tmp_path: Path) -> None:
    fake_ckpt = tmp_path / "v110_best.pth"
    fake_ckpt.write_bytes(b"ckpt")
    meta = run_training_pipeline(
        config_path=Path("configs/train_rfdetr_seg.yaml"),
        output_dir=tmp_path / "run_v120",
        dry_run=True,
        epochs_override=45,
        image_size_override=576,
        architecture_override="rfdetr-seg-medium",
        lr_override=6e-5,
        lr_encoder_override=3e-5,
        pretrain_weights=fake_ckpt,
        experiment_name_override="rfdetr_seg_pathology_v1.2.0",
    )
    assert meta["status"] == "dry_run_ready"
    assert meta["image_size"] == 576
    assert meta["learning_rate"] == 6e-5
    assert meta["lr_encoder"] == 3e-5
    assert meta["pretrain_weights"] == str(fake_ckpt)
