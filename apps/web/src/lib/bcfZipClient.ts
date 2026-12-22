"use client";

import JSZip from "jszip";
import type { InspectionRead } from "./types";

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/**
 * Gera pacote BCF 2.1 (.bcfzip) válido no navegador, ordenado pelo maior GUT (ABNT NBR 16747),
 * compatível com Revit, Navisworks, Solibri e BIMcollab.
 */
export async function downloadInspectionBcfZip(inspection: InspectionRead): Promise<void> {
  const zip = new JSZip();
  const nowIso = new Date().toISOString();

  zip.file(
    "bcf.version",
    `<?xml version="1.0" encoding="utf-8"?>\n<Version VersionId="2.1"><DetailedVersion>2.1</DetailedVersion></Version>`
  );

  const pairs = inspection.images
    .flatMap((image) =>
      image.findings
        .filter((f) => f.review_status !== "false_positive")
        .map((finding) => ({ image, finding }))
    )
    .sort((a, b) => b.finding.gut_score - a.finding.gut_score);

  const topics: Array<Record<string, unknown>> = [];

  for (const { image, finding } of pairs) {
    const classFinal = finding.corrected_class_code || finding.class_code;
    const title = `[GUT ${finding.gut_score} | ${finding.criticality_nbr16747.toUpperCase()}] ${finding.label_pt} (${classFinal})`;
    const description = [
      `Obra/Site: ${inspection.site_id} | Pavimento: ${image.storey || "N/A"} | Ambiente: ${image.space_name || "N/A"} | Elemento IFC: ${image.ifc_element_guid || "N/A"}`,
      `ABNT NBR 16747 — Criticidade: ${finding.criticality_nbr16747.toUpperCase()} | Origem: ${finding.pathology_origin} | Matriz GUT: G=${finding.gut_gravity} x U=${finding.gut_urgency} x T=${finding.gut_tendency} = ${finding.gut_score}`,
      `Confiança Calibrada: ${(finding.confidence_calibrated * 100).toFixed(1)}% | Zona: ${finding.decision_zone} | Revisão: ${finding.review_status}`,
      `Ação Recomendada: ${finding.recommended_action || "Avaliação técnica complementar."}`,
      `Notas do Engenheiro: ${finding.reviewer_notes || "Sem observações adicionais."}`,
    ].join("\n");

    const status = finding.review_status === "approved" ? "Closed" : "Open";
    const priority =
      finding.criticality_nbr16747 === "critico" || finding.gut_score >= 60
        ? "Critical"
        : finding.criticality_nbr16747 === "regular"
          ? "Normal"
          : "Minor";

    const markup = `<?xml version="1.0" encoding="utf-8"?>
<Markup>
  <Header>
    <File IfcProject="${escapeXml(inspection.ifc_project_id || "")}" isExternal="true">
      <Filename>${escapeXml(inspection.ifc_model_name || "inspection_linked_model.ifc")}</Filename>
    </File>
  </Header>
  <Topic Guid="${escapeXml(finding.id)}" TopicType="Pathology" TopicStatus="${status}">
    <Title>${escapeXml(title)}</Title>
    <Priority>${priority}</Priority>
    <CreationDate>${nowIso}</CreationDate>
    <CreationAuthor>${escapeXml(finding.reviewer_name || inspection.inspector_name)}</CreationAuthor>
    <Description>${escapeXml(description)}</Description>
  </Topic>
</Markup>`;

    const selectionXml = image.ifc_element_guid
      ? `<Selection><Component IfcGuid="${escapeXml(image.ifc_element_guid)}" /></Selection>`
      : "";
    const viewpoint = `<?xml version="1.0" encoding="utf-8"?>
<VisualizationInfo Guid="${escapeXml(finding.id)}-vp">
  <Components>${selectionXml}</Components>
</VisualizationInfo>`;

    zip.file(`${finding.id}/markup.bcf`, markup);
    zip.file(`${finding.id}/viewpoint.bcfv`, viewpoint);
    topics.push({
      topic_guid: finding.id,
      class_code: classFinal,
      criticality_nbr16747: finding.criticality_nbr16747,
      pathology_origin: finding.pathology_origin,
      gut: {
        gravity: finding.gut_gravity,
        urgency: finding.gut_urgency,
        tendency: finding.gut_tendency,
        score: finding.gut_score,
      },
      recommended_action: finding.recommended_action,
      ifc_element_guid: image.ifc_element_guid,
      storey: image.storey,
      space_name: image.space_name,
      confidence_calibrated: finding.confidence_calibrated,
      review_status: finding.review_status,
    });
  }

  zip.file(
    "inspection_summary.json",
    JSON.stringify(
      {
        standard: "ABNT NBR 16747",
        inspection_id: inspection.id,
        title: inspection.title,
        site_id: inspection.site_id,
        ifc_project_id: inspection.ifc_project_id,
        ifc_model_name: inspection.ifc_model_name,
        exported_at: nowIso,
        topics_count: topics.length,
        topics,
      },
      null,
      2
    )
  );

  const blob = await zip.generateAsync({ type: "blob" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `inspection_${inspection.site_id}_${inspection.id.slice(0, 8)}.bcfzip`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
