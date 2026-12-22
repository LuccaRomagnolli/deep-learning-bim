"use client";

import { OFFICIAL_TAXONOMY, getTaxonomyByCode, nbr16747Defaults } from "./taxonomy";
import type { AnalyzedFindingDraft } from "./visionClient";

/**
 * Espelha `ONNXModelBundleMetadata` de `ml/export/onnx_export.py`
 * garantindo paridade exata entre treino Colab -> Google Drive -> App Cloud Run.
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
  inputNames: string[];
  outputNames: string[];
  metadata: OnnxBundleMetadata;
  loadedAt: string;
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
const IMAGENET_MEAN = [0.485, 0.456, 0.406];
const IMAGENET_STD = [0.229, 0.224, 0.225];

let activeSession: OrtSession | null = null;
let activeInfo: LoadedOnnxSessionInfo | null = null;
let ortLoadPromise: Promise<OrtGlobal> | null = null;

export function getDefaultBundleMetadata(): OnnxBundleMetadata {
  return {
    model_version: "rfdetr-seg-v1.0.0-onnx",
    architecture: "rfdetr-seg-medium",
    license: "Apache-2.0",
    taxonomy_version: "1.0.0",
    taxonomy_fingerprint: "nbr16747-v1",
    image_size: 672,
    temperature: 1.15,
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

export async function loadOnnxModelFiles(
  onnxFile: File,
  metadataFile?: File | null
): Promise<LoadedOnnxSessionInfo> {
  const ort = await loadOrtRuntime();

  let meta = getDefaultBundleMetadata();
  if (metadataFile) {
    const parsed = JSON.parse(await metadataFile.text()) as Partial<OnnxBundleMetadata>;
    meta = {
      ...meta,
      ...parsed,
      confirm_thresholds: {
        ...meta.confirm_thresholds,
        ...(parsed.confirm_thresholds || {}),
      },
      review_thresholds: {
        ...meta.review_thresholds,
        ...(parsed.review_thresholds || {}),
      },
    };
  } else {
    meta.model_version = onnxFile.name.replace(/\.onnx$/i, "");
  }

  const buffer = await onnxFile.arrayBuffer();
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
    fileName: onnxFile.name,
    fileSizeMb: Number((onnxFile.size / (1024 * 1024)).toFixed(2)),
    provider,
    inputNames: [...session.inputNames],
    outputNames: [...session.outputNames],
    metadata: meta,
    loadedAt: new Date().toISOString(),
  };

  return activeInfo;
}

function sigmoid(x: number): number {
  return 1 / (1 + Math.exp(-x));
}

function calibrateConfidence(rawProb: number, temperature: number): number {
  const p = Math.min(1 - 1e-6, Math.max(1e-6, rawProb));
  const logit = Math.log(p / (1 - p));
  return Number(sigmoid(logit / Math.max(0.1, temperature)).toFixed(4));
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

/**
 * Executa inferência real usando a sessão ONNX ativa (RF-DETR-Seg / DETR / detector compatível).
 * Retorna achados calibrados com Temperature Scaling e roteamento de 3 zonas.
 */
export async function runOnnxBrowserInference(
  img: HTMLImageElement
): Promise<{ findings: AnalyzedFindingDraft[]; info: LoadedOnnxSessionInfo }> {
  if (!activeSession || !activeInfo) {
    throw new Error("Nenhum modelo ONNX carregado no navegador.");
  }

  const ort = await loadOrtRuntime();
  const meta = activeInfo.metadata;
  const size = Math.max(224, Math.min(1024, meta.image_size || 672));

  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Contexto 2D indisponível para pré-processamento ONNX.");
  ctx.drawImage(img, 0, 0, size, size);
  const rgba = ctx.getImageData(0, 0, size, size).data;

  // NCHW Float32 normalizado (ImageNet mean/std)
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

  // Localiza tensores de saída padrão RF-DETR / DETR (dets/boxes [1,Q,4] + labels/logits [1,Q,C])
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

  const findings: AnalyzedFindingDraft[] = [];

  if (boxesTensor && logitsTensor) {
    const numQueries = boxesTensor.dims[1] ?? 0;
    const numClasses = logitsTensor.dims[2] ?? meta.class_codes.length;
    const boxArr = boxesTensor.data as Float32Array;
    const logitArr = logitsTensor.data as Float32Array;

    for (let q = 0; q < numQueries; q++) {
      let bestClassIdx = -1;
      let bestRawProb = 0;
      const classLimit = Math.min(numClasses, meta.class_codes.length);
      for (let c = 0; c < classLimit; c++) {
        const val = Number(logitArr[q * numClasses + c]);
        // Suporta tanto logits quanto probabilidades [0, 1]
        const prob = val >= 0 && val <= 1 ? val : sigmoid(val);
        if (prob > bestRawProb) {
          bestRawProb = prob;
          bestClassIdx = c;
        }
      }

      if (bestClassIdx < 0 || bestRawProb < 0.25) continue;

      const classCode = meta.class_codes[bestClassIdx] || "crack_structural";
      const confCal = calibrateConfidence(bestRawProb, meta.temperature || 1.15);
      const confirmTh = meta.confirm_thresholds[classCode] ?? 0.78;
      const reviewTh = meta.review_thresholds[classCode] ?? 0.45;

      if (confCal < reviewTh) continue;

      // DETR outputs typically normalized cx, cy, w, h in [0,1] (ou xyxy)
      const b0 = Number(boxArr[q * 4]);
      const b1 = Number(boxArr[q * 4 + 1]);
      const b2 = Number(boxArr[q * 4 + 2]);
      const b3 = Number(boxArr[q * 4 + 3]);

      let nx1: number;
      let ny1: number;
      let nx2: number;
      let ny2: number;
      if (b2 <= 1.05 && b3 <= 1.05 && b0 <= 1.05 && b1 <= 1.05) {
        // Assume cx, cy, w, h normalizado se b2 < b0 ou formato DETR
        nx1 = b0 - b2 / 2;
        ny1 = b1 - b3 / 2;
        nx2 = b0 + b2 / 2;
        ny2 = b1 + b3 / 2;
        if (nx1 < -0.1 || ny1 < -0.1) {
          nx1 = b0;
          ny1 = b1;
          nx2 = b2;
          ny2 = b3;
        }
      } else {
        nx1 = b0 / size;
        ny1 = b1 / size;
        nx2 = b2 / size;
        ny2 = b3 / size;
      }

      const poly = boxToOctagon(nx1, ny1, nx2, ny2);
      const areaRatio = Number(
        Math.max(0.001, Math.min(0.95, Math.abs((nx2 - nx1) * (ny2 - ny1)))).toFixed(5)
      );
      const cls = getTaxonomyByCode(classCode);
      const d = nbr16747Defaults(cls.default_severity, cls.group);

      findings.push({
        classCode: cls.code,
        labelPt: cls.label_pt,
        groupName: cls.group,
        severity: cls.default_severity,
        colorHex: cls.color_hex,
        polygonNorm: poly,
        maskAreaRatio: areaRatio,
        confidenceRaw: Number(bestRawProb.toFixed(4)),
        confidenceCalibrated: confCal,
        decisionZone: confCal >= confirmTh ? "confirmed" : "needs_review",
        modelVersion: meta.model_version,
        criticalityNbr16747: d.criticality,
        pathologyOrigin: d.origin,
        gutGravity: d.g,
        gutUrgency: d.u,
        gutTendency: d.t,
        gutScore: d.g * d.u * d.t,
        recommendedAction: d.action,
      });

      if (findings.length >= 20) break;
    }
  }

  return { findings, info: activeInfo };
}
