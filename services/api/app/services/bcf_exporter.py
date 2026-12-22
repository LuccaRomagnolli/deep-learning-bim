"""Exportador BCF 2.1 (.bcfzip) com priorização GUT / ABNT NBR 16747 e vínculo BIM/IFC."""

from __future__ import annotations

import io
import json
import xml.etree.ElementTree as ET
import zipfile
from datetime import UTC, datetime

from services.api.app.models.entities import Inspection


def _build_bcf_version_xml() -> bytes:
    root = ET.Element("Version", attrib={"VersionId": "2.1"})
    ET.SubElement(root, "DetailedVersion").text = "2.1"
    return ET.tostring(root, encoding="utf-8", xml_declaration=True)


def _build_markup_xml(
    topic_guid: str,
    title: str,
    description: str,
    priority: str,
    author: str,
    ifc_project_id: str | None,
    creation_date: str,
    status: str,
) -> bytes:
    root = ET.Element("Markup")
    header = ET.SubElement(root, "Header")
    file_el = ET.SubElement(
        header,
        "File",
        attrib={"IfcProject": ifc_project_id or "", "isExternal": "true"},
    )
    ET.SubElement(file_el, "Filename").text = "inspection_linked_model.ifc"

    topic = ET.SubElement(
        root,
        "Topic",
        attrib={"Guid": topic_guid, "TopicType": "Pathology", "TopicStatus": status},
    )
    ET.SubElement(topic, "Title").text = title
    ET.SubElement(topic, "Priority").text = priority
    ET.SubElement(topic, "CreationDate").text = creation_date
    ET.SubElement(topic, "CreationAuthor").text = author
    ET.SubElement(topic, "Description").text = description
    return ET.tostring(root, encoding="utf-8", xml_declaration=True)


def _build_viewpoint_xml(viewpoint_guid: str, ifc_element_guid: str | None) -> bytes:
    root = ET.Element("VisualizationInfo", attrib={"Guid": viewpoint_guid})
    components = ET.SubElement(root, "Components")
    if ifc_element_guid:
        selection = ET.SubElement(components, "Selection")
        ET.SubElement(selection, "Component", attrib={"IfcGuid": ifc_element_guid})
    return ET.tostring(root, encoding="utf-8", xml_declaration=True)


def build_bcfzip_bytes(inspection: Inspection) -> bytes:
    """Empacota achados da inspeção ordenados por GUT (ABNT NBR 16747) em pacote .bcfzip."""
    buf = io.BytesIO()
    now_iso = datetime.now(UTC).isoformat()
    summary_topics: list[dict] = []

    all_pairs = [
        (image, finding)
        for image in inspection.images
        for finding in image.findings
        if finding.review_status != "false_positive"
    ]
    # Priorização NBR 16747: maior GUT Score primeiro
    all_pairs.sort(key=lambda pair: pair[1].gut_score, reverse=True)

    with zipfile.ZipFile(buf, mode="w", compression=zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("bcf.version", _build_bcf_version_xml())

        for image, finding in all_pairs:
            topic_guid = finding.id
            class_final = finding.corrected_class_code or finding.class_code
            title = (
                f"[GUT {finding.gut_score} | {finding.criticality_nbr16747.upper()}] "
                f"{finding.label_pt} ({class_final})"
            )
            desc = (
                f"Obra/Site: {inspection.site_id} | Pavimento: {image.storey or 'N/A'} | "
                f"Ambiente: {image.space_name or 'N/A'} | Elemento IFC: {image.ifc_element_guid or 'N/A'}\n"
                f"ABNT NBR 16747 — Criticidade: {finding.criticality_nbr16747.upper()} | "
                f"Origem: {finding.pathology_origin} | "
                f"Matriz GUT: G={finding.gut_gravity} × U={finding.gut_urgency} × T={finding.gut_tendency} "
                f"= {finding.gut_score}\n"
                f"Confiança Calibrada: {finding.confidence_calibrated:.1%} | "
                f"Zona: {finding.decision_zone} | Revisão: {finding.review_status} | "
                f"Área Máscara: {finding.mask_area_ratio:.2%}\n"
                f"Ação Recomendada: {finding.recommended_action or 'Avaliação técnica complementar.'}\n"
                f"Notas do Engenheiro: {finding.reviewer_notes or 'Sem observações adicionais.'}"
            )
            status = "Closed" if finding.review_status == "approved" else "Open"
            priority = (
                "Critical"
                if finding.criticality_nbr16747 == "critico" or finding.gut_score >= 60
                else ("Normal" if finding.criticality_nbr16747 == "regular" else "Minor")
            )
            markup = _build_markup_xml(
                topic_guid=topic_guid,
                title=title,
                description=desc,
                priority=priority,
                author=finding.reviewer_name or inspection.inspector_name,
                ifc_project_id=inspection.ifc_project_id,
                creation_date=now_iso,
                status=status,
            )
            viewpoint = _build_viewpoint_xml(
                viewpoint_guid=f"{topic_guid}-vp",
                ifc_element_guid=image.ifc_element_guid,
            )
            zf.writestr(f"{topic_guid}/markup.bcf", markup)
            zf.writestr(f"{topic_guid}/viewpoint.bcfv", viewpoint)
            summary_topics.append(
                {
                    "topic_guid": topic_guid,
                    "class_code": class_final,
                    "severity": finding.severity,
                    "criticality_nbr16747": finding.criticality_nbr16747,
                    "pathology_origin": finding.pathology_origin,
                    "gut": {
                        "gravity": finding.gut_gravity,
                        "urgency": finding.gut_urgency,
                        "tendency": finding.gut_tendency,
                        "score": finding.gut_score,
                    },
                    "recommended_action": finding.recommended_action,
                    "ifc_element_guid": image.ifc_element_guid,
                    "storey": image.storey,
                    "space_name": image.space_name,
                    "confidence_calibrated": finding.confidence_calibrated,
                    "review_status": finding.review_status,
                }
            )

        zf.writestr(
            "inspection_summary.json",
            json.dumps(
                {
                    "standard": "ABNT NBR 16747",
                    "inspection_id": inspection.id,
                    "title": inspection.title,
                    "site_id": inspection.site_id,
                    "ifc_project_id": inspection.ifc_project_id,
                    "ifc_model_name": inspection.ifc_model_name,
                    "exported_at": now_iso,
                    "topics_count": len(summary_topics),
                    "topics": summary_topics,
                },
                indent=2,
                ensure_ascii=False,
            ),
        )

    return buf.getvalue()
