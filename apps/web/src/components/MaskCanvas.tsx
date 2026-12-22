"use client";

import { useRef, useState } from "react";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Eye,
  EyeOff,
  Grid3X3,
  Layers,
  PenTool,
  ShieldAlert,
  Undo2,
  X,
} from "lucide-react";
import { resolveImageUrl } from "@/lib/api";
import { BRAZILIAN_FINISHING_CODES } from "@/lib/activeLearningExport";
import { OFFICIAL_TAXONOMY } from "@/lib/taxonomy";
import type { DecisionZone, FindingRead, InspectionImageRead } from "@/lib/types";

interface MaskCanvasProps {
  image: InspectionImageRead;
  selectedFindingId: string | null;
  drawMode?: boolean;
  onToggleDrawMode?: (enabled: boolean) => void;
  onSelectFinding: (finding: FindingRead) => void;
  onCreateManualFinding?: (payload: {
    classCode: string;
    polygonNorm: number[][];
    notes: string;
  }) => Promise<void>;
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

export function MaskCanvas({
  image,
  selectedFindingId,
  drawMode = false,
  onToggleDrawMode,
  onSelectFinding,
  onCreateManualFinding,
}: MaskCanvasProps) {
  const [maskOpacity, setMaskOpacity] = useState<number>(0.36);
  const [showMasks, setShowMasks] = useState<boolean>(true);
  const [showSahiGrid, setShowSahiGrid] = useState<boolean>(false);
  const [zoneFilter, setZoneFilter] = useState<"all" | DecisionZone>("all");

  // Estado do modo de desenho manual de polígono (Coleta Proprietária BR)
  const [draftPoints, setDraftPoints] = useState<number[][]>([]);
  const [manualClassCode, setManualClassCode] = useState<string>("tile_detachment_crack");
  const [manualNotes, setManualNotes] = useState<string>("");
  const [savingManual, setSavingManual] = useState<boolean>(false);
  const viewportRef = useRef<HTMLDivElement | null>(null);

  const visibleFindings = image.findings.filter((f) => {
    if (f.review_status === "false_positive") return false;
    if (zoneFilter === "all") return true;
    return f.decision_zone === zoneFilter;
  });

  const qcMeta = QC_BADGE[image.qc_status];
  const QcIcon = qcMeta.icon;
  const isHiRes = Math.max(image.width, image.height) > 1280;
  const sahiCols = Math.max(2, Math.ceil(image.width / (672 * 0.8)));
  const sahiRows = Math.max(2, Math.ceil(image.height / (672 * 0.8)));

  const finishingClasses = OFFICIAL_TAXONOMY.filter((c) =>
    BRAZILIAN_FINISHING_CODES.has(c.code)
  );
  const otherClasses = OFFICIAL_TAXONOMY.filter(
    (c) => !BRAZILIAN_FINISHING_CODES.has(c.code)
  );

  function handleCanvasClick(e: React.MouseEvent<SVGSVGElement>) {
    if (!drawMode) return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const nx = Number(Math.max(0.005, Math.min(0.995, (e.clientX - rect.left) / rect.width)).toFixed(4));
    const ny = Number(Math.max(0.005, Math.min(0.995, (e.clientY - rect.top) / rect.height)).toFixed(4));
    setDraftPoints((prev) => [...prev, [nx, ny]]);
  }

  async function handleSavePolygon() {
    if (!onCreateManualFinding || draftPoints.length < 3) return;
    setSavingManual(true);
    try {
      await onCreateManualFinding({
        classCode: manualClassCode,
        polygonNorm: draftPoints,
        notes: manualNotes,
      });
      setDraftPoints([]);
      setManualNotes("");
      onToggleDrawMode?.(false);
    } finally {
      setSavingManual(false);
    }
  }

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
          {isHiRes && (
            <span className="rounded-md border border-indigo-200 bg-indigo-50 px-2 py-1 text-[11px] font-semibold text-indigo-800">
              Alta Res / SAHI ({sahiCols}×{sahiRows} tiles)
            </span>
          )}
          <span className="rounded-md bg-slate-100 px-2 py-1 text-xs font-mono text-slate-600">
            Nitidez: {image.qc_report.laplacian_variance}
          </span>
          <span className="rounded-md bg-slate-100 px-2 py-1 text-xs font-mono text-slate-600">
            Score QC: {(image.qc_report.quality_score * 100).toFixed(0)}%
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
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
              className="w-16 accent-blue-600"
            />
          </div>
          <select
            value={zoneFilter}
            onChange={(e) => setZoneFilter(e.target.value as "all" | DecisionZone)}
            className="rounded-md border border-slate-200 bg-white px-2 py-1 text-xs text-slate-700"
          >
            <option value="all">Todas ({image.findings.length})</option>
            <option value="confirmed">Confirmados</option>
            <option value="needs_review">Revisão obrigatória</option>
          </select>
          <button
            type="button"
            onClick={() => setShowMasks((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            {showMasks ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
            {showMasks ? "Ocultar" : "Mostrar"}
          </button>
          <button
            type="button"
            onClick={() => setShowSahiGrid((v) => !v)}
            className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium transition ${
              showSahiGrid
                ? "border-indigo-500 bg-indigo-50 text-indigo-800"
                : "border-slate-200 text-slate-700 hover:bg-slate-50"
            }`}
          >
            <Grid3X3 className="h-3.5 w-3.5" />
            SAHI
          </button>
          {onCreateManualFinding && (
            <button
              type="button"
              onClick={() => {
                setDraftPoints([]);
                onToggleDrawMode?.(!drawMode);
              }}
              className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-semibold transition ${
                drawMode
                  ? "bg-emerald-600 text-white hover:bg-emerald-700"
                  : "border border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100"
              }`}
            >
              <PenTool className="h-3.5 w-3.5" />
              {drawMode ? "Sair do Desenho" : "Desenhar Polígono (Coleta BR)"}
            </button>
          )}
        </div>
      </div>

      {/* Barra de Anotação Manual de Polígono (Coleta Proprietária BR) */}
      {drawMode && (
        <div className="rounded-lg border border-emerald-300 bg-emerald-50/80 p-3 space-y-2.5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-bold text-emerald-950">
              Modo Anotação Manual (Ground Truth · Active Learning): clique sobre a foto para marcar
              vértices ({draftPoints.length} pontos)
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={draftPoints.length === 0}
                onClick={() => setDraftPoints((p) => p.slice(0, -1))}
                className="inline-flex items-center gap-1 rounded border border-emerald-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
              >
                <Undo2 className="h-3 w-3" />
                Desfazer
              </button>
              <button
                type="button"
                disabled={draftPoints.length === 0}
                onClick={() => setDraftPoints([])}
                className="inline-flex items-center gap-1 rounded border border-emerald-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
              >
                <X className="h-3 w-3" />
                Limpar
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
            <select
              value={manualClassCode}
              onChange={(e) => setManualClassCode(e.target.value)}
              className="sm:col-span-5 rounded-md border border-emerald-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800"
            >
              <optgroup label="Acabamentos, Pisos, Pinturas e Esquadrias (Prioridade BR)">
                {finishingClasses.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.label_pt} ({c.code})
                  </option>
                ))}
              </optgroup>
              <optgroup label="Estrutural, Umidade e Instalações">
                {otherClasses.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.label_pt} ({c.code})
                  </option>
                ))}
              </optgroup>
            </select>
            <input
              type="text"
              value={manualNotes}
              onChange={(e) => setManualNotes(e.target.value)}
              placeholder="Observação técnica (ex.: placa solta som cavo, rejunte esfarelado)"
              className="sm:col-span-4 rounded-md border border-emerald-300 bg-white px-2.5 py-1.5 text-xs"
            />
            <button
              type="button"
              disabled={draftPoints.length < 3 || savingManual}
              onClick={() => void handleSavePolygon()}
              className="sm:col-span-3 inline-flex items-center justify-center gap-1.5 rounded-md bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
            >
              <Check className="h-3.5 w-3.5" />
              {savingManual ? "Salvando..." : "Salvar Polígono"}
            </button>
          </div>
        </div>
      )}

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
          <span className="ml-auto rounded bg-white/80 px-2 py-0.5 font-mono text-[10px] text-slate-600 border border-blue-100">
            {image.model_version} · {image.model_mode}
          </span>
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
      <div
        ref={viewportRef}
        className="relative w-full overflow-hidden rounded-lg border border-slate-200 bg-slate-950"
      >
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

        {(showMasks || drawMode || showSahiGrid) && (
          <svg
            viewBox="0 0 1000 1000"
            preserveAspectRatio="none"
            onClick={handleCanvasClick}
            className={`absolute inset-0 h-full w-full ${
              drawMode ? "cursor-crosshair pointer-events-auto" : "pointer-events-none"
            }`}
          >
            {/* Grade visual SAHI (fatiamento 672px com 20% overlap para fissuras submilimétricas) */}
            {showSahiGrid && (
              <g className="pointer-events-none">
                {Array.from({ length: sahiCols - 1 }).map((_, idx) => {
                  const x = ((idx + 1) / sahiCols) * 1000;
                  return (
                    <line
                      key={`sc-${idx}`}
                      x1={x}
                      y1={0}
                      x2={x}
                      y2={1000}
                      stroke="#818CF8"
                      strokeWidth={2}
                      strokeDasharray="10 6"
                      strokeOpacity={0.85}
                    />
                  );
                })}
                {Array.from({ length: sahiRows - 1 }).map((_, idx) => {
                  const y = ((idx + 1) / sahiRows) * 1000;
                  return (
                    <line
                      key={`sr-${idx}`}
                      x1={0}
                      y1={y}
                      x2={1000}
                      y2={y}
                      stroke="#818CF8"
                      strokeWidth={2}
                      strokeDasharray="10 6"
                      strokeOpacity={0.85}
                    />
                  );
                })}
              </g>
            )}

            {showMasks &&
              visibleFindings.map((finding) => {
                const isSelected = finding.id === selectedFindingId;
                const points = finding.polygon_norm
                  .map(([nx, ny]) => `${(nx * 1000).toFixed(1)},${(ny * 1000).toFixed(1)}`)
                  .join(" ");
                const [firstX, firstY] = finding.polygon_norm[0] ?? [0.05, 0.05];
                return (
                  <g
                    key={finding.id}
                    className={drawMode ? "pointer-events-none opacity-60" : "pointer-events-auto cursor-pointer"}
                    onClick={(e) => {
                      if (drawMode) return;
                      e.stopPropagation();
                      onSelectFinding(finding);
                    }}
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

            {/* Polígono em desenho manual */}
            {drawMode && draftPoints.length > 0 && (
              <g className="pointer-events-none">
                {draftPoints.length >= 3 ? (
                  <polygon
                    points={draftPoints
                      .map(([nx, ny]) => `${(nx * 1000).toFixed(1)},${(ny * 1000).toFixed(1)}`)
                      .join(" ")}
                    fill="#10B981"
                    fillOpacity={0.32}
                    stroke="#10B981"
                    strokeWidth={3.5}
                    strokeDasharray="6 4"
                  />
                ) : (
                  <polyline
                    points={draftPoints
                      .map(([nx, ny]) => `${(nx * 1000).toFixed(1)},${(ny * 1000).toFixed(1)}`)
                      .join(" ")}
                    fill="none"
                    stroke="#10B981"
                    strokeWidth={3.5}
                    strokeDasharray="6 4"
                  />
                )}
                {draftPoints.map(([nx, ny], i) => (
                  <circle
                    key={i}
                    cx={nx * 1000}
                    cy={ny * 1000}
                    r={8}
                    fill="#ffffff"
                    stroke="#059669"
                    strokeWidth={3}
                  />
                ))}
              </g>
            )}
          </svg>
        )}
      </div>

      <p className="text-[11px] text-slate-500">
        Contorno contínuo = <span className="font-semibold text-slate-700">Confirmado</span> · Contorno tracejado ={" "}
        <span className="font-semibold text-amber-700">Revisão Humana Obrigatória</span>. Use{" "}
        <strong>Desenhar Polígono (Coleta BR)</strong> para rotular novos acabamentos e alimentar o Active Learning.
      </p>
    </div>
  );
}
