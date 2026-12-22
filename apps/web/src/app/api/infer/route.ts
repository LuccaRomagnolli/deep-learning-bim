import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

function isSafeHttpsEndpoint(rawUrl: string): URL | null {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "https:") return null;
    const host = parsed.hostname.toLowerCase();
    // Bloqueia SSRF para endereços internos, loopback e metadata do GCP/AWS
    if (
      host === "localhost" ||
      host === "0.0.0.0" ||
      host === "::1" ||
      host === "metadata.google.internal" ||
      host.endsWith(".internal") ||
      host.endsWith(".local") ||
      host.startsWith("127.") ||
      host.startsWith("10.") ||
      host.startsWith("169.254.") ||
      host.startsWith("192.168.") ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host)
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as {
      imageDataUrl?: string;
      filename?: string;
      remoteEndpointUrl?: string;
    };

    const rawTarget = (body.remoteEndpointUrl || process.env.INFERENCE_API_URL || "")
      .trim()
      .replace(/\/+$/, "");

    if (!rawTarget) {
      return NextResponse.json(
        {
          error: "no_remote_endpoint",
          message:
            "Nenhum endpoint HTTPS de inferência configurado. Carregue o arquivo .onnx diretamente no navegador (WebGPU/WASM) ou informe a URL do seu servidor FastAPI.",
        },
        { status: 503 }
      );
    }

    const safeUrl = isSafeHttpsEndpoint(rawTarget);
    if (!safeUrl) {
      return NextResponse.json(
        {
          error: "invalid_endpoint",
          message:
            "URL de inferência inválida. Use um endpoint HTTPS público válido (ex.: Cloud Run / GPU API).",
        },
        { status: 400 }
      );
    }

    const dataUrl = String(body.imageDataUrl || "");
    const match = dataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,([A-Za-z0-9+/=]+)$/);
    if (!match) {
      return NextResponse.json(
        { error: "invalid_image", message: "Imagem base64 inválida." },
        { status: 400 }
      );
    }

    const mime = match[1];
    const buffer = Buffer.from(match[2], "base64");
    const filename = (body.filename || "inspection.jpg").replace(/[^a-zA-Z0-9._-]/g, "_");

    const form = new FormData();
    form.append("file", new Blob([buffer], { type: mime }), filename);

    const targetInferUrl = safeUrl.pathname.endsWith("/infer")
      ? safeUrl.toString()
      : `${safeUrl.origin}${safeUrl.pathname.replace(/\/+$/, "")}/api/v1/infer`;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 25000);
    const upstream = await fetch(targetInferUrl, {
      method: "POST",
      body: form,
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (!upstream.ok) {
      const txt = await upstream.text().catch(() => "");
      return NextResponse.json(
        {
          error: "upstream_failed",
          message: `Endpoint remoto respondeu HTTP ${upstream.status}: ${txt.slice(0, 200)}`,
        },
        { status: 502 }
      );
    }

    const payload = (await upstream.json()) as Record<string, unknown>;
    return NextResponse.json({
      ok: true,
      model_mode: "onnx_cloud_api",
      ...payload,
    });
  } catch (err) {
    return NextResponse.json(
      {
        error: "proxy_error",
        message: err instanceof Error ? err.message : "Erro ao chamar endpoint de inferência.",
      },
      { status: 502 }
    );
  }
}
