import fs from "node:fs";
import path from "node:path";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

const DEFAULT_DRIVE_EXPORTS_FOLDER_ID = "1h-vamyeSddJPBaYywWUgSf-vzU8Sdpt7";
const DEFAULT_COLAB_NOTEBOOK_ID = "1m0EsvkiFrJRdxew4cBcytJfL0pe5XbtO";
const HOSTED_ONNX_REL = "models/v1.1.0/rfdetr_seg_v1.onnx";
const HOSTED_META_REL = "models/v1.1.0/rfdetr_seg_v1.metadata.json";

export async function GET() {
  const remoteApiUrl = (process.env.INFERENCE_API_URL || "").trim().replace(/\/+$/, "");
  const driveExportsId = (
    process.env.DRIVE_EXPORTS_FOLDER_ID || DEFAULT_DRIVE_EXPORTS_FOLDER_ID
  ).trim();
  const colabNotebookId = (process.env.COLAB_NOTEBOOK_ID || DEFAULT_COLAB_NOTEBOOK_ID).trim();

  // Verifica se o modelo ONNX campeão treinado está embarcado na infra Cloud Run
  const publicDir = path.join(process.cwd(), "public");
  const hostedOnnxAbs = path.join(publicDir, HOSTED_ONNX_REL);
  const hostedMetaAbs = path.join(publicDir, HOSTED_META_REL);

  let hostedAvailable = false;
  let hostedSizeMb = 0;
  let hostedMeta: Record<string, unknown> | null = null;
  try {
    if (fs.existsSync(hostedOnnxAbs)) {
      const stat = fs.statSync(hostedOnnxAbs);
      if (stat.size > 1024 * 1024) {
        hostedAvailable = true;
        hostedSizeMb = Number((stat.size / (1024 * 1024)).toFixed(2));
      }
    }
    if (fs.existsSync(hostedMetaAbs)) {
      hostedMeta = JSON.parse(fs.readFileSync(hostedMetaAbs, "utf-8")) as Record<string, unknown>;
    }
  } catch {
    hostedAvailable = false;
  }

  let remoteHealthy = false;
  let remotePayload: Record<string, unknown> | null = null;

  if (remoteApiUrl && remoteApiUrl.startsWith("https://")) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 3000);
      const resp = await fetch(`${remoteApiUrl}/api/v1/model-info`, {
        signal: controller.signal,
        cache: "no-store",
      });
      clearTimeout(timer);
      if (resp.ok) {
        remoteHealthy = true;
        remotePayload = (await resp.json()) as Record<string, unknown>;
      }
    } catch {
      remoteHealthy = false;
    }
  }

  const defaultVersion = String(
    hostedMeta?.model_version || process.env.CHAMPION_MODEL_VERSION || "preview-diagnostic-0.1.0"
  );
  const defaultArch = String(
    hostedMeta?.architecture || process.env.CHAMPION_MODEL_ARCHITECTURE || "rfdetr-seg-medium"
  );
  const defaultTemp = Number(
    hostedMeta?.temperature ?? process.env.CALIBRATION_TEMPERATURE ?? 1.15
  );

  const modelMode = remoteHealthy
    ? "onnx_cloud_api"
    : hostedAvailable
      ? "onnx_hosted_web_runtime"
      : "untrained_diagnostic_preview";

  return NextResponse.json({
    model_version: String(remotePayload?.model_version || defaultVersion),
    architecture: String(remotePayload?.architecture || defaultArch),
    license: String(remotePayload?.license || hostedMeta?.license || "Apache-2.0"),
    model_mode: modelMode,
    is_production_trained: Boolean(
      remotePayload?.is_production_trained ?? (remoteHealthy || hostedAvailable)
    ),
    taxonomy_version: String(hostedMeta?.taxonomy_version || "1.0.0"),
    calibration_temperature: Number(remotePayload?.calibration_temperature ?? defaultTemp),
    image_size: Number(hostedMeta?.image_size ?? 432),
    hosted_onnx_available: hostedAvailable,
    hosted_onnx_url: hostedAvailable ? `/${HOSTED_ONNX_REL}` : null,
    hosted_metadata_url: hostedAvailable && hostedMeta ? `/${HOSTED_META_REL}` : null,
    hosted_onnx_size_mb: hostedSizeMb,
    inference_endpoint_configured: Boolean(remoteApiUrl),
    inference_endpoint_healthy: remoteHealthy,
    drive_exports_folder_id: driveExportsId,
    drive_exports_url: `https://drive.google.com/drive/folders/${driveExportsId}`,
    colab_notebook_url: `https://colab.research.google.com/drive/${colabNotebookId}`,
    quality_gate_targets: {
      min_mask_map50: 0.72,
      min_critical_recall: 0.85,
      max_healthy_fpr: 0.05,
      max_ece: 0.05,
    },
  });
}
