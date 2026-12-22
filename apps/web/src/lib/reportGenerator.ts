"use client";

import type { FindingRead, InspectionImageRead, InspectionRead } from "./types";

export interface ReportSignOffMeta {
  creaCau?: string;
  artRrt?: string;
  clientName?: string;
  technicalSummary?: string;
}

export interface IfcElementTimelineEntry {
  ifcGuid: string;
  spaceLabel: string;
  records: Array<{
    dateIso: string;
    inspectionTitle: string;
    filename: string;
    maxGut: number;
    totalAreaPct: number;
    findingsCount: number;
  }>;
  trend: "worsening" | "stable" | "improving" | "single";
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Agrupa o histórico cronológico por `ifc_element_guid` em todas as vistorias
 * para rastrear evolução de fissuras, umidade e degradação ao longo do tempo.
 */
export function buildIfcTemporalEvolution(
  inspections: InspectionRead[]
): IfcElementTimelineEntry[] {
  const byGuid = new Map<
    string,
    {
      spaceLabel: string;
      records: IfcElementTimelineEntry["records"];
    }
  >();

  for (const insp of inspections) {
    for (const img of insp.images) {
      const guid = (img.ifc_element_guid || "").trim();
      if (!guid) continue;
      const activeFindings = img.findings.filter((f) => f.review_status !== "false_positive");
      const maxGut = activeFindings.reduce((m, f) => Math.max(m, f.gut_score), 0);
      const totalAreaPct = Number(
        (activeFindings.reduce((s, f) => s + f.mask_area_ratio, 0) * 100).toFixed(2)
      );

      const entry = byGuid.get(guid) ?? {
        spaceLabel: img.space_name || img.storey || guid,
        records: [],
      };
      entry.records.push({
        dateIso: img.created_at || insp.created_at,
        inspectionTitle: insp.title,
        filename: img.filename,
        maxGut,
        totalAreaPct,
        findingsCount: activeFindings.length,
      });
      byGuid.set(guid, entry);
    }
  }

  const out: IfcElementTimelineEntry[] = [];
  for (const [ifcGuid, val] of byGuid.entries()) {
    val.records.sort((a, b) => a.dateIso.localeCompare(b.dateIso));
    let trend: IfcElementTimelineEntry["trend"] = "single";
    if (val.records.length >= 2) {
      const first = val.records[0];
      const last = val.records[val.records.length - 1];
      if (last.maxGut > first.maxGut || last.totalAreaPct > first.totalAreaPct * 1.15) {
        trend = "worsening";
      } else if (last.maxGut < first.maxGut || last.totalAreaPct < first.totalAreaPct * 0.85) {
        trend = "improving";
      } else {
        trend = "stable";
      }
    }
    out.push({
      ifcGuid,
      spaceLabel: val.spaceLabel,
      records: val.records,
      trend,
    });
  }

  return out.sort((a, b) => b.records.length - a.records.length);
}

function renderAnnotatedPhotoSvg(img: InspectionImageRead): string {
  const active = img.findings.filter((f) => f.review_status !== "false_positive");
  const polys = active
    .map((f) => {
      const pts = f.polygon_norm
        .map(([nx, ny]) => `${(nx * 1000).toFixed(1)},${(ny * 1000).toFixed(1)}`)
        .join(" ");
      const [fx, fy] = f.polygon_norm[0] ?? [0.04, 0.06];
      const lx = Math.min(700, fx * 1000);
      const ly = Math.max(8, fy * 1000 - 28);
      return `
        <polygon points="${pts}" fill="${escapeHtml(f.color_hex)}" fill-opacity="0.34" stroke="${escapeHtml(f.color_hex)}" stroke-width="3.5" />
        <rect x="${lx}" y="${ly}" width="290" height="24" rx="4" fill="${escapeHtml(f.color_hex)}" fill-opacity="0.92" />
        <text x="${lx + 8}" y="${ly + 16}" fill="#ffffff" font-size="13" font-weight="700" font-family="sans-serif">
          ${escapeHtml(f.label_pt.slice(0, 22))} · GUT ${f.gut_score}
        </text>`;
    })
    .join("");

  const imgSrc = img.image_url.startsWith("data:") || img.image_url.startsWith("http")
    ? img.image_url
    : "";

  return `
    <div class="photo-card">
      <div class="photo-meta">
        <strong>${escapeHtml(img.filename)}</strong>
        <span>${escapeHtml(img.space_name || "Sem ambiente")} ${img.storey ? `· ${escapeHtml(img.storey)}` : ""}</span>
        <span class="mono">${escapeHtml(img.ifc_element_guid || "Sem GUID IFC")}</span>
        <span>QC: ${escapeHtml(img.qc_status.toUpperCase())} (${(img.qc_report.quality_score * 100).toFixed(0)}%) · ${escapeHtml(img.model_version)}</span>
      </div>
      <div class="photo-stage">
        ${imgSrc ? `<img src="${imgSrc}" alt="${escapeHtml(img.filename)}" />` : ""}
        <svg viewBox="0 0 1000 1000" preserveAspectRatio="none">${polys}</svg>
      </div>
      <div class="photo-findings">
        ${
          active.length === 0
            ? "<em>Nenhum achado patológico ativo nesta foto.</em>"
            : active
                .map(
                  (f) =>
                    `<div class="finding-line">
                      <span class="dot" style="background:${escapeHtml(f.color_hex)}"></span>
                      <strong>${escapeHtml(f.label_pt)}</strong>
                      (GUT ${f.gut_score} · ${escapeHtml(f.criticality_nbr16747.toUpperCase())} · Conf. ${(f.confidence_calibrated * 100).toFixed(0)}%)
                      ${f.recommended_action ? ` — ${escapeHtml(f.recommended_action)}` : ""}
                    </div>`
                )
                .join("")
        }
      </div>
    </div>`;
}

/**
 * Gera um Laudo Técnico Completo de Inspeção Predial ABNT NBR 16747:
 * - Cabeçalho técnico com CREA/CAU, ART/RRT e Contratante
 * - Tabela Matriz GUT priorizada + GUID BIM/IFC
 * - Registro Fotográfico Completo com Máscaras SVG sobrepostas
 * - Histórico de Evolução Temporal por Elemento IFC
 */
export function openNbr16747PrintableReport(
  inspection: InspectionRead,
  allInspections: InspectionRead[] = [inspection],
  signOff?: ReportSignOffMeta
): void {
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

  const timeline = buildIfcTemporalEvolution(allInspections);
  const trendLabel = {
    worsening: "Agravamento ↑",
    stable: "Estável →",
    improving: "Melhoria ↓",
    single: "Registro inicial",
  };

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
          <td>${escapeHtml(image.space_name || image.filename)}<br/><small class="mono">${escapeHtml(image.ifc_element_guid || "Sem GUID IFC")}</small></td>
          <td>${escapeHtml(finding.recommended_action || "—")}</td>
        </tr>`;
    })
    .join("");

  const timelineHtml = timeline
    .map(
      (entry) => `
      <tr>
        <td class="mono">${escapeHtml(entry.ifcGuid)}</td>
        <td>${escapeHtml(entry.spaceLabel)}</td>
        <td>${entry.records.length} registro(s)</td>
        <td>${entry.records
          .map(
            (r) =>
              `${new Date(r.dateIso).toLocaleDateString("pt-BR")}: GUT ${r.maxGut} (${r.totalAreaPct}% área)`
          )
          .join(" → ")}</td>
        <td><strong>${trendLabel[entry.trend]}</strong></td>
      </tr>`
    )
    .join("");

  const photosHtml = inspection.images.map(renderAnnotatedPhotoSvg).join("");

  const html = `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <title>Laudo NBR 16747 — ${escapeHtml(inspection.title)}</title>
  <style>
    body { font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif; color: #0f172a; margin: 28px; line-height: 1.45; }
    header { border-bottom: 2px solid #0f172a; padding-bottom: 12px; margin-bottom: 18px; display: flex; justify-content: space-between; align-items: flex-end; gap: 16px; }
    h1 { margin: 0; font-size: 20px; }
    h2 { font-size: 15px; margin: 22px 0 8px; border-left: 4px solid #2563eb; padding-left: 8px; }
    .meta { font-size: 12px; color: #475569; margin-top: 4px; }
    .mono { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 11px; }
    .kpis { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; margin-bottom: 16px; }
    .kpi { border: 1px solid #cbd5e1; border-radius: 8px; padding: 10px; background: #f8fafc; }
    .kpi label { font-size: 10px; text-transform: uppercase; color: #64748b; font-weight: 700; display: block; }
    .kpi strong { font-size: 20px; }
    .summary-box { border: 1px solid #cbd5e1; border-radius: 8px; padding: 12px; background: #f8fafc; font-size: 12px; margin-bottom: 14px; }
    table { width: 100%; border-collapse: collapse; font-size: 12px; margin-top: 8px; }
    th, td { border: 1px solid #cbd5e1; padding: 7px 8px; text-align: left; vertical-align: top; }
    th { background: #f1f5f9; font-size: 11px; text-transform: uppercase; }
    .gut { color: #fff; font-weight: 700; padding: 2px 7px; border-radius: 4px; font-family: monospace; }
    .photo-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; }
    .photo-card { border: 1px solid #cbd5e1; border-radius: 8px; padding: 10px; background: #fff; page-break-inside: avoid; }
    .photo-meta { display: flex; flex-wrap: wrap; gap: 8px; justify-content: space-between; font-size: 11px; color: #334155; margin-bottom: 6px; }
    .photo-stage { position: relative; width: 100%; background: #020617; border-radius: 6px; overflow: hidden; }
    .photo-stage img { display: block; width: 100%; height: auto; }
    .photo-stage svg { position: absolute; inset: 0; width: 100%; height: 100%; }
    .photo-findings { margin-top: 8px; font-size: 11px; color: #1e293b; }
    .finding-line { margin-top: 4px; }
    .dot { display: inline-block; width: 9px; height: 9px; border-radius: 999px; margin-right: 5px; vertical-align: middle; }
    .signoff { margin-top: 28px; border-top: 1px solid #94a3b8; padding-top: 16px; display: grid; grid-template-columns: 1fr 1fr; gap: 24px; font-size: 12px; page-break-inside: avoid; }
    .sig-line { margin-top: 34px; border-top: 1px solid #0f172a; padding-top: 4px; }
    .actions { margin-bottom: 14px; }
    .btn { background: #0f172a; color: #fff; border: 0; padding: 8px 14px; border-radius: 6px; font-size: 12px; font-weight: 600; cursor: pointer; }
    @media print { .actions { display: none; } body { margin: 12px; } .photo-grid { grid-template-columns: 1fr 1fr; } }
  </style>
</head>
<body>
  <div class="actions">
    <button class="btn" onclick="window.print()">Imprimir / Salvar Laudo em PDF</button>
  </div>
  <header>
    <div>
      <h1>Laudo Técnico de Inspeção Predial — ABNT NBR 16747</h1>
      <div class="meta">
        <strong>Obra:</strong> ${escapeHtml(inspection.title)} · <strong>site_id:</strong> ${escapeHtml(inspection.site_id)}
        ${signOff?.clientName ? ` · <strong>Contratante:</strong> ${escapeHtml(signOff.clientName)}` : ""}
        <br/>
        <strong>Responsável Técnico:</strong> ${escapeHtml(inspection.inspector_name)}
        ${signOff?.creaCau ? ` · <strong>CREA/CAU:</strong> ${escapeHtml(signOff.creaCau)}` : ""}
        ${signOff?.artRrt ? ` · <strong>ART/RRT:</strong> ${escapeHtml(signOff.artRrt)}` : ""}
        ${inspection.ifc_model_name ? ` · <strong>Modelo BIM/IFC:</strong> ${escapeHtml(inspection.ifc_model_name)}` : ""}
      </div>
    </div>
    <div class="meta">Emitido em ${escapeHtml(nowStr)}</div>
  </header>

  ${
    signOff?.technicalSummary
      ? `<div class="summary-box"><strong>Parecer Executivo / Escopo da Vistoria:</strong><br/>${escapeHtml(signOff.technicalSummary)}</div>`
      : ""
  }

  <section class="kpis">
    <div class="kpi"><label>Achados Priorizados</label><strong>${ranked.length}</strong></div>
    <div class="kpi"><label>Criticidade Crítica</label><strong style="color:#dc2626">${criticalCount}</strong></div>
    <div class="kpi"><label>Criticidade Regular</label><strong style="color:#d97706">${regularCount}</strong></div>
    <div class="kpi"><label>Criticidade Mínima</label><strong style="color:#059669">${minCount}</strong></div>
  </section>

  <h2>1. Tabela Priorizada de Anomalias (Matriz GUT = G × U × T)</h2>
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

  <h2>2. Registro Fotográfico com Segmentação de Patologias (Máscaras Vetoriais)</h2>
  <div class="photo-grid">
    ${photosHtml || "<p>Nenhuma foto registrada nesta vistoria.</p>"}
  </div>

  <h2>3. Histórico de Evolução Temporal por Elemento BIM/IFC</h2>
  <table>
    <thead>
      <tr>
        <th>IFC Element GUID</th>
        <th>Local / Elemento</th>
        <th>Vistorias</th>
        <th>Linha do Tempo (GUT e Área Afetada)</th>
        <th>Tendência</th>
      </tr>
    </thead>
    <tbody>
      ${timelineHtml || '<tr><td colspan="5" style="text-align:center;color:#64748b">Nenhum elemento vinculado a GUID IFC ainda.</td></tr>'}
    </tbody>
  </table>

  <section class="signoff">
    <div>
      <div class="sig-line">
        <strong>${escapeHtml(inspection.inspector_name)}</strong><br/>
        Responsável Técnico ${signOff?.creaCau ? `· CREA/CAU ${escapeHtml(signOff.creaCau)}` : ""}
        ${signOff?.artRrt ? `<br/>ART/RRT Nº ${escapeHtml(signOff.artRrt)}` : ""}
      </div>
    </div>
    <div>
      <div class="sig-line">
        <strong>${escapeHtml(signOff?.clientName || "Representante do Empreendimento / Condomínio")}</strong><br/>
        Ciência do Laudo Técnico · ${escapeHtml(nowStr)}
      </div>
    </div>
  </section>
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
