"""Auditoria de erros de rótulo (Confident Learning / Cleanlab) para limpeza contínua do dataset."""

from __future__ import annotations

import numpy as np
from pydantic import BaseModel, Field


class SuspectedLabelIssue(BaseModel):
    sample_id: str
    given_label: int
    predicted_label: int
    label_quality_score: float = Field(ge=0.0, le=1.0)
    reason: str


class LabelAuditReport(BaseModel):
    total_samples: int
    suspected_count: int
    method: str
    issues: list[SuspectedLabelIssue] = Field(default_factory=list)


def find_suspected_label_errors(
    sample_ids: list[str],
    given_labels: np.ndarray,
    pred_probs: np.ndarray,
    quality_threshold: float = 0.35,
) -> LabelAuditReport:
    """Ranqueia amostras com alta probabilidade de erro de anotação (out-of-fold).

    Utiliza `cleanlab` quando instalado; caso contrário aplica score de self-confidence
    (probabilidade prevista atribuída ao rótulo dado), enviando os piores casos para revisão humana.
    """
    y = np.asarray(given_labels, dtype=np.int64)
    probs = np.asarray(pred_probs, dtype=np.float64)
    n = len(sample_ids)
    if n == 0:
        return LabelAuditReport(total_samples=0, suspected_count=0, method="empty")

    method = "self_confidence_fallback"
    try:
        from cleanlab.rank import get_label_quality_scores  # type: ignore[import-not-found]

        scores = get_label_quality_scores(labels=y, pred_probs=probs)
        method = "cleanlab"
    except ImportError:
        scores = probs[np.arange(n), y]

    pred_classes = np.argmax(probs, axis=1)
    issues: list[SuspectedLabelIssue] = []
    order = np.argsort(scores)
    for idx in order:
        q = float(scores[idx])
        if q < quality_threshold:
            given = int(y[idx])
            pred = int(pred_classes[idx])
            reason = (
                "Conflito de classe com alta confiança do modelo OOF"
                if pred != given
                else "Baixa probabilidade atribuída ao rótulo atual"
            )
            issues.append(
                SuspectedLabelIssue(
                    sample_id=sample_ids[int(idx)],
                    given_label=given,
                    predicted_label=pred,
                    label_quality_score=round(q, 4),
                    reason=reason,
                )
            )

    return LabelAuditReport(
        total_samples=n,
        suspected_count=len(issues),
        method=method,
        issues=issues,
    )
