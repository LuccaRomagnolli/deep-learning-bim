"""Avaliação rigorosa, calibração de probabilidades (ECE), auditoria de rótulos e Quality Gates."""

from ml.evaluation.calibration import (
    CalibrationResult,
    TemperatureScaler,
    compute_ece,
    optimize_class_thresholds,
)
from ml.evaluation.label_audit import LabelAuditReport, find_suspected_label_errors
from ml.evaluation.quality_gate import (
    ModelCard,
    ModelMetrics,
    QualityGateDecision,
    evaluate_quality_gate,
    load_quality_gates,
    render_model_card_markdown,
)

__all__ = [
    "CalibrationResult",
    "LabelAuditReport",
    "ModelCard",
    "ModelMetrics",
    "QualityGateDecision",
    "TemperatureScaler",
    "compute_ece",
    "evaluate_quality_gate",
    "find_suspected_label_errors",
    "load_quality_gates",
    "optimize_class_thresholds",
    "render_model_card_markdown",
]
