"""Carregamento e validação da taxonomia oficial de patologias e registro de datasets."""

from __future__ import annotations

import hashlib
from pathlib import Path
from typing import Literal

import yaml
from pydantic import BaseModel, Field, field_validator

SeverityLevel = Literal["low", "medium", "high", "critical"]


class DecisionPolicy(BaseModel):
    downgrade_confirmed_on_qc_warn: bool = True
    block_inference_on_qc_fail: bool = False


class PathologyClass(BaseModel):
    id: int = Field(ge=0)
    code: str = Field(min_length=2)
    label_pt: str
    group: str
    default_severity: SeverityLevel
    critical_safety: bool = False
    confirm_threshold: float = Field(gt=0.0, le=1.0)
    review_threshold: float = Field(gt=0.0, le=1.0)
    color_hex: str = Field(pattern=r"^#[0-9A-Fa-f]{6}$")
    description: str

    @field_validator("review_threshold")
    @classmethod
    def review_below_confirm(cls, value: float, info) -> float:
        confirm = info.data.get("confirm_threshold")
        if confirm is not None and value >= confirm:
            raise ValueError("review_threshold deve ser estritamente menor que confirm_threshold")
        return value


class TaxonomyConfig(BaseModel):
    version: str
    standard_reference: str
    description: str
    decision_policy: DecisionPolicy = Field(default_factory=DecisionPolicy)
    classes: list[PathologyClass]

    @field_validator("classes")
    @classmethod
    def validate_unique_ids_and_codes(cls, classes: list[PathologyClass]) -> list[PathologyClass]:
        ids = [c.id for c in classes]
        codes = [c.code for c in classes]
        if len(set(ids)) != len(ids):
            raise ValueError("IDs de classes na taxonomia devem ser únicos.")
        if len(set(codes)) != len(codes):
            raise ValueError("Códigos de classes na taxonomia devem ser únicos.")
        return classes

    @property
    def by_id(self) -> dict[int, PathologyClass]:
        return {c.id: c for c in self.classes}

    @property
    def by_code(self) -> dict[str, PathologyClass]:
        return {c.code: c for c in self.classes}

    @property
    def critical_class_ids(self) -> set[int]:
        return {c.id for c in self.classes if c.critical_safety}

    def fingerprint(self) -> str:
        payload = self.model_dump_json()
        return hashlib.sha256(payload.encode("utf-8")).hexdigest()[:16]

    def decide_zone(
        self,
        class_code: str,
        calibrated_confidence: float,
        qc_status: Literal["pass", "warn", "fail"] = "pass",
    ) -> Literal["confirmed", "needs_review", "rejected"]:
        """Classifica a detecção em uma das 3 zonas de confiabilidade."""
        cls_cfg = self.by_code[class_code]
        if calibrated_confidence < cls_cfg.review_threshold:
            return "rejected"
        if calibrated_confidence >= cls_cfg.confirm_threshold:
            if qc_status != "pass" and self.decision_policy.downgrade_confirmed_on_qc_warn:
                return "needs_review"
            return "confirmed"
        return "needs_review"


class DatasetRegistryEntry(BaseModel):
    name: str
    role: str
    annotation_type: str
    license: str
    reference_url: str
    drive_subdir: str
    expected_images: int = Field(ge=0)
    trust_tier: str
    commercial_allowed: bool = True
    notes: str = ""
    class_mapping: dict[str, str | None] | Literal["*"]


class DatasetsRegistryConfig(BaseModel):
    version: str
    description: str
    datasets: list[DatasetRegistryEntry]


def default_repo_root() -> Path:
    return Path(__file__).resolve().parents[2]


def load_taxonomy(path: str | Path | None = None) -> TaxonomyConfig:
    target = Path(path) if path is not None else default_repo_root() / "configs" / "taxonomy.yaml"
    with target.open("r", encoding="utf-8") as fh:
        raw = yaml.safe_load(fh)
    return TaxonomyConfig.model_validate(raw)


def load_datasets_registry(path: str | Path | None = None) -> DatasetsRegistryConfig:
    target = (
        Path(path)
        if path is not None
        else default_repo_root() / "configs" / "datasets_registry.yaml"
    )
    with target.open("r", encoding="utf-8") as fh:
        raw = yaml.safe_load(fh)
    return DatasetsRegistryConfig.model_validate(raw)
