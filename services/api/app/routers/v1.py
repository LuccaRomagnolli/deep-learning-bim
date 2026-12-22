"""Routers FastAPI v1: health, taxonomia, modelo ativo, inspeções, achados NBR 16747 e BCF."""

from __future__ import annotations

import hashlib
import json
import uuid
from datetime import UTC, datetime
from pathlib import Path

from fastapi import APIRouter, Depends, File, Form, HTTPException, Response, UploadFile
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from ml.data_engine.image_qc import ImageQualityReport
from ml.data_engine.taxonomy import TaxonomyConfig, load_taxonomy
from ml.evaluation.quality_gate import load_quality_gates
from services.api.app.core.config import settings
from services.api.app.core.db import get_db_session
from services.api.app.models.entities import Inspection, InspectionImage, PathologyFinding
from services.api.app.schemas.api import (
    ActiveModelInfo,
    FindingRead,
    FindingReviewUpdate,
    InspectionCreate,
    InspectionImageRead,
    InspectionRead,
)
from services.api.app.services.bcf_exporter import build_bcfzip_bytes
from services.api.app.services.inference import get_inference_engine

router = APIRouter(prefix="/api/v1")


def _nbr16747_defaults_for_severity(
    severity: str,
    group_name: str,
) -> tuple[str, str, int, int, int, str]:
    """Deriva defaults técnicos ABNT NBR 16747 (Criticidade, Origem, G, U, T, Ação Recomendada)."""
    origin = "endogena" if group_name in {"structural_concrete", "constructive_defect", "finishing"} else "exogena"
    if severity == "critical":
        return (
            "critico",
            origin,
            5,
            5,
            4,
            (
                "Intervenção imediata: avaliar segurança estrutural, escoramento se "
                "necessário e recuperação especializada."
            ),
        )
    if severity == "high":
        return (
            "critico",
            origin,
            4,
            4,
            3,
            "Intervenção prioritária (curto prazo): diagnosticar causa raiz e executar reparo técnico.",
        )
    if severity == "medium":
        return (
            "regular",
            origin,
            3,
            3,
            2,
            "Manutenção corretiva programada (médio prazo) para evitar perda progressiva de desempenho.",
        )
    return (
        "minimo",
        "natural",
        2,
        2,
        1,
        "Manutenção preventiva/estética no próximo ciclo de conservação predial.",
    )


def _serialize_finding(f: PathologyFinding, tax: TaxonomyConfig) -> FindingRead:
    cls_cfg = tax.by_code.get(f.corrected_class_code or f.class_code) or tax.by_code.get(f.class_code)
    return FindingRead(
        id=f.id,
        image_id=f.image_id,
        class_code=f.class_code,
        label_pt=f.label_pt,
        group_name=f.group_name,
        severity=f.severity,
        color_hex=cls_cfg.color_hex if cls_cfg else "#64748B",
        bbox_xyxy=json.loads(f.bbox_xyxy_json),
        polygon_norm=json.loads(f.polygon_norm_json),
        mask_area_ratio=f.mask_area_ratio,
        confidence_raw=f.confidence_raw,
        confidence_calibrated=f.confidence_calibrated,
        decision_zone=f.decision_zone,  # type: ignore[arg-type]
        model_version=f.model_version,
        criticality_nbr16747=f.criticality_nbr16747,  # type: ignore[arg-type]
        pathology_origin=f.pathology_origin,  # type: ignore[arg-type]
        gut_gravity=f.gut_gravity,
        gut_urgency=f.gut_urgency,
        gut_tendency=f.gut_tendency,
        gut_score=f.gut_score,
        recommended_action=f.recommended_action,
        review_status=f.review_status,  # type: ignore[arg-type]
        corrected_class_code=f.corrected_class_code,
        reviewer_name=f.reviewer_name,
        reviewer_notes=f.reviewer_notes,
        eligible_for_active_learning=f.eligible_for_active_learning,
        reviewed_at=f.reviewed_at,
    )


def _serialize_image(img: InspectionImage, tax: TaxonomyConfig) -> InspectionImageRead:
    return InspectionImageRead(
        id=img.id,
        inspection_id=img.inspection_id,
        filename=img.filename,
        image_url=f"/uploads/{img.storage_relpath}",
        sha256=img.sha256,
        width=img.width,
        height=img.height,
        qc_status=img.qc_status,  # type: ignore[arg-type]
        qc_report=ImageQualityReport.model_validate_json(img.qc_report_json),
        model_version=img.model_version,
        model_mode=img.model_mode,
        ifc_element_guid=img.ifc_element_guid,
        storey=img.storey,
        space_name=img.space_name,
        created_at=img.created_at,
        findings=[_serialize_finding(f, tax) for f in img.findings],
    )


def _serialize_inspection(insp: Inspection, tax: TaxonomyConfig) -> InspectionRead:
    return InspectionRead(
        id=insp.id,
        title=insp.title,
        site_id=insp.site_id,
        ifc_project_id=insp.ifc_project_id,
        ifc_model_name=insp.ifc_model_name,
        inspector_name=insp.inspector_name,
        status=insp.status,
        created_at=insp.created_at,
        images=[_serialize_image(im, tax) for im in insp.images],
    )


@router.get("/health", tags=["system"])
async def health_check() -> dict:
    engine = get_inference_engine()
    return {
        "status": "ok",
        "version": settings.app_version,
        "model_version": engine.model_version,
        "model_mode": engine.model_mode,
    }


@router.get("/taxonomy", tags=["taxonomy"])
async def get_taxonomy() -> dict:
    tax = load_taxonomy(settings.taxonomy_path)
    return {
        **tax.model_dump(),
        "fingerprint": tax.fingerprint(),
    }


@router.get("/models/active", response_model=ActiveModelInfo, tags=["models"])
async def get_active_model() -> ActiveModelInfo:
    engine = get_inference_engine()
    gates = load_quality_gates().promotion_criteria
    notice = (
        "Modelo ONNX validado em produção carregado."
        if engine.is_production_trained
        else (
            "Modo Diagnóstico Preview ativo (sem pesos ONNX treinados configurados). "
            "Todos os achados saem como 'Revisão Obrigatória' até o treino GPU na Fase 2."
        )
    )
    return ActiveModelInfo(
        model_version=engine.model_version,
        architecture=engine.architecture,
        license=engine.license_name,
        model_mode=engine.model_mode,
        is_production_trained=engine.is_production_trained,
        taxonomy_version=engine.taxonomy.version,
        taxonomy_fingerprint=engine.taxonomy.fingerprint(),
        calibration_temperature=engine.scaler.temperature,
        sahi_enabled_above_px=settings.sahi_enabled_above_px,
        notice=notice,
        quality_gate_targets={
            "min_map50_mask": gates.min_map50_mask,
            "min_critical_recall": gates.min_critical_recall,
            "min_critical_f2": gates.min_critical_f2,
            "max_healthy_fpr": gates.max_healthy_fpr,
            "max_ece": gates.max_ece,
        },
    )


@router.post("/inspections", response_model=InspectionRead, status_code=201, tags=["inspections"])
async def create_inspection(
    payload: InspectionCreate,
    db: AsyncSession = Depends(get_db_session),
) -> InspectionRead:
    tax = load_taxonomy(settings.taxonomy_path)
    insp = Inspection(
        title=payload.title,
        site_id=payload.site_id,
        ifc_project_id=payload.ifc_project_id,
        ifc_model_name=payload.ifc_model_name,
        inspector_name=payload.inspector_name,
    )
    db.add(insp)
    await db.commit()
    await db.refresh(insp)
    return _serialize_inspection(insp, tax)


@router.get("/inspections", response_model=list[InspectionRead], tags=["inspections"])
async def list_inspections(
    db: AsyncSession = Depends(get_db_session),
) -> list[InspectionRead]:
    tax = load_taxonomy(settings.taxonomy_path)
    result = await db.execute(select(Inspection).order_by(Inspection.created_at.desc()))
    inspections = list(result.scalars().all())
    return [_serialize_inspection(i, tax) for i in inspections]


@router.get("/inspections/{inspection_id}", response_model=InspectionRead, tags=["inspections"])
async def get_inspection(
    inspection_id: str,
    db: AsyncSession = Depends(get_db_session),
) -> InspectionRead:
    tax = load_taxonomy(settings.taxonomy_path)
    insp = await db.get(Inspection, inspection_id)
    if insp is None:
        raise HTTPException(status_code=404, detail="Inspeção não encontrada.")
    return _serialize_inspection(insp, tax)


@router.post(
    "/inspections/{inspection_id}/analyze",
    response_model=InspectionImageRead,
    status_code=201,
    tags=["inspections"],
)
async def analyze_inspection_image(
    inspection_id: str,
    file: UploadFile = File(...),
    ifc_element_guid: str | None = Form(default=None),
    storey: str | None = Form(default=None),
    space_name: str | None = Form(default=None),
    db: AsyncSession = Depends(get_db_session),
) -> InspectionImageRead:
    insp = await db.get(Inspection, inspection_id)
    if insp is None:
        raise HTTPException(status_code=404, detail="Inspeção não encontrada.")

    content = await file.read()
    if not content:
        raise HTTPException(status_code=400, detail="Arquivo de imagem vazio.")

    engine = get_inference_engine()
    try:
        output = engine.analyze_image_bytes(content)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Falha ao processar imagem: {exc}") from exc

    sha = hashlib.sha256(content).hexdigest()
    ext = Path(file.filename or "photo.jpg").suffix.lower() or ".jpg"
    relpath = f"{inspection_id}/{uuid.uuid4().hex}{ext}"
    abs_path = settings.upload_dir / relpath
    abs_path.parent.mkdir(parents=True, exist_ok=True)
    abs_path.write_bytes(content)

    img_entity = InspectionImage(
        inspection_id=inspection_id,
        filename=file.filename or f"capture{ext}",
        storage_relpath=relpath,
        sha256=sha,
        width=output.width,
        height=output.height,
        qc_status=output.qc_report.status,
        qc_report_json=output.qc_report.model_dump_json(),
        model_version=output.model_version,
        model_mode=output.model_mode,
        ifc_element_guid=ifc_element_guid or None,
        storey=storey or None,
        space_name=space_name or None,
    )
    for f in output.findings:
        crit, origin, g, u, t, action = _nbr16747_defaults_for_severity(
            f["severity"], f["group_name"]
        )
        img_entity.findings.append(
            PathologyFinding(
                class_code=f["class_code"],
                label_pt=f["label_pt"],
                group_name=f["group_name"],
                severity=f["severity"],
                bbox_xyxy_json=json.dumps(f["bbox_xyxy"]),
                polygon_norm_json=json.dumps(f["polygon_norm"]),
                mask_area_ratio=f["mask_area_ratio"],
                confidence_raw=f["confidence_raw"],
                confidence_calibrated=f["confidence_calibrated"],
                decision_zone=f["decision_zone"],
                model_version=f["model_version"],
                criticality_nbr16747=crit,
                pathology_origin=origin,
                gut_gravity=g,
                gut_urgency=u,
                gut_tendency=t,
                gut_score=g * u * t,
                recommended_action=action,
            )
        )

    db.add(img_entity)
    await db.commit()
    await db.refresh(img_entity)
    return _serialize_image(img_entity, engine.taxonomy)


@router.patch("/findings/{finding_id}/review", response_model=FindingRead, tags=["findings"])
async def review_finding(
    finding_id: str,
    payload: FindingReviewUpdate,
    db: AsyncSession = Depends(get_db_session),
) -> FindingRead:
    tax = load_taxonomy(settings.taxonomy_path)
    finding = await db.get(PathologyFinding, finding_id)
    if finding is None:
        raise HTTPException(status_code=404, detail="Achado não encontrado.")

    if payload.review_status == "reclassified":
        if not payload.corrected_class_code or payload.corrected_class_code not in tax.by_code:
            raise HTTPException(
                status_code=400,
                detail="Para reclassificar, informe um 'corrected_class_code' válido da taxonomia.",
            )
        finding.corrected_class_code = payload.corrected_class_code
        new_cls = tax.by_code[payload.corrected_class_code]
        finding.label_pt = new_cls.label_pt
        finding.group_name = new_cls.group
        finding.severity = new_cls.default_severity
    else:
        finding.corrected_class_code = None

    # Atualiza campos ABNT NBR 16747 (Matriz GUT, Criticidade, Origem, Ação Recomendada)
    if payload.criticality_nbr16747 is not None:
        finding.criticality_nbr16747 = payload.criticality_nbr16747
    if payload.pathology_origin is not None:
        finding.pathology_origin = payload.pathology_origin
    if payload.gut_gravity is not None:
        finding.gut_gravity = payload.gut_gravity
    if payload.gut_urgency is not None:
        finding.gut_urgency = payload.gut_urgency
    if payload.gut_tendency is not None:
        finding.gut_tendency = payload.gut_tendency
    finding.gut_score = finding.gut_gravity * finding.gut_urgency * finding.gut_tendency
    if payload.recommended_action is not None:
        finding.recommended_action = payload.recommended_action

    finding.review_status = payload.review_status
    finding.reviewer_name = payload.reviewer_name
    finding.reviewer_notes = payload.reviewer_notes
    finding.eligible_for_active_learning = payload.eligible_for_active_learning
    finding.reviewed_at = datetime.now(UTC)

    await db.commit()
    await db.refresh(finding)
    return _serialize_finding(finding, tax)


@router.get("/inspections/{inspection_id}/export/bcf", tags=["bim"])
async def export_inspection_bcf(
    inspection_id: str,
    db: AsyncSession = Depends(get_db_session),
) -> Response:
    insp = await db.get(Inspection, inspection_id)
    if insp is None:
        raise HTTPException(status_code=404, detail="Inspeção não encontrada.")

    bcf_bytes = build_bcfzip_bytes(insp)
    filename = f"inspection_{insp.site_id}_{insp.id[:8]}.bcfzip"
    return Response(
        content=bcf_bytes,
        media_type="application/zip",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )
