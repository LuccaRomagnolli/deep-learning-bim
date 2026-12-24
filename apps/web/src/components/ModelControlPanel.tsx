"use client";

import { useEffect, useState } from "react";
import {
  CheckCircle2,
  Cloud,
  Cpu,
  ExternalLink,
  FileCode2,
  FolderOpen,
  PlayCircle,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Upload,
} from "lucide-react";
import {
  ensureHostedOnnxLoaded,
  getLoadedOnnxInfo,
  loadOnnxModelFiles,
  unloadOnnxSession,
  type HostedLoadProgress,
  type LoadedOnnxSessionInfo,
} from "@/lib/onnxBrowserEngine";

interface ServerModelStatus {
  model_version: string;
  architecture: string;
  license: string;
  model_mode: string;
  is_production_trained: boolean;
  taxonomy_version: string;
  calibration_temperature: number;
  image_size?: number;
  hosted_onnx_available?: boolean;
  hosted_onnx_url?: string | null;
  hosted_metadata_url?: string | null;
  hosted_onnx_size_mb?: number;
  inference_endpoint_configured: boolean;
  inference_endpoint_healthy: boolean;
  drive_exports_folder_id: string;
  drive_exports_url: string;
  colab_notebook_url: string;
  quality_gate_targets: Record<string, number>;
}

interface ModelControlPanelProps {
  remoteEndpointUrl: string;
  onChangeRemoteEndpointUrl: (url: string) => void;
  onModelStateChange: (info: LoadedOnnxSessionInfo | null) => void;
  hostedProgress?: HostedLoadProgress | null;
  onHostedProgressChange?: (p: HostedLoadProgress | null) => void;
}

export function ModelControlPanel({
  remoteEndpointUrl,
  onChangeRemoteEndpointUrl,
  onModelStateChange,
  hostedProgress,
  onHostedProgressChange,
}: ModelControlPanelProps) {
  const [serverStatus, setServerStatus] = useState<ServerModelStatus | null>(null);
  const [loadedOnnx, setLoadedOnnx] = useState<LoadedOnnxSessionInfo | null>(() =>
    getLoadedOnnxInfo()
  );
  const [onnxFile, setOnnxFile] = useState<File | null>(null);
  const [metaFile, setMetaFile] = useState<File | null>(null);
  const [loadingOnnx, setLoadingOnnx] = useState(false);
  const [endpointInput, setEndpointInput] = useState(remoteEndpointUrl);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  async function refreshStatus() {
    try {
      const resp = await fetch("/api/model-status", { cache: "no-store" });
      if (resp.ok) {
        const data = (await resp.json()) as ServerModelStatus;
        setServerStatus(data);
      }
    } catch {
      // Silencioso caso offline
    }
  }

  useEffect(() => {
    void refreshStatus();
    setLoadedOnnx(getLoadedOnnxInfo());
  }, [hostedProgress?.stage]);

  async function handleReloadHosted() {
    setLoadingOnnx(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const info = await ensureHostedOnnxLoaded((p) => onHostedProgressChange?.(p));
      if (info) {
        setLoadedOnnx(info);
        onModelStateChange(info);
        setStatusMsg(
          `Modelo embarcado ${info.metadata.model_version} (${info.fileSizeMb} MB) ativo via ${info.provider} direto da infra Cloud Run!`
        );
      } else {
        setErrorMsg("Modelo embarcado indisponível no servidor.");
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Erro ao carregar modelo embarcado.");
    } finally {
      setLoadingOnnx(false);
    }
  }

  async function handleLoadOnnx() {
    if (!onnxFile) return;
    setLoadingOnnx(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const info = await loadOnnxModelFiles(onnxFile, metaFile);
      setLoadedOnnx(info);
      onModelStateChange(info);
      setStatusMsg(
        `Modelo ONNX "${info.fileName}" (${info.fileSizeMb} MB) carregado via ${info.provider}. Novas fotos já usam inferência real!`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Erro ao carregar modelo ONNX.");
    } finally {
      setLoadingOnnx(false);
    }
  }

  function handleUnloadOnnx() {
    unloadOnnxSession();
    setLoadedOnnx(null);
    setOnnxFile(null);
    setMetaFile(null);
    onModelStateChange(null);
    setStatusMsg("Sessão ONNX descarregada. Você pode reativar o modelo embarcado a qualquer momento.");
  }

  function handleSaveEndpoint() {
    const trimmed = endpointInput.trim().replace(/\/+$/, "");
    if (trimmed && !trimmed.startsWith("https://")) {
      setErrorMsg("Informe um endpoint HTTPS válido (ex.: https://meu-worker.run.app).");
      return;
    }
    setErrorMsg(null);
    onChangeRemoteEndpointUrl(trimmed);
    setStatusMsg(
      trimmed
        ? `Endpoint remoto salvo (${trimmed}). Fotos sem ONNX local serão enviadas via /api/infer.`
        : "Endpoint remoto limpo."
    );
  }

  const activeEngineLabel = loadedOnnx
    ? loadedOnnx.source === "hosted_cloud_run"
      ? `ONNX Embarcado Cloud Run (${loadedOnnx.provider})`
      : `ONNX Customizado (${loadedOnnx.provider})`
    : hostedProgress && (hostedProgress.stage === "downloading" || hostedProgress.stage === "initializing")
      ? `Carregando v1.1.0 (${hostedProgress.percent}%)`
      : remoteEndpointUrl
        ? "Cloud GPU / FastAPI Remoto (/api/infer)"
        : serverStatus?.hosted_onnx_available
          ? `Embarcado Pronto (${serverStatus.model_version})`
          : "Diagnóstico Preview (pré-treino)";

  return (
    <div className="space-y-4">
      {/* Cabeçalho do Motor de Inferência */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900">
              <Cpu className="h-4 w-4 text-blue-600" />
              Motor Neural RF-DETR-Seg · Embarcado na Infra Cloud Run
            </h3>
            <p className="text-xs text-slate-500">
              O modelo treinado (<code className="font-mono">v1.1.0</code>, Apache 2.0) roda
              automaticamente direto na infraestrutura da aplicação e fica em cache offline no
              dispositivo — nenhum download manual é necessário.
            </p>
          </div>

          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold ${
              loadedOnnx || remoteEndpointUrl || serverStatus?.hosted_onnx_available
                ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                : "border-amber-200 bg-amber-50 text-amber-800"
            }`}
          >
            <ShieldCheck className="h-3.5 w-3.5" />
            {activeEngineLabel}
          </span>
        </div>

        {/* Barra de progresso ou status do modelo embarcado */}
        {hostedProgress &&
          (hostedProgress.stage === "checking" ||
            hostedProgress.stage === "downloading" ||
            hostedProgress.stage === "initializing") && (
            <div className="rounded-lg border border-blue-200 bg-blue-50 p-3 space-y-1.5">
              <div className="flex items-center justify-between text-xs font-medium text-blue-900">
                <span>{hostedProgress.detail}</span>
                <span className="font-mono">{hostedProgress.percent}%</span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-blue-200">
                <div
                  className="h-full bg-blue-600 transition-all duration-300"
                  style={{ width: `${hostedProgress.percent}%` }}
                />
              </div>
            </div>
          )}

        {serverStatus?.hosted_onnx_available && !loadedOnnx && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50/70 p-3 text-xs text-emerald-950">
            <span>
              <strong>Modelo Embarcado Disponível:</strong>{" "}
              <code className="font-mono">{serverStatus.model_version}</code> (
              {serverStatus.hosted_onnx_size_mb} MB · {serverStatus.image_size || 432}px · 16
              classes)
            </span>
            <button
              type="button"
              disabled={loadingOnnx}
              onClick={() => void handleReloadHosted()}
              className="rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              {loadingOnnx ? "Carregando..." : "Ativar Modelo Embarcado"}
            </button>
          </div>
        )}

        {/* Atalhos diretos para Google Drive e Colab Fase 2 */}
        <div className="flex flex-wrap gap-2">
          <a
            href={
              serverStatus?.drive_exports_url ||
              "https://drive.google.com/drive/folders/1Z-z7IVIqzZnDkezsGI3cv2BQtzcW50f6"
            }
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-100"
          >
            <FolderOpen className="h-3.5 w-3.5 text-blue-600" />
            Abrir Pasta ONNX no Google Drive
            <ExternalLink className="h-3 w-3 text-slate-400" />
          </a>

          <a
            href={
              serverStatus?.colab_notebook_url ||
              "https://colab.research.google.com/drive/1m0EsvkiFrJRdxew4cBcytJfL0pe5XbtO"
            }
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-800 hover:bg-blue-100"
          >
            <PlayCircle className="h-3.5 w-3.5 text-blue-600" />
            Abrir Notebook Colab (Treino GPU)
            <ExternalLink className="h-3 w-3 text-blue-400" />
          </a>

          <button
            type="button"
            onClick={() => void refreshStatus()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Atualizar Status
          </button>
        </div>

        {statusMsg && (
          <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
            {statusMsg}
          </div>
        )}
        {errorMsg && (
          <div
            role="alert"
            className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800"
          >
            {errorMsg}
          </div>
        )}
      </div>

      {/* Opção A: Carregar ONNX no Navegador (Zero custo de servidor GPU) */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm space-y-3">
          <div className="flex items-center justify-between">
            <h4 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-700">
              <FileCode2 className="h-4 w-4 text-blue-600" />
              Opção A · Inferência ONNX Direto no Navegador (Gratuito)
            </h4>
            <span className="rounded bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-800">
              WebGPU / WASM
            </span>
          </div>
          <p className="text-xs text-slate-600">
            Executa o seu <code className="font-mono">rfdetr_seg.onnx</code> (Apache 2.0) com
            calibração <code className="font-mono">.metadata.json</code> direto no navegador — sem
            precisar pagar servidor GPU dedicado.
          </p>

          <div className="space-y-2">
            <label className="block rounded-lg border border-dashed border-slate-300 bg-slate-50 p-3 text-xs cursor-pointer hover:bg-slate-100">
              <span className="font-semibold text-slate-800">
                1. Arquivo do Modelo (.onnx) *
              </span>
              <span className="mt-0.5 block text-[11px] text-slate-500">
                {onnxFile
                  ? `${onnxFile.name} (${(onnxFile.size / (1024 * 1024)).toFixed(2)} MB)`
                  : "Clique para selecionar rfdetr_seg.onnx baixado do Drive"}
              </span>
              <input
                type="file"
                accept=".onnx"
                className="hidden"
                onChange={(e) => setOnnxFile(e.target.files?.[0] ?? null)}
              />
            </label>

            <label className="block rounded-lg border border-dashed border-slate-200 bg-slate-50/70 p-3 text-xs cursor-pointer hover:bg-slate-100">
              <span className="font-semibold text-slate-800">
                2. Sidecar de Calibração (.metadata.json) — recomendado
              </span>
              <span className="mt-0.5 block text-[11px] text-slate-500">
                {metaFile
                  ? metaFile.name
                  : "Temperatura ECE, limiares por classe e fingerprint da taxonomia"}
              </span>
              <input
                type="file"
                accept=".json"
                className="hidden"
                onChange={(e) => setMetaFile(e.target.files?.[0] ?? null)}
              />
            </label>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={!onnxFile || loadingOnnx}
              onClick={() => void handleLoadOnnx()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
            >
              <Upload className="h-3.5 w-3.5" />
              {loadingOnnx ? "Inicializando Sessão ONNX..." : "Ativar Modelo ONNX"}
            </button>

            {loadedOnnx && (
              <button
                type="button"
                onClick={handleUnloadOnnx}
                className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 px-3 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-50"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Descarregar
              </button>
            )}
          </div>

          {loadedOnnx && (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 p-3 text-[11px] text-emerald-950 space-y-1">
              <div className="flex items-center gap-1.5 font-semibold">
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-700" />
                Sessão Ativa: {loadedOnnx.metadata.model_version}
              </div>
              <div className="font-mono text-[10px] text-emerald-900">
                Inputs: [{loadedOnnx.inputNames.join(", ")}] · Outputs: [
                {loadedOnnx.outputNames.join(", ")}]
              </div>
              <div>
                Resolução: <strong>{loadedOnnx.metadata.image_size}px</strong> · Temperatura:{" "}
                <strong>T={loadedOnnx.metadata.temperature}</strong> · Classes:{" "}
                <strong>{loadedOnnx.metadata.class_codes.length}</strong>
              </div>
            </div>
          )}
        </div>

        {/* Opção B: Conectar Endpoint FastAPI / Cloud GPU */}
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm space-y-3">
          <div className="flex items-center justify-between">
            <h4 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-700">
              <Cloud className="h-4 w-4 text-indigo-600" />
              Opção B · Endpoint Cloud GPU / FastAPI (/api/infer)
            </h4>
            <span className="rounded bg-indigo-100 px-2 py-0.5 text-[10px] font-semibold text-indigo-800">
              HTTPS Proxy
            </span>
          </div>
          <p className="text-xs text-slate-600">
            Conecte o backend Python (<code className="font-mono">services/api</code>) rodando em
            Cloud GPU, Colab ou servidor próprio. As fotos enviadas são roteadas com segurança pelo
            gateway <code className="font-mono">/api/infer</code>.
          </p>

          <label className="block text-xs font-medium text-slate-700">
            URL Base do Worker de Inferência (HTTPS)
            <input
              type="url"
              value={endpointInput}
              onChange={(e) => setEndpointInput(e.target.value)}
              placeholder="https://seu-worker-gpu.run.app"
              className="mt-1 w-full rounded-md border border-slate-200 px-3 py-2 text-xs font-mono"
            />
          </label>

          <button
            type="button"
            onClick={handleSaveEndpoint}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800"
          >
            Salvar Endpoint de Inferência
          </button>

          {/* Metas Quality Gate */}
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-1.5">
            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
              Quality Gate Obrigatório para Promoção de Modelo
            </div>
            <div className="grid grid-cols-2 gap-2 text-xs">
              <div className="rounded bg-white p-2 border border-slate-200">
                <div className="text-[10px] text-slate-500">mAP@50 Máscara</div>
                <div className="font-mono font-bold text-slate-900">≥ 72%</div>
              </div>
              <div className="rounded bg-white p-2 border border-slate-200">
                <div className="text-[10px] text-slate-500">Recall Crítico</div>
                <div className="font-mono font-bold text-slate-900">≥ 85%</div>
              </div>
              <div className="rounded bg-white p-2 border border-slate-200">
                <div className="text-[10px] text-slate-500">FPR Saudável (Hard Neg)</div>
                <div className="font-mono font-bold text-slate-900">≤ 5%</div>
              </div>
              <div className="rounded bg-white p-2 border border-slate-200">
                <div className="text-[10px] text-slate-500">Calibração ECE</div>
                <div className="font-mono font-bold text-slate-900">≤ 0.05</div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
