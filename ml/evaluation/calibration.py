"""Calibração de confiança (Temperature Scaling), ECE e otimização de limiares por classe."""

from __future__ import annotations

import numpy as np
from pydantic import BaseModel, Field
from scipy.optimize import minimize_scalar
from scipy.special import expit, logit


class CalibrationBin(BaseModel):
    lower: float
    upper: float
    count: int
    avg_confidence: float
    empirical_accuracy: float


class CalibrationResult(BaseModel):
    temperature: float = Field(gt=0.0)
    ece_before: float = Field(ge=0.0, le=1.0)
    ece_after: float = Field(ge=0.0, le=1.0)
    nll_before: float
    nll_after: float
    bins_after: list[CalibrationBin] = Field(default_factory=list)


def _binary_nll(logits: np.ndarray, targets: np.ndarray, temperature: float) -> float:
    scaled = logits / max(temperature, 1e-4)
    probs = np.clip(expit(scaled), 1e-7, 1.0 - 1e-7)
    loss = -(targets * np.log(probs) + (1.0 - targets) * np.log(1.0 - probs))
    return float(np.mean(loss))


def compute_ece(
    probabilities: np.ndarray,
    targets: np.ndarray,
    num_bins: int = 10,
) -> tuple[float, list[CalibrationBin]]:
    """Calcula Expected Calibration Error (ECE) e curva de confiabilidade em N bins."""
    probs = np.asarray(probabilities, dtype=np.float64)
    y = np.asarray(targets, dtype=np.float64)
    if len(probs) == 0:
        return 0.0, []

    edges = np.linspace(0.0, 1.0, num_bins + 1)
    ece = 0.0
    bins: list[CalibrationBin] = []
    n = len(probs)

    for i in range(num_bins):
        lo, hi = float(edges[i]), float(edges[i + 1])
        if i == num_bins - 1:
            mask = (probs >= lo) & (probs <= hi)
        else:
            mask = (probs >= lo) & (probs < hi)
        cnt = int(np.sum(mask))
        if cnt == 0:
            bins.append(
                CalibrationBin(lower=lo, upper=hi, count=0, avg_confidence=0.0, empirical_accuracy=0.0)
            )
            continue
        avg_conf = float(np.mean(probs[mask]))
        emp_acc = float(np.mean(y[mask]))
        ece += (cnt / n) * abs(avg_conf - emp_acc)
        bins.append(
            CalibrationBin(
                lower=round(lo, 4),
                upper=round(hi, 4),
                count=cnt,
                avg_confidence=round(avg_conf, 4),
                empirical_accuracy=round(emp_acc, 4),
            )
        )
    return float(round(ece, 6)), bins


class TemperatureScaler:
    """Calibrador pós-treino leve compatível com exportação em JSON/ONNX metadata."""

    def __init__(self, temperature: float = 1.0) -> None:
        self.temperature = float(temperature)

    def fit(self, raw_logits: np.ndarray, binary_targets: np.ndarray) -> CalibrationResult:
        """Ajusta temperatura T > 0 minimizando Negative Log-Likelihood no conjunto de validação."""
        logits = np.asarray(raw_logits, dtype=np.float64)
        targets = np.asarray(binary_targets, dtype=np.float64)

        probs_before = expit(logits)
        ece_before, _ = compute_ece(probs_before, targets)
        nll_before = _binary_nll(logits, targets, 1.0)

        opt = minimize_scalar(
            lambda t: _binary_nll(logits, targets, t),
            bounds=(0.15, 10.0),
            method="bounded",
        )
        self.temperature = float(opt.x)
        probs_after = self.calibrate_logits(logits)
        ece_after, bins_after = compute_ece(probs_after, targets)
        nll_after = _binary_nll(logits, targets, self.temperature)

        return CalibrationResult(
            temperature=round(self.temperature, 4),
            ece_before=round(ece_before, 4),
            ece_after=round(ece_after, 4),
            nll_before=round(nll_before, 4),
            nll_after=round(nll_after, 4),
            bins_after=bins_after,
        )

    def calibrate_logits(self, raw_logits: np.ndarray) -> np.ndarray:
        return expit(np.asarray(raw_logits, dtype=np.float64) / max(self.temperature, 1e-4))

    def calibrate_prob(self, raw_prob: float) -> float:
        clipped = float(np.clip(raw_prob, 1e-6, 1.0 - 1e-6))
        raw_logit = float(logit(clipped))
        return float(expit(raw_logit / max(self.temperature, 1e-4)))


def optimize_class_thresholds(
    calibrated_probs: np.ndarray,
    targets: np.ndarray,
    beta: float = 2.0,
) -> tuple[float, float]:
    """Encontra limiar ótimo maximizando F-beta (beta=2.0 para patologias críticas estruturais)."""
    probs = np.asarray(calibrated_probs, dtype=np.float64)
    y = np.asarray(targets, dtype=np.int32)
    best_th = 0.5
    best_score = -1.0
    beta_sq = beta * beta

    for th in np.linspace(0.15, 0.90, 76):
        preds = (probs >= th).astype(np.int32)
        tp = int(np.sum((preds == 1) & (y == 1)))
        fp = int(np.sum((preds == 1) & (y == 0)))
        fn = int(np.sum((preds == 0) & (y == 1)))
        denom = (1.0 + beta_sq) * tp + beta_sq * fn + fp
        score = ((1.0 + beta_sq) * tp / denom) if denom > 0 else 0.0
        if score > best_score:
            best_score = score
            best_th = float(th)
    return round(best_th, 3), round(best_score, 4)
