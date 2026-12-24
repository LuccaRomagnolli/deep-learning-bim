"use client";

import { useEffect, useState } from "react";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronDown,
  Clock,
  RefreshCw,
  Sparkles,
  UserCheck,
  Wrench,
  XCircle,
} from "lucide-react";
import {
  FRIENDLY_CATEGORIES,
  getFriendlyConfidence,
  getFriendlyPathology,
  getFriendlyReviewBadge,
  getFriendlyUrgency,
} from "@/lib/friendlyCopy";
import { getTaxonomyByCode, nbr16747Defaults } from "@/lib/taxonomy";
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

  const [showReclassifyPicker, setShowReclassifyPicker] = useState<boolean>(false);
  const [showEngineerDetails, setShowEngineerDetails] = useState<boolean>(false);
  const [saving, setSaving] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setReviewerName(defaultReviewerName);
  }, [defaultReviewerName]);

  useEffect(() => {
    if (selectedFinding) {
      const code = selectedFinding.corrected_class_code || selectedFinding.class_code;
      const friendly = getFriendlyPathology(code);
      setCorrectedCode(code);
      setCriticality(selectedFinding.criticality_nbr16747);
      setOrigin(selectedFinding.pathology_origin);
      setGutG(selectedFinding.gut_gravity);
      setGutU(selectedFinding.gut_urgency);
      setGutT(selectedFinding.gut_tendency);
      setRecommendedAction(selectedFinding.recommended_action || friendly.whatToDo);
      setNotes(selectedFinding.reviewer_notes || "");
      setActiveLearning(selectedFinding.eligible_for_active_learning ?? true);
      setShowReclassifyPicker(false);
      setError(null);
    }
  }, [selectedFinding]);

  function handleSelectNewClass(newCode: string) {
    setCorrectedCode(newCode);
    const tax = getTaxonomyByCode(newCode);
    const defaults = nbr16747Defaults(tax.default_severity, tax.group);
    const friendly = getFriendlyPathology(newCode);
    setCriticality(defaults.criticality);
    setOrigin(defaults.origin);
    setGutG(defaults.g);
    setGutU(defaults.u);
    setGutT(defaults.t);
    setRecommendedAction(friendly.whatToDo);
  }

  async function handleAction(status: Exclude<ReviewStatus, "pending">) {
    if (!selectedFinding) return;
    setSaving(true);
    setError(null);
    try {
      await onSubmitReview(selectedFinding.id, {
        reviewStatus: status,
        correctedClassCode: status === "reclassified" ? correctedCode : null,
        reviewerName: reviewerName.trim() || "Responsável pela vistoria",
        reviewerNotes: notes.trim() || null,
        eligibleForActiveLearning: activeLearning,
        criticalityNbr16747: criticality,
        pathologyOrigin: origin,
        gutGravity: gutG,
        gutUrgency: gutU,
        gutTendency: gutT,
        recommendedAction: recommendedAction.trim() || null,
      });
      setShowReclassifyPicker(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Não foi possível salvar sua confirmação.");
    } finally {
      setSaving(false);
    }
  }

  const activeFindingsCount = findings.filter((f) => f.review_status !== "false_positive").length;
  const activeCode = selectedFinding
    ? selectedFinding.corrected_class_code || selectedFinding.class_code
    : "";
  const friendlyInfo = selectedFinding ? getFriendlyPathology(activeCode) : null;
  const urgencyMeta = selectedFinding ? getFriendlyUrgency(selectedFinding) : null;
  const confidenceMeta = selectedFinding ? getFriendlyConfidence(selectedFinding) : null;

  return (
    <div className="vistora-card p-5 flex flex-col gap-4">
      {/* Cabeçalho da análise da Íris */}
      <div className="flex items-center justify-between border-b border-canvas-line pb-3">
        <div className="flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-brand-600" />
          <h2 className="text-sm font-bold text-ink">O que a Íris encontrou</h2>
        </div>
        <span className="rounded-full bg-canvas px-2.5 py-0.5 text-xs font-semibold text-ink-secondary">
          {activeFindingsCount === 0
            ? "Nenhum alerta"
            : `${activeFindingsCount} ${activeFindingsCount === 1 ? "ponto" : "pontos"}`}
        </span>
      </div>

      {/* Lista de pontos encontrados nesta foto */}
      {findings.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-canvas-line bg-canvas p-6 text-center space-y-2">
          <CheckCircle2 className="mx-auto h-7 w-7 text-brand-600" />
          <p className="text-sm font-bold text-ink">Superfície aparentemente saudável</p>
          <p className="text-xs leading-relaxed text-ink-secondary">
            A Íris não identificou trincas, infiltrações ou falhas evidentes nesta imagem. Se você
            notou algum detalhe, clique em <strong>Marcar outro ponto</strong> acima da foto.
          </p>
        </div>
      ) : (
        <div className="max-h-40 overflow-y-auto space-y-1.5 pr-1">
          {findings.map((f) => {
            const active = selectedFinding?.id === f.id;
            const fInfo = getFriendlyPathology(f.corrected_class_code || f.class_code);
            const urg = getFriendlyUrgency(f);
            const rev = getFriendlyReviewBadge(f.review_status);
            return (
              <button
                key={f.id}
                type="button"
                onClick={() => onSelectFinding(f)}
                className={`w-full rounded-xl border p-2.5 text-left transition ${
                  active
                    ? "border-brand-600 bg-brand-50/70"
                    : "border-canvas-line hover:bg-canvas"
                } ${f.review_status === "false_positive" ? "opacity-55" : ""}`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-2 text-xs font-bold text-ink">
                    <span
                      className="h-2.5 w-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: f.color_hex }}
                    />
                    {fInfo.friendlyName}
                  </span>
                  <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${urg.badgeCls}`}>
                    {urg.label}
                  </span>
                </div>
                <div className="mt-1 flex items-center justify-between text-[11px] text-ink-muted">
                  <span>{fInfo.categoryLabel}</span>
                  <span className={`rounded-full px-2 py-0.2 text-[10px] font-medium ${rev.cls}`}>
                    {rev.label}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* Cartão explicativo em linguagem simples do item selecionado */}
      {selectedFinding && friendlyInfo && urgencyMeta && confidenceMeta && (
        <div className="space-y-4 border-t border-canvas-line pt-4">
          <div className="space-y-2">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <span className="text-xs font-medium text-ink-muted">
                  {friendlyInfo.categoryLabel}
                </span>
                <h3 className="text-base font-extrabold text-ink">{friendlyInfo.friendlyName}</h3>
              </div>
              <span className={`rounded-full px-3 py-1 text-xs font-bold ${urgencyMeta.badgeCls}`}>
                {urgencyMeta.label}
              </span>
            </div>

            <div className="flex items-center gap-1.5 text-xs text-ink-secondary">
              {confidenceMeta.needsHumanCheck ? (
                <AlertCircle className="h-3.5 w-3.5 text-amber-600 shrink-0" />
              ) : (
                <CheckCircle2 className="h-3.5 w-3.5 text-brand-600 shrink-0" />
              )}
              <span>{confidenceMeta.headline}</span>
            </div>
          </div>

          {/* 3 blocos humanos: O que é / Por que importa / O que fazer */}
          <div className="rounded-2xl bg-canvas p-4 space-y-3 text-xs leading-relaxed">
            <div>
              <p className="font-bold text-ink">O que é isso?</p>
              <p className="text-ink-secondary mt-0.5">{friendlyInfo.whatIsIt}</p>
            </div>

            <div>
              <p className="font-bold text-ink">Por que merece atenção?</p>
              <p className="text-ink-secondary mt-0.5">{friendlyInfo.whyItMatters}</p>
            </div>

            <div className="border-t border-canvas-line pt-2.5">
              <p className="flex items-center gap-1.5 font-bold text-brand-800">
                <Wrench className="h-3.5 w-3.5 text-brand-600" />
                O que fazer agora
              </p>
              <p className="text-ink mt-0.5">{recommendedAction || friendlyInfo.whatToDo}</p>

              <div className="mt-2.5 flex flex-wrap gap-x-4 gap-y-1.5 text-[11px] text-ink-secondary">
                <span className="inline-flex items-center gap-1">
                  <UserCheck className="h-3.5 w-3.5 text-brand-600" />
                  <strong>Profissional:</strong> {friendlyInfo.whoToCall}
                </span>
                <span className="inline-flex items-center gap-1">
                  <Clock className="h-3.5 w-3.5 text-clay-600" />
                  <strong>Prazo:</strong> {friendlyInfo.suggestedTimeframe}
                </span>
              </div>
            </div>
          </div>

          {/* Seletor amigável caso o usuário queira mudar o tipo de problema */}
          {showReclassifyPicker && (
            <div className="rounded-2xl border border-brand-200 bg-brand-50/70 p-3.5 space-y-2.5">
              <label className="block text-xs font-bold text-brand-900">
                Qual problema descreve melhor o que aparece na foto?
                <select
                  value={correctedCode}
                  onChange={(e) => handleSelectNewClass(e.target.value)}
                  className="vistora-input mt-1.5 py-2 text-xs font-medium"
                >
                  {FRIENDLY_CATEGORIES.filter((c) => c.key !== "all").map((cat) => (
                    <optgroup key={cat.key} label={cat.label}>
                      {taxonomy
                        .filter((t) => getFriendlyPathology(t.code).categoryKey === cat.key)
                        .map((cls) => (
                          <option key={cls.code} value={cls.code}>
                            {getFriendlyPathology(cls.code).friendlyName}
                          </option>
                        ))}
                    </optgroup>
                  ))}
                </select>
              </label>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowReclassifyPicker(false)}
                  className="rounded-xl border border-canvas-line bg-white px-3 py-1.5 text-xs font-medium text-ink"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleAction("reclassified")}
                  className="rounded-xl bg-brand-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-brand-700 disabled:opacity-50"
                >
                  Salvar novo diagnóstico
                </button>
              </div>
            </div>
          )}

          {/* Campo simples de observação */}
          <label className="block text-xs font-semibold text-ink">
            Adicionar observação sobre o local (opcional)
            <textarea
              rows={2}
              maxLength={2000}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Ex.: Mancha aumenta quando chove forte; fica atrás do armário..."
              className="vistora-input mt-1.5 py-2 text-xs"
            />
          </label>

          {error && (
            <p className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
              {error}
            </p>
          )}

          {/* Botões claros de confirmação em 1 toque */}
          <div className="space-y-2">
            <button
              id="confirm-finding-btn"
              type="button"
              disabled={saving}
              onClick={() => void handleAction("approved")}
              className="vistora-btn-primary w-full py-2.5 text-xs"
            >
              <Check className="h-4 w-4" />
              Confirmar diagnóstico
            </button>

            <div className="grid grid-cols-2 gap-2">
              <button
                id="change-type-btn"
                type="button"
                disabled={saving}
                onClick={() => setShowReclassifyPicker((v) => !v)}
                className="vistora-btn-secondary py-2 text-xs"
              >
                <RefreshCw className="h-3.5 w-3.5 text-brand-600" />
                Corrigir tipo
              </button>

              <button
                id="dismiss-finding-btn"
                type="button"
                disabled={saving}
                onClick={() => void handleAction("false_positive")}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-canvas-line bg-white px-3 py-2 text-xs font-medium text-ink-secondary transition hover:border-red-200 hover:bg-red-50 hover:text-red-800 disabled:opacity-50"
              >
                <XCircle className="h-3.5 w-3.5" />
                Não é problema
              </button>
            </div>
          </div>

          {/* Acordeão técnico opcional (esconde GUT/ABNT/Active Learning do usuário comum) */}
          <div className="border-t border-canvas-line pt-2.5">
            <button
              type="button"
              onClick={() => setShowEngineerDetails((v) => !v)}
              className="inline-flex w-full items-center justify-between text-xs font-medium text-ink-muted hover:text-ink"
            >
              <span>Ajustes técnicos de engenharia (opcional)</span>
              <ChevronDown
                className={`h-3.5 w-3.5 transition-transform ${
                  showEngineerDetails ? "rotate-180" : ""
                }`}
              />
            </button>

            {showEngineerDetails && (
              <div className="mt-3 space-y-2.5 rounded-xl border border-canvas-line bg-canvas p-3 text-xs">
                <div className="grid grid-cols-3 gap-2">
                  <label className="block text-[11px] font-medium text-ink-secondary">
                    Gravidade (1–5)
                    <select
                      value={gutG}
                      onChange={(e) => setGutG(Number(e.target.value))}
                      className="mt-1 w-full rounded-lg border border-canvas-line bg-white px-2 py-1 text-xs"
                    >
                      {[1, 2, 3, 4, 5].map((n) => (
                        <option key={n} value={n}>
                          {n}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="block text-[11px] font-medium text-ink-secondary">
                    Urgência (1–5)
                    <select
                      value={gutU}
                      onChange={(e) => setGutU(Number(e.target.value))}
                      className="mt-1 w-full rounded-lg border border-canvas-line bg-white px-2 py-1 text-xs"
                    >
                      {[1, 2, 3, 4, 5].map((n) => (
                        <option key={n} value={n}>
                          {n}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="block text-[11px] font-medium text-ink-secondary">
                    Tendência (1–5)
                    <select
                      value={gutT}
                      onChange={(e) => setGutT(Number(e.target.value))}
                      className="mt-1 w-full rounded-lg border border-canvas-line bg-white px-2 py-1 text-xs"
                    >
                      {[1, 2, 3, 4, 5].map((n) => (
                        <option key={n} value={n}>
                          {n}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <label className="block text-[11px] font-medium text-ink-secondary">
                    Grau de risco (NBR 16747)
                    <select
                      value={criticality}
                      onChange={(e) => setCriticality(e.target.value as CriticalityNBR16747)}
                      className="mt-1 w-full rounded-lg border border-canvas-line bg-white px-2 py-1 text-xs"
                    >
                      <option value="critico">Crítico</option>
                      <option value="regular">Regular</option>
                      <option value="minimo">Mínimo</option>
                    </select>
                  </label>
                  <label className="block text-[11px] font-medium text-ink-secondary">
                    Origem provável
                    <select
                      value={origin}
                      onChange={(e) => setOrigin(e.target.value as PathologyOrigin)}
                      className="mt-1 w-full rounded-lg border border-canvas-line bg-white px-2 py-1 text-xs"
                    >
                      <option value="endogena">Da construção / estrutura</option>
                      <option value="exogena">Agente externo / chuva</option>
                      <option value="natural">Desgaste natural</option>
                      <option value="funcional">Uso / manutenção</option>
                    </select>
                  </label>
                </div>

                <label className="block text-[11px] font-medium text-ink-secondary">
                  Orientação personalizada para o relatório
                  <input
                    type="text"
                    maxLength={600}
                    value={recommendedAction}
                    onChange={(e) => setRecommendedAction(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-canvas-line bg-white px-2.5 py-1.5 text-xs"
                  />
                </label>

                <label className="block text-[11px] font-medium text-ink-secondary">
                  Responsável pela conferência
                  <input
                    type="text"
                    maxLength={120}
                    value={reviewerName}
                    onChange={(e) => setReviewerName(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-canvas-line bg-white px-2.5 py-1.5 text-xs"
                  />
                </label>

                <label className="flex items-center gap-2 pt-1 text-[11px] text-ink-secondary">
                  <input
                    type="checkbox"
                    checked={activeLearning}
                    onChange={(e) => setActiveLearning(e.target.checked)}
                    className="rounded border-canvas-line text-brand-600"
                  />
                  Usar esta confirmação para aprimorar o aprendizado da Íris
                </label>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
