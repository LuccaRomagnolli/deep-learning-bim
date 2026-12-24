"use client";

import { useRef, useState } from "react";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Eye,
  EyeOff,
  MapPin,
  PenTool,
  SlidersHorizontal,
  Undo2,
  X,
} from "lucide-react";
import { resolveImageUrl } from "@/lib/api";
import {
  getFriendlyPathology,
  getFriendlyPhotoQuality,
} from "@/lib/friendlyCopy";
import { OFFICIAL_TAXONOMY } from "@/lib/taxonomy";
import type { FindingRead, InspectionImageRead } from "@/lib/types";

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

export function MaskCanvas({
  image,
  selectedFindingId,
  drawMode = false,
  onToggleDrawMode,
  onSelectFinding,
  onCreateManualFinding,
}: MaskCanvasProps) {
  const [maskOpacity, setMaskOpacity] = useState<number>(0.34);
  const [showMasks, setShowMasks] = useState<boolean>(true);

  // Marcação manual amigável ("Marcar problema na foto")
  const [draftPoints, setDraftPoints] = useState<number[][]>([]);
  const [manualClassCode, setManualClassCode] = useState<string>("crack_structural");
  const [manualNotes, setManualNotes] = useState<string>("");
  const [savingManual, setSavingManual] = useState<boolean>(false);
  const viewportRef = useRef<HTMLDivElement | null>(null);

  const visibleFindings = image.findings.filter((f) => f.review_status !== "false_positive");
  const photoQuality = getFriendlyPhotoQuality(image.qc_status);

  function handleCanvasClick(e: React.MouseEvent<SVGSVGElement>) {
    if (!drawMode) return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const nx = Number(
      Math.max(0.005, Math.min(0.995, (e.clientX - rect.left) / rect.width)).toFixed(4)
    );
    const ny = Number(
      Math.max(0.005, Math.min(0.995, (e.clientY - rect.top) / rect.height)).toFixed(4)
    );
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
    <div className="vistora-card p-4 sm:p-5 flex flex-col gap-3.5">
      {/* Barra superior limpa: qualidade da foto + local + controles visuais simples */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold ${photoQuality.cls}`}
            title={photoQuality.tip}
          >
            {image.qc_status === "pass" ? (
              <CheckCircle2 className="h-3.5 w-3.5" />
            ) : (
              <AlertTriangle className="h-3.5 w-3.5" />
            )}
            {photoQuality.label}
          </span>

          {(image.space_name || image.storey) && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-canvas px-3 py-1 text-xs font-medium text-ink-secondary">
              <MapPin className="h-3.5 w-3.5 text-brand-600" />
              {[image.space_name, image.storey].filter(Boolean).join(" · ")}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="hidden sm:flex items-center gap-2 rounded-xl bg-canvas px-2.5 py-1.5 text-xs text-ink-secondary">
            <SlidersHorizontal className="h-3.5 w-3.5 text-ink-muted" />
            <span>Destaque</span>
            <input
              type="range"
              min={0.15}
              max={0.7}
              step={0.05}
              value={maskOpacity}
              onChange={(e) => setMaskOpacity(Number(e.target.value))}
              aria-label="Intensidade do destaque na foto"
              className="w-16 accent-brand-600"
            />
          </div>

          <button
            id="toggle-masks-btn"
            type="button"
            onClick={() => setShowMasks((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-canvas-line bg-white px-3 py-1.5 text-xs font-semibold text-ink hover:bg-canvas-subtle transition"
          >
            {showMasks ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
            {showMasks ? "Ver foto original" : "Mostrar destaques"}
          </button>

          {onCreateManualFinding && (
            <button
              id="toggle-draw-mode-btn"
              type="button"
              onClick={() => {
                setDraftPoints([]);
                onToggleDrawMode?.(!drawMode);
              }}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
                drawMode
                  ? "bg-clay-600 text-white hover:bg-clay-700"
                  : "border border-brand-200 bg-brand-50 text-brand-800 hover:bg-brand-100"
              }`}
            >
              <PenTool className="h-3.5 w-3.5" />
              {drawMode ? "Cancelar marcação" : "Marcar outro ponto"}
            </button>
          )}
        </div>
      </div>

      {/* Instrução amigável quando o usuário quer contornar manualmente um problema */}
      {drawMode && (
        <div className="rounded-2xl border border-brand-200 bg-brand-50/70 p-3.5 space-y-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="font-bold text-brand-900">
                Contorne o problema diretamente sobre a foto ({draftPoints.length}{" "}
                {draftPoints.length === 1 ? "ponto marcado" : "pontos marcados"})
              </p>
              <p className="text-ink-secondary">
                Clique em pelo menos 3 cantos ao redor da mancha, trinca ou falha para destacá-la.
              </p>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={draftPoints.length === 0}
                onClick={() => setDraftPoints((p) => p.slice(0, -1))}
                className="inline-flex items-center gap-1 rounded-lg border border-canvas-line bg-white px-2.5 py-1 text-xs font-medium text-ink hover:bg-canvas disabled:opacity-40"
              >
                <Undo2 className="h-3.5 w-3.5" />
                Desfazer ponto
              </button>
              <button
                type="button"
                disabled={draftPoints.length === 0}
                onClick={() => setDraftPoints([])}
                className="inline-flex items-center gap-1 rounded-lg border border-canvas-line bg-white px-2.5 py-1 text-xs font-medium text-ink hover:bg-canvas disabled:opacity-40"
              >
                <X className="h-3.5 w-3.5" />
                Recomeçar
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
            <select
              value={manualClassCode}
              onChange={(e) => setManualClassCode(e.target.value)}
              aria-label="Qual problema você está marcando?"
              className="sm:col-span-5 rounded-xl border border-canvas-line bg-white px-3 py-2 text-xs font-medium text-ink"
            >
              {OFFICIAL_TAXONOMY.map((c) => (
                <option key={c.code} value={c.code}>
                  {getFriendlyPathology(c.code).friendlyName}
                </option>
              ))}
            </select>
            <input
              type="text"
              value={manualNotes}
              onChange={(e) => setManualNotes(e.target.value)}
              placeholder="Algum detalhe? (ex.: perto da janela, piso fazendo som oco)"
              className="sm:col-span-4 rounded-xl border border-canvas-line bg-white px-3 py-2 text-xs text-ink"
            />
            <button
              type="button"
              disabled={draftPoints.length < 3 || savingManual}
              onClick={() => void handleSavePolygon()}
              className="sm:col-span-3 inline-flex items-center justify-center gap-1.5 rounded-xl bg-brand-600 px-3 py-2 text-xs font-semibold text-white hover:bg-brand-700 disabled:opacity-50"
            >
              <Check className="h-3.5 w-3.5" />
              {savingManual ? "Salvando..." : "Salvar marcação"}
            </button>
          </div>
        </div>
      )}

      {image.qc_status !== "pass" && image.qc_report.recommendations.length > 0 && (
        <div className="rounded-xl border border-amber-200 bg-amber-50/80 px-3.5 py-2.5 text-xs text-amber-900">
          <p className="font-semibold mb-0.5">Dica da Íris para melhorar a foto:</p>
          <ul className="list-disc pl-4 space-y-0.5">
            {image.qc_report.recommendations.map((rec, idx) => (
              <li key={idx}>{rec}</li>
            ))}
          </ul>
        </div>
      )}

      {/* Foto + Marcações da Íris */}
      <div
        ref={viewportRef}
        className="relative w-full overflow-hidden rounded-2xl border border-canvas-line bg-stone-900"
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={
            image.image_url.startsWith("data:") || image.image_url.startsWith("http")
              ? image.image_url
              : resolveImageUrl(image.image_url)
          }
          alt={image.space_name || image.filename}
          className="block w-full h-auto max-h-[540px] object-contain mx-auto select-none"
        />

        {(showMasks || drawMode) && (
          <svg
            viewBox="0 0 1000 1000"
            preserveAspectRatio="none"
            onClick={handleCanvasClick}
            className={`absolute inset-0 h-full w-full ${
              drawMode ? "cursor-crosshair pointer-events-auto" : "pointer-events-none"
            }`}
          >
            {showMasks &&
              visibleFindings.map((finding) => {
                const isSelected = finding.id === selectedFindingId;
                const activeCode = finding.corrected_class_code || finding.class_code;
                const friendly = getFriendlyPathology(activeCode);
                const points = finding.polygon_norm
                  .map(([nx, ny]) => `${(nx * 1000).toFixed(1)},${(ny * 1000).toFixed(1)}`)
                  .join(" ");
                const [firstX, firstY] = finding.polygon_norm[0] ?? [0.05, 0.05];
                const labelText = friendly.friendlyName.slice(0, 26);
                return (
                  <g
                    key={finding.id}
                    className={
                      drawMode
                        ? "pointer-events-none opacity-60"
                        : "pointer-events-auto cursor-pointer"
                    }
                    onClick={(e) => {
                      if (drawMode) return;
                      e.stopPropagation();
                      onSelectFinding(finding);
                    }}
                  >
                    <polygon
                      points={points}
                      fill={finding.color_hex}
                      fillOpacity={isSelected ? Math.min(0.62, maskOpacity + 0.18) : maskOpacity}
                      stroke={isSelected ? "#ffffff" : finding.color_hex}
                      strokeWidth={isSelected ? 4.5 : 2.8}
                      strokeDasharray={finding.review_status === "pending" ? "8 4" : undefined}
                    />
                    <rect
                      x={Math.min(700, firstX * 1000)}
                      y={Math.max(6, firstY * 1000 - 30)}
                      width={285}
                      height={26}
                      rx={8}
                      fill={finding.color_hex}
                      fillOpacity={0.94}
                    />
                    <text
                      x={Math.min(700, firstX * 1000) + 10}
                      y={Math.max(6, firstY * 1000 - 30) + 17}
                      fill="#ffffff"
                      fontSize={13}
                      fontWeight={700}
                    >
                      {labelText}
                    </text>
                  </g>
                );
              })}

            {/* Marcação manual em andamento */}
            {drawMode && draftPoints.length > 0 && (
              <g className="pointer-events-none">
                {draftPoints.length >= 3 ? (
                  <polygon
                    points={draftPoints
                      .map(([nx, ny]) => `${(nx * 1000).toFixed(1)},${(ny * 1000).toFixed(1)}`)
                      .join(" ")}
                    fill="#0F5C4D"
                    fillOpacity={0.34}
                    stroke="#0F5C4D"
                    strokeWidth={3.5}
                    strokeDasharray="6 4"
                  />
                ) : (
                  <polyline
                    points={draftPoints
                      .map(([nx, ny]) => `${(nx * 1000).toFixed(1)},${(ny * 1000).toFixed(1)}`)
                      .join(" ")}
                    fill="none"
                    stroke="#0F5C4D"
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
                    stroke="#0F5C4D"
                    strokeWidth={3}
                  />
                ))}
              </g>
            )}
          </svg>
        )}
      </div>

      <p className="text-xs text-ink-muted">
        Toque em qualquer área colorida sobre a foto para ver a explicação detalhada da{" "}
        <strong className="text-ink">Íris</strong> ao lado.
      </p>
    </div>
  );
}
