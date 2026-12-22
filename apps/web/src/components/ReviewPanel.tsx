"use client";

import { useEffect, useState } from "react";
import { Check, ClipboardCheck, RefreshCw, XCircle } from "lucide-react";
import { submitFindingReview } from "@/lib/api";
import type { FindingRead, PathologyClass, ReviewStatus } from "@/lib/types";

interface ReviewPanelProps {
  findings: FindingRead[];
  selectedFinding: FindingRead | null;
  taxonomy: PathologyClass[];
  defaultReviewerName: string;
  onSelectFinding: (finding: FindingRead) => void;
  onFindingUpdated: (updated: FindingRead) => void;
}

const SEVERITY_STYLE: Record<string, string> = {
  critical: "bg-red-100 text-red-800 border-red-200",
  high: "bg-orange-100 text-orange-800 border-orange-200",
  medium: "bg-amber-100 text-amber-800 border-amber-200",
  low: "bg-slate-100 text-slate-700 border-slate-200",
};

const REVIEW_STYLE: Record<ReviewStatus, { label: string; cls: string }> = {
  pending: { label: "Pendente", cls: "bg-slate-100 text-slate-600" },
  approved: { label: "Aprovado", cls: "bg-emerald-100 text-emerald-800" },
  reclassified: { label: "Reclassificado", cls: "bg-indigo-100 text-indigo-800" },
  false_positive: { label: "Falso Positivo", cls: "bg-rose-100 text-rose-800" },
};

export function ReviewPanel({
  findings,
  selectedFinding,
  taxonomy,
  defaultReviewerName,
  onSelectFinding,
  onFindingUpdated,
}: ReviewPanelProps) {
  const [reviewerName, setReviewerName] = useState(defaultReviewerName);
  const [correctedCode, setCorrectedCode] = useState<string>("");
  const [notes, setNotes] = useState<string>("");
  const [activeLearning, setActiveLearning] = useState<boolean>(true);
  const [saving, setSaving] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (selectedFinding) {
      setCorrectedCode(selectedFinding.corrected_class_code || selectedFinding.class_code);
      setNotes(selectedFinding.reviewer_notes || "");
      setActiveLearning(selectedFinding.eligible_for_active_learning ?? true);
      setError(null);
    }
  }, [selectedFinding]);

  async function handleAction(status: Exclude<ReviewStatus, "pending">) {
    if (!selectedFinding) return;
    setSaving(true);
    setError(null);
    try {
      const updated = await submitFindingReview(selectedFinding.id, {
        review_status: status,
        corrected_class_code: status === "reclassified" ? correctedCode : null,
        reviewer_name: reviewerName.trim() || "Eng. Revisor",
        reviewer_notes: notes.trim() || null,
        eligible_for_active_learning: activeLearning,
      });
      onFindingUpdated(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao salvar revisão.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="flex flex-col gap-4 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="flex items-center justify-between border-b border-slate-100 pb-3">
        <div className="flex items-center gap-2">
          <ClipboardCheck className="h-4 w-4 text-blue-600" />
          <h2 className="text-sm font-semibold text-slate-900">
            Auditoria & Revisão Técnica (HITL)
          </h2>
        </div>
        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600">
          {findings.length} {findings.length === 1 ? "achado" : "achados"}
        </span>
      </div>

      {/* Lista de achados da foto */}
      <div className="max-h-56 overflow-y-auto space-y-1.5 pr-1">
        {findings.length === 0 ? (
          <p className="rounded-lg border border-dashed border-slate-200 p-4 text-center text-xs text-slate-500">
            Nenhuma patologia acima do limiar mínimo nesta imagem (possível superfície saudável / Hard Negative).
          </p>
        ) : (
          findings.map((f) => {
            const active = selectedFinding?.id === f.id;
            const revMeta = REVIEW_STYLE[f.review_status];
            return (
              <button
                key={f.id}
                type="button"
                onClick={() => onSelectFinding(f)}
                className={`w-full rounded-lg border p-2.5 text-left transition ${
                  active
                    ? "border-blue-500 bg-blue-50/50 ring-1 ring-blue-500/20"
                    : "border-slate-200 hover:bg-slate-50"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-2 text-xs font-semibold text-slate-900">
                    <span
                      className="h-2.5 w-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: f.color_hex }}
                    />
                    {f.label_pt}
                  </span>
                  <span className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${revMeta.cls}`}>
                    {revMeta.label}
                  </span>
                </div>
                <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px] text-slate-600">
                  <span
                    className={`rounded border px-1.5 py-0.5 text-[10px] font-medium uppercase ${
                      SEVERITY_STYLE[f.severity] || SEVERITY_STYLE.low
                    }`}
                  >
                    {f.severity}
                  </span>
                  <span>Calibrada: {(f.confidence_calibrated * 100).toFixed(1)}%</span>
                  <span>Área: {(f.mask_area_ratio * 100).toFixed(2)}%</span>
                </div>
              </button>
            );
          })
        )}
      </div>

      {/* Formulário de revisão do achado selecionado */}
      {selectedFinding && (
        <div className="space-y-3 border-t border-slate-100 pt-3">
          <div className="rounded-lg bg-slate-50 p-3 text-xs space-y-1">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-slate-900">{selectedFinding.label_pt}</span>
              <span className="font-mono text-[11px] text-slate-500">{selectedFinding.class_code}</span>
            </div>
            <div className="grid grid-cols-2 gap-1 text-[11px] text-slate-600 pt-1">
              <span>Bruta: {(selectedFinding.confidence_raw * 100).toFixed(1)}%</span>
              <span>Calibrada: {(selectedFinding.confidence_calibrated * 100).toFixed(1)}%</span>
              <span>Zona: {selectedFinding.decision_zone}</span>
              <span>Modelo: {selectedFinding.model_version}</span>
            </div>
          </div>

          <div className="space-y-2">
            <label className="block text-xs font-medium text-slate-700">
              Engenheiro / Revisor
              <input
                type="text"
                value={reviewerName}
                onChange={(e) => setReviewerName(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-200 px-2.5 py-1.5 text-xs"
              />
            </label>

            <label className="block text-xs font-medium text-slate-700">
              Classe para reclassificação (Taxonomia v1)
              <select
                value={correctedCode}
                onChange={(e) => setCorrectedCode(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
              >
                {taxonomy.map((cls) => (
                  <option key={cls.code} value={cls.code}>
                    [{cls.id}] {cls.label_pt} ({cls.code})
                  </option>
                ))}
              </select>
            </label>

            <label className="block text-xs font-medium text-slate-700">
              Parecer técnico (incluído no BCF)
              <textarea
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Ex.: Fissura passiva em alvenaria de vedação, recomendar abertura em V e selante acrílico."
                className="mt-1 w-full rounded-md border border-slate-200 px-2.5 py-1.5 text-xs"
              />
            </label>

            <label className="flex items-center gap-2 text-xs text-slate-700">
              <input
                type="checkbox"
                checked={activeLearning}
                onChange={(e) => setActiveLearning(e.target.checked)}
                className="rounded border-slate-300 text-blue-600"
              />
              Enviar revisão para fila de Active Learning (Google Drive)
            </label>
          </div>

          {error && (
            <p className="rounded-md bg-rose-50 px-2.5 py-1.5 text-xs text-rose-700 border border-rose-200">
              {error}
            </p>
          )}

          <div className="grid grid-cols-3 gap-2 pt-1">
            <button
              type="button"
              disabled={saving}
              onClick={() => handleAction("approved")}
              className="inline-flex items-center justify-center gap-1 rounded-md bg-emerald-600 px-2.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              <Check className="h-3.5 w-3.5" />
              Aprovar
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => handleAction("reclassified")}
              className="inline-flex items-center justify-center gap-1 rounded-md bg-indigo-600 px-2.5 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Corrigir
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => handleAction("false_positive")}
              className="inline-flex items-center justify-center gap-1 rounded-md bg-rose-600 px-2.5 py-2 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
            >
              <XCircle className="h-3.5 w-3.5" />
              Falso +
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
