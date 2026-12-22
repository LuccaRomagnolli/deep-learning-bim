"use client";

import { useState } from "react";
import { AlertTriangle, CheckCircle2, Eye, EyeOff, Layers, ShieldAlert } from "lucide-react";
import { resolveImageUrl } from "@/lib/api";
import type { DecisionZone, FindingRead, InspectionImageRead } from "@/lib/types";

interface MaskCanvasProps {
  image: InspectionImageRead;
  selectedFindingId: string | null;
  onSelectFinding: (finding: FindingRead) => void;
}

const QC_BADGE: Record<
  InspectionImageRead["qc_status"],
  { label: string; cls: string; icon: typeof CheckCircle2 }
> = {
  pass: {
    label: "QC Aprovado",
    cls: "bg-emerald-50 text-emerald-700 border-emerald-200",
    icon: CheckCircle2,
  },
  warn: {
    label: "QC Alerta (Revisão Obrigatória)",
    cls: "bg-amber-50 text-amber-800 border-amber-200",
    icon: AlertTriangle,
  },
  fail: {
    label: "QC Reprovado (Baixa Qualidade)",
    cls: "bg-rose-50 text-rose-700 border-rose-200",
    icon: ShieldAlert,
  },
};

export function MaskCanvas({ image, selectedFindingId, onSelectFinding }: MaskCanvasProps) {
  const [maskOpacity, setMaskOpacity] = useState<number>(0.36);
  const [showMasks, setShowMasks] = useState<boolean>(true);
  const [zoneFilter, setZoneFilter] = useState<"all" | DecisionZone>("all");

  const visibleFindings = image.findings.filter((f) => {
    if (f.review_status === "false_positive") return false;
    if (zoneFilter === "all") return true;
    return f.decision_zone === zoneFilter;
  });

  const qcMeta = QC_BADGE[image.qc_status];
  const QcIcon = qcMeta.icon;

  return (
    <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      {/* Barra de controles e QC Pre-flight */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold ${qcMeta.cls}`}
          >
            <QcIcon className="h-3.5 w-3.5" />
            {qcMeta.label}
          </span>
          <span className="rounded-md bg-slate-100 px-2 py-1 text-xs font-mono text-slate-600">
            {image.width}×{image.height}px
          </span>
          <span className="rounded-md bg-slate-100 px-2 py-1 text-xs font-mono text-slate-600">
            Nitidez: {image.qc_report.laplacian_variance}
          </span>
          <span className="rounded-md bg-slate-100 px-2 py-1 text-xs font-mono text-slate-600">
            Score QC: {(image.qc_report.quality_score * 100).toFixed(0)}%
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1.5 text-xs text-slate-600">
            <Layers className="h-3.5 w-3.5" />
            <input
              type="range"
              min={0.1}
              max={0.75}
              step={0.05}
              value={maskOpacity}
              onChange={(e) => setMaskOpacity(Number(e.target.value))}
              aria-label="Opacidade das máscaras"
              className="w-20 accent-blue-600"
            />
          </div>
          <select
            value={zoneFilter}
            onChange={(e) => setZoneFilter(e.target.value as "all" | DecisionZone)}
            className="rounded-md border border-slate-200 bg-white px-2 py-1 text-xs text-slate-700"
          >
            <option value="all">Todas as zonas ({image.findings.length})</option>
            <option value="confirmed">Confirmados</option>
            <option value="needs_review">Revisão obrigatória</option>
          </select>
          <button
            type="button"
            onClick={() => setShowMasks((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            {showMasks ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
            {showMasks ? "Ocultar máscaras" : "Mostrar máscaras"}
          </button>
        </div>
      </div>

      {/* Vínculo BIM/IFC e alertas de qualidade */}
      {(image.ifc_element_guid || image.storey || image.space_name) && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg bg-blue-50/70 px-3 py-2 text-xs text-blue-900 border border-blue-100">
          <span className="font-semibold">Vínculo BIM/IFC:</span>
          {image.ifc_element_guid && (
            <span className="rounded bg-white px-2 py-0.5 font-mono text-[11px] border border-blue-200">
              GUID: {image.ifc_element_guid}
            </span>
          )}
          {image.storey && <span>Pavimento: {image.storey}</span>}
          {image.space_name && <span>Ambiente: {image.space_name}</span>}
        </div>
      )}

      {image.qc_report.recommendations.length > 0 && (
        <div className="rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-2 text-xs text-amber-900">
          <p className="font-semibold mb-0.5">Recomendações do Pre-flight QC:</p>
          <ul className="list-disc pl-4 space-y-0.5">
            {image.qc_report.recommendations.map((rec, idx) => (
              <li key={idx}>{rec}</li>
            ))}
          </ul>
        </div>
      )}

      {/* Viewport da Foto + Sobreposição Vetorial SVG */}
      <div className="relative w-full overflow-hidden rounded-lg border border-slate-200 bg-slate-950">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={
            image.image_url.startsWith("data:") || image.image_url.startsWith("http")
              ? image.image_url
              : resolveImageUrl(image.image_url)
          }
          alt={image.filename}
          className="block w-full h-auto max-h-[560px] object-contain mx-auto select-none"
        />

        {showMasks && (
          <svg
            viewBox="0 0 1000 1000"
            preserveAspectRatio="none"
            className="absolute inset-0 h-full w-full pointer-events-none"
          >
            {visibleFindings.map((finding) => {
              const isSelected = finding.id === selectedFindingId;
              const points = finding.polygon_norm
                .map(([nx, ny]) => `${(nx * 1000).toFixed(1)},${(ny * 1000).toFixed(1)}`)
                .join(" ");
              const [firstX, firstY] = finding.polygon_norm[0] ?? [0.05, 0.05];
              return (
                <g
                  key={finding.id}
                  className="pointer-events-auto cursor-pointer"
                  onClick={() => onSelectFinding(finding)}
                >
                  <polygon
                    points={points}
                    fill={finding.color_hex}
                    fillOpacity={isSelected ? Math.min(0.65, maskOpacity + 0.2) : maskOpacity}
                    stroke={isSelected ? "#ffffff" : finding.color_hex}
                    strokeWidth={isSelected ? 4.5 : 2.5}
                    strokeDasharray={finding.decision_zone === "needs_review" ? "8 4" : undefined}
                  />
                  <rect
                    x={Math.min(720, firstX * 1000)}
                    y={Math.max(4, firstY * 1000 - 26)}
                    width={275}
                    height={24}
                    rx={4}
                    fill={finding.color_hex}
                    fillOpacity={0.92}
                  />
                  <text
                    x={Math.min(720, firstX * 1000) + 8}
                    y={Math.max(4, firstY * 1000 - 26) + 16}
                    fill="#ffffff"
                    fontSize={13}
                    fontWeight={600}
                  >
                    {finding.label_pt.slice(0, 24)} · {(finding.confidence_calibrated * 100).toFixed(0)}%
                  </text>
                </g>
              );
            })}
          </svg>
        )}
      </div>

      <p className="text-[11px] text-slate-500">
        Contorno contínuo = <span className="font-semibold text-slate-700">Confirmado</span> · Contorno tracejado ={" "}
        <span className="font-semibold text-amber-700">Revisão Humana Obrigatória</span>. Clique sobre qualquer máscara
        para auditar no painel técnico.
      </p>
    </div>
  );
}
