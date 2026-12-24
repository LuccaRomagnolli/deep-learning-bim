"use client";

import { useEffect, useState } from "react";
import {
  Camera,
  Database,
  Download,
  ExternalLink,
  FileJson,
  FolderOpen,
  Sparkles,
  Trash2,
} from "lucide-react";
import {
  BRAZILIAN_FINISHING_CODES,
  TARGET_MIN_PER_CLASS,
  computeActiveLearningStats,
  downloadCocoSegZip,
  downloadHitlBundleJson,
} from "@/lib/activeLearningExport";
import { getFriendlyPathology } from "@/lib/friendlyCopy";
import {
  clearOriginal4kVault,
  exportOriginals4kZip,
  listOriginal4kMetas,
  type Original4kMeta,
} from "@/lib/offlineStorage";
import { OFFICIAL_TAXONOMY } from "@/lib/taxonomy";
import type { InspectionRead } from "@/lib/types";

interface ActiveLearningPanelProps {
  inspections: InspectionRead[];
  onJumpToDrawMode: () => void;
}

const DRIVE_STAGING_URL =
  "https://drive.google.com/drive/folders/1hQCC8faso7QIY2l_UKcYUAjWgOjvpEpp";
const DRIVE_PROPRIETARY_4K_URL =
  "https://drive.google.com/drive/folders/16bLXbUWy8UOPEFhj7lN-tbjPyke03YjQ";

export function ActiveLearningPanel({
  inspections,
  onJumpToDrawMode,
}: ActiveLearningPanelProps) {
  const [exportMsg, setExportMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [originals4k, setOriginals4k] = useState<Original4kMeta[]>([]);

  async function refreshOriginals() {
    setOriginals4k(await listOriginal4kMetas());
  }

  useEffect(() => {
    void refreshOriginals();
  }, [inspections]);

  const stats = computeActiveLearningStats(inspections);
  const finishingClasses = OFFICIAL_TAXONOMY.filter((c) =>
    BRAZILIAN_FINISHING_CODES.has(c.code)
  );
  const otherClasses = OFFICIAL_TAXONOMY.filter(
    (c) => !BRAZILIAN_FINISHING_CODES.has(c.code)
  );

  const total4kMb = Number(
    (originals4k.reduce((acc, r) => acc + r.sizeBytes, 0) / (1024 * 1024)).toFixed(2)
  );

  async function handleExportZip() {
    setBusy(true);
    setExportMsg(null);
    try {
      const count = await downloadCocoSegZip(inspections);
      setExportMsg(
        count > 0
          ? `Pacote de imagens revisadas (.zip) gerado com ${count} foto(s) pronta(s) para envio ao Google Drive!`
          : "Nenhuma confirmação salva para treinamento ainda. Confirme ou marque problemas na aba Diagnóstico por Foto."
      );
    } finally {
      setBusy(false);
    }
  }

  function handleExportJson() {
    const count = downloadHitlBundleJson(inspections);
    setExportMsg(
      count > 0
        ? `Arquivo de revisões (.json) exportado com ${count} item(ns).`
        : "Nenhum item revisado ainda."
    );
  }

  async function handleExport4kZip() {
    setBusy(true);
    setExportMsg(null);
    try {
      const res = await exportOriginals4kZip();
      setExportMsg(
        res.count > 0
          ? `Fotos em alta resolução exportadas (${res.count} fotos · ${res.totalMb} MB)!`
          : "Nenhuma foto original arquivada neste aparelho ainda."
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleClear4k() {
    await clearOriginal4kVault();
    await refreshOriginals();
    setExportMsg("Arquivo local de fotos originais limpo.");
  }

  return (
    <div className="space-y-4">
      <div className="vistora-card p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="max-w-2xl space-y-1">
            <h3 className="flex items-center gap-2 text-base font-bold text-ink">
              <Database className="h-4 w-4 text-brand-600" />
              Aprimoramento da Íris com Fotos Brasileiras
            </h3>
            <p className="text-xs leading-relaxed text-ink-secondary">
              As confirmações e correções feitas nas vistorias podem ser exportadas para ensinar a
              Íris a reconhecer cada vez melhor acabamentos, pisos, pinturas e revestimentos do
              Brasil.
            </p>
          </div>

          <button
            type="button"
            onClick={onJumpToDrawMode}
            className="vistora-btn-primary py-2 text-xs"
          >
            <Sparkles className="h-3.5 w-3.5" />
            Marcar novo exemplo na foto
          </button>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-xl bg-canvas p-3">
            <div className="text-xs text-ink-secondary">Exemplos confirmados</div>
            <div className="mt-0.5 text-xl font-bold text-ink">{stats.totalEligibleFindings}</div>
          </div>
          <div className="rounded-xl bg-brand-50 p-3">
            <div className="text-xs text-brand-800">Acabamentos e pisos</div>
            <div className="mt-0.5 text-xl font-bold text-brand-900">
              {stats.finishingAnnotationsCount}
            </div>
          </div>
          <div className="rounded-xl bg-canvas p-3">
            <div className="text-xs text-ink-secondary">Imóveis distintos</div>
            <div className="mt-0.5 text-xl font-bold text-ink">{stats.uniqueSites}</div>
          </div>
          <div className="rounded-xl bg-canvas p-3">
            <div className="text-xs text-ink-secondary">Fotos originais salvas</div>
            <div className="mt-0.5 text-xl font-bold text-ink">
              {originals4k.length}{" "}
              <span className="text-xs font-normal text-ink-muted">({total4kMb} MB)</span>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleExportZip()}
            className="vistora-btn-primary py-2 text-xs"
          >
            <Download className="h-3.5 w-3.5" />
            {busy ? "Preparando..." : "Baixar pacote para treinamento (.zip)"}
          </button>

          <button
            type="button"
            onClick={handleExportJson}
            className="vistora-btn-secondary py-2 text-xs"
          >
            <FileJson className="h-3.5 w-3.5 text-brand-600" />
            Exportar revisões (.json)
          </button>

          <a
            href={DRIVE_STAGING_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="vistora-btn-secondary py-2 text-xs"
          >
            <FolderOpen className="h-3.5 w-3.5 text-brand-600" />
            Pasta de revisões no Google Drive
            <ExternalLink className="h-3 w-3 text-ink-muted" />
          </a>
        </div>

        {exportMsg && (
          <div className="rounded-xl border border-brand-200 bg-brand-50 px-3.5 py-2.5 text-xs text-brand-900">
            {exportMsg}
          </div>
        )}
      </div>

      {/* Fotos Originais sem perda */}
      <div className="vistora-card p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="max-w-xl space-y-0.5">
            <h4 className="flex items-center gap-2 text-sm font-bold text-ink">
              <Camera className="h-4 w-4 text-brand-600" />
              Fotos Originais em Alta Resolução neste Aparelho
            </h4>
            <p className="text-xs text-ink-secondary">
              Cópias sem compressão das fotos enviadas, prontas para backup completo no Google
              Drive.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={busy || originals4k.length === 0}
              onClick={() => void handleExport4kZip()}
              className="vistora-btn-secondary py-1.5 text-xs"
            >
              <Download className="h-3.5 w-3.5 text-brand-600" />
              Baixar originais ({total4kMb} MB)
            </button>
            <a
              href={DRIVE_PROPRIETARY_4K_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="vistora-btn-secondary py-1.5 text-xs"
            >
              <FolderOpen className="h-3.5 w-3.5 text-brand-600" />
              Abrir Drive
              <ExternalLink className="h-3 w-3 text-ink-muted" />
            </a>
            {originals4k.length > 0 && (
              <button
                type="button"
                onClick={() => void handleClear4k()}
                className="inline-flex items-center gap-1 rounded-xl border border-red-200 bg-white px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Limpar
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Progresso por categoria em linguagem amigável */}
      <div className="vistora-card p-5 space-y-4">
        <div>
          <h4 className="text-sm font-bold text-ink">Exemplos coletados por tipo de problema</h4>
          <p className="text-xs text-ink-secondary">
            Meta sugerida para novas rodadas de evolução da Íris: {TARGET_MIN_PER_CLASS} exemplos
            confirmados de cada tipo.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {[...finishingClasses, ...otherClasses].map((cls) => {
            const count = stats.perClassCounts[cls.code] || 0;
            const pct = Math.min(100, Math.round((count / TARGET_MIN_PER_CLASS) * 100));
            const friendly = getFriendlyPathology(cls.code);
            return (
              <div key={cls.code} className="space-y-1 rounded-xl bg-canvas p-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="flex items-center gap-2 font-semibold text-ink">
                    <span
                      className="h-2.5 w-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: cls.color_hex }}
                    />
                    {friendly.friendlyName}
                  </span>
                  <span className="text-ink-secondary font-medium">
                    {count} / {TARGET_MIN_PER_CLASS}
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-canvas-line">
                  <div
                    className="h-full rounded-full transition-all"
                    style={{
                      width: `${Math.max(count > 0 ? 4 : 0, pct)}%`,
                      backgroundColor: cls.color_hex,
                    }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
