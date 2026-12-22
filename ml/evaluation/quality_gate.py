"""Quality Gate automatizado para promoção de modelos e geração de Model Card auditável."""

from __future__ import annotations

from datetime import UTC, datetime
from pathlib import Path
from typing import Literal

import yaml
from pydantic import BaseModel, Field

from ml.data_engine.taxonomy import default_repo_root


class PromotionCriteria(BaseModel):
    min_map50_mask: float = 0.72
    min_map50_95_mask: float = 0.45
    min_map50_box: float = 0.76
    min_critical_recall: float = 0.85
    min_critical_f2: float = 0.83
    max_healthy_fpr: float = 0.05
    max_ece: float = 0.05
    min_golden_set_iaa_iou: float = 0.80
    max_latency_p95_ms: float = 450.0
    max_regression_map50_mask: float = 0.01
    max_regression_critical_recall: float = 0.005


class QualityGatesConfig(BaseModel):
    version: str
    description: str
    promotion_criteria: PromotionCriteria


class ModelMetrics(BaseModel):
    map50_mask: float = Field(ge=0.0, le=1.0)
    map50_95_mask: float = Field(ge=0.0, le=1.0)
    map50_box: float = Field(ge=0.0, le=1.0)
    critical_recall: float = Field(ge=0.0, le=1.0)
    critical_f2: float = Field(ge=0.0, le=1.0)
    healthy_fpr: float = Field(ge=0.0, le=1.0)
    ece: float = Field(ge=0.0, le=1.0)
    golden_set_iaa_iou: float = Field(ge=0.0, le=1.0)
    latency_p95_ms: float = Field(gt=0.0)
    per_class_ap50_mask: dict[str, float] = Field(default_factory=dict)


class GateCheckResult(BaseModel):
    name: str
    passed: bool
    actual: float
    threshold: str
    detail: str


class QualityGateDecision(BaseModel):
    verdict: Literal["APPROVED", "BLOCKED"]
    evaluated_at: str
    checks: list[GateCheckResult]
    blocking_reasons: list[str] = Field(default_factory=list)


class ModelCard(BaseModel):
    model_version: str
    architecture: str
    license: str
    dataset_version: str
    taxonomy_version: str
    temperature: float = 1.0
    metrics: ModelMetrics
    gate_decision: QualityGateDecision
    notes: str = ""


def load_quality_gates(path: str | Path | None = None) -> QualityGatesConfig:
    target = (
        Path(path)
        if path is not None
        else default_repo_root() / "configs" / "quality_gates.yaml"
    )
    with target.open("r", encoding="utf-8") as fh:
        return QualityGatesConfig.model_validate(yaml.safe_load(fh))


def evaluate_quality_gate(
    candidate: ModelMetrics,
    criteria: PromotionCriteria | None = None,
    champion: ModelMetrics | None = None,
) -> QualityGateDecision:
    """Aplica todos os critérios numéricos e bloqueia regressões sobre o modelo campeão."""
    c = criteria or load_quality_gates().promotion_criteria
    checks: list[GateCheckResult] = [
        GateCheckResult(
            name="mAP@50 (Mask)",
            passed=candidate.map50_mask >= c.min_map50_mask,
            actual=candidate.map50_mask,
            threshold=f">= {c.min_map50_mask}",
            detail="Precisão de segmentação de instâncias no Golden Test Set.",
        ),
        GateCheckResult(
            name="mAP@50:95 (Mask)",
            passed=candidate.map50_95_mask >= c.min_map50_95_mask,
            actual=candidate.map50_95_mask,
            threshold=f">= {c.min_map50_95_mask}",
            detail="Rigor geométrico do contorno das máscaras.",
        ),
        GateCheckResult(
            name="mAP@50 (Box)",
            passed=candidate.map50_box >= c.min_map50_box,
            actual=candidate.map50_box,
            threshold=f">= {c.min_map50_box}",
            detail="Localização por caixa delimitadora.",
        ),
        GateCheckResult(
            name="Recall (Patologias Críticas)",
            passed=candidate.critical_recall >= c.min_critical_recall,
            actual=candidate.critical_recall,
            threshold=f">= {c.min_critical_recall}",
            detail="Sensibilidade em fissura, desplacamento, armadura exposta e corrosão.",
        ),
        GateCheckResult(
            name="F2-Score (Patologias Críticas)",
            passed=candidate.critical_f2 >= c.min_critical_f2,
            actual=candidate.critical_f2,
            threshold=f">= {c.min_critical_f2}",
            detail="F2 penaliza fortemente falsos negativos em riscos estruturais.",
        ),
        GateCheckResult(
            name="FPR em Superfícies Saudáveis",
            passed=candidate.healthy_fpr <= c.max_healthy_fpr,
            actual=candidate.healthy_fpr,
            threshold=f"<= {c.max_healthy_fpr}",
            detail="Taxa de falsos positivos nos Hard Negatives verificados.",
        ),
        GateCheckResult(
            name="ECE (Calibração de Confiança)",
            passed=candidate.ece <= c.max_ece,
            actual=candidate.ece,
            threshold=f"<= {c.max_ece}",
            detail="Erro esperado de calibração entre probabilidade e acerto real.",
        ),
        GateCheckResult(
            name="IAA do Golden Test Set",
            passed=candidate.golden_set_iaa_iou >= c.min_golden_set_iaa_iou,
            actual=candidate.golden_set_iaa_iou,
            threshold=f">= {c.min_golden_set_iaa_iou}",
            detail="Concordância inter-anotadores (dupla revisão) do conjunto de teste.",
        ),
        GateCheckResult(
            name="Latência p95 (ONNX)",
            passed=candidate.latency_p95_ms <= c.max_latency_p95_ms,
            actual=candidate.latency_p95_ms,
            threshold=f"<= {c.max_latency_p95_ms} ms",
            detail="Tempo máximo de inferência p95 para uso escalável no app.",
        ),
    ]

    if champion is not None:
        drop_map = champion.map50_mask - candidate.map50_mask
        checks.append(
            GateCheckResult(
                name="Não-regressão mAP@50 (Mask)",
                passed=drop_map <= c.max_regression_map50_mask,
                actual=round(drop_map, 4),
                threshold=f"<= {c.max_regression_map50_mask}",
                detail=f"Comparação contra modelo campeão ({champion.map50_mask:.3f}).",
            )
        )
        drop_rec = champion.critical_recall - candidate.critical_recall
        checks.append(
            GateCheckResult(
                name="Não-regressão Recall Crítico",
                passed=drop_rec <= c.max_regression_critical_recall,
                actual=round(drop_rec, 4),
                threshold=f"<= {c.max_regression_critical_recall}",
                detail=f"Comparação contra modelo campeão ({champion.critical_recall:.3f}).",
            )
        )

    blocking = [f"{ch.name}: obtido {ch.actual} (esperado {ch.threshold})" for ch in checks if not ch.passed]
    return QualityGateDecision(
        verdict="APPROVED" if not blocking else "BLOCKED",
        evaluated_at=datetime.now(UTC).isoformat(),
        checks=checks,
        blocking_reasons=blocking,
    )


def render_model_card_markdown(card: ModelCard) -> str:
    lines = [
        f"# Model Card — `{card.model_version}`",
        "",
        f"- **Arquitetura:** `{card.architecture}` ({card.license})",
        f"- **Dataset Version:** `{card.dataset_version}` | **Taxonomia:** `{card.taxonomy_version}`",
        f"- **Temperatura de Calibração:** `{card.temperature}`",
        f"- **Veredito Quality Gate:** **`{card.gate_decision.verdict}`**",
        "",
        "## Métricas no Golden Test Set",
        "",
        "| Critério | Obtido | Meta | Status |",
        "|---|---:|---:|:---:|",
    ]
    for ch in card.gate_decision.checks:
        badge = "PASS" if ch.passed else "FAIL"
        lines.append(f"| {ch.name} | `{ch.actual}` | `{ch.threshold}` | **{badge}** |")
    if card.gate_decision.blocking_reasons:
        lines.extend(["", "## Motivos de Bloqueio", ""])
        for reason in card.gate_decision.blocking_reasons:
            lines.append(f"- {reason}")
    return "\n".join(lines) + "\n"
