"use client";

import { useEffect, useState } from "react";
import {
  CheckCircle2,
  ChevronDown,
  Cloud,
  ExternalLink,
  FolderOpen,
  Lock,
  PlayCircle,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  WifiOff,
} from "lucide-react";
import { BRAND } from "@/lib/friendlyCopy";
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
  const [showDeveloperSection, setShowDeveloperSection] = useState(false);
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
        setStatusMsg("A Íris está pronta e ativa neste dispositivo!");
      } else {
        setErrorMsg("Não foi possível ativar a Íris automaticamente no momento.");
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Erro ao ativar a Íris.");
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
      setStatusMsg(`Versão personalizada da Íris ("${info.fileName}") ativada com sucesso.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Erro ao carregar arquivo do modelo.");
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
    setStatusMsg("A Íris foi pausada neste navegador. Você pode reativá-la a qualquer momento.");
  }

  function handleSaveEndpoint() {
    const trimmed = endpointInput.trim().replace(/\/+$/, "");
    if (trimmed && !trimmed.startsWith("https://")) {
      setErrorMsg("Informe um endereço HTTPS válido (ex.: https://meu-servidor.run.app).");
      return;
    }
    setErrorMsg(null);
    onChangeRemoteEndpointUrl(trimmed);
    setStatusMsg(
      trimmed
        ? `Servidor externo conectado (${trimmed}).`
        : "Servidor externo removido — usando a Íris integrada ao aplicativo."
    );
  }

  const isIrisReady = Boolean(loadedOnnx || remoteEndpointUrl);

  return (
    <div className="space-y-4">
      {/* Cartão Amigável: Sobre a Íris */}
      <div className="vistora-card p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-2xl space-y-1.5">
            <div className="flex items-center gap-2">
              <Sparkles className="h-5 w-5 text-brand-600" />
              <h3 className="text-lg font-bold text-ink">
                {BRAND.modelName} — {BRAND.modelRole}
              </h3>
            </div>
            <p className="text-sm leading-relaxed text-ink-secondary">
              A <strong>Íris</strong> é a inteligência visual do <strong>Vistora</strong>, treinada
              especialmente para reconhecer 16 tipos de problemas em imóveis — de trincas e
              infiltrações a pisos soltos, mofo e pintura descascando — sem que você precise baixar
              ou configurar nada.
            </p>
          </div>

          <span
            className={`inline-flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-xs font-semibold ${
              isIrisReady
                ? "border-brand-200 bg-brand-50 text-brand-800"
                : "border-amber-200 bg-amber-50 text-amber-800"
            }`}
          >
            <ShieldCheck className="h-4 w-4" />
            {isIrisReady
              ? "Íris pronta para analisar"
              : hostedProgress &&
                  (hostedProgress.stage === "downloading" ||
                    hostedProgress.stage === "initializing")
                ? `Preparando a Íris (${hostedProgress.percent}%)`
                : "Pronta para ativar"}
          </span>
        </div>

        {/* 3 benefícios claros para o usuário */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="rounded-2xl bg-canvas p-4 space-y-1">
            <div className="flex items-center gap-2 text-xs font-bold text-ink">
              <CheckCircle2 className="h-4 w-4 text-brand-600" />
              Zero instalação
            </div>
            <p className="text-xs text-ink-secondary leading-relaxed">
              Tudo funciona direto pelo navegador do celular ou computador, integrado à nossa
              infraestrutura.
            </p>
          </div>

          <div className="rounded-2xl bg-canvas p-4 space-y-1">
            <div className="flex items-center gap-2 text-xs font-bold text-ink">
              <WifiOff className="h-4 w-4 text-brand-600" />
              Funciona até sem sinal
            </div>
            <p className="text-xs text-ink-secondary leading-relaxed">
              Depois do primeiro acesso, a Íris continua analisando fotos mesmo em subsolos ou obras
              sem internet.
            </p>
          </div>

          <div className="rounded-2xl bg-canvas p-4 space-y-1">
            <div className="flex items-center gap-2 text-xs font-bold text-ink">
              <Lock className="h-4 w-4 text-brand-600" />
              Privacidade no aparelho
            </div>
            <p className="text-xs text-ink-secondary leading-relaxed">
              A leitura inicial da imagem acontece no seu próprio dispositivo com rapidez e
              segurança.
            </p>
          </div>
        </div>

        {hostedProgress &&
          (hostedProgress.stage === "checking" ||
            hostedProgress.stage === "downloading" ||
            hostedProgress.stage === "initializing") && (
            <div className="rounded-2xl border border-brand-200 bg-brand-50/70 p-4 space-y-2">
              <div className="flex items-center justify-between text-xs font-semibold text-brand-900">
                <span>Preparando a Íris automaticamente…</span>
                <span>{hostedProgress.percent}%</span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-brand-100">
                <div
                  className="h-full bg-brand-600 transition-all duration-300"
                  style={{ width: `${hostedProgress.percent}%` }}
                />
              </div>
            </div>
          )}

        {serverStatus?.hosted_onnx_available && !loadedOnnx && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-brand-200 bg-brand-50/70 p-4 text-xs text-brand-900">
            <span>A Íris está pronta no servidor para ser ativada neste navegador.</span>
            <button
              type="button"
              disabled={loadingOnnx}
              onClick={() => void handleReloadHosted()}
              className="vistora-btn-primary py-2 text-xs"
            >
              {loadingOnnx ? "Ativando..." : "Ativar a Íris agora"}
            </button>
          </div>
        )}

        {statusMsg && (
          <div className="rounded-xl border border-brand-200 bg-brand-50 px-3.5 py-2.5 text-xs text-brand-900">
            {statusMsg}
          </div>
        )}
        {errorMsg && (
          <div
            role="alert"
            className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-900"
          >
            {errorMsg}
          </div>
        )}

        {/* Seção recolhível para desenvolvedores / pesquisadores de IA */}
        <div className="border-t border-canvas-line pt-4">
          <button
            type="button"
            onClick={() => setShowDeveloperSection((v) => !v)}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink-secondary hover:text-ink"
          >
            <span>Parâmetros técnicos e opções de laboratório (avançado)</span>
            <ChevronDown
              className={`h-4 w-4 transition-transform ${
                showDeveloperSection ? "rotate-180" : ""
              }`}
            />
          </button>

          {showDeveloperSection && (
            <div className="mt-4 space-y-4">
              <div className="flex flex-wrap gap-2">
                <a
                  href={
                    serverStatus?.drive_exports_url ||
                    "https://drive.google.com/drive/folders/1Z-z7IVIqzZnDkezsGI3cv2BQtzcW50f6"
                  }
                  target="_blank"
                  rel="noopener noreferrer"
                  className="vistora-btn-secondary py-1.5 text-xs"
                >
                  <FolderOpen className="h-3.5 w-3.5 text-brand-600" />
                  Repositório de Modelos no Drive
                  <ExternalLink className="h-3 w-3 text-ink-muted" />
                </a>

                <a
                  href={
                    serverStatus?.colab_notebook_url ||
                    "https://colab.research.google.com/drive/1m0EsvkiFrJRdxew4cBcytJfL0pe5XbtO"
                  }
                  target="_blank"
                  rel="noopener noreferrer"
                  className="vistora-btn-secondary py-1.5 text-xs"
                >
                  <PlayCircle className="h-3.5 w-3.5 text-brand-600" />
                  Ambiente de Treino (Colab)
                  <ExternalLink className="h-3 w-3 text-ink-muted" />
                </a>

                <button
                  type="button"
                  onClick={() => void refreshStatus()}
                  className="vistora-btn-secondary py-1.5 text-xs"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Verificar status do servidor
                </button>
              </div>

              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                {/* Testar arquivo local */}
                <div className="rounded-2xl border border-canvas-line bg-canvas p-4 space-y-3">
                  <h4 className="text-xs font-bold text-ink">
                    Testar arquivo de modelo personalizado (.onnx)
                  </h4>
                  <p className="text-xs text-ink-secondary">
                    Substitui temporariamente a versão integrada da Íris por um arquivo local em
                    teste.
                  </p>

                  <div className="space-y-2">
                    <label className="block rounded-xl border border-dashed border-canvas-line bg-white p-3 text-xs cursor-pointer hover:bg-canvas-subtle">
                      <span className="font-semibold text-ink">Arquivo do modelo (.onnx)</span>
                      <span className="mt-0.5 block text-[11px] text-ink-muted">
                        {onnxFile
                          ? `${onnxFile.name} (${(onnxFile.size / (1024 * 1024)).toFixed(1)} MB)`
                          : "Selecionar arquivo .onnx do computador"}
                      </span>
                      <input
                        type="file"
                        accept=".onnx"
                        className="hidden"
                        onChange={(e) => setOnnxFile(e.target.files?.[0] ?? null)}
                      />
                    </label>

                    <label className="block rounded-xl border border-dashed border-canvas-line bg-white p-3 text-xs cursor-pointer hover:bg-canvas-subtle">
                      <span className="font-semibold text-ink">
                        Arquivo de calibração (.metadata.json) — opcional
                      </span>
                      <span className="mt-0.5 block text-[11px] text-ink-muted">
                        {metaFile ? metaFile.name : "Selecionar metadados opcionais"}
                      </span>
                      <input
                        type="file"
                        accept=".json"
                        className="hidden"
                        onChange={(e) => setMetaFile(e.target.files?.[0] ?? null)}
                      />
                    </label>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={!onnxFile || loadingOnnx}
                      onClick={() => void handleLoadOnnx()}
                      className="vistora-btn-primary py-2 text-xs"
                    >
                      <Upload className="h-3.5 w-3.5" />
                      {loadingOnnx ? "Carregando..." : "Carregar versão de teste"}
                    </button>

                    {loadedOnnx && (
                      <button
                        type="button"
                        onClick={handleUnloadOnnx}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-red-200 bg-white px-3 py-2 text-xs font-semibold text-red-700 hover:bg-red-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Pausar sessão atual
                      </button>
                    )}
                  </div>

                  {loadedOnnx && (
                    <div className="rounded-xl border border-brand-200 bg-white p-3 text-xs text-ink-secondary space-y-1">
                      <div className="font-semibold text-brand-800">
                        Versão em execução: {loadedOnnx.metadata.model_version}
                      </div>
                      <div>
                        Origem:{" "}
                        <strong>
                          {loadedOnnx.source === "hosted_cloud_run"
                            ? "Integrada à plataforma Vistora"
                            : "Arquivo local personalizado"}
                        </strong>{" "}
                        · {loadedOnnx.metadata.class_codes.length} categorias ativas
                      </div>
                    </div>
                  )}
                </div>

                {/* Servidor remoto opcional */}
                <div className="rounded-2xl border border-canvas-line bg-canvas p-4 space-y-3">
                  <div className="flex items-center gap-2">
                    <Cloud className="h-4 w-4 text-brand-600" />
                    <h4 className="text-xs font-bold text-ink">
                      Servidor de processamento externo (opcional)
                    </h4>
                  </div>
                  <p className="text-xs text-ink-secondary">
                    Caso sua equipe utilize um servidor dedicado com placa gráfica, informe o
                    endereço abaixo.
                  </p>

                  <label className="block text-xs font-medium text-ink">
                    Endereço HTTPS do servidor
                    <input
                      type="url"
                      value={endpointInput}
                      onChange={(e) => setEndpointInput(e.target.value)}
                      placeholder="https://servidor-equipe.run.app"
                      className="vistora-input mt-1 py-2 text-xs"
                    />
                  </label>

                  <button
                    type="button"
                    onClick={handleSaveEndpoint}
                    className="vistora-btn-secondary py-2 text-xs"
                  >
                    Salvar endereço externo
                  </button>

                  <div className="rounded-xl border border-canvas-line bg-white p-3 space-y-2">
                    <div className="text-xs font-bold text-ink">
                      Metas de qualidade da Íris em validação
                    </div>
                    <div className="grid grid-cols-2 gap-2 text-xs">
                      <div className="rounded-lg bg-canvas p-2">
                        <div className="text-[11px] text-ink-muted">Precisão de contorno</div>
                        <div className="font-bold text-ink">≥ 72%</div>
                      </div>
                      <div className="rounded-lg bg-canvas p-2">
                        <div className="text-[11px] text-ink-muted">Detecção de riscos graves</div>
                        <div className="font-bold text-ink">≥ 85%</div>
                      </div>
                      <div className="rounded-lg bg-canvas p-2">
                        <div className="text-[11px] text-ink-muted">Falsos alarmes em parede boa</div>
                        <div className="font-bold text-ink">≤ 5%</div>
                      </div>
                      <div className="rounded-lg bg-canvas p-2">
                        <div className="text-[11px] text-ink-muted">Calibração de certeza</div>
                        <div className="font-bold text-ink">Erro ≤ 5%</div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
