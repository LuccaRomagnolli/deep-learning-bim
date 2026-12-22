"""Testes para SAHI tiling, Calibração (Temperature Scaling/ECE), Quality Gate, Label Audit e Export."""

from __future__ import annotations

from pathlib import Path

import numpy as np

from ml.data_engine.taxonomy import load_taxonomy
from ml.evaluation.calibration import TemperatureScaler, optimize_class_thresholds
from ml.evaluation.label_audit import find_suspected_label_errors
from ml.evaluation.quality_gate import (
    ModelCard,
    ModelMetrics,
    evaluate_quality_gate,
    render_model_card_markdown,
)
from ml.export.onnx_export import (
    load_bundle_metadata,
    verify_numerical_parity,
    write_onnx_bundle_metadata,
)
from ml.training.sahi_tiler import generate_sahi_tiles, merge_tiled_detections
from ml.training.train import run_training_pipeline


def test_sahi_tiling_and_merge() -> None:
    tiles = generate_sahi_tiles(2000, 1500, tile_size=672, overlap_ratio=0.2)
    assert len(tiles) >= 9
    assert max(t.x2 for t in tiles) == 2000
    assert max(t.y2 for t in tiles) == 1500

    merged = merge_tiled_detections(
        [
            {"class_code": "crack_structural", "bbox_xyxy": [100, 100, 200, 200], "confidence_raw": 0.9},
            {"class_code": "crack_structural", "bbox_xyxy": [105, 102, 202, 198], "confidence_raw": 0.75},
            {"class_code": "spalling", "bbox_xyxy": [105, 102, 202, 198], "confidence_raw": 0.8},
        ],
        iou_threshold=0.45,
    )
    assert len(merged) == 2
    assert {m["class_code"] for m in merged} == {"crack_structural", "spalling"}


def test_temperature_scaling_reduces_ece_and_optimizes_f2() -> None:
    rng = np.random.default_rng(123)
    # Gera logits propositalmente superconfiantes (multiplicados por 3.5)
    true_logits = rng.normal(0.0, 1.3, size=2000)
    true_probs = 1.0 / (1.0 + np.exp(-true_logits))
    targets = (rng.random(size=2000) < true_probs).astype(np.float64)
    overconfident_logits = true_logits * 3.5

    scaler = TemperatureScaler()
    res = scaler.fit(overconfident_logits, targets)
    assert res.temperature > 2.0
    assert res.ece_after < res.ece_before
    assert res.ece_after < 0.05

    cal_probs = scaler.calibrate_logits(overconfident_logits)
    best_th, best_f2 = optimize_class_thresholds(cal_probs, targets, beta=2.0)
    assert 0.15 <= best_th <= 0.65
    assert best_f2 > 0.7


def test_quality_gate_approval_blocking_and_regression() -> None:
    strong = ModelMetrics(
        map50_mask=0.81,
        map50_95_mask=0.53,
        map50_box=0.84,
        critical_recall=0.90,
        critical_f2=0.88,
        healthy_fpr=0.02,
        ece=0.025,
        golden_set_iaa_iou=0.85,
        latency_p95_ms=130.0,
    )
    approved = evaluate_quality_gate(strong)
    assert approved.verdict == "APPROVED"
    assert approved.blocking_reasons == []

    # Modelo com FPR alto em superfícies saudáveis e ECE ruim deve ser bloqueado
    unreliable = strong.model_copy(update={"healthy_fpr": 0.12, "ece": 0.09})
    blocked = evaluate_quality_gate(unreliable)
    assert blocked.verdict == "BLOCKED"
    assert len(blocked.blocking_reasons) == 2

    # Regressão significativa contra campeão deve bloquear promoção
    regressed = strong.model_copy(update={"map50_mask": 0.77, "critical_recall": 0.86})
    blocked_reg = evaluate_quality_gate(regressed, champion=strong)
    assert blocked_reg.verdict == "BLOCKED"

    card = ModelCard(
        model_version="v1.0.0-rfdetr-seg",
        architecture="rfdetr-seg-medium",
        license="Apache-2.0",
        dataset_version="v1.0.0",
        taxonomy_version="1.0.0",
        temperature=1.2,
        metrics=strong,
        gate_decision=approved,
    )
    md = render_model_card_markdown(card)
    assert "APPROVED" in md
    assert "v1.0.0-rfdetr-seg" in md


def test_label_audit_and_onnx_metadata(tmp_path: Path) -> None:
    sample_ids = ["img_0", "img_1", "img_2", "img_3"]
    given = np.array([0, 1, 0, 1])
    # img_2 tem rótulo 0 mas o modelo OOF dá 95% para classe 1 -> erro suspeito!
    probs = np.array(
        [
            [0.92, 0.08],
            [0.10, 0.90],
            [0.05, 0.95],
            [0.12, 0.88],
        ]
    )
    audit = find_suspected_label_errors(sample_ids, given, probs, quality_threshold=0.35)
    assert audit.suspected_count == 1
    assert audit.issues[0].sample_id == "img_2"

    tax = load_taxonomy()
    onnx_fake = tmp_path / "rfdetr_seg_v1.onnx"
    meta_path = write_onnx_bundle_metadata(onnx_fake, tax, model_version="v1.0.0", temperature=1.22)
    loaded = load_bundle_metadata(meta_path)
    assert loaded.taxonomy_fingerprint == tax.fingerprint()
    assert loaded.temperature == 1.22

    ok, diff = verify_numerical_parity(np.array([0.5, 0.2]), np.array([0.5002, 0.1999]))
    assert ok is True
    assert diff < 1e-3


def test_training_pipeline_dry_run(tmp_path: Path) -> None:
    meta = run_training_pipeline(
        Path("configs/train_rfdetr_seg.yaml"),
        output_dir=tmp_path / "run",
        dry_run=True,
    )
    assert meta["status"] == "dry_run_ready"
    assert meta["license"] == "Apache-2.0"


def test_prepare_rfdetr_coco_layout(tmp_path: Path) -> None:
    import json

    from PIL import Image

    from ml.training.train import prepare_rfdetr_coco_layout

    tax = load_taxonomy()
    curated = tmp_path / "curated"
    (curated / "images").mkdir(parents=True)
    Image.new("RGB", (128, 128), (180, 180, 180)).save(curated / "images" / "a.jpg")
    Image.new("RGB", (128, 128), (170, 170, 170)).save(curated / "images" / "b.jpg")

    train_coco = {
        "categories": [{"id": c.id, "name": c.code, "supercategory": c.group} for c in tax.classes],
        "images": [{"id": 1, "file_name": "a.jpg", "width": 128, "height": 128}],
        "annotations": [
            {
                "id": 1,
                "image_id": 1,
                "category_id": tax.classes[0].id,
                "segmentation": [[10, 10, 60, 10, 60, 60, 10, 60]],
                "bbox": [10, 10, 50, 50],
                "area": 2500.0,
                "iscrowd": 0,
            }
        ],
    }
    val_coco = {
        "categories": train_coco["categories"],
        "images": [{"id": 2, "file_name": "b.jpg", "width": 128, "height": 128}],
        "annotations": [],
    }
    (curated / "train.json").write_text(json.dumps(train_coco), encoding="utf-8")
    (curated / "val.json").write_text(json.dumps(val_coco), encoding="utf-8")

    rfdetr_dir = tmp_path / "rfdetr_coco"
    summary = prepare_rfdetr_coco_layout(curated, rfdetr_dir, tax)
    assert summary["splits"]["train"]["images"] == 1
    assert summary["splits"]["train"]["annotations"] == 1
    assert summary["splits"]["valid"]["images"] == 1
    assert (rfdetr_dir / "train" / "_annotations.coco.json").exists()
    assert (rfdetr_dir / "valid" / "_annotations.coco.json").exists()
    assert (rfdetr_dir / "train" / "a.jpg").exists()

    remapped_train = json.loads((rfdetr_dir / "train" / "_annotations.coco.json").read_text(encoding="utf-8"))
    assert remapped_train["categories"][0]["id"] == 0
    assert remapped_train["annotations"][0]["category_id"] == 0

