"use client";

import { getFriendlyPathology, getFriendlyUrgency } from "./friendlyCopy";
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
 * Agrupa o histórico cronológico por local/elemento em todas as vistorias
 * para acompanhar se uma trinca ou infiltração está aumentando ou estabilizou.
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
      const friendly = getFriendlyPathology(f.corrected_class_code || f.class_code);
      const pts = f.polygon_norm
        .map(([nx, ny]) => `${(nx * 1000).toFixed(1)},${(ny * 1000).toFixed(1)}`)
        .join(" ");
      const [fx, fy] = f.polygon_norm[0] ?? [0.04, 0.06];
      const lx = Math.min(700, fx * 1000);
      const ly = Math.max(8, fy * 1000 - 28);
      return `
        <polygon points="${pts}" fill="${escapeHtml(f.color_hex)}" fill-opacity="0.34" stroke="${escapeHtml(f.color_hex)}" stroke-width="3.5" />
        <rect x="${lx}" y="${ly}" width="290" height="24" rx="6" fill="${escapeHtml(f.color_hex)}" fill-opacity="0.94" />
        <text x="${lx + 8}" y="${ly + 16}" fill="#ffffff" font-size="13" font-weight="700" font-family="sans-serif">
          ${escapeHtml(friendly.friendlyName.slice(0, 25))}
        </text>`;
    })
    .join("");

  const imgSrc =
    img.image_url.startsWith("data:") || img.image_url.startsWith("http") ? img.image_url : "";

  return `
    <div class="photo-card">
      <div class="photo-meta">
        <strong>${escapeHtml(img.space_name || img.filename)}</strong>
        <span>${img.storey ? escapeHtml(img.storey) : "Local registrado"}</span>
      </div>
      <div class="photo-stage">
        ${imgSrc ? `<img src="${imgSrc}" alt="${escapeHtml(img.filename)}" />` : ""}
        <svg viewBox="0 0 1000 1000" preserveAspectRatio="none">${polys}</svg>
      </div>
      <div class="photo-findings">
        ${
          active.length === 0
            ? "<em>Nenhum problema ativo marcado nesta foto.</em>"
            : active
                .map((f) => {
                  const friendly = getFriendlyPathology(f.corrected_class_code || f.class_code);
                  const urg = getFriendlyUrgency(f);
                  return `<div class="finding-line">
                      <span class="dot" style="background:${escapeHtml(f.color_hex)}"></span>
                      <strong>${escapeHtml(friendly.friendlyName)}</strong>
                      (${escapeHtml(urg.label)})
                      — ${escapeHtml(f.recommended_action || friendly.whatToDo)}
                    </div>`;
                })
                .join("")
        }
      </div>
    </div>`;
}

/**
 * Gera o Relatório de Vistoria Vistora (com linguagem clara + conformidade opcional ABNT NBR 16747).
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

  const urgentCount = ranked.filter((r) => getFriendlyUrgency(r.finding).level === "urgent").length;
  const attentionCount = ranked.filter(
    (r) => getFriendlyUrgency(r.finding).level === "attention"
  ).length;
  const watchCount = ranked.filter((r) => getFriendlyUrgency(r.finding).level === "watch").length;
  const nowStr = new Date().toLocaleString("pt-BR");

  const timeline = buildIfcTemporalEvolution(allInspections);
  const trendLabel = {
    worsening: "Aumentou ↑",
    stable: "Estável →",
    improving: "Melhorou ↓",
    single: "Primeira vistoria",
  };

  const rowsHtml = ranked
    .map(({ image, finding }, idx) => {
      const friendly = getFriendlyPathology(finding.corrected_class_code || finding.class_code);
      const urg = getFriendlyUrgency(finding);
      return `
        <tr>
          <td>#${idx + 1}</td>
          <td><span class="badge" style="background:${urg.dotColor}">${escapeHtml(urg.label)}</span></td>
          <td><strong>${escapeHtml(friendly.friendlyName)}</strong><br/><small>${escapeHtml(friendly.categoryLabel)}</small></td>
          <td>${escapeHtml([image.space_name, image.storey].filter(Boolean).join(" · ") || image.filename)}</td>
          <td>${escapeHtml(finding.recommended_action || friendly.whatToDo)}<br/><small><strong>Profissional indicado:</strong> ${escapeHtml(friendly.whoToCall)}</small></td>
        </tr>`;
    })
    .join("");

  const timelineHtml = timeline
    .map(
      (entry) => `
      <tr>
        <td><strong>${escapeHtml(entry.spaceLabel)}</strong></td>
        <td>${entry.records.length} registro(s)</td>
        <td>${entry.records
          .map(
            (r) =>
              `${new Date(r.dateIso).toLocaleDateString("pt-BR")}: ${r.findingsCount} item(ns)`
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
  <title>Relatório Vistora — ${escapeHtml(inspection.title)}</title>
  <style>
    body { font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif; color: #1b201e; margin: 28px; line-height: 1.5; background: #ffffff; }
    header { border-bottom: 2px solid #0f5c4d; padding-bottom: 14px; margin-bottom: 20px; display: flex; justify-content: space-between; align-items: flex-end; gap: 16px; }
    .brand { font-size: 12px; font-weight: 700; color: #0f5c4d; letter-spacing: 0.04em; text-transform: uppercase; margin-bottom: 4px; }
    h1 { margin: 0; font-size: 21px; color: #1b201e; }
    h2 { font-size: 15px; margin: 24px 0 10px; border-left: 4px solid #0f5c4d; padding-left: 10px; }
    .meta { font-size: 12px; color: #525855; margin-top: 4px; }
    .kpis { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; margin-bottom: 18px; }
    .kpi { border: 1px solid #e5e0d5; border-radius: 12px; padding: 12px; background: #f7f5f0; }
    .kpi label { font-size: 11px; color: #525855; font-weight: 600; display: block; }
    .kpi strong { font-size: 22px; }
    .summary-box { border: 1px solid #e5e0d5; border-radius: 12px; padding: 14px; background: #f7f5f0; font-size: 13px; margin-bottom: 16px; }
    table { width: 100%; border-collapse: collapse; font-size: 12px; margin-top: 8px; }
    th, td { border: 1px solid #e5e0d5; padding: 9px 10px; text-align: left; vertical-align: top; }
    th { background: #f7f5f0; font-size: 11px; text-transform: uppercase; color: #525855; }
    .badge { color: #fff; font-weight: 700; padding: 3px 9px; border-radius: 999px; font-size: 11px; display: inline-block; }
    .photo-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; }
    .photo-card { border: 1px solid #e5e0d5; border-radius: 12px; padding: 12px; background: #fff; page-break-inside: avoid; }
    .photo-meta { display: flex; flex-wrap: wrap; gap: 8px; justify-content: space-between; font-size: 12px; color: #525855; margin-bottom: 8px; }
    .photo-stage { position: relative; width: 100%; background: #161c1a; border-radius: 8px; overflow: hidden; }
    .photo-stage img { display: block; width: 100%; height: auto; }
    .photo-stage svg { position: absolute; inset: 0; width: 100%; height: 100%; }
    .photo-findings { margin-top: 8px; font-size: 12px; color: #1b201e; }
    .finding-line { margin-top: 4px; }
    .dot { display: inline-block; width: 9px; height: 9px; border-radius: 999px; margin-right: 6px; vertical-align: middle; }
    .signoff { margin-top: 32px; border-top: 1px solid #e5e0d5; padding-top: 18px; display: grid; grid-template-columns: 1fr 1fr; gap: 24px; font-size: 12px; page-break-inside: avoid; }
    .sig-line { margin-top: 36px; border-top: 1px solid #1b201e; padding-top: 6px; }
    .actions { margin-bottom: 16px; }
    .btn { background: #0f5c4d; color: #fff; border: 0; padding: 10px 18px; border-radius: 10px; font-size: 13px; font-weight: 600; cursor: pointer; }
    @media print { .actions { display: none; } body { margin: 12px; } .photo-grid { grid-template-columns: 1fr 1fr; } }
  </style>
</head>
<body>
  <div class="actions">
    <button class="btn" onclick="window.print()">Imprimir ou Salvar em PDF</button>
  </div>
  <header>
    <div>
      <div class="brand">Vistora · Diagnóstico Assistido pela Íris</div>
      <h1>Relatório de Vistoria e Conservação do Imóvel</h1>
      <div class="meta">
        <strong>Imóvel / Local:</strong> ${escapeHtml(inspection.title)}
        ${signOff?.clientName ? ` · <strong>Solicitante:</strong> ${escapeHtml(signOff.clientName)}` : ""}
        <br/>
        <strong>Responsável pela vistoria:</strong> ${escapeHtml(inspection.inspector_name)}
        ${signOff?.creaCau ? ` · <strong>CREA/CAU:</strong> ${escapeHtml(signOff.creaCau)}` : ""}
        ${signOff?.artRrt ? ` · <strong>ART/RRT:</strong> ${escapeHtml(signOff.artRrt)}` : ""}
      </div>
    </div>
    <div class="meta">Emitido em ${escapeHtml(nowStr)}<br/><small>Referência normativa: ABNT NBR 16747</small></div>
  </header>

  ${
    signOff?.technicalSummary
      ? `<div class="summary-box"><strong>Resumo Geral da Vistoria:</strong><br/>${escapeHtml(signOff.technicalSummary)}</div>`
      : ""
  }

  <section class="kpis">
    <div class="kpi"><label>Pontos identificados</label><strong>${ranked.length}</strong></div>
    <div class="kpi"><label>Urgente</label><strong style="color:#dc2626">${urgentCount}</strong></div>
    <div class="kpi"><label>Atenção</label><strong style="color:#d97706">${attentionCount}</strong></div>
    <div class="kpi"><label>Observar</label><strong style="color:#0f5c4d">${watchCount}</strong></div>
  </section>

  <h2>1. Plano de Cuidados por Ordem de Prioridade</h2>
  <table>
    <thead>
      <tr>
        <th>Ordem</th>
        <th>Prioridade</th>
        <th>O que foi encontrado</th>
        <th>Onde fica</th>
        <th>O que fazer e quem procurar</th>
      </tr>
    </thead>
    <tbody>
      ${rowsHtml || '<tr><td colspan="5" style="text-align:center;color:#7b827e">Nenhum problema ativo registrado nesta vistoria.</td></tr>'}
    </tbody>
  </table>

  <h2>2. Fotos Analisadas com Destaques da Íris</h2>
  <div class="photo-grid">
    ${photosHtml || "<p>Nenhuma foto registrada nesta vistoria.</p>"}
  </div>

  ${
    timeline.length > 0
      ? `<h2>3. Acompanhamento de Locais ao Longo do Tempo</h2>
  <table>
    <thead>
      <tr>
        <th>Ambiente / Local</th>
        <th>Vistorias realizadas</th>
        <th>Histórico</th>
        <th>Situação</th>
      </tr>
    </thead>
    <tbody>
      ${timelineHtml}
    </tbody>
  </table>`
      : ""
  }

  <section class="signoff">
    <div>
      <div class="sig-line">
        <strong>${escapeHtml(inspection.inspector_name)}</strong><br/>
        Responsável pela Vistoria ${signOff?.creaCau ? `· CREA/CAU ${escapeHtml(signOff.creaCau)}` : ""}
        ${signOff?.artRrt ? `<br/>ART/RRT Nº ${escapeHtml(signOff.artRrt)}` : ""}
      </div>
    </div>
    <div>
      <div class="sig-line">
        <strong>${escapeHtml(signOff?.clientName || "Proprietário / Síndico / Responsável pelo Imóvel")}</strong><br/>
        Recebido em ${escapeHtml(nowStr)}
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
    a.download = `relatorio_vistora_${inspection.site_id.replace(/[^a-zA-Z0-9_-]/g, "_")}.html`;
    document.body.appendChild(a);
    a.click();
    a.remove();
  }
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
