"use client";

import { OFFICIAL_TAXONOMY, getTaxonomyByCode, nbr16747Defaults } from "./taxonomy";
import type { AnalyzedFindingDraft } from "./visionClient";

/**
 * Espelha `ONNXModelBundleMetadata` de `ml/export/onnx_export.py`
 * garantindo paridade exata entre treino Colab -> Cloud Run -> Navegador (WebGPU/WASM).
 */
export interface OnnxBundleMetadata {
  model_version: string;
  architecture: string;
  license: string;
  taxonomy_version: string;
  taxonomy_fingerprint?: string;
  image_size: number;
  temperature: number;
  class_codes: string[];
  confirm_thresholds: Record<string, number>;
  review_thresholds: Record<string, number>;
  exported_at?: string;
}

export interface LoadedOnnxSessionInfo {
  fileName: string;
  fileSizeMb: number;
  provider: string;
  source: "hosted_cloud_run" | "manual_upload";
  inputNames: string[];
  outputNames: string[];
  metadata: OnnxBundleMetadata;
  loadedAt: string;
}

export interface HostedLoadProgress {
  stage: "checking" | "downloading" | "initializing" | "ready" | "error";
  percent: number;
  detail: string;
}

interface OrtTensor {
  data: Float32Array | Int32Array | BigInt64Array;
  dims: readonly number[];
}

interface OrtSession {
  inputNames: readonly string[];
  outputNames: readonly string[];
  run(feeds: Record<string, OrtTensor>): Promise<Record<string, OrtTensor>>;
}

interface OrtGlobal {
  env: {
    wasm: {
      wasmPaths?: string;
      numThreads?: number;
    };
  };
  Tensor: new (type: string, data: Float32Array, dims: number[]) => OrtTensor;
  InferenceSession: {
    create(
      buffer: ArrayBuffer | Uint8Array,
      options?: { executionProviders?: string[] }
    ): Promise<OrtSession>;
  };
}

const ORT_CDN_BASE = "https://cdn.jsdelivr.net/npm/onnxruntime-web@1.20.1/dist/";
const ONNX_CACHE_NAME = "dl-bim-onnx-models-v1";
const IMAGENET_MEAN = [0.485, 0.456, 0.406];
const IMAGENET_STD = [0.229, 0.224, 0.225];

let activeSession: OrtSession | null = null;
let activeInfo: LoadedOnnxSessionInfo | null = null;
let ortLoadPromise: Promise<OrtGlobal> | null = null;
let hostedLoadPromise: Promise<LoadedOnnxSessionInfo | null> | null = null;

export function getDefaultBundleMetadata(): OnnxBundleMetadata {
  return {
    model_version: "rfdetr_seg_pathology_v1.1.0",
    architecture: "rfdetr-seg-medium",
    license: "Apache-2.0",
    taxonomy_version: "1.0.0",
    taxonomy_fingerprint: "b1ec02576fe53d75",
    image_size: 432,
    temperature: 0.6776,
    class_codes: OFFICIAL_TAXONOMY.map((c) => c.code),
    confirm_thresholds: Object.fromEntries(
      OFFICIAL_TAXONOMY.map((c) => [c.code, c.confirm_threshold])
    ),
    review_thresholds: Object.fromEntries(
      OFFICIAL_TAXONOMY.map((c) => [c.code, c.review_threshold])
    ),
  };
}

export function getLoadedOnnxInfo(): LoadedOnnxSessionInfo | null {
  return activeInfo;
}

export function unloadOnnxSession(): void {
  activeSession = null;
  activeInfo = null;
  hostedLoadPromise = null;
}

function mergeMetadata(
  parsed: Partial<OnnxBundleMetadata> | null,
  fallbackVersion: string
): OnnxBundleMetadata {
  const base = getDefaultBundleMetadata();
  if (!parsed) {
    return { ...base, model_version: fallbackVersion };
  }
  return {
    ...base,
    ...parsed,
    confirm_thresholds: {
      ...base.confirm_thresholds,
      ...(parsed.confirm_thresholds || {}),
    },
    review_thresholds: {
      ...base.review_thresholds,
      ...(parsed.review_thresholds || {}),
    },
  };
}

async function loadOrtRuntime(): Promise<OrtGlobal> {
  if (typeof window === "undefined") {
    throw new Error("ONNX Runtime Web só pode ser executado no navegador.");
  }
  const win = window as unknown as { ort?: OrtGlobal };
  if (win.ort) return win.ort;
  if (ortLoadPromise) return ortLoadPromise;

  ortLoadPromise = new Promise<OrtGlobal>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = `${ORT_CDN_BASE}ort.min.js`;
    script.async = true;
    script.onload = () => {
      const ort = (window as unknown as { ort?: OrtGlobal }).ort;
      if (!ort) {
        reject(new Error("Falha ao inicializar biblioteca ONNX Runtime Web."));
        return;
      }
      ort.env.wasm.wasmPaths = ORT_CDN_BASE;
      ort.env.wasm.numThreads = 1;
      resolve(ort);
    };
    script.onerror = () => {
      ortLoadPromise = null;
      reject(new Error("Não foi possível carregar onnxruntime-web (verifique sua conexão)."));
    };
    document.head.appendChild(script);
  });

  return ortLoadPromise;
}

async function createSessionFromBuffer(
  buffer: ArrayBuffer | Uint8Array,
  fileName: string,
  sizeBytes: number,
  meta: OnnxBundleMetadata,
  source: "hosted_cloud_run" | "manual_upload"
): Promise<LoadedOnnxSessionInfo> {
  const ort = await loadOrtRuntime();
  let provider = "wasm";
  let session: OrtSession;
  try {
    session = await ort.InferenceSession.create(buffer, {
      executionProviders: ["webgpu", "wasm"],
    });
    provider = "webgpu/wasm";
  } catch {
    session = await ort.InferenceSession.create(buffer, {
      executionProviders: ["wasm"],
    });
    provider = "wasm";
  }

  activeSession = session;
  activeInfo = {
    fileName,
    fileSizeMb: Number((sizeBytes / (1024 * 1024)).toFixed(2)),
    provider,
    source,
    inputNames: [...session.inputNames],
    outputNames: [...session.outputNames],
    metadata: meta,
    loadedAt: new Date().toISOString(),
  };
  return activeInfo;
}

interface ChunkManifest {
  fileName: string;
  totalBytes: number;
  chunkCount: number;
  chunks: Array<{ name: string; url: string; size: number }>;
}

async function fetchSingleChunkWithCache(url: string): Promise<Uint8Array> {
  if (typeof caches !== "undefined") {
    try {
      const cache = await caches.open(ONNX_CACHE_NAME);
      const cached = await cache.match(url);
      if (cached && cached.ok) {
        return new Uint8Array(await cached.arrayBuffer());
      }
    } catch {
      // Cache Storage indisponível — segue pela rede
    }
  }

  const resp = await fetch(url);
  if (!resp.ok) {
    throw new Error(`Falha ao baixar parte do modelo (${resp.status}) em ${url}.`);
  }
  const buf = await resp.arrayBuffer();
  if (typeof caches !== "undefined") {
    try {
      const cache = await caches.open(ONNX_CACHE_NAME);
      await cache.put(
        url,
        new Response(buf.slice(0), {
          headers: { "Content-Type": "application/octet-stream" },
        })
      );
    } catch {
      // Ignora cota cheia
    }
  }
  return new Uint8Array(buf);
}

async function fetchChunkedModel(
  manifestUrl: string,
  onProgress?: (p: HostedLoadProgress) => void
): Promise<{ bytes: Uint8Array; fileName: string }> {
  onProgress?.({
    stage: "downloading",
    percent: 4,
    detail: "Lendo manifesto de chunks do modelo RF-DETR-Seg v1.1.0...",
  });
  const manResp = await fetch(manifestUrl);
  if (!manResp.ok) {
    throw new Error(`Manifesto do modelo indisponível (HTTP ${manResp.status}).`);
  }
  const manifest = (await manResp.json()) as ChunkManifest;
  if (!manifest.chunks || manifest.chunks.length === 0) {
    throw new Error("Manifesto de chunks vazio.");
  }

  const parts: Uint8Array[] = new Array(manifest.chunks.length);
  let completedBytes = 0;
  let nextIdx = 0;
  const concurrency = 3;

  async function worker() {
    while (true) {
      const idx = nextIdx++;
      if (idx >= manifest.chunks.length) break;
      const chunk = manifest.chunks[idx];
      const data = await fetchSingleChunkWithCache(chunk.url);
      parts[idx] = data;
      completedBytes += data.byteLength;
      const pct = Math.min(88, Math.max(8, Math.round((completedBytes / manifest.totalBytes) * 85)));
      const mbDone = (completedBytes / (1024 * 1024)).toFixed(1);
      const mbTot = (manifest.totalBytes / (1024 * 1024)).toFixed(1);
      onProgress?.({
        stage: "downloading",
        percent: pct,
        detail: `Sincronizando RF-DETR-Seg v1.1.0 (${mbDone} / ${mbTot} MB)...`,
      });
    }
  }

  await Promise.all(
    Array.from({ length: Math.min(concurrency, manifest.chunks.length) }, () => worker())
  );

  const merged = new Uint8Array(completedBytes);
  let offset = 0;
  for (const part of parts) {
    merged.set(part, offset);
    offset += part.byteLength;
  }
  return { bytes: merged, fileName: manifest.fileName || "rfdetr_seg_v1.onnx" };
}

/**
 * Carrega automaticamente o modelo ONNX campeão hospedado na própria infraestrutura Cloud Run
 * em chunks imutáveis de 14 MiB (zero download manual pelo usuário final).
 */
export async function ensureHostedOnnxLoaded(
  onProgress?: (p: HostedLoadProgress) => void
): Promise<LoadedOnnxSessionInfo | null> {
  if (activeSession && activeInfo) {
    onProgress?.({
      stage: "ready",
      percent: 100,
      detail: `Modelo ${activeInfo.metadata.model_version} pronto.`,
    });
    return activeInfo;
  }
  if (hostedLoadPromise) return hostedLoadPromise;

  hostedLoadPromise = (async () => {
    try {
      onProgress?.({
        stage: "checking",
        percent: 2,
        detail: "Verificando modelo embarcado no servidor...",
      });
      const statusResp = await fetch("/api/model-status", { cache: "no-store" });
      if (!statusResp.ok) return null;
      const status = (await statusResp.json()) as {
        hosted_onnx_available?: boolean;
        hosted_manifest_url?: string | null;
        hosted_metadata_url?: string | null;
      };
      if (!status.hosted_onnx_available || !status.hosted_manifest_url) {
        return null;
      }

      let parsedMeta: Partial<OnnxBundleMetadata> | null = null;
      if (status.hosted_metadata_url) {
        try {
          const metaResp = await fetch(status.hosted_metadata_url);
          if (metaResp.ok) {
            parsedMeta = (await metaResp.json()) as Partial<OnnxBundleMetadata>;
          }
        } catch {
          parsedMeta = null;
        }
      }

      const { bytes, fileName } = await fetchChunkedModel(status.hosted_manifest_url, onProgress);
      const meta = mergeMetadata(parsedMeta, fileName.replace(/\.onnx$/i, ""));

      onProgress?.({
        stage: "initializing",
        percent: 92,
        detail: "Inicializando motor neural ONNX Runtime (WebGPU/WASM)...",
      });
      const info = await createSessionFromBuffer(
        bytes,
        fileName,
        bytes.byteLength,
        meta,
        "hosted_cloud_run"
      );
      onProgress?.({
        stage: "ready",
        percent: 100,
        detail: `Modelo ${info.metadata.model_version} ativo (${info.provider}).`,
      });
      return info;
    } catch (err) {
      hostedLoadPromise = null;
      onProgress?.({
        stage: "error",
        percent: 0,
        detail: err instanceof Error ? err.message : "Erro ao inicializar modelo embarcado.",
      });
      return null;
    }
  })();

  return hostedLoadPromise;
}

export async function loadOnnxModelFiles(
  onnxFile: File,
  metadataFile?: File | null
): Promise<LoadedOnnxSessionInfo> {
  let parsedMeta: Partial<OnnxBundleMetadata> | null = null;
  if (metadataFile) {
    parsedMeta = JSON.parse(await metadataFile.text()) as Partial<OnnxBundleMetadata>;
  }
  const meta = mergeMetadata(parsedMeta, onnxFile.name.replace(/\.onnx$/i, ""));
  const buffer = await onnxFile.arrayBuffer();
  return createSessionFromBuffer(buffer, onnxFile.name, onnxFile.size, meta, "manual_upload");
}

function sigmoid(x: number): number {
  if (x >= 0) {
    const z = Math.exp(-x);
    return 1 / (1 + z);
  }
  const z = Math.exp(x);
  return z / (1 + z);
}

function boxToOctagon(nx1: number, ny1: number, nx2: number, ny2: number): number[][] {
  const x1 = Math.max(0.01, Math.min(0.98, nx1));
  const y1 = Math.max(0.01, Math.min(0.98, ny1));
  const x2 = Math.max(x1 + 0.01, Math.min(0.99, nx2));
  const y2 = Math.max(y1 + 0.01, Math.min(0.99, ny2));
  const dx = (x2 - x1) * 0.1;
  const dy = (y2 - y1) * 0.1;
  return [
    [Number((x1 + dx).toFixed(4)), Number(y1.toFixed(4))],
    [Number((x2 - dx).toFixed(4)), Number(y1.toFixed(4))],
    [Number(x2.toFixed(4)), Number((y1 + dy).toFixed(4))],
    [Number(x2.toFixed(4)), Number((y2 - dy).toFixed(4))],
    [Number((x2 - dx).toFixed(4)), Number(y2.toFixed(4))],
    [Number((x1 + dx).toFixed(4)), Number(y2.toFixed(4))],
    [Number(x1.toFixed(4)), Number((y2 - dy).toFixed(4))],
    [Number(x1.toFixed(4)), Number((y1 + dy).toFixed(4))],
  ];
}

function pointLineDist(p: number[], a: number[], b: number[]): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(p[0] - a[0], p[1] - a[1]);
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / lenSq));
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

function simplifyRdp(pts: number[][], eps: number): number[][] {
  if (pts.length <= 4) return pts;
  let maxDist = 0;
  let splitIdx = 0;
  const end = pts.length - 1;
  for (let i = 1; i < end; i++) {
    const d = pointLineDist(pts[i], pts[0], pts[end]);
    if (d > maxDist) {
      maxDist = d;
      splitIdx = i;
    }
  }
  if (maxDist > eps) {
    const left = simplifyRdp(pts.slice(0, splitIdx + 1), eps);
    const right = simplifyRdp(pts.slice(splitIdx), eps);
    return [...left.slice(0, -1), ...right];
  }
  return [pts[0], pts[end]];
}

/**
 * Extrai contorno real da máscara de segmentação `[maskH, maskW]` gerada pelo RF-DETR-Seg
 * (varredura de contorno horizontal/envelope orgânico + simplificação RDP), mantendo
 * performance sub-milissegundo e garantindo polígono sempre fechado e válido.
 */
function extractMaskPolygon(
  maskData: Float32Array,
  queryOffset: number,
  maskH: number,
  maskW: number,
  nx1: number,
  ny1: number,
  nx2: number,
  ny2: number
): { polygon: number[][]; areaRatio: number } | null {
  const bx1 = Math.max(0, Math.floor(nx1 * maskW));
  const by1 = Math.max(0, Math.floor(ny1 * maskH));
  const bx2 = Math.min(maskW - 1, Math.ceil(nx2 * maskW));
  const by2 = Math.min(maskH - 1, Math.ceil(ny2 * maskH));

  let positivePx = 0;
  const leftEdge: number[][] = [];
  const rightEdge: number[][] = [];

  for (let y = by1; y <= by2; y++) {
    const rowBase = queryOffset + y * maskW;
    let rowMin = -1;
    let rowMax = -1;
    for (let x = bx1; x <= bx2; x++) {
      if (maskData[rowBase + x] > 0) {
        positivePx++;
        if (rowMin < 0) rowMin = x;
        rowMax = x;
      }
    }
    if (rowMin >= 0) {
      const ny = Number(((y + 0.5) / maskH).toFixed(4));
      leftEdge.push([Number(((rowMin + 0.5) / maskW).toFixed(4)), ny]);
      if (rowMax > rowMin) {
        rightEdge.push([Number(((rowMax + 0.5) / maskW).toFixed(4)), ny]);
      }
    }
  }

  if (positivePx < 6 || leftEdge.length < 2) {
    return null;
  }

  const rawContour = [...leftEdge, ...rightEdge.reverse()];
  let simplified = simplifyRdp(rawContour, 0.009);
  if (simplified.length > 28) {
    const stride = Math.ceil(simplified.length / 28);
    simplified = simplified.filter((_, idx) => idx % stride === 0);
  }
  if (simplified.length < 3) {
    return null;
  }

  const areaRatio = Number(
    Math.max(0.0005, Math.min(0.95, positivePx / (maskW * maskH))).toFixed(5)
  );
  return { polygon: simplified, areaRatio };
}

function boxIoU(a: [number, number, number, number], b: [number, number, number, number]): number {
  const ix1 = Math.max(a[0], b[0]);
  const iy1 = Math.max(a[1], b[1]);
  const ix2 = Math.min(a[2], b[2]);
  const iy2 = Math.min(a[3], b[3]);
  const inter = Math.max(0, ix2 - ix1) * Math.max(0, iy2 - iy1);
  if (inter <= 0) return 0;
  const areaA = Math.max(0, a[2] - a[0]) * Math.max(0, a[3] - a[1]);
  const areaB = Math.max(0, b[2] - b[0]) * Math.max(0, b[3] - b[1]);
  return inter / Math.max(1e-6, areaA + areaB - inter);
}

/**
 * Executa inferência real usando a sessão ONNX ativa (`RF-DETR-Seg-Medium` v1.1.0).
 * Retorna achados com máscaras reais de segmentação, Temperature Scaling e roteamento de 3 zonas.
 */
export async function runOnnxBrowserInference(
  img: HTMLImageElement
): Promise<{ findings: AnalyzedFindingDraft[]; info: LoadedOnnxSessionInfo }> {
  if (!activeSession || !activeInfo) {
    throw new Error("Nenhum modelo ONNX carregado no navegador.");
  }

  const ort = await loadOrtRuntime();
  const meta = activeInfo.metadata;
  const size = Math.max(224, Math.min(1024, meta.image_size || 432));

  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Contexto 2D indisponível para pré-processamento ONNX.");
  ctx.drawImage(img, 0, 0, size, size);
  const rgba = ctx.getImageData(0, 0, size, size).data;

  // NCHW Float32 normalizado (ImageNet mean/std, exatamente como no rfdetr_inference metadata)
  const planeSize = size * size;
  const tensorData = new Float32Array(3 * planeSize);
  for (let i = 0; i < planeSize; i++) {
    const r = rgba[i * 4] / 255;
    const g = rgba[i * 4 + 1] / 255;
    const b = rgba[i * 4 + 2] / 255;
    tensorData[i] = (r - IMAGENET_MEAN[0]) / IMAGENET_STD[0];
    tensorData[planeSize + i] = (g - IMAGENET_MEAN[1]) / IMAGENET_STD[1];
    tensorData[2 * planeSize + i] = (b - IMAGENET_MEAN[2]) / IMAGENET_STD[2];
  }

  const inputName = activeSession.inputNames[0] || "input";
  const inputTensor = new ort.Tensor("float32", tensorData, [1, 3, size, size]);
  const outputs = await activeSession.run({ [inputName]: inputTensor });

  // Tensores oficiais do RF-DETR-Seg: dets [1,200,4], labels [1,200,16], masks [1,200,108,108]
  const outEntries = Object.entries(outputs);
  const boxesTensor =
    outputs.dets ||
    outputs.pred_boxes ||
    outputs.boxes ||
    outEntries.find(([, t]) => t.dims.length === 3 && t.dims[2] === 4)?.[1];
  const logitsTensor =
    outputs.labels ||
    outputs.pred_logits ||
    outputs.logits ||
    outputs.scores ||
    outEntries.find(([, t]) => t.dims.length === 3 && t.dims[2] !== 4)?.[1];
  const masksTensor =
    outputs.masks ||
    outputs.pred_masks ||
    outEntries.find(([, t]) => t.dims.length === 4)?.[1];

  interface Candidate {
    queryIdx: number;
    classCode: string;
    confRaw: number;
    confCal: number;
    confirmTh: number;
    box: [number, number, number, number];
  }

  const candidates: Candidate[] = [];
  const temperature = Math.max(0.1, meta.temperature || 1.15);

  if (boxesTensor && logitsTensor) {
    const numQueries = boxesTensor.dims[1] ?? 0;
    const numClasses = logitsTensor.dims[2] ?? meta.class_codes.length;
    const boxArr = boxesTensor.data as Float32Array;
    const logitArr = logitsTensor.data as Float32Array;
    const classLimit = Math.min(numClasses, meta.class_codes.length);

    for (let q = 0; q < numQueries; q++) {
      let bestClassIdx = -1;
      let bestLogit = -Infinity;
      for (let c = 0; c < classLimit; c++) {
        const logit = Number(logitArr[q * numClasses + c]);
        if (logit > bestLogit) {
          bestLogit = logit;
          bestClassIdx = c;
        }
      }
      if (bestClassIdx < 0) continue;

      const confRaw = sigmoid(bestLogit);
      const confCal = Number(sigmoid(bestLogit / temperature).toFixed(4));
      const classCode = meta.class_codes[bestClassIdx] || "crack_structural";
      const confirmTh = meta.confirm_thresholds[classCode] ?? 0.72;
      const reviewTh = meta.review_thresholds[classCode] ?? 0.35;

      if (confCal < reviewTh) continue;

      // RF-DETR-Seg: box_format = cxcywh_normalized
      const b0 = Number(boxArr[q * 4]);
      const b1 = Number(boxArr[q * 4 + 1]);
      const b2 = Number(boxArr[q * 4 + 2]);
      const b3 = Number(boxArr[q * 4 + 3]);

      let nx1: number;
      let ny1: number;
      let nx2: number;
      let ny2: number;
      if (b2 <= 1.05 && b3 <= 1.05 && b0 <= 1.05 && b1 <= 1.05) {
        nx1 = Math.max(0.0, b0 - b2 / 2);
        ny1 = Math.max(0.0, b1 - b3 / 2);
        nx2 = Math.min(1.0, b0 + b2 / 2);
        ny2 = Math.min(1.0, b1 + b3 / 2);
      } else {
        nx1 = Math.max(0.0, b0 / size);
        ny1 = Math.max(0.0, b1 / size);
        nx2 = Math.min(1.0, b2 / size);
        ny2 = Math.min(1.0, b3 / size);
      }

      if (nx2 - nx1 < 0.01 || ny2 - ny1 < 0.01) continue;

      candidates.push({
        queryIdx: q,
        classCode,
        confRaw: Number(confRaw.toFixed(4)),
        confCal,
        confirmTh,
        box: [nx1, ny1, nx2, ny2],
      });
    }
  }

  // Ordena por confiança calibrada e aplica NMS por classe (IoU > 0.55)
  candidates.sort((a, b) => b.confCal - a.confCal);
  const kept: Candidate[] = [];
  for (const cand of candidates) {
    const duplicate = kept.some(
      (k) => k.classCode === cand.classCode && boxIoU(k.box, cand.box) > 0.55
    );
    if (!duplicate) {
      kept.push(cand);
      if (kept.length >= 18) break;
    }
  }

  const maskArr = masksTensor ? (masksTensor.data as Float32Array) : null;
  const maskH = masksTensor ? Number(masksTensor.dims[2] ?? 0) : 0;
  const maskW = masksTensor ? Number(masksTensor.dims[3] ?? 0) : 0;

  const findings: AnalyzedFindingDraft[] = kept.map((cand) => {
    const [nx1, ny1, nx2, ny2] = cand.box;
    let poly: number[][] | null = null;
    let areaRatio = Number(
      Math.max(0.001, Math.min(0.95, Math.abs((nx2 - nx1) * (ny2 - ny1)))).toFixed(5)
    );

    if (maskArr && maskH > 0 && maskW > 0) {
      const extracted = extractMaskPolygon(
        maskArr,
        cand.queryIdx * maskH * maskW,
        maskH,
        maskW,
        nx1,
        ny1,
        nx2,
        ny2
      );
      if (extracted) {
        poly = extracted.polygon;
        areaRatio = extracted.areaRatio;
      }
    }

    const cls = getTaxonomyByCode(cand.classCode);
    const d = nbr16747Defaults(cls.default_severity, cls.group);

    return {
      classCode: cls.code,
      labelPt: cls.label_pt,
      groupName: cls.group,
      severity: cls.default_severity,
      colorHex: cls.color_hex,
      polygonNorm: poly ?? boxToOctagon(nx1, ny1, nx2, ny2),
      maskAreaRatio: areaRatio,
      confidenceRaw: cand.confRaw,
      confidenceCalibrated: cand.confCal,
      decisionZone: cand.confCal >= cand.confirmTh ? "confirmed" : "needs_review",
      modelVersion: meta.model_version,
      criticalityNbr16747: d.criticality,
      pathologyOrigin: d.origin,
      gutGravity: d.g,
      gutUrgency: d.u,
      gutTendency: d.t,
      gutScore: d.g * d.u * d.t,
      recommendedAction: d.action,
    };
  });

  return { findings, info: activeInfo };
}
