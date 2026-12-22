"use client";

import { useEffect, useState } from "react";
import { Check, ClipboardCheck, RefreshCw, XCircle } from "lucide-react";
import type {
  CriticalityNBR16747,
  FindingRead,
  PathologyClass,
  PathologyOrigin,
  ReviewStatus,
} from "@/lib/types";

export interface ReviewSubmitPayload {
  reviewStatus: Exclude<ReviewStatus, "pending">;
  correctedClassCode?: string | null;
  reviewerName: string;
  reviewerNotes?: string | null;
  eligibleForActiveLearning: boolean;
  criticalityNbr16747: CriticalityNBR16747;
  pathologyOrigin: PathologyOrigin;
  gutGravity: number;
  gutUrgency: number;
  gutTendency: number;
  recommendedAction?: string | null;
}

interface ReviewPanelProps {
  findings: FindingRead[];
  selectedFinding: FindingRead | null;
  taxonomy: PathologyClass[];
  defaultReviewerName: string;
  onSelectFinding: (finding: FindingRead) => void;
  onSubmitReview: (findingId: string, payload: ReviewSubmitPayload) => Promise<void>;
}

const CRIT_STYLE: Record<CriticalityNBR16747, string> = {
  critico: "bg-red-100 text-red-800 border-red-200",
  regular: "bg-amber-100 text-amber-800 border-amber-200",
  minimo: "bg-sky-100 text-sky-800 border-sky-200",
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
  onSubmitReview,
}: ReviewPanelProps) {
  const [reviewerName, setReviewerName] = useState(defaultReviewerName);
  const [correctedCode, setCorrectedCode] = useState<string>("");
  const [criticality, setCriticality] = useState<CriticalityNBR16747>("regular");
  const [origin, setOrigin] = useState<PathologyOrigin>("endogena");
  const [gutG, setGutG] = useState<number>(3);
  const [gutU, setGutU] = useState<number>(3);
  const [gutT, setGutT] = useState<number>(2);
  const [recommendedAction, setRecommendedAction] = useState<string>("");
  const [notes, setNotes] = useState<string>("");
  const [activeLearning, setActiveLearning] = useState<boolean>(true);
  const [saving, setSaving] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setReviewerName(defaultReviewerName);
  }, [defaultReviewerName]);

  useEffect(() => {
    if (selectedFinding) {
      setCorrectedCode(selectedFinding.corrected_class_code || selectedFinding.class_code);
      setCriticality(selectedFinding.criticality_nbr16747);
      setOrigin(selectedFinding.pathology_origin);
      setGutG(selectedFinding.gut_gravity);
      setGutU(selectedFinding.gut_urgency);
      setGutT(selectedFinding.gut_tendency);
      setRecommendedAction(selectedFinding.recommended_action || "");
      setNotes(selectedFinding.reviewer_notes || "");
      setActiveLearning(selectedFinding.eligible_for_active_learning ?? true);
      setError(null);
    }
  }, [selectedFinding]);

  const liveGutScore = gutG * gutU * gutT;

  async function handleAction(status: Exclude<ReviewStatus, "pending">) {
    if (!selectedFinding) return;
    setSaving(true);
    setError(null);
    try {
      await onSubmitReview(selectedFinding.id, {
        reviewStatus: status,
        correctedClassCode: status === "reclassified" ? correctedCode : null,
        reviewerName: reviewerName.trim() || "Eng. Revisor",
        reviewerNotes: notes.trim() || null,
        eligibleForActiveLearning: activeLearning,
        criticalityNbr16747: criticality,
        pathologyOrigin: origin,
        gutGravity: gutG,
        gutUrgency: gutU,
        gutTendency: gutT,
        recommendedAction: recommendedAction.trim() || null,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao salvar revisão.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
        <div className="flex items-center gap-2">
          <ClipboardCheck className="h-4 w-4 text-blue-600" />
          <h2 className="text-sm font-semibold text-slate-900">Auditoria NBR 16747 & HITL</h2>
        </div>
        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600">
          {findings.length} {findings.length === 1 ? "achado" : "achados"}
        </span>
      </div>

      {/* Lista de achados da foto */}
      <div className="max-h-44 overflow-y-auto space-y-1.5 pr-1">
        {findings.length === 0 ? (
          <p className="rounded-lg border border-dashed border-slate-200 p-4 text-center text-xs text-slate-500">
            Nenhuma patologia acima do limiar mínimo nesta imagem (possível superfície saudável).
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
                className={`w-full rounded-lg border p-2 text-left transition ${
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
                <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-600">
                  <span
                    className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold uppercase ${
                      CRIT_STYLE[f.criticality_nbr16747]
                    }`}
                  >
                    {f.criticality_nbr16747}
                  </span>
                  <span className="rounded bg-slate-900 px-1.5 py-0.5 font-mono text-[10px] font-bold text-white">
                    GUT {f.gut_score}
                  </span>
                  <span>Calib.: {(f.confidence_calibrated * 100).toFixed(0)}%</span>
                </div>
              </button>
            );
          })
        )}
      </div>

      {/* Formulário normativo ABNT NBR 16747 + Revisão HITL */}
      {selectedFinding && (
        <div className="space-y-2.5 border-t border-slate-100 pt-3">
          <div className="rounded-lg bg-slate-50 p-2.5 text-xs space-y-1">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-slate-900">{selectedFinding.label_pt}</span>
              <span className="font-mono text-[10px] text-slate-500">{selectedFinding.class_code}</span>
            </div>
            <div className="grid grid-cols-2 gap-1 text-[11px] text-slate-600">
              <span>Bruta: {(selectedFinding.confidence_raw * 100).toFixed(1)}%</span>
              <span>Calibrada: {(selectedFinding.confidence_calibrated * 100).toFixed(1)}%</span>
              <span>Zona: {selectedFinding.decision_zone}</span>
              <span>Área: {(selectedFinding.mask_area_ratio * 100).toFixed(2)}%</span>
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-2.5 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-700">
                ABNT NBR 16747 · Matriz GUT
              </span>
              <span
                className={`rounded-md px-2 py-0.5 font-mono text-xs font-bold text-white ${
                  liveGutScore >= 60
                    ? "bg-red-600"
                    : liveGutScore >= 20
                      ? "bg-amber-500"
                      : "bg-emerald-600"
                }`}
              >
                GUT = {liveGutScore}
              </span>
            </div>

            <div className="grid grid-cols-3 gap-1.5">
              <label className="block text-[10px] font-semibold text-slate-600">
                Gravidade (G)
                <select
                  value={gutG}
                  onChange={(e) => setGutG(Number(e.target.value))}
                  className="mt-0.5 w-full rounded border border-slate-200 bg-white px-1.5 py-1 text-xs"
                >
                  {[1, 2, 3, 4, 5].map((n) => (
                    <option key={n} value={n}>{n}</option>
                  ))}
                </select>
              </label>
              <label className="block text-[10px] font-semibold text-slate-600">
                Urgência (U)
                <select
                  value={gutU}
                  onChange={(e) => setGutU(Number(e.target.value))}
                  className="mt-0.5 w-full rounded border border-slate-200 bg-white px-1.5 py-1 text-xs"
                >
                  {[1, 2, 3, 4, 5].map((n) => (
                    <option key={n} value={n}>{n}</option>
                  ))}
                </select>
              </label>
              <label className="block text-[10px] font-semibold text-slate-600">
                Tendência (T)
                <select
                  value={gutT}
                  onChange={(e) => setGutT(Number(e.target.value))}
                  className="mt-0.5 w-full rounded border border-slate-200 bg-white px-1.5 py-1 text-xs"
                >
                  {[1, 2, 3, 4, 5].map((n) => (
                    <option key={n} value={n}>{n}</option>
                  ))}
                </select>
              </label>
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              <label className="block text-[10px] font-semibold text-slate-600">
                Criticidade NBR 16747
                <select
                  value={criticality}
                  onChange={(e) => setCriticality(e.target.value as CriticalityNBR16747)}
                  className="mt-0.5 w-full rounded border border-slate-200 bg-white px-1.5 py-1 text-xs"
                >
                  <option value="critico">Crítico</option>
                  <option value="regular">Regular</option>
                  <option value="minimo">Mínimo</option>
                </select>
              </label>
              <label className="block text-[10px] font-semibold text-slate-600">
                Origem da Anomalia
                <select
                  value={origin}
                  onChange={(e) => setOrigin(e.target.value as PathologyOrigin)}
                  className="mt-0.5 w-full rounded border border-slate-200 bg-white px-1.5 py-1 text-xs"
                >
                  <option value="endogena">Endógena (Proj./Exec.)</option>
                  <option value="exogena">Exógena (Clima/Terc.)</option>
                  <option value="natural">Natural (Envelhec.)</option>
                  <option value="funcional">Funcional (Uso/Manut.)</option>
                </select>
              </label>
            </div>
          </div>

          <div className="space-y-2">
            <label className="block text-xs font-medium text-slate-700">
              Engenheiro / Revisor
              <input
                type="text"
                maxLength={120}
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
              Ação Recomendada (NBR 16747)
              <input
                type="text"
                maxLength={600}
                value={recommendedAction}
                onChange={(e) => setRecommendedAction(e.target.value)}
                placeholder="Ex.: Recuperação estrutural com injeção epóxi em 48h"
                className="mt-1 w-full rounded-md border border-slate-200 px-2.5 py-1.5 text-xs"
              />
            </label>

            <label className="block text-xs font-medium text-slate-700">
              Parecer técnico (incluído no BCF)
              <textarea
                rows={2}
                maxLength={2000}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Ex.: Fissura ativa 0.4mm em pilar de concreto armado."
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
              Marcar revisão para fila de Active Learning (próximo treino)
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
