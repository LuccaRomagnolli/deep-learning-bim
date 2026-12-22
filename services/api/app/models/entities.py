"""Entidades relacionais: Inspeções, Imagens com vínculo BIM/IFC, Achados NBR 16747 e Revisões HITL."""

from __future__ import annotations

import uuid
from datetime import UTC, datetime

from sqlalchemy import Boolean, DateTime, Float, ForeignKey, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from services.api.app.core.db import Base


def _uuid() -> str:
    return str(uuid.uuid4())


def _utcnow() -> datetime:
    return datetime.now(UTC)


class Inspection(Base):
    __tablename__ = "inspections"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    site_id: Mapped[str] = mapped_column(String(120), nullable=False, index=True)
    ifc_project_id: Mapped[str | None] = mapped_column(String(120), nullable=True)
    ifc_model_name: Mapped[str | None] = mapped_column(String(200), nullable=True)
    inspector_name: Mapped[str] = mapped_column(String(120), nullable=False, default="Eng. Inspetor")
    status: Mapped[str] = mapped_column(String(32), nullable=False, default="open")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)

    images: Mapped[list[InspectionImage]] = relationship(
        back_populates="inspection",
        cascade="all, delete-orphan",
        lazy="selectin",
    )


class InspectionImage(Base):
    __tablename__ = "inspection_images"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    inspection_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("inspections.id", ondelete="CASCADE"), nullable=False, index=True
    )
    filename: Mapped[str] = mapped_column(String(255), nullable=False)
    storage_relpath: Mapped[str] = mapped_column(String(500), nullable=False)
    sha256: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    width: Mapped[int] = mapped_column(Integer, nullable=False)
    height: Mapped[int] = mapped_column(Integer, nullable=False)
    qc_status: Mapped[str] = mapped_column(String(16), nullable=False)
    qc_report_json: Mapped[str] = mapped_column(Text, nullable=False)
    model_version: Mapped[str] = mapped_column(String(120), nullable=False)
    model_mode: Mapped[str] = mapped_column(String(64), nullable=False)
    # Vínculo BIM/IFC opcional
    ifc_element_guid: Mapped[str | None] = mapped_column(String(64), nullable=True, index=True)
    storey: Mapped[str | None] = mapped_column(String(120), nullable=True)
    space_name: Mapped[str | None] = mapped_column(String(120), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)

    inspection: Mapped[Inspection] = relationship(back_populates="images")
    findings: Mapped[list[PathologyFinding]] = relationship(
        back_populates="image",
        cascade="all, delete-orphan",
        lazy="selectin",
    )


class PathologyFinding(Base):
    __tablename__ = "pathology_findings"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    image_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("inspection_images.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    class_code: Mapped[str] = mapped_column(String(80), nullable=False, index=True)
    label_pt: Mapped[str] = mapped_column(String(160), nullable=False)
    group_name: Mapped[str] = mapped_column(String(80), nullable=False)
    severity: Mapped[str] = mapped_column(String(24), nullable=False)
    bbox_xyxy_json: Mapped[str] = mapped_column(Text, nullable=False)
    polygon_norm_json: Mapped[str] = mapped_column(Text, nullable=False)
    mask_area_ratio: Mapped[float] = mapped_column(Float, nullable=False)
    confidence_raw: Mapped[float] = mapped_column(Float, nullable=False)
    confidence_calibrated: Mapped[float] = mapped_column(Float, nullable=False)
    decision_zone: Mapped[str] = mapped_column(String(24), nullable=False, index=True)
    model_version: Mapped[str] = mapped_column(String(120), nullable=False)
    # Campos Técnicos ABNT NBR 16747 (Inspeção Predial & Matriz GUT)
    criticality_nbr16747: Mapped[str] = mapped_column(String(24), nullable=False, default="regular")
    pathology_origin: Mapped[str] = mapped_column(String(24), nullable=False, default="endogena")
    gut_gravity: Mapped[int] = mapped_column(Integer, nullable=False, default=3)
    gut_urgency: Mapped[int] = mapped_column(Integer, nullable=False, default=3)
    gut_tendency: Mapped[int] = mapped_column(Integer, nullable=False, default=2)
    gut_score: Mapped[int] = mapped_column(Integer, nullable=False, default=18)
    recommended_action: Mapped[str | None] = mapped_column(Text, nullable=True)
    # Human-in-the-Loop (HITL)
    review_status: Mapped[str] = mapped_column(String(32), nullable=False, default="pending")
    corrected_class_code: Mapped[str | None] = mapped_column(String(80), nullable=True)
    reviewer_name: Mapped[str | None] = mapped_column(String(120), nullable=True)
    reviewer_notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    eligible_for_active_learning: Mapped[bool] = mapped_column(Boolean, default=False)
    reviewed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    image: Mapped[InspectionImage] = relationship(back_populates="findings")
