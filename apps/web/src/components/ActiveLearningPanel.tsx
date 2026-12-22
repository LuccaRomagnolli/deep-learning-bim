"use client";

import { useEffect, useState } from "react";
import {
  Camera,
  CheckCircle2,
  ClipboardCheck,
  Database,
  Download,
  ExternalLink,
  FileJson,
  FolderOpen,
  ShieldCheck,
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
          ? `Pacote COCO-Seg (.zip) gerado com ${count} imagem(ns) auditada(s)! Envie para 02_annotations_staging no Google Drive.`
          : "Nenhuma imagem revisada com 'Elegível para Active Learning' encontrada ainda. Aprove ou desenhe achados na aba Inspeção 2D."
      );
    } finally {
      setBusy(false);
    }
  }

  function handleExportJson() {
    const count = downloadHitlBundleJson(inspections);
    setExportMsg(
      count > 0
        ? `Lote HITL (.json) exportado com ${count} achado(s) revisado(s) para o comando CLI 'export-hitl'.`
        : "Nenhum achado revisado ainda. Salve uma revisão ou anotação manual na aba Inspeção 2D."
    );
  }

  async function handleExport4kZip() {
    setBusy(true);
    setExportMsg(null);
    try {
      const res = await exportOriginals4kZip();
      setExportMsg(
        res.count > 0
          ? `Pacote 4K sem perda gerado (${res.count} fotos · ${res.totalMb} MB)! Envie para 01_raw_sources/proprietary_batches no Google Drive (5 TB).`
          : "Nenhuma foto original 4K arquivada neste dispositivo ainda. Ao enviar fotos na aba Inspeção 2D, o original sem perda é guardado automaticamente aqui."
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleClear4k() {
    await clearOriginal4kVault();
    await refreshOriginals();
    setExportMsg("Cofre local de originais 4K limpo com sucesso.");
  }

  return (
    <div className="space-y-4">
      {/* Resumo & Ações de Exportação */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900">
              <Database className="h-4 w-4 text-emerald-600" />
              Coleta Proprietária Brasileira & Active Learning (NBR 15575 / NBR 16747)
            </h3>
            <p className="text-xs text-slate-500">
              Construa um dataset brasileiro de altíssima precisão para acabamentos, pisos, pinturas,
              rejuntes, esquadrias e revestimentos — exportando direto para o seu Google Drive (5 TB).
            </p>
          </div>

          <button
            type="button"
            onClick={onJumpToDrawMode}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
          >
            <Sparkles className="h-3.5 w-3.5" />
            Desenhar Novo Defeito BR na Foto
          </button>
        </div>

        {/* KPIs */}
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5">
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5">
            <div className="text-[10px] font-semibold uppercase text-slate-500">
              Amostras Elegíveis
            </div>
            <div className="mt-0.5 text-lg font-bold text-slate-900">
              {stats.totalEligibleFindings}
            </div>
          </div>
          <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 p-2.5">
            <div className="text-[10px] font-semibold uppercase text-emerald-700">
              Acabamentos BR
            </div>
            <div className="mt-0.5 text-lg font-bold text-emerald-900">
              {stats.finishingAnnotationsCount}
            </div>
          </div>
          <div className="rounded-lg border border-blue-200 bg-blue-50/70 p-2.5">
            <div className="text-[10px] font-semibold uppercase text-blue-700">
              Hard Negatives Verif.
            </div>
            <div className="mt-0.5 text-lg font-bold text-blue-900">
              {stats.verifiedHardNegativeImages}
            </div>
          </div>
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5">
            <div className="text-[10px] font-semibold uppercase text-slate-500">
              Obras Únicas (Anti-Leak)
            </div>
            <div className="mt-0.5 text-lg font-bold text-slate-900">{stats.uniqueSites}</div>
          </div>
          <div className="rounded-lg border border-indigo-200 bg-indigo-50/70 p-2.5">
            <div className="text-[10px] font-semibold uppercase text-indigo-700">
              Originais 4K (Drive)
            </div>
            <div className="mt-0.5 text-lg font-bold text-indigo-900">
              {originals4k.length}{" "}
              <span className="text-[11px] font-normal text-indigo-700">({total4kMb} MB)</span>
            </div>
          </div>
        </div>

        {/* Botões de Exportação */}
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleExportZip()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
          >
            <Download className="h-3.5 w-3.5" />
            {busy ? "Empacotando..." : "Baixar Pacote COCO-Seg (.zip p/ Drive)"}
          </button>

          <button
            type="button"
            onClick={handleExportJson}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
          >
            <FileJson className="h-3.5 w-3.5 text-blue-600" />
            Exportar Lote HITL (.json p/ CLI & Colab)
          </button>

          <a
            href={DRIVE_STAGING_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs font-semibold text-blue-800 hover:bg-blue-100"
          >
            <FolderOpen className="h-3.5 w-3.5" />
            Abrir 02_annotations_staging no Drive
            <ExternalLink className="h-3 w-3 text-blue-400" />
          </a>
        </div>

        {exportMsg && (
          <div className="rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs text-blue-900">
            {exportMsg}
          </div>
        )}
      </div>

      {/* Cofre de Originais 4K / Drone Sem Perda para Google Drive (5 TB) */}
      <div className="rounded-xl border border-indigo-200 bg-indigo-50/40 p-4 shadow-sm space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h4 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-indigo-900">
              <Camera className="h-4 w-4 text-indigo-600" />
              Cofre de Fotos Originais 4K / Drone (Sem Compressão → Drive 5 TB · SAHI Ready)
            </h4>
            <p className="text-xs text-indigo-950/80">
              Enquanto o Firestore armazena miniaturas rápidas (≤ 340 KB), o arquivo original em
              resolução total é preservado localmente neste dispositivo para arquivamento sem perda
              no Google Drive e fatiamento SAHI (672×672px).
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={busy || originals4k.length === 0}
              onClick={() => void handleExport4kZip()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              <Download className="h-3.5 w-3.5" />
              Baixar Originais 4K (.zip · {total4kMb} MB)
            </button>
            <a
              href={DRIVE_PROPRIETARY_4K_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-300 bg-white px-3 py-1.5 text-xs font-semibold text-indigo-900 hover:bg-indigo-50"
            >
              <FolderOpen className="h-3.5 w-3.5" />
              Abrir proprietary_batches no Drive
              <ExternalLink className="h-3 w-3" />
            </a>
            {originals4k.length > 0 && (
              <button
                type="button"
                onClick={() => void handleClear4k()}
                className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-white px-2.5 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-50"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Limpar Cofre
              </button>
            )}
          </div>
        </div>

        {originals4k.length > 0 && (
          <div className="flex flex-wrap gap-1.5 pt-1">
            {originals4k.slice(0, 8).map((rec) => (
              <span
                key={rec.imageId}
                className="rounded-md border border-indigo-200 bg-white px-2 py-1 text-[11px] font-mono text-slate-700"
              >
                {rec.filename} ({rec.width}×{rec.height}px ·{" "}
                {(rec.sizeBytes / (1024 * 1024)).toFixed(1)} MB)
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Cobertura Prioritária: Acabamentos & Revestimentos Brasileiros */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="lg:col-span-7 rounded-xl border border-slate-200 bg-white p-4 shadow-sm space-y-3">
          <div>
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700">
              Cobertura Prioritária · Acabamentos, Pisos, Pinturas e Esquadrias (BR)
            </h4>
            <p className="text-[11px] text-slate-500">
              Meta recomendada para fine-tuning v2.0.0: mínimo de {TARGET_MIN_PER_CLASS} polígonos
              auditados por classe em ≥ 5 obras distintas (<code className="font-mono">site_id</code>
              ).
            </p>
          </div>

          <div className="space-y-2.5">
            {finishingClasses.map((cls) => {
              const count = stats.perClassCounts[cls.code] || 0;
              const pct = Math.min(100, Math.round((count / TARGET_MIN_PER_CLASS) * 100));
              return (
                <div key={cls.code} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="flex items-center gap-2 font-medium text-slate-800">
                      <span
                        className="h-2.5 w-2.5 rounded-full"
                        style={{ backgroundColor: cls.color_hex }}
                      />
                      {cls.label_pt}
                      <span className="font-mono text-[10px] text-slate-400">{cls.code}</span>
                    </span>
                    <span className="font-mono text-[11px] font-semibold text-slate-700">
                      {count} / {TARGET_MIN_PER_CLASS} ({pct}%)
                    </span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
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

          <div className="pt-2 border-t border-slate-100">
            <h5 className="mb-2 text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Outras Classes da Taxonomia (Estrutural, Umidade e Instalações)
            </h5>
            <div className="grid grid-cols-2 gap-1.5 text-[11px]">
              {otherClasses.map((cls) => (
                <div
                  key={cls.code}
                  className="flex items-center justify-between rounded border border-slate-100 bg-slate-50 px-2 py-1"
                >
                  <span className="truncate pr-2 text-slate-700">{cls.label_pt}</span>
                  <span className="font-mono font-semibold text-slate-900">
                    {stats.perClassCounts[cls.code] || 0}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Protocolo de Rigor & Dupla Revisão (IAA) */}
        <div className="lg:col-span-5 rounded-xl border border-slate-200 bg-white p-4 shadow-sm space-y-3">
          <h4 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-700">
            <ClipboardCheck className="h-4 w-4 text-blue-600" />
            Protocolo de Campo & Dupla Revisão (IAA)
          </h4>

          <ul className="space-y-2 text-xs text-slate-600">
            <li className="flex gap-2">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 mt-0.5" />
              <span>
                <strong>Isolamento por Obra:</strong> sempre use um{" "}
                <code className="font-mono">site_id</code> único por empreendimento para garantir
                vazamento zero entre treino e validação.
              </span>
            </li>
            <li className="flex gap-2">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 mt-0.5" />
              <span>
                <strong>Hard Negatives (≥ 20%):</strong> fotografe pisos marmorizados saudáveis,
                juntas limpas, grafiato e sombras. Marque falsos alarmes como{" "}
                <em>Falso Positivo</em> para zerar falsos positivos no treino.
              </span>
            </li>
            <li className="flex gap-2">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 mt-0.5" />
              <span>
                <strong>Auditoria Dupla (IAA):</strong> 15%–20% das fotos passam por 2 revisores
                independentes. Exigência mínima:{" "}
                <strong className="text-slate-900">Mask IoU ≥ 0.75</strong> e{" "}
                <strong className="text-slate-900">Cohen κ ≥ 0.80</strong>.
              </span>
            </li>
          </ul>

          <div className="rounded-lg border border-slate-200 bg-slate-900 p-3 text-[11px] text-slate-200 font-mono space-y-1.5">
            <div className="flex items-center gap-1.5 text-emerald-400 font-sans font-semibold text-xs">
              <ShieldCheck className="h-3.5 w-3.5" />
              Comandos do Data Engine (Colab / CLI)
            </div>
            <div className="overflow-x-auto whitespace-pre text-[10px] leading-relaxed">
{`# 1. Converter lote HITL JSON -> COCO-Seg
python -m ml.data_engine.cli export-hitl \\
  --bundle-json hitl_bundle_br.json \\
  --output-dir data/proprietary_batch_01

# 2. Auditar Dupla Revisão (IAA)
python -m ml.data_engine.cli audit-iaa \\
  --annotator-a eng_a.json \\
  --annotator-b eng_b.json`}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
