"use client";

import { useMemo, useState } from "react";
import { BookOpen, Camera, Clock, Search, UserCheck } from "lucide-react";
import {
  FRIENDLY_CATEGORIES,
  getFriendlyPathology,
  type FriendlyCategoryKey,
} from "@/lib/friendlyCopy";
import { OFFICIAL_TAXONOMY } from "@/lib/taxonomy";

interface PathologyGuidePanelProps {
  onStartPhotoWithContext: (suggestedSpace: string) => void;
}

const SEVERITY_CHIP: Record<string, { label: string; cls: string }> = {
  critical: {
    label: "Urgente",
    cls: "bg-red-50 text-red-800 border border-red-200",
  },
  high: {
    label: "Atenção alta",
    cls: "bg-amber-50 text-amber-900 border border-amber-200",
  },
  medium: {
    label: "Atenção moderada",
    cls: "bg-amber-50/70 text-amber-800 border border-amber-200",
  },
  low: {
    label: "Manutenção simples",
    cls: "bg-brand-50 text-brand-800 border border-brand-200",
  },
};

export function PathologyGuidePanel({ onStartPhotoWithContext }: PathologyGuidePanelProps) {
  const [category, setCategory] = useState<"all" | FriendlyCategoryKey>("all");
  const [query, setQuery] = useState("");
  const [expandedCode, setExpandedCode] = useState<string>("crack_structural");

  const items = useMemo(() => {
    const q = query.trim().toLowerCase();
    return OFFICIAL_TAXONOMY.map((tax) => ({
      tax,
      friendly: getFriendlyPathology(tax.code),
    })).filter(({ friendly }) => {
      if (category !== "all" && friendly.categoryKey !== category) return false;
      if (!q) return true;
      return (
        friendly.friendlyName.toLowerCase().includes(q) ||
        friendly.whatIsIt.toLowerCase().includes(q) ||
        friendly.commonSigns.some((s) => s.toLowerCase().includes(q))
      );
    });
  }, [category, query]);

  return (
    <div className="space-y-5">
      <div className="vistora-card p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-2xl space-y-1">
            <h3 className="flex items-center gap-2 text-lg font-bold text-ink">
              <BookOpen className="h-5 w-5 text-brand-600" />
              Guia Visual de Problemas no Imóvel
            </h3>
            <p className="text-sm text-ink-secondary">
              Entenda de forma clara os 16 tipos de problemas que a <strong>Íris</strong> identifica
              em paredes, tetos, pisos e fachadas — o que cada sinal significa e quem chamar.
            </p>
          </div>

          <div className="relative w-full sm:w-72">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" />
            <input
              id="guide-search-input"
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Buscar ex.: mofo, rachadura, piso oco..."
              className="vistora-input pl-10 py-2 text-sm"
            />
          </div>
        </div>

        {/* Filtros amigáveis por ambiente/categoria */}
        <div className="flex flex-wrap gap-2">
          {FRIENDLY_CATEGORIES.map((cat) => {
            const active = category === cat.key;
            return (
              <button
                key={cat.key}
                type="button"
                onClick={() => setCategory(cat.key)}
                className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
                  active
                    ? "bg-brand-600 text-white shadow-sm"
                    : "border border-canvas-line bg-canvas text-ink-secondary hover:bg-canvas-subtle"
                }`}
              >
                {cat.label}
              </button>
            );
          })}
        </div>
      </div>

      {items.length === 0 ? (
        <div className="vistora-card p-10 text-center text-sm text-ink-secondary">
          Nenhum item encontrado para &ldquo;{query}&rdquo;. Tente buscar por palavras do dia a dia
          como <em>trinca</em>, <em>goteira</em>, <em>tinta</em> ou <em>ferrugem</em>.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {items.map(({ tax, friendly }) => {
            const sev = SEVERITY_CHIP[tax.default_severity] ?? SEVERITY_CHIP.medium;
            const isOpen = expandedCode === tax.code;
            return (
              <div
                key={tax.code}
                className="vistora-card p-5 flex flex-col justify-between gap-3 hover:shadow-lift"
              >
                <div className="space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <span
                        className="h-3.5 w-3.5 shrink-0 rounded-full"
                        style={{ backgroundColor: tax.color_hex }}
                      />
                      <div>
                        <h4 className="text-base font-bold text-ink">{friendly.friendlyName}</h4>
                        <span className="text-xs text-ink-muted">{friendly.categoryLabel}</span>
                      </div>
                    </div>
                    <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-semibold ${sev.cls}`}>
                      {sev.label}
                    </span>
                  </div>

                  <p className="text-sm leading-relaxed text-ink-secondary">{friendly.whatIsIt}</p>

                  <div className="flex flex-wrap gap-1.5">
                    {friendly.commonSigns.map((sign, i) => (
                      <span
                        key={i}
                        className="rounded-lg bg-canvas px-2.5 py-1 text-xs text-ink-secondary"
                      >
                        Sinal comum: {sign}
                      </span>
                    ))}
                  </div>

                  {isOpen && (
                    <div className="mt-2 space-y-2.5 rounded-xl bg-canvas p-3.5 text-xs leading-relaxed text-ink">
                      <div>
                        <strong className="text-ink">Por que merece atenção:</strong>{" "}
                        <span className="text-ink-secondary">{friendly.whyItMatters}</span>
                      </div>
                      <div>
                        <strong className="text-ink">O que fazer:</strong>{" "}
                        <span className="text-ink-secondary">{friendly.whatToDo}</span>
                      </div>
                      <div className="flex flex-wrap items-center gap-4 pt-1 text-ink-secondary">
                        <span className="inline-flex items-center gap-1.5">
                          <UserCheck className="h-3.5 w-3.5 text-brand-600" />
                          <strong>Quem chamar:</strong> {friendly.whoToCall}
                        </span>
                        <span className="inline-flex items-center gap-1.5">
                          <Clock className="h-3.5 w-3.5 text-clay-600" />
                          <strong>Prazo:</strong> {friendly.suggestedTimeframe}
                        </span>
                      </div>
                    </div>
                  )}
                </div>

                <div className="flex items-center justify-between gap-2 border-t border-canvas-line pt-3">
                  <button
                    type="button"
                    onClick={() => setExpandedCode(isOpen ? "" : tax.code)}
                    className="text-xs font-semibold text-brand-700 hover:text-brand-800"
                  >
                    {isOpen ? "Recolher orientações" : "Ver o que fazer e quem chamar"}
                  </button>

                  <button
                    type="button"
                    onClick={() => onStartPhotoWithContext(friendly.categoryLabel)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-brand-50 px-3 py-1.5 text-xs font-semibold text-brand-800 hover:bg-brand-100"
                  >
                    <Camera className="h-3.5 w-3.5" />
                    Testar com foto
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
