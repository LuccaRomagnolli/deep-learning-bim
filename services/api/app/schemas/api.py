"""Schemas Pydantic v2 da API REST v1 com suporte completo a ABNT NBR 16747 (Matriz GUT)."""

from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field

from ml.data_engine.image_qc import ImageQualityReport

CriticalityNBR16747 = Literal["critico", "regular", "minimo"]
PathologyOrigin = Literal["endogena", "exogena", "natural", "funcional"]


class InspectionCreate(BaseModel):
    title: str = Field(min_length=3, max_length=200)
    site_id: str = Field(min_length=2, max_length=120)
    ifc_project_id: str | None = None
    ifc_model_name: str | None = None
    inspector_name: str = "Eng. Inspetor"


class FindingRead(BaseModel):
    id: str
    image_id: str
    class_code: str
    label_pt: str
    group_name: str
    severity: str
    color_hex: str
    bbox_xyxy: list[float]
    polygon_norm: list[list[float]]
    mask_area_ratio: float
    confidence_raw: float
    confidence_calibrated: float
    decision_zone: Literal["confirmed", "needs_review", "rejected"]
    model_version: str
    # ABNT NBR 16747
    criticality_nbr16747: CriticalityNBR16747
    pathology_origin: PathologyOrigin
    gut_gravity: int = Field(ge=1, le=5)
    gut_urgency: int = Field(ge=1, le=5)
    gut_tendency: int = Field(ge=1, le=5)
    gut_score: int = Field(ge=1, le=125)
    recommended_action: str | None = None
    # HITL
    review_status: Literal["pending", "approved", "reclassified", "false_positive"]
    corrected_class_code: str | None = None
    reviewer_name: str | None = None
    reviewer_notes: str | None = None
    eligible_for_active_learning: bool
    reviewed_at: datetime | None = None


class InspectionImageRead(BaseModel):
    id: str
    inspection_id: str
    filename: str
    image_url: str
    sha256: str
    width: int
    height: int
    qc_status: Literal["pass", "warn", "fail"]
    qc_report: ImageQualityReport
    model_version: str
    model_mode: str
    ifc_element_guid: str | None = None
    storey: str | None = None
    space_name: str | None = None
    created_at: datetime
    findings: list[FindingRead] = Field(default_factory=list)


class InspectionRead(BaseModel):
    id: str
    title: str
    site_id: str
    ifc_project_id: str | None = None
    ifc_model_name: str | None = None
    inspector_name: str
    status: str
    created_at: datetime
    images: list[InspectionImageRead] = Field(default_factory=list)


class FindingReviewUpdate(BaseModel):
    review_status: Literal["approved", "reclassified", "false_positive"]
    corrected_class_code: str | None = None
    reviewer_name: str = Field(min_length=2, max_length=120)
    reviewer_notes: str | None = None
    eligible_for_active_learning: bool = True
    # Campos normativos ABNT NBR 16747 editáveis pelo engenheiro revisor
    criticality_nbr16747: CriticalityNBR16747 | None = None
    pathology_origin: PathologyOrigin | None = None
    gut_gravity: int | None = Field(default=None, ge=1, le=5)
    gut_urgency: int | None = Field(default=None, ge=1, le=5)
    gut_tendency: int | None = Field(default=None, ge=1, le=5)
    recommended_action: str | None = None


class ActiveModelInfo(BaseModel):
    model_version: str
    architecture: str
    license: str
    model_mode: str
    is_production_trained: bool
    taxonomy_version: str
    taxonomy_fingerprint: str
    calibration_temperature: float
    sahi_enabled_above_px: int
    notice: str
    quality_gate_targets: dict[str, float]
