"use client";

import type { FindingRead, InspectionImageRead, InspectionRead } from "./types";

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Gera um Laudo Técnico de Inspeção Predial compatível com ABNT NBR 16747 (Matriz GUT + BIM/IFC)
 * pronto para impressão direta em PDF pelo navegador ou download em HTML autocontido.
 */
export function openNbr16747PrintableReport(inspection: InspectionRead): void {
  const ranked: Array<{ image: InspectionImageRead; finding: FindingRead }> = [];
  for (const img of inspection.images) {
    for (const f of img.findings) {
      if (f.review_status === "false_positive") continue;
      ranked.push({ image: img, finding: f });
    }
  }
  ranked.sort((a, b) => b.finding.gut_score - a.finding.gut_score);

  const criticalCount = ranked.filter((r) => r.finding.criticality_nbr16747 === "critico").length;
  const regularCount = ranked.filter((r) => r.finding.criticality_nbr16747 === "regular").length;
  const minCount = ranked.filter((r) => r.finding.criticality_nbr16747 === "minimo").length;
  const nowStr = new Date().toLocaleString("pt-BR");

  const rowsHtml = ranked
    .map(({ image, finding }, idx) => {
      const badgeColor =
        finding.gut_score >= 60 ? "#dc2626" : finding.gut_score >= 20 ? "#d97706" : "#059669";
      return `
        <tr>
          <td>#${idx + 1}</td>
          <td><span class="gut" style="background:${badgeColor}">${finding.gut_score}</span> <small>(${finding.gut_gravity}×${finding.gut_urgency}×${finding.gut_tendency})</small></td>
          <td><strong>${escapeHtml(finding.criticality_nbr16747.toUpperCase())}</strong></td>
          <td><strong>${escapeHtml(finding.label_pt)}</strong><br/><small>${escapeHtml(finding.class_code)}</small></td>
          <td>${escapeHtml(finding.pathology_origin)}</td>
          <td>${escapeHtml(image.space_name || image.filename)}<br/><small style="font-family:monospace">${escapeHtml(image.ifc_element_guid || "Sem GUID IFC")}</small></td>
          <td>${escapeHtml(finding.recommended_action || "—")}</td>
        </tr>`;
    })
    .join("");

  const html = `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <title>Laudo NBR 16747 — ${escapeHtml(inspection.title)}</title>
  <style>
    body { font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif; color: #0f172a; margin: 28px; line-height: 1.45; }
    header { border-bottom: 2px solid #0f172a; padding-bottom: 12px; margin-bottom: 18px; display: flex; justify-content: space-between; align-items: flex-end; }
    h1 { margin: 0; font-size: 20px; }
    .meta { font-size: 12px; color: #475569; margin-top: 4px; }
    .kpis { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; margin-bottom: 18px; }
    .kpi { border: 1px solid #cbd5e1; border-radius: 8px; padding: 10px; background: #f8fafc; }
    .kpi label { font-size: 10px; text-transform: uppercase; color: #64748b; font-weight: 700; display: block; }
    .kpi strong { font-size: 20px; }
    table { width: 100%; border-collapse: collapse; font-size: 12px; margin-top: 10px; }
    th, td { border: 1px solid #cbd5e1; padding: 7px 8px; text-align: left; vertical-align: top; }
    th { background: #f1f5f9; font-size: 11px; text-transform: uppercase; }
    .gut { color: #fff; font-weight: 700; padding: 2px 7px; border-radius: 4px; font-family: monospace; }
    .actions { margin-bottom: 14px; }
    .btn { background: #0f172a; color: #fff; border: 0; padding: 8px 14px; border-radius: 6px; font-size: 12px; font-weight: 600; cursor: pointer; }
    @media print { .actions { display: none; } body { margin: 12px; } }
  </style>
</head>
<body>
  <div class="actions">
    <button class="btn" onclick="window.print()">Imprimir / Salvar em PDF</button>
  </div>
  <header>
    <div>
      <h1>Laudo Técnico de Inspeção Predial — ABNT NBR 16747</h1>
      <div class="meta">
        <strong>Obra:</strong> ${escapeHtml(inspection.title)} · <strong>site_id:</strong> ${escapeHtml(inspection.site_id)} ·
        <strong>Inspetor:</strong> ${escapeHtml(inspection.inspector_name)}
        ${inspection.ifc_model_name ? `· <strong>Modelo BIM/IFC:</strong> ${escapeHtml(inspection.ifc_model_name)}` : ""}
      </div>
    </div>
    <div class="meta">Gerado em ${escapeHtml(nowStr)}</div>
  </header>

  <section class="kpis">
    <div class="kpi"><label>Achados Priorizados</label><strong>${ranked.length}</strong></div>
    <div class="kpi"><label>Criticidade Crítica</label><strong style="color:#dc2626">${criticalCount}</strong></div>
    <div class="kpi"><label>Criticidade Regular</label><strong style="color:#d97706">${regularCount}</strong></div>
    <div class="kpi"><label>Criticidade Mínima</label><strong style="color:#059669">${minCount}</strong></div>
  </section>

  <h2 style="font-size:15px;margin:0 0 6px;">Tabela Priorizada de Anomalias (Matriz GUT = G × U × T)</h2>
  <table>
    <thead>
      <tr>
        <th>#</th>
        <th>GUT</th>
        <th>Criticidade</th>
        <th>Patologia</th>
        <th>Origem</th>
        <th>Local / GUID IFC</th>
        <th>Ação Recomendada</th>
      </tr>
    </thead>
    <tbody>
      ${rowsHtml || '<tr><td colspan="7" style="text-align:center;color:#64748b">Nenhum achado ativo registrado.</td></tr>'}
    </tbody>
  </table>
</body>
</html>`;

  const blob = new Blob([html], { type: "text/html;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const popup = window.open(url, "_blank", "noopener,noreferrer");
  if (!popup) {
    const a = document.createElement("a");
    a.href = url;
    a.download = `laudo_nbr16747_${inspection.site_id.replace(/[^a-zA-Z0-9_-]/g, "_")}.html`;
    document.body.appendChild(a);
    a.click();
    a.remove();
  }
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
