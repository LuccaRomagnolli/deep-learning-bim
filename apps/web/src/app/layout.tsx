import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Deep Learning BIM | Inspeção de Patologias Construtivas",
  description:
    "Plataforma de visão computacional de alta confiabilidade para segmentação de patologias, problemas construtivos, acabamento e degradação com integração BIM/IFC.",
  manifest: "/manifest.json",
};

export const viewport: Viewport = {
  themeColor: "#0f172a",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-BR">
      <body className="min-h-screen">{children}</body>
    </html>
  );
}
