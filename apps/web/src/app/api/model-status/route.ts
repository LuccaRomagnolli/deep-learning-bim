import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

const DEFAULT_DRIVE_EXPORTS_FOLDER_ID = "1Z-z7IVIqzZnDkezsGI3cv2BQtzcW50f6";
const DEFAULT_COLAB_NOTEBOOK_ID = "1m0EsvkiFrJRdxew4cBcytJfL0pe5XbtO";

export async function GET() {
  const remoteApiUrl = (process.env.INFERENCE_API_URL || "").trim().replace(/\/+$/, "");
  const modelVersion = (process.env.CHAMPION_MODEL_VERSION || "preview-diagnostic-0.1.0").trim();
  const architecture = (process.env.CHAMPION_MODEL_ARCHITECTURE || "rfdetr-seg-medium").trim();
  const temperature = Number(process.env.CALIBRATION_TEMPERATURE || "1.15");
  const driveExportsId = (
    process.env.DRIVE_EXPORTS_FOLDER_ID || DEFAULT_DRIVE_EXPORTS_FOLDER_ID
  ).trim();
  const colabNotebookId = (process.env.COLAB_NOTEBOOK_ID || DEFAULT_COLAB_NOTEBOOK_ID).trim();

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

  return NextResponse.json({
    model_version: String(remotePayload?.model_version || modelVersion),
    architecture: String(remotePayload?.architecture || architecture),
    license: String(remotePayload?.license || "Apache-2.0"),
    model_mode: remoteHealthy ? "onnx_cloud_api" : "untrained_diagnostic_preview",
    is_production_trained: Boolean(remotePayload?.is_production_trained ?? remoteHealthy),
    taxonomy_version: "1.0.0",
    calibration_temperature: Number(remotePayload?.calibration_temperature ?? temperature),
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
