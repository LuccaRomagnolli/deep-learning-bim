"use client";

import {
  ensureHostedOnnxLoaded,
  getLoadedOnnxInfo,
  runOnnxBrowserInference,
} from "./onnxBrowserEngine";
import { getTaxonomyByCode, nbr16747Defaults } from "./taxonomy";
import type { ImageQualityReport, QCStatus } from "./types";

export interface AnalyzePhotoOptions {
  remoteEndpointUrl?: string;
}

export interface AnalyzedFindingDraft {
  classCode: string;
  labelPt: string;
  groupName: string;
  severity: "low" | "medium" | "high" | "critical";
  colorHex: string;
  polygonNorm: number[][];
  maskAreaRatio: number;
  confidenceRaw: number;
  confidenceCalibrated: number;
  decisionZone: "confirmed" | "needs_review" | "rejected";
  modelVersion: string;
  criticalityNbr16747: "critico" | "regular" | "minimo";
  pathologyOrigin: "endogena" | "exogena" | "natural" | "funcional";
  gutGravity: number;
  gutUrgency: number;
  gutTendency: number;
  gutScore: number;
  recommendedAction: string;
}

export interface ClientAnalysisResult {
  imageDataUrl: string;
  width: number;
  height: number;
  qcReport: ImageQualityReport;
  modelVersion: string;
  modelMode: string;
  findings: AnalyzedFindingDraft[];
}

function calibrateProb(raw: number, temperature = 1.15): number {
  const p = Math.min(1 - 1e-6, Math.max(1e-6, raw));
  const logit = Math.log(p / (1 - p));
  return Number((1 / (1 + Math.exp(-logit / temperature))).toFixed(4));
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Não foi possível decodificar a imagem enviada."));
    img.src = src;
  });
}

function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("Erro ao ler o arquivo de imagem."));
    reader.readAsDataURL(file);
  });
}

/**
 * Executa Pre-flight Image QC (variância Laplaciana, luminância, clipping e resolução),
 * comprime a foto para armazenamento rápido e executa inferência ONNX Web / Cloud API / Preview.
 */
export async function analyzePhotoInBrowser(
  file: File,
  options?: AnalyzePhotoOptions
): Promise<ClientAnalysisResult> {
  const rawUrl = await fileToDataUrl(file);
  const img = await loadImageElement(rawUrl);
  const origW = img.naturalWidth || img.width;
  const origH = img.naturalHeight || img.height;

  // Compressão controlada para manter o documento Firestore bem abaixo de 380 KB
  const maxStoreSide = 920;
  const storeScale = Math.min(1, maxStoreSide / Math.max(origW, origH));
  const storeW = Math.max(1, Math.round(origW * storeScale));
  const storeH = Math.max(1, Math.round(origH * storeScale));
  const storeCanvas = document.createElement("canvas");
  storeCanvas.width = storeW;
  storeCanvas.height = storeH;
  const storeCtx = storeCanvas.getContext("2d");
  if (!storeCtx) throw new Error("Contexto 2D indisponível.");
  storeCtx.drawImage(img, 0, 0, storeW, storeH);

  let imageDataUrl = storeCanvas.toDataURL("image/jpeg", 0.72);
  if (imageDataUrl.length > 340000) {
    imageDataUrl = storeCanvas.toDataURL("image/jpeg", 0.5);
  }

  // Avaliação de QC e anomalias em escala padronizada <= 320px (rápido até em celular)
  const evalScale = Math.min(1, 320 / Math.max(origW, origH));
  const ew = Math.max(32, Math.round(origW * evalScale));
  const eh = Math.max(32, Math.round(origH * evalScale));
  const evalCanvas = document.createElement("canvas");
  evalCanvas.width = ew;
  evalCanvas.height = eh;
  const ectx = evalCanvas.getContext("2d");
  if (!ectx) throw new Error("Contexto 2D de análise indisponível.");
  ectx.drawImage(img, 0, 0, ew, eh);
  const rgba = ectx.getImageData(0, 0, ew, eh).data;

  const n = ew * eh;
  const gray = new Float32Array(n);
  let sumB = 0;
  let under = 0;
  let over = 0;
  for (let i = 0; i < n; i++) {
    const g = 0.299 * rgba[i * 4] + 0.587 * rgba[i * 4 + 1] + 0.114 * rgba[i * 4 + 2];
    gray[i] = g;
    sumB += g;
    if (g < 18) under++;
    if (g > 240) over++;
  }
  const meanB = sumB / n;
  let varB = 0;
  for (let i = 0; i < n; i++) {
    const d = gray[i] - meanB;
    varB += d * d;
  }
  const contrastStd = Math.sqrt(varB / n);

  const lapAbs = new Float32Array(n);
  let sumLap = 0;
  let sumLap2 = 0;
  let lapCount = 0;
  for (let y = 1; y < eh - 1; y++) {
    for (let x = 1; x < ew - 1; x++) {
      const idx = y * ew + x;
      const lap =
        -4 * gray[idx] + gray[idx - 1] + gray[idx + 1] + gray[idx - ew] + gray[idx + ew];
      lapAbs[idx] = Math.abs(lap);
      sumLap += lap;
      sumLap2 += lap * lap;
      lapCount++;
    }
  }
  const meanL = sumLap / Math.max(1, lapCount);
  const lapVar = Math.max(0, sumLap2 / Math.max(1, lapCount) - meanL * meanL);
  const underRatio = under / n;
  const overRatio = over / n;

  const flags: string[] = [];
  const recommendations: string[] = [];
  let sev = 0;
  if (origW < 512 || origH < 512) {
    flags.push("low_resolution");
    recommendations.push(`Resolução (${origW}x${origH}) abaixo de 512x512; aproxime a câmera.`);
    sev = Math.max(sev, 2);
  }
  if (lapVar < 25) {
    flags.push("severe_blur");
    recommendations.push("Foto muito desfocada/tremida. Refaça a captura com foco firme.");
    sev = Math.max(sev, 2);
  } else if (lapVar < 65) {
    flags.push("moderate_blur");
    recommendations.push("Nitidez moderada; detecções encaminhadas para revisão técnica.");
    sev = Math.max(sev, 1);
  }
  if (meanB < 35 || underRatio > 0.25) {
    flags.push("underexposed");
    recommendations.push("Ambiente escuro; use iluminação auxiliar.");
    sev = Math.max(sev, meanB < 22 ? 2 : 1);
  }
  if (meanB > 225 || overRatio > 0.25) {
    flags.push("overexposed");
    recommendations.push("Superexposição/estouro de luz; evite contraluz.");
    sev = Math.max(sev, meanB > 242 ? 2 : 1);
  }

  const sharpScore = Math.min(1, lapVar / 162.5);
  const expScore = Math.max(0, 1 - (Math.abs(meanB - 128) / 128) * 0.9 - (underRatio + overRatio) * 0.5);
  const resScore = Math.min(1, Math.min(origW, origH) / 1024);
  const qualityScore = Math.min(1, Math.max(0, 0.5 * sharpScore + 0.3 * expScore + 0.2 * resScore));
  const status: QCStatus = sev === 2 ? "fail" : sev === 1 ? "warn" : "pass";

  const qcReport: ImageQualityReport = {
    width: origW,
    height: origH,
    laplacian_variance: Number(lapVar.toFixed(2)),
    mean_brightness: Number(meanB.toFixed(2)),
    contrast_std: Number(contrastStd.toFixed(2)),
    underexposed_ratio: Number(underRatio.toFixed(4)),
    overexposed_ratio: Number(overRatio.toFixed(4)),
    quality_score: Number(qualityScore.toFixed(4)),
    status,
    flags,
    recommendations,
  };

  // 1. Garante o modelo ONNX treinado embarcado na infra Cloud Run (zero download manual)
  if (!getLoadedOnnxInfo()) {
    await ensureHostedOnnxLoaded();
  }
  if (getLoadedOnnxInfo()) {
    const onnxRes = await runOnnxBrowserInference(img);
    return {
      imageDataUrl,
      width: origW,
      height: origH,
      qcReport,
      modelVersion: onnxRes.info.metadata.model_version,
      modelMode:
        onnxRes.info.source === "hosted_cloud_run"
          ? "onnx_hosted_web_runtime"
          : "onnx_web_runtime",
      findings: onnxRes.findings,
    };
  }

  // 2. Se houver endpoint HTTPS Cloud GPU / FastAPI configurado, chama gateway /api/infer
  if (options?.remoteEndpointUrl) {
    try {
      const resp = await fetch("/api/infer", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          imageDataUrl,
          filename: file.name,
          remoteEndpointUrl: options.remoteEndpointUrl,
        }),
      });
      if (resp.ok) {
        const data = (await resp.json()) as {
          model_version?: string;
          findings?: Array<{
            class_code?: string;
            polygon_norm?: number[][];
            mask_area_ratio?: number;
            confidence_raw?: number;
            confidence_calibrated?: number;
            decision_zone?: "confirmed" | "needs_review" | "rejected";
          }>;
        };
        const mv = String(data.model_version || "onnx-cloud-api");
        const mapped: AnalyzedFindingDraft[] = (data.findings || []).map((raw) => {
          const cls = getTaxonomyByCode(String(raw.class_code || "crack_structural"));
          const d = nbr16747Defaults(cls.default_severity, cls.group);
          const confRaw = Number(raw.confidence_raw ?? 0.5);
          const confCal = Number(raw.confidence_calibrated ?? calibrateProb(confRaw));
          return {
            classCode: cls.code,
            labelPt: cls.label_pt,
            groupName: cls.group,
            severity: cls.default_severity,
            colorHex: cls.color_hex,
            polygonNorm: Array.isArray(raw.polygon_norm) ? raw.polygon_norm : [],
            maskAreaRatio: Number(raw.mask_area_ratio ?? 0.02),
            confidenceRaw: confRaw,
            confidenceCalibrated: confCal,
            decisionZone: raw.decision_zone || "needs_review",
            modelVersion: mv,
            criticalityNbr16747: d.criticality,
            pathologyOrigin: d.origin,
            gutGravity: d.g,
            gutUrgency: d.u,
            gutTendency: d.t,
            gutScore: d.g * d.u * d.t,
            recommendedAction: d.action,
          };
        });
        return {
          imageDataUrl,
          width: origW,
          height: origH,
          qcReport,
          modelVersion: mv,
          modelMode: "onnx_cloud_api",
          findings: mapped,
        };
      }
    } catch {
      // Fallback seguro para diagnóstico preview caso endpoint remoto fique indisponível
    }
  }

  // 3. Fallback transparente: Modo Diagnóstico Preview (pré-treino)
  const darkThresh = meanB - 1.25 * Math.max(contrastStd, 10);
  let cx1 = ew, cy1 = eh, cx2 = 0, cy2 = 0, crackPx = 0;
  let mx1 = ew, my1 = eh, mx2 = 0, my2 = 0, moistPx = 0;
  for (let y = 2; y < eh - 2; y++) {
    for (let x = 2; x < ew - 2; x++) {
      const idx = y * ew + x;
      if (gray[idx] < darkThresh) {
        if (lapAbs[idx] > 32) {
          crackPx++;
          if (x < cx1) cx1 = x;
          if (x > cx2) cx2 = x;
          if (y < cy1) cy1 = y;
          if (y > cy2) cy2 = y;
        } else {
          moistPx++;
          if (x < mx1) mx1 = x;
          if (x > mx2) mx2 = x;
          if (y < my1) my1 = y;
          if (y > my2) my2 = y;
        }
      }
    }
  }

  const modelVersion = "preview-diagnostic-0.1.0";
  const findings: AnalyzedFindingDraft[] = [];

  const pushCandidate = (
    code: string,
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    pxCount: number,
    baseConf: number
  ) => {
    if (pxCount < Math.max(25, n * 0.002) || x2 - x1 < 8 || y2 - y1 < 8) return;
    const nx1 = Math.max(0.02, x1 / ew);
    const ny1 = Math.max(0.02, y1 / eh);
    const nx2 = Math.min(0.98, x2 / ew);
    const ny2 = Math.min(0.98, y2 / eh);
    const dx = (nx2 - nx1) * 0.12;
    const dy = (ny2 - ny1) * 0.12;
    const poly = [
      [Number((nx1 + dx).toFixed(4)), Number(ny1.toFixed(4))],
      [Number((nx2 - dx).toFixed(4)), Number(ny1.toFixed(4))],
      [Number(nx2.toFixed(4)), Number((ny1 + dy).toFixed(4))],
      [Number(nx2.toFixed(4)), Number((ny2 - dy).toFixed(4))],
      [Number((nx2 - dx).toFixed(4)), Number(ny2.toFixed(4))],
      [Number((nx1 + dx).toFixed(4)), Number(ny2.toFixed(4))],
      [Number(nx1.toFixed(4)), Number((ny2 - dy).toFixed(4))],
      [Number(nx1.toFixed(4)), Number((ny1 + dy).toFixed(4))],
    ];
    const cls = getTaxonomyByCode(code);
    const areaRatio = Number(Math.min(0.95, pxCount / n).toFixed(5));
    const confRaw = Number(Math.min(0.68, baseConf + Math.min(0.1, areaRatio * 2.0)).toFixed(4));
    const confCal = calibrateProb(confRaw);
    const d = nbr16747Defaults(cls.default_severity, cls.group);
    findings.push({
      classCode: cls.code,
      labelPt: cls.label_pt,
      groupName: cls.group,
      severity: cls.default_severity,
      colorHex: cls.color_hex,
      polygonNorm: poly,
      maskAreaRatio: areaRatio,
      confidenceRaw: confRaw,
      confidenceCalibrated: confCal,
      decisionZone: "needs_review",
      modelVersion,
      criticalityNbr16747: d.criticality,
      pathologyOrigin: d.origin,
      gutGravity: d.g,
      gutUrgency: d.u,
      gutTendency: d.t,
      gutScore: d.g * d.u * d.t,
      recommendedAction: d.action,
    });
  };

  pushCandidate("crack_structural", cx1, cy1, cx2, cy2, crackPx, 0.56);
  pushCandidate("water_infiltration", mx1, my1, mx2, my2, moistPx, 0.49);

  return {
    imageDataUrl,
    width: origW,
    height: origH,
    qcReport,
    modelVersion,
    modelMode: "untrained_diagnostic_preview",
    findings,
  };
}
