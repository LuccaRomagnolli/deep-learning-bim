"""Testes unitários para o avaliador COCO-Seg real (mAP, Recall/F2 crítico, FPR e calibração)."""

from __future__ import annotations

import numpy as np

from ml.evaluation.coco_eval import PredictionRecord, evaluate_coco_predictions


def _sample_coco_gt() -> dict:
    return {
        "images": [
            {"id": 1, "file_name": "defect_1.jpg", "width": 100, "height": 100},
            {"id": 2, "file_name": "healthy_1.jpg", "width": 100, "height": 100},
        ],
        "categories": [
            {"id": 0, "name": "crack_structural"},
            {"id": 5, "name": "water_infiltration"},
        ],
        "annotations": [
            {
                "id": 10,
                "image_id": 1,
                "category_id": 0,
                "bbox": [10.0, 10.0, 40.0, 40.0],
                "area": 1600.0,
                "iscrowd": 0,
                "segmentation": [[10.0, 10.0, 50.0, 10.0, 50.0, 50.0, 10.0, 50.0]],
            },
            {
                "id": 11,
                "image_id": 1,
                "category_id": 5,
                "bbox": [60.0, 60.0, 30.0, 30.0],
                "area": 900.0,
                "iscrowd": 0,
                "segmentation": [[60.0, 60.0, 90.0, 60.0, 90.0, 90.0, 60.0, 90.0]],
            },
        ],
    }


def test_evaluate_coco_predictions_perfect_match() -> None:
    gt = _sample_coco_gt()
    mask_0 = np.zeros((100, 100), dtype=bool)
    mask_0[10:50, 10:50] = True
    mask_5 = np.zeros((100, 100), dtype=bool)
    mask_5[60:90, 60:90] = True

    preds = [
        PredictionRecord(
            image_id=1,
            category_id=0,
            score=0.92,
            bbox_xywh=(10.0, 10.0, 40.0, 40.0),
            mask=mask_0,
        ),
        PredictionRecord(
            image_id=1,
            category_id=5,
            score=0.88,
            bbox_xywh=(60.0, 60.0, 30.0, 30.0),
            mask=mask_5,
        ),
    ]
    metrics, temp, details = evaluate_coco_predictions(
        gt_coco=gt,
        predictions=preds,
        critical_cat_ids={0},
        cat_id_to_code={0: "crack_structural", 5: "water_infiltration"},
        latencies_ms=[45.0, 52.0],
    )
    assert metrics.map50_box >= 0.99
    assert metrics.map50_mask >= 0.99
    assert metrics.critical_recall == 1.0
    assert metrics.critical_f2 == 1.0
    assert metrics.healthy_fpr == 0.0
    assert metrics.per_class_ap50_mask["crack_structural"] >= 0.99
    assert temp == 1.0
    assert details["healthy_images"] == 1
    assert details["healthy_false_positives"] == 0


def test_evaluate_coco_predictions_detects_healthy_fp_and_missed_critical() -> None:
    gt = _sample_coco_gt()
    # Falso positivo na imagem saudável (id=2) e nenhum acerto na patologia crítica (id=1, cat=0)
    preds = [
        PredictionRecord(
            image_id=2,
            category_id=0,
            score=0.75,
            bbox_xywh=(5.0, 5.0, 20.0, 20.0),
            mask=None,
        ),
    ]
    metrics, _, details = evaluate_coco_predictions(
        gt_coco=gt,
        predictions=preds,
        critical_cat_ids={0},
        cat_id_to_code={0: "crack_structural", 5: "water_infiltration"},
        latencies_ms=[100.0, 120.0],
    )
    assert metrics.critical_recall == 0.0
    assert metrics.critical_f2 == 0.0
    assert metrics.healthy_fpr == 1.0
    assert details["healthy_false_positives"] == 1
