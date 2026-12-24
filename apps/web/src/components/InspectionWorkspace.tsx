"use client";

import { useEffect, useMemo, useState } from "react";
import { onAuthStateChanged, type User } from "firebase/auth";
import {
  AlertTriangle,
  Box,
  Building2,
  Camera,
  Cpu,
  Database,
  Download,
  ExternalLink,
  FileText,
  Image as ImageIcon,
  ListOrdered,
  LogIn,
  LogOut,
  Plus,
  RefreshCw,
  ShieldCheck,
  TrendingUp,
  Upload,
  Wifi,
  WifiOff,
} from "lucide-react";
import { downloadInspectionBcfZip } from "@/lib/bcfZipClient";
import { auth, signInWithGooglePopup, signOutUser } from "@/lib/firebase";
import {
  createInspectionDoc,
  createManualFindingDoc,
  saveAnalyzedPhotoDocs,
  subscribeUserInspections,
  updateFindingReviewDoc,
} from "@/lib/firestoreRepo";
import {
  enqueueOfflinePhoto,
  listOfflinePhotos,
  removeOfflinePhoto,
  saveOriginal4kPhoto,
  type OfflinePendingUpload,
} from "@/lib/offlineStorage";
import {
  ensureHostedOnnxLoaded,
  type HostedLoadProgress,
  type LoadedOnnxSessionInfo,
} from "@/lib/onnxBrowserEngine";
import {
  buildIfcTemporalEvolution,
  openNbr16747PrintableReport,
} from "@/lib/reportGenerator";
import { OFFICIAL_TAXONOMY } from "@/lib/taxonomy";
import type { FindingRead, InspectionImageRead, InspectionRead } from "@/lib/types";
import { analyzePhotoInBrowser } from "@/lib/visionClient";
import { ActiveLearningPanel } from "./ActiveLearningPanel";
import { BimViewer3D } from "./BimViewer3D";
import { MaskCanvas } from "./MaskCanvas";
import { ModelControlPanel } from "./ModelControlPanel";
import { ReviewPanel, type ReviewSubmitPayload } from "./ReviewPanel";

type WorkspaceTab = "inspect2d" | "bim3d" | "gut" | "activelearning" | "model";

function makeSampleConcreteDataUrl(variant: 1 | 2): string {
  if (typeof document === "undefined") return "";
  const c = document.createElement("canvas");
  c.width = 720;
  c.height = 540;
  const ctx = c.getContext("2d");
  if (!ctx) return "";
  ctx.fillStyle = variant === 1 ? "#a3a7ad" : "#b5b8bc";
  ctx.fillRect(0, 0, 720, 540);
  for (let i = 0; i < 3600; i++) {
    const x = (i * 97) % 720;
    const y = (i * 53) % 540;
    const v = 135 + ((i * 29) % 45);
    ctx.fillStyle = `rgb(${v},${v},${v + 2})`;
    ctx.fillRect(x, y, 3, 3);
  }
  if (variant === 1) {
    ctx.strokeStyle = "#1f2937";
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(140, 70);
    ctx.lineTo(250, 190);
    ctx.lineTo(350, 320);
    ctx.lineTo(480, 465);
    ctx.stroke();
    ctx.fillStyle = "rgba(55,65,81,0.55)";
    ctx.beginPath();
    ctx.ellipse(560, 180, 82, 68, 0, 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.fillStyle = "rgba(45,62,80,0.45)";
    ctx.beginPath();
    ctx.ellipse(340, 270, 165, 115, 0.2, 0, Math.PI * 2);
    ctx.fill();
  }
  return c.toDataURL("image/png");
}

function buildReadOnlyShowcase(): InspectionRead {
  const now = new Date().toISOString();
  return {
    id: "showcase-demo",
    title: "Vistoria Demonstrativa — Torre A (Entre com Google para salvar)",
    site_id: "OBRA-SP-2026-TORRE-A",
    ifc_project_id: "2O2Fr$t4X7Zf8NOew3FNr2",
    ifc_model_name: "TorreA_Estrutural.ifc",
    inspector_name: "Eng. Inspetor",
    status: "open",
    created_at: now,
    images: [
      {
        id: "showcase-img-1",
        inspection_id: "showcase-demo",
        filename: "pilar_p14_trinca_subsolo.png",
        image_url: makeSampleConcreteDataUrl(1),
        sha256: "showcase-1",
        width: 1024,
        height: 768,
        qc_status: "pass",
        qc_report: {
          width: 1024,
          height: 768,
          laplacian_variance: 974.2,
          mean_brightness: 152.4,
          contrast_std: 36.2,
          underexposed_ratio: 0.01,
          overexposed_ratio: 0.0,
          quality_score: 0.94,
          status: "pass",
          flags: [],
          recommendations: [],
        },
        model_version: "preview-diagnostic-0.1.0",
        model_mode: "untrained_diagnostic_preview",
        ifc_element_guid: "3cUahvA8f8gP9xLkQ0mN1B",
        storey: "Subsolo 1",
        space_name: "Pilar P14",
        created_at: now,
        findings: [
          {
            id: "showcase-f-1",
            image_id: "showcase-img-1",
            class_code: "crack_structural",
            label_pt: "Fissura / Trinca / Rachadura",
            group_name: "structural_concrete",
            severity: "high",
            color_hex: "#EF4444",
            bbox_xyxy: [130, 65, 500, 470],
            polygon_norm: [
              [0.18, 0.11],
              [0.38, 0.31],
              [0.52, 0.56],
              [0.69, 0.88],
              [0.62, 0.9],
              [0.44, 0.61],
              [0.3, 0.38],
              [0.15, 0.16],
            ],
            mask_area_ratio: 0.045,
            confidence_raw: 0.88,
            confidence_calibrated: 0.83,
            decision_zone: "needs_review",
            model_version: "preview-diagnostic-0.1.0",
            criticality_nbr16747: "critico",
            pathology_origin: "endogena",
            gut_gravity: 5,
            gut_urgency: 5,
            gut_tendency: 4,
            gut_score: 100,
            recommended_action: "Escoramento preventivo e injeção de resina epóxi em 48h.",
            review_status: "approved",
            corrected_class_code: null,
            reviewer_name: "Eng. Inspetor",
            reviewer_notes: "Trinca estrutural ativa 0.4mm em pilar P14.",
            eligible_for_active_learning: true,
            reviewed_at: now,
          },
        ],
      },
      {
        id: "showcase-img-2",
        inspection_id: "showcase-demo",
        filename: "fachada_norte_infiltracao.png",
        image_url: makeSampleConcreteDataUrl(2),
        sha256: "showcase-2",
        width: 1024,
        height: 768,
        qc_status: "pass",
        qc_report: {
          width: 1024,
          height: 768,
          laplacian_variance: 812.5,
          mean_brightness: 164.0,
          contrast_std: 31.8,
          underexposed_ratio: 0.0,
          overexposed_ratio: 0.0,
          quality_score: 0.91,
          status: "pass",
          flags: [],
          recommendations: [],
        },
        model_version: "preview-diagnostic-0.1.0",
        model_mode: "untrained_diagnostic_preview",
        ifc_element_guid: "5eWcjxC0h0iR1zNmS2oP4J",
        storey: "Térreo",
        space_name: "Parede Fachada Norte",
        created_at: now,
        findings: [
          {
            id: "showcase-f-2",
            image_id: "showcase-img-2",
            class_code: "water_infiltration",
            label_pt: "Infiltração / Mancha de Umidade",
            group_name: "moisture_biodeterioration",
            severity: "high",
            color_hex: "#0284C7",
            bbox_xyxy: [170, 150, 510, 390],
            polygon_norm: [
              [0.24, 0.28],
              [0.71, 0.29],
              [0.72, 0.72],
              [0.24, 0.7],
            ],
            mask_area_ratio: 0.142,
            confidence_raw: 0.78,
            confidence_calibrated: 0.74,
            decision_zone: "needs_review",
            model_version: "preview-diagnostic-0.1.0",
            criticality_nbr16747: "regular",
            pathology_origin: "exogena",
            gut_gravity: 3,
            gut_urgency: 3,
            gut_tendency: 3,
            gut_score: 27,
            recommended_action: "Revisar impermeabilização da junta e repintar em até 30 dias.",
            review_status: "approved",
            corrected_class_code: null,
            reviewer_name: "Eng. Inspetor",
            reviewer_notes: "Mancha de umidade recorrente após chuvas.",
            eligible_for_active_learning: true,
            reviewed_at: now,
          },
        ],
      },
    ],
  };
}

export function InspectionWorkspace() {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState<boolean>(false);
  const [standaloneLink, setStandaloneLink] = useState<string | null>(null);

  const [showcase, setShowcase] = useState<InspectionRead | null>(null);
  const [inspections, setInspections] = useState<InspectionRead[]>([]);
  const [activeInspectionId, setActiveInspectionId] = useState<string | null>(null);
  const [activeImageId, setActiveImageId] = useState<string | null>(null);
  const [selectedFindingId, setSelectedFindingId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<WorkspaceTab>("inspect2d");

  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [infoToast, setInfoToast] = useState<string | null>(null);

  // Formulário Nova Vistoria
  const [showNewModal, setShowNewModal] = useState<boolean>(false);
  const [newTitle, setNewTitle] = useState("");
  const [newSiteId, setNewSiteId] = useState("");
  const [newIfcProject, setNewIfcProject] = useState("");
  const [newIfcModel, setNewIfcModel] = useState("");
  const [newInspector, setNewInspector] = useState("Eng. Inspetor");

  // Upload & Vínculo BIM
  const [ifcGuid, setIfcGuid] = useState("3cUahvA8f8gP9xLkQ0mN1B");
  const [storey, setStorey] = useState("Subsolo 1");
  const [spaceName, setSpaceName] = useState("Pilar P14");
  const [uploading, setUploading] = useState(false);

  // Modelo ONNX / Cloud API e Modo Desenho Manual BR
  const [loadedOnnx, setLoadedOnnx] = useState<LoadedOnnxSessionInfo | null>(null);
  const [hostedProgress, setHostedProgress] = useState<HostedLoadProgress | null>(null);
  const [remoteEndpointUrl, setRemoteEndpointUrl] = useState<string>("");
  const [drawMode, setDrawMode] = useState<boolean>(false);

  // PWA Offline-First & Fila Local IndexedDB
  const [isOnline, setIsOnline] = useState<boolean>(true);
  const [pendingOffline, setPendingOffline] = useState<OfflinePendingUpload[]>([]);
  const [syncingOffline, setSyncingOffline] = useState<boolean>(false);

  // Modal Laudo Técnico ABNT NBR 16747 (CREA/CAU + ART/RRT + Fotos com Máscaras)
  const [showReportModal, setShowReportModal] = useState<boolean>(false);
  const [reportCrea, setReportCrea] = useState<string>("");
  const [reportArt, setReportArt] = useState<string>("");
  const [reportClient, setReportClient] = useState<string>("");
  const [reportSummary, setReportSummary] = useState<string>("");

  // Constrói o showcase, registra Service Worker PWA e pré-carrega o modelo ONNX embarcado v1.1.0
  useEffect(() => {
    setShowcase(buildReadOnlyShowcase());
    setIsOnline(typeof navigator !== "undefined" ? navigator.onLine : true);
    void listOfflinePhotos().then(setPendingOffline);

    let cancelled = false;
    void ensureHostedOnnxLoaded((p) => {
      if (!cancelled) setHostedProgress(p);
    }).then((info) => {
      if (!cancelled && info) {
        setLoadedOnnx(info);
      }
    });

    if (typeof window !== "undefined") {
      if ("serviceWorker" in navigator) {
        navigator.serviceWorker.register("/sw.js").catch(() => {});
      }
      const onOnline = () => setIsOnline(true);
      const onOffline = () => setIsOnline(false);
      window.addEventListener("online", onOnline);
      window.addEventListener("offline", onOffline);
      return () => {
        cancelled = true;
        window.removeEventListener("online", onOnline);
        window.removeEventListener("offline", onOffline);
      };
    }
    return () => {
      cancelled = true;
    };
  }, []);

  // Gate de autenticação: somente anexa listeners quando user está autenticado
  useEffect(() => {
    let unsubData: (() => void) | null = null;
    const unsubAuth = onAuthStateChanged(auth, (u) => {
      unsubData?.();
      unsubData = null;
      setUser(u);
      setAuthReady(true);
      if (u) {
        setStandaloneLink(null);
        setNewInspector(u.displayName || u.email || "Eng. Inspetor");
        unsubData = subscribeUserInspections(
          u.uid,
          (items) => {
            setInspections(items);
            setErrorBanner(null);
          },
          (err) => setErrorBanner(err.message)
        );
      } else {
        setInspections([]);
      }
    });
    return () => {
      unsubData?.();
      unsubAuth();
    };
  }, []);

  const displayedInspections = useMemo(() => {
    if (user && inspections.length > 0) return inspections;
    return showcase ? [showcase] : [];
  }, [user, inspections, showcase]);

  const activeInspection =
    displayedInspections.find((i) => i.id === activeInspectionId) ??
    displayedInspections[0] ??
    null;

  const isShowcaseMode = !user || activeInspection?.id === "showcase-demo";

  const activeImage: InspectionImageRead | null =
    activeInspection?.images.find((im) => im.id === activeImageId) ??
    activeInspection?.images[0] ??
    null;

  const selectedFinding: FindingRead | null =
    activeImage?.findings.find((f) => f.id === selectedFindingId) ??
    activeImage?.findings[0] ??
    null;

  const gutRankedFindings = useMemo(() => {
    if (!activeInspection) return [];
    const items: Array<{ image: InspectionImageRead; finding: FindingRead }> = [];
    for (const img of activeInspection.images) {
      for (const f of img.findings) {
        if (f.review_status === "false_positive") continue;
        items.push({ image: img, finding: f });
      }
    }
    return items.sort((a, b) => b.finding.gut_score - a.finding.gut_score);
  }, [activeInspection]);

  const ifcTimeline = useMemo(
    () => buildIfcTemporalEvolution(displayedInspections),
    [displayedInspections]
  );

  async function syncPendingOfflineUploads() {
    if (!isOnline || syncingOffline) return;
    const queued = await listOfflinePhotos();
    if (queued.length === 0) {
      setPendingOffline([]);
      return;
    }
    const u = auth.currentUser;
    if (!u) return;

    setSyncingOffline(true);
    let synced = 0;
    try {
      for (const item of queued) {
        let targetInspId = item.inspectionId;
        if (!targetInspId) {
          targetInspId = await createInspectionDoc(u.uid, {
            title: `Vistoria Offline Sincronizada (${item.siteId})`,
            site_id: item.siteId || `OBRA-${new Date().getFullYear()}-OFFLINE`,
            inspector_name: u.displayName || u.email || "Eng. Inspetor",
          });
        }
        await saveAnalyzedPhotoDocs(
          u.uid,
          targetInspId,
          item.filename,
          item.analysis,
          item.bimMeta
        );
        await removeOfflinePhoto(item.id);
        synced++;
      }
      setPendingOffline(await listOfflinePhotos());
      if (synced > 0) {
        setInfoToast(`${synced} foto(s) capturada(s) offline sincronizada(s) com o Firestore!`);
        setTimeout(() => setInfoToast(null), 4500);
      }
    } catch (err) {
      setErrorBanner(
        err instanceof Error ? err.message : "Erro ao sincronizar fila offline."
      );
    } finally {
      setSyncingOffline(false);
    }
  }

  // Sincronização automática assim que a conexão e o login estiverem ativos
  useEffect(() => {
    if (isOnline && user && pendingOffline.length > 0 && !syncingOffline) {
      void syncPendingOfflineUploads();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOnline, user, pendingOffline.length]);

  async function ensureSignedIn(): Promise<User | null> {
    if (auth.currentUser) return auth.currentUser;
    const res = await signInWithGooglePopup();
    if (res.user) {
      setStandaloneLink(null);
      setErrorBanner(null);
      return res.user;
    }
    if (res.needsStandaloneBrowser && res.standaloneUrl) {
      setStandaloneLink(res.standaloneUrl);
    }
    if (res.errorMessage) {
      setErrorBanner(res.errorMessage);
    }
    return null;
  }

  async function handleSignInClick() {
    setErrorBanner(null);
    const u = await ensureSignedIn();
    if (u) {
      setInfoToast(`Conectado como ${u.displayName || u.email}. Suas vistorias agora são salvas com segurança.`);
      setTimeout(() => setInfoToast(null), 4000);
    }
  }

  async function handleCreateInspection(e: React.FormEvent) {
    e.preventDefault();
    if (!newTitle.trim() || !newSiteId.trim()) return;
    setErrorBanner(null);
    const u = await ensureSignedIn();
    if (!u) return;

    try {
      const id = await createInspectionDoc(u.uid, {
        title: newTitle.trim(),
        site_id: newSiteId.trim(),
        ifc_project_id: newIfcProject.trim() || undefined,
        ifc_model_name: newIfcModel.trim() || undefined,
        inspector_name: newInspector.trim() || u.displayName || "Eng. Inspetor",
      });
      setActiveInspectionId(id);
      setActiveImageId(null);
      setSelectedFindingId(null);
      setShowNewModal(false);
      setNewTitle("");
      setNewSiteId("");
      setNewIfcProject("");
      setNewIfcModel("");
      setInfoToast("Vistoria criada e salva com sucesso.");
      setTimeout(() => setInfoToast(null), 3500);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : "Erro ao criar vistoria.");
    }
  }

  async function handlePhotoUpload(file: File) {
    setErrorBanner(null);
    setUploading(true);
    try {
      const analysis = await analyzePhotoInBrowser(file, {
        remoteEndpointUrl: isOnline && remoteEndpointUrl ? remoteEndpointUrl : undefined,
      });

      const currentSiteId =
        activeInspection && activeInspection.id !== "showcase-demo"
          ? activeInspection.site_id
          : `OBRA-${new Date().getFullYear()}-01`;
      const currentTitle =
        activeInspection && activeInspection.id !== "showcase-demo"
          ? activeInspection.title
          : "Vistoria Predial — Nova Obra";

      // Modo Offline-First: sem sinal em obra/subsolo -> analisa localmente e enfileira em IndexedDB
      if (!isOnline) {
        const offlineId = `offline-${Date.now()}`;
        await enqueueOfflinePhoto({
          id: offlineId,
          inspectionId:
            activeInspection && activeInspection.id !== "showcase-demo"
              ? activeInspection.id
              : null,
          siteId: currentSiteId,
          filename: file.name,
          analysis,
          bimMeta: { ifcElementGuid: ifcGuid, storey, spaceName },
          capturedAt: new Date().toISOString(),
        });
        await saveOriginal4kPhoto({
          imageId: offlineId,
          siteId: currentSiteId,
          inspectionTitle: currentTitle,
          filename: file.name,
          width: analysis.width,
          height: analysis.height,
          sizeBytes: file.size,
          mimeType: file.type || "image/jpeg",
          ifcElementGuid: ifcGuid,
          storey,
          spaceName,
          capturedAt: new Date().toISOString(),
          blob: file,
        });
        setPendingOffline(await listOfflinePhotos());
        setInfoToast(
          `Sem internet: foto "${file.name}" + original 4K salvos na fila offline! Sincronização automática ao voltar o sinal.`
        );
        setTimeout(() => setInfoToast(null), 5000);
        return;
      }

      const u = await ensureSignedIn();
      if (!u) return;

      let targetInspectionId =
        activeInspection && activeInspection.id !== "showcase-demo" ? activeInspection.id : null;

      if (!targetInspectionId) {
        targetInspectionId = await createInspectionDoc(u.uid, {
          title: currentTitle,
          site_id: currentSiteId,
          ifc_project_id: "2O2Fr$t4X7Zf8NOew3FNr2",
          ifc_model_name: "TorreA_Estrutural.ifc",
          inspector_name: u.displayName || u.email || "Eng. Inspetor",
        });
        setActiveInspectionId(targetInspectionId);
      }

      const { imageId, firstFindingId } = await saveAnalyzedPhotoDocs(
        u.uid,
        targetInspectionId,
        file.name,
        analysis,
        {
          ifcElementGuid: ifcGuid,
          storey,
          spaceName,
        }
      );

      // Preserva o arquivo original em resolução total (4K/drone) no Cofre Local para exportação ao Google Drive (5 TB)
      await saveOriginal4kPhoto({
        imageId,
        siteId: currentSiteId,
        inspectionTitle: currentTitle,
        filename: file.name,
        width: analysis.width,
        height: analysis.height,
        sizeBytes: file.size,
        mimeType: file.type || "image/jpeg",
        ifcElementGuid: ifcGuid,
        storey,
        spaceName,
        capturedAt: new Date().toISOString(),
        blob: file,
      });

      setActiveImageId(imageId);
      setSelectedFindingId(firstFindingId);
      setActiveTab("inspect2d");
      setInfoToast(
        `Foto analisada via ${analysis.modelMode} (QC: ${analysis.qcReport.status.toUpperCase()}) e original 4K arquivado para o Drive!`
      );
      setTimeout(() => setInfoToast(null), 4500);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : "Erro ao analisar e salvar foto.");
    } finally {
      setUploading(false);
    }
  }

  async function handleReviewSubmit(findingId: string, payload: ReviewSubmitPayload) {
    setErrorBanner(null);
    const u = await ensureSignedIn();
    if (!u) return;

    if (findingId.startsWith("showcase-")) {
      setErrorBanner(
        "Você está visualizando o exemplo demonstrativo. Crie uma vistoria ou envie uma foto para salvar revisões reais."
      );
      return;
    }

    await updateFindingReviewDoc(findingId, payload);
    setInfoToast("Revisão técnica e Matriz GUT salvas com sucesso.");
    setTimeout(() => setInfoToast(null), 3500);
  }

  async function handleCreateManualFinding(payload: {
    classCode: string;
    polygonNorm: number[][];
    notes: string;
  }) {
    setErrorBanner(null);
    const u = await ensureSignedIn();
    if (!u) return;

    if (!activeInspection || !activeImage || activeInspection.id === "showcase-demo") {
      setErrorBanner(
        "Envie uma foto real (ou crie uma vistoria) antes de salvar anotações manuais de coleta BR."
      );
      return;
    }

    const findingId = await createManualFindingDoc(u.uid, {
      inspectionId: activeInspection.id,
      imageId: activeImage.id,
      classCode: payload.classCode,
      polygonNorm: payload.polygonNorm,
      reviewerName: u.displayName || activeInspection.inspector_name || "Eng. Inspetor",
      reviewerNotes: payload.notes,
    });
    setSelectedFindingId(findingId);
    setInfoToast("Polígono manual salvo e marcado como Ground Truth para Active Learning!");
    setTimeout(() => setInfoToast(null), 4000);
  }

  const isProductionModelActive = Boolean(loadedOnnx || remoteEndpointUrl);

  return (
    <div className="min-h-screen flex flex-col">
      {/* Top Header */}
      <header className="sticky top-0 z-20 border-b border-slate-800 bg-slate-900 text-white">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-blue-600 font-bold text-sm">
              BIM
            </div>
            <div>
              <h1 className="text-sm font-bold tracking-tight">
                Deep Learning BIM · Inspeção Predial de Alta Confiabilidade
              </h1>
              <p className="text-[11px] text-slate-300">
                Segmentação ONNX, Coleta BR Active Learning, Matriz GUT NBR 16747 e 3D BIM/IFC
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold ${
                isOnline
                  ? "border-emerald-700/60 bg-emerald-950/60 text-emerald-300"
                  : "border-amber-600 bg-amber-950/80 text-amber-200"
              }`}
              title="PWA Offline-First ativo (Firestore + IndexedDB)"
            >
              {isOnline ? <Wifi className="h-3.5 w-3.5" /> : <WifiOff className="h-3.5 w-3.5" />}
              {isOnline ? "PWA Online" : "Modo Offline"}
            </span>

            <button
              type="button"
              onClick={() => setActiveTab("model")}
              className="hidden xl:flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-800/80 px-3 py-1.5 text-xs hover:bg-slate-700"
            >
              <ShieldCheck
                className={`h-4 w-4 ${isProductionModelActive ? "text-emerald-400" : "text-blue-400"}`}
              />
              <span className="font-mono text-slate-200">
                {loadedOnnx
                  ? `ONNX · ${loadedOnnx.metadata.model_version.slice(0, 26)}`
                  : hostedProgress &&
                      (hostedProgress.stage === "downloading" ||
                        hostedProgress.stage === "initializing" ||
                        hostedProgress.stage === "checking")
                    ? `Carregando v1.1.0 · ${hostedProgress.percent}%`
                    : remoteEndpointUrl
                      ? "ONNX Cloud API · Ativo"
                      : "RF-DETR-Seg · Modelo ONNX"}
              </span>
            </button>

            {authReady && user ? (
              <div className="flex items-center gap-2">
                <span className="hidden sm:inline text-xs text-slate-300 max-w-[160px] truncate">
                  {user.displayName || user.email}
                </span>
                <button
                  type="button"
                  onClick={() => void signOutUser()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-2 text-xs font-medium text-slate-200 hover:bg-slate-700"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  Sair
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => void handleSignInClick()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-700"
              >
                <LogIn className="h-3.5 w-3.5" />
                Entrar com Google
              </button>
            )}

            <button
              type="button"
              onClick={() => setShowNewModal(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-500"
            >
              <Plus className="h-4 w-4" />
              Nova Vistoria
            </button>
          </div>
        </div>
      </header>

      {/* Banner de transparência do modelo ativo */}
      {isProductionModelActive ? (
        <div className="border-b border-emerald-200 bg-emerald-50 px-4 py-2 text-xs text-emerald-900">
          <div className="mx-auto flex max-w-7xl items-center gap-2">
            <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-600" />
            <span>
              <strong>Motor Neural Real Ativo:</strong>{" "}
              {loadedOnnx
                ? `${loadedOnnx.source === "hosted_cloud_run" ? "ONNX Embarcado Cloud Run" : "ONNX Runtime Web"} (${loadedOnnx.provider}) executando ${loadedOnnx.metadata.model_version} (${loadedOnnx.metadata.image_size}px · T=${loadedOnnx.metadata.temperature}).`
                : `Gateway Cloud API (/api/infer) conectado em ${remoteEndpointUrl}.`}{" "}
              Segmentação de instâncias + roteamento calibrado de 3 zonas ativo.
            </span>
          </div>
        </div>
      ) : hostedProgress &&
        (hostedProgress.stage === "checking" ||
          hostedProgress.stage === "downloading" ||
          hostedProgress.stage === "initializing") ? (
        <div className="border-b border-blue-200 bg-blue-50 px-4 py-2 text-xs text-blue-950">
          <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-2">
              <RefreshCw className="h-3.5 w-3.5 shrink-0 animate-spin text-blue-600" />
              <span>
                <strong>Inicializando Modelo Embarcado:</strong> {hostedProgress.detail}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <div className="h-1.5 w-28 overflow-hidden rounded-full bg-blue-200">
                <div
                  className="h-full bg-blue-600 transition-all duration-300"
                  style={{ width: `${hostedProgress.percent}%` }}
                />
              </div>
              <span className="font-mono text-[11px] font-semibold text-blue-800">
                {hostedProgress.percent}%
              </span>
            </div>
          </div>
        </div>
      ) : (
        <div className="border-b border-amber-200 bg-amber-50 px-4 py-2 text-xs text-amber-900">
          <div className="mx-auto flex max-w-7xl items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
              <span>
                <strong>Transparência de Confiabilidade:</strong> Sessão ONNX inativa — reative o
                modelo embarcado na aba Modelo ONNX.
              </span>
            </div>
            <button
              type="button"
              onClick={() => setActiveTab("model")}
              className="rounded border border-amber-300 bg-white px-2.5 py-0.5 text-[11px] font-semibold text-amber-900 hover:bg-amber-100"
            >
              Abrir Modelo ONNX →
            </button>
          </div>
        </div>
      )}

      {/* Banner Fila Offline (Obra / Subsolo sem sinal) */}
      {(!isOnline || pendingOffline.length > 0) && (
        <div className="border-b border-indigo-200 bg-indigo-50 px-4 py-2 text-xs text-indigo-950">
          <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <WifiOff className="h-4 w-4 shrink-0 text-indigo-600" />
              <span>
                {!isOnline
                  ? "Você está offline: continue fotografando e analisando localmente — tudo fica salvo em IndexedDB."
                  : `${pendingOffline.length} foto(s) capturada(s) offline aguardando envio ao Firestore.`}
              </span>
            </div>
            {isOnline && pendingOffline.length > 0 && (
              <button
                type="button"
                disabled={syncingOffline}
                onClick={() => void syncPendingOfflineUploads()}
                className="inline-flex items-center gap-1.5 rounded bg-indigo-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
              >
                <RefreshCw className={`h-3 w-3 ${syncingOffline ? "animate-spin" : ""}`} />
                {syncingOffline ? "Sincronizando..." : "Sincronizar Agora"}
              </button>
            )}
          </div>
        </div>
      )}

      {/* Fallback de autenticação em iframe embarcado / popup bloqueado */}
      {standaloneLink && (
        <div className="mx-auto mt-3 w-full max-w-7xl px-4">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-blue-200 bg-blue-50 px-4 py-3 text-xs text-blue-900">
            <span>
              O login do Google precisa ser concluído em uma janela completa do navegador.
            </span>
            <a
              href={standaloneLink}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-md bg-blue-600 px-3 py-1.5 font-semibold text-white hover:bg-blue-700"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              Open in Browser to Sign In
            </a>
          </div>
        </div>
      )}

      {infoToast && (
        <div className="mx-auto mt-3 w-full max-w-7xl px-4">
          <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs text-emerald-800">
            {infoToast}
          </div>
        </div>
      )}

      {errorBanner && (
        <div className="mx-auto mt-3 w-full max-w-7xl px-4">
          <div
            role="alert"
            className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800"
          >
            <strong>Aviso:</strong> {errorBanner}
          </div>
        </div>
      )}

      {/* Main Content */}
      <main className="mx-auto grid w-full max-w-7xl flex-1 grid-cols-1 gap-5 px-4 py-5 lg:grid-cols-12">
        {/* Sidebar: Lista de Vistorias */}
        <aside className="lg:col-span-3 space-y-4">
          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-500">
                <Building2 className="h-4 w-4 text-slate-400" />
                Vistorias / Obras
              </h2>
              <span className="text-xs text-slate-400">{displayedInspections.length}</span>
            </div>

            {isShowcaseMode && (
              <p className="mb-2.5 rounded-md bg-blue-50 px-2.5 py-2 text-[11px] text-blue-900 border border-blue-100">
                {user
                  ? "Você ainda não criou uma vistoria própria — clique em Nova Vistoria para começar."
                  : "Visualizando obra demonstrativa. Clique em Entrar com Google para salvar suas próprias vistorias."}
              </p>
            )}

            <div className="space-y-2">
              {displayedInspections.map((insp) => {
                const selected = insp.id === activeInspection?.id;
                return (
                  <button
                    key={insp.id}
                    type="button"
                    onClick={() => {
                      setActiveInspectionId(insp.id);
                      const firstImg = insp.images[0] ?? null;
                      setActiveImageId(firstImg?.id ?? null);
                      setSelectedFindingId(firstImg?.findings[0]?.id ?? null);
                    }}
                    className={`w-full rounded-lg border p-3 text-left transition ${
                      selected
                        ? "border-blue-500 bg-blue-50/60"
                        : "border-slate-200 hover:bg-slate-50"
                    }`}
                  >
                    <p className="text-xs font-semibold text-slate-900">{insp.title}</p>
                    <p className="mt-0.5 text-[11px] text-slate-500 font-mono">
                      site_id: {insp.site_id}
                    </p>
                    <div className="mt-1.5 flex items-center justify-between text-[11px] text-slate-500">
                      <span>{insp.images.length} fotos</span>
                      {insp.ifc_model_name && (
                        <span className="truncate max-w-[110px] text-blue-700 font-medium">
                          IFC vinculado
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Card de Exportação BCF e Laudo Técnico NBR 16747 */}
          {activeInspection && (
            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm space-y-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Integração BIM / Laudo NBR 16747
              </h3>
              <p className="text-xs text-slate-600">
                Exporte os achados priorizados pela Matriz GUT com GUID IFC para Revit/Navisworks ou
                emita o Laudo Técnico completo com fotos e máscaras.
              </p>
              <button
                type="button"
                onClick={() => void downloadInspectionBcfZip(activeInspection)}
                className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-slate-900 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-800"
              >
                <Download className="h-4 w-4" />
                Baixar Pacote .bcfzip
              </button>
              <button
                type="button"
                onClick={() => setShowReportModal(true)}
                className="inline-flex w-full items-center justify-center gap-2 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs font-semibold text-blue-900 hover:bg-blue-100"
              >
                <FileText className="h-4 w-4 text-blue-600" />
                Laudo NBR 16747 Completo (PDF)
              </button>
            </div>
          )}
        </aside>

        {/* Área Principal */}
        <section className="lg:col-span-9 space-y-4">
          {activeInspection && (
            <>
              {/* Painel de Captura / Upload + Metadados BIM + Navegação de Abas */}
              <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-bold text-slate-900">{activeInspection.title}</h2>
                    <p className="text-xs text-slate-500">
                      Inspetor: {activeInspection.inspector_name} · Obra:{" "}
                      <span className="font-mono">{activeInspection.site_id}</span>
                    </p>
                  </div>

                  {/* Tabs: 2D / 3D BIM / Matriz GUT / Coleta BR / Modelo ONNX */}
                  <div className="inline-flex flex-wrap rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-xs">
                    <button
                      type="button"
                      onClick={() => setActiveTab("inspect2d")}
                      className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 font-semibold transition ${
                        activeTab === "inspect2d"
                          ? "bg-white text-slate-900 shadow-sm"
                          : "text-slate-600 hover:text-slate-900"
                      }`}
                    >
                      <ImageIcon className="h-3.5 w-3.5" />
                      Inspeção 2D
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveTab("bim3d")}
                      className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 font-semibold transition ${
                        activeTab === "bim3d"
                          ? "bg-white text-blue-700 shadow-sm"
                          : "text-slate-600 hover:text-slate-900"
                      }`}
                    >
                      <Box className="h-3.5 w-3.5" />
                      3D BIM/IFC
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveTab("gut")}
                      className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 font-semibold transition ${
                        activeTab === "gut"
                          ? "bg-white text-red-700 shadow-sm"
                          : "text-slate-600 hover:text-slate-900"
                      }`}
                    >
                      <ListOrdered className="h-3.5 w-3.5" />
                      Matriz GUT ({gutRankedFindings.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveTab("activelearning")}
                      className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 font-semibold transition ${
                        activeTab === "activelearning"
                          ? "bg-white text-emerald-700 shadow-sm"
                          : "text-slate-600 hover:text-slate-900"
                      }`}
                    >
                      <Database className="h-3.5 w-3.5" />
                      Coleta BR
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveTab("model")}
                      className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 font-semibold transition ${
                        activeTab === "model"
                          ? "bg-white text-indigo-700 shadow-sm"
                          : "text-slate-600 hover:text-slate-900"
                      }`}
                    >
                      <Cpu className="h-3.5 w-3.5" />
                      Modelo ONNX
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-4">
                  <input
                    type="text"
                    maxLength={64}
                    placeholder="IFC Element GUID (clique no 3D)"
                    value={ifcGuid}
                    onChange={(e) => setIfcGuid(e.target.value)}
                    className="rounded-md border border-slate-200 px-2.5 py-2 text-xs font-mono"
                  />
                  <input
                    type="text"
                    maxLength={120}
                    placeholder="Pavimento (ex.: Subsolo 1)"
                    value={storey}
                    onChange={(e) => setStorey(e.target.value)}
                    className="rounded-md border border-slate-200 px-2.5 py-2 text-xs"
                  />
                  <input
                    type="text"
                    maxLength={120}
                    placeholder="Ambiente (ex.: Pilar P14)"
                    value={spaceName}
                    onChange={(e) => setSpaceName(e.target.value)}
                    className="rounded-md border border-slate-200 px-2.5 py-2 text-xs"
                  />
                  <label className="inline-flex cursor-pointer items-center justify-center gap-2 rounded-md bg-blue-600 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-700">
                    {uploading ? (
                      <>Analisando...</>
                    ) : (
                      <>
                        <Camera className="h-4 w-4" />
                        <span>Enviar / Fotografar</span>
                      </>
                    )}
                    <input
                      type="file"
                      accept="image/*"
                      capture="environment"
                      disabled={uploading}
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) void handlePhotoUpload(f);
                        e.target.value = "";
                      }}
                    />
                  </label>
                </div>

                {/* Mini galeria de fotos */}
                {activeInspection.images.length > 0 && activeTab === "inspect2d" && (
                  <div className="flex items-center gap-2 overflow-x-auto pb-1">
                    {activeInspection.images.map((img) => {
                      const active = img.id === activeImage?.id;
                      return (
                        <button
                          key={img.id}
                          type="button"
                          onClick={() => {
                            setActiveImageId(img.id);
                            setSelectedFindingId(img.findings[0]?.id ?? null);
                          }}
                          className={`shrink-0 rounded-md border px-2.5 py-1.5 text-left text-xs ${
                            active
                              ? "border-blue-600 bg-blue-50 text-blue-900 font-semibold"
                              : "border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100"
                          }`}
                        >
                          <div className="truncate max-w-[140px]">{img.filename}</div>
                          <div className="text-[10px] opacity-75">
                            {img.findings.length} achados · QC {img.qc_status}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Conteúdo da Aba Ativa */}
              {activeTab === "model" ? (
                <ModelControlPanel
                  remoteEndpointUrl={remoteEndpointUrl}
                  onChangeRemoteEndpointUrl={setRemoteEndpointUrl}
                  onModelStateChange={setLoadedOnnx}
                  hostedProgress={hostedProgress}
                  onHostedProgressChange={setHostedProgress}
                />
              ) : activeTab === "activelearning" ? (
                <ActiveLearningPanel
                  inspections={displayedInspections}
                  onJumpToDrawMode={() => {
                    setActiveTab("inspect2d");
                    setDrawMode(true);
                  }}
                />
              ) : activeTab === "bim3d" ? (
                <BimViewer3D
                  images={activeInspection.images}
                  selectedGuid={ifcGuid}
                  onSelectElement={(el) => {
                    setIfcGuid(el.guid);
                    setStorey(el.storey);
                    setSpaceName(el.name);
                  }}
                />
              ) : activeTab === "gut" ? (
                <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm space-y-3">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">
                      Priorização de Manutenção — Matriz GUT (ABNT NBR 16747)
                    </h3>
                    <p className="text-xs text-slate-500">
                      Ordenação automática por maior pontuação G × U × T. Clique em uma linha para auditar na foto.
                    </p>
                  </div>

                  {gutRankedFindings.length === 0 ? (
                    <p className="rounded-lg border border-dashed border-slate-200 p-8 text-center text-xs text-slate-500">
                      Nenhum achado ativo nesta vistoria ainda.
                    </p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="border-b border-slate-200 text-[11px] uppercase text-slate-500">
                          <tr>
                            <th className="py-2 pr-3">GUT</th>
                            <th className="py-2 pr-3">Criticidade</th>
                            <th className="py-2 pr-3">Patologia</th>
                            <th className="py-2 pr-3">Origem</th>
                            <th className="py-2 pr-3">Elemento IFC / Local</th>
                            <th className="py-2">Ação Recomendada</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {gutRankedFindings.map(({ image, finding }) => (
                            <tr
                              key={finding.id}
                              onClick={() => {
                                setActiveImageId(image.id);
                                setSelectedFindingId(finding.id);
                                setActiveTab("inspect2d");
                              }}
                              className="cursor-pointer hover:bg-blue-50/50"
                            >
                              <td className="py-2.5 pr-3">
                                <span
                                  className={`inline-block rounded px-2 py-0.5 font-mono font-bold text-white ${
                                    finding.gut_score >= 60
                                      ? "bg-red-600"
                                      : finding.gut_score >= 20
                                        ? "bg-amber-500"
                                        : "bg-emerald-600"
                                  }`}
                                >
                                  {finding.gut_score}
                                </span>
                                <span className="ml-1.5 text-[10px] text-slate-400 font-mono">
                                  ({finding.gut_gravity}×{finding.gut_urgency}×{finding.gut_tendency})
                                </span>
                              </td>
                              <td className="py-2.5 pr-3 uppercase font-semibold text-[11px]">
                                {finding.criticality_nbr16747}
                              </td>
                              <td className="py-2.5 pr-3 font-semibold text-slate-900">
                                {finding.label_pt}
                              </td>
                              <td className="py-2.5 pr-3 capitalize text-slate-600">
                                {finding.pathology_origin}
                              </td>
                              <td className="py-2.5 pr-3 text-slate-600">
                                <div>{image.space_name || image.filename}</div>
                                {image.ifc_element_guid && (
                                  <div className="font-mono text-[10px] text-blue-700">
                                    {image.ifc_element_guid}
                                  </div>
                                )}
                              </td>
                              <td className="py-2.5 text-slate-600 max-w-xs truncate">
                                {finding.recommended_action || "—"}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}

                  {/* Evolução Temporal por Elemento BIM/IFC */}
                  {ifcTimeline.length > 0 && (
                    <div className="mt-5 border-t border-slate-200 pt-4 space-y-2.5">
                      <div className="flex items-center justify-between">
                        <h4 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-700">
                          <TrendingUp className="h-4 w-4 text-blue-600" />
                          Evolução Temporal por Elemento BIM/IFC ({ifcTimeline.length})
                        </h4>
                        <span className="text-[11px] text-slate-500">
                          Histórico cruzado entre todas as vistorias
                        </span>
                      </div>
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        {ifcTimeline.map((entry) => {
                          const latest = entry.records[entry.records.length - 1];
                          const badge =
                            entry.trend === "worsening"
                              ? { label: "Agravamento", cls: "bg-red-100 text-red-800 border-red-200" }
                              : entry.trend === "improving"
                                ? { label: "Melhora", cls: "bg-emerald-100 text-emerald-800 border-emerald-200" }
                                : entry.trend === "stable"
                                  ? { label: "Estável", cls: "bg-slate-100 text-slate-700 border-slate-200" }
                                  : { label: "Registro Inicial", cls: "bg-blue-50 text-blue-800 border-blue-200" };
                          return (
                            <div
                              key={entry.ifcGuid}
                              className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 text-xs space-y-1"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-semibold text-slate-900 truncate">
                                  {entry.spaceLabel}
                                </span>
                                <span
                                  className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${badge.cls}`}
                                >
                                  {badge.label}
                                </span>
                              </div>
                              <div className="font-mono text-[10px] text-blue-700 truncate">
                                GUID: {entry.ifcGuid}
                              </div>
                              <div className="flex items-center justify-between text-[11px] text-slate-600 pt-1">
                                <span>{entry.records.length} registro(s)</span>
                                <span>
                                  Último GUT: <strong>{latest.maxGut}</strong> · Área:{" "}
                                  <strong>{latest.totalAreaPct}%</strong>
                                </span>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              ) : activeImage ? (
                <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
                  <div className="xl:col-span-8">
                    <MaskCanvas
                      image={activeImage}
                      selectedFindingId={selectedFinding?.id ?? null}
                      drawMode={drawMode}
                      onToggleDrawMode={setDrawMode}
                      onSelectFinding={(f) => setSelectedFindingId(f.id)}
                      onCreateManualFinding={handleCreateManualFinding}
                    />
                  </div>
                  <div className="xl:col-span-4">
                    <ReviewPanel
                      findings={activeImage.findings}
                      selectedFinding={selectedFinding}
                      taxonomy={OFFICIAL_TAXONOMY}
                      defaultReviewerName={
                        user?.displayName || activeInspection.inspector_name || "Eng. Inspetor"
                      }
                      onSelectFinding={(f) => setSelectedFindingId(f.id)}
                      onSubmitReview={handleReviewSubmit}
                    />
                  </div>
                </div>
              ) : (
                <div className="rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center text-xs text-slate-500">
                  <Upload className="mx-auto mb-2 h-6 w-6 text-slate-400" />
                  Envie uma foto da vistoria acima ou abra o{" "}
                  <strong>Visualizador 3D BIM/IFC</strong> para selecionar um elemento estrutural.
                </div>
              )}
            </>
          )}
        </section>
      </main>

      {/* Modal Nova Vistoria */}
      {showNewModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <form
            onSubmit={handleCreateInspection}
            className="w-full max-w-md rounded-xl bg-white p-5 shadow-xl space-y-3"
          >
            <h2 className="text-sm font-bold text-slate-900">Nova Vistoria Predial / BIM</h2>
            <label className="block text-xs font-medium text-slate-700">
              Título da Vistoria *
              <input
                required
                minLength={3}
                maxLength={200}
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="Ex.: Vistoria Estrutural e Fachada — Torre A"
                className="mt-1 w-full rounded-md border border-slate-200 px-3 py-2 text-xs"
              />
            </label>
            <label className="block text-xs font-medium text-slate-700">
              Identificador da Obra (site_id) *
              <input
                required
                minLength={2}
                maxLength={120}
                value={newSiteId}
                onChange={(e) => setNewSiteId(e.target.value)}
                placeholder="Ex.: OBRA-SP-2026-TORRE-A"
                className="mt-1 w-full rounded-md border border-slate-200 px-3 py-2 text-xs font-mono"
              />
            </label>
            <div className="grid grid-cols-2 gap-2">
              <label className="block text-xs font-medium text-slate-700">
                IFC Project ID (opcional)
                <input
                  maxLength={120}
                  value={newIfcProject}
                  onChange={(e) => setNewIfcProject(e.target.value)}
                  placeholder="2O2Fr$t4X7Zf8NOew3FNr2"
                  className="mt-1 w-full rounded-md border border-slate-200 px-3 py-2 text-xs font-mono"
                />
              </label>
              <label className="block text-xs font-medium text-slate-700">
                Modelo IFC (opcional)
                <input
                  maxLength={200}
                  value={newIfcModel}
                  onChange={(e) => setNewIfcModel(e.target.value)}
                  placeholder="TorreA_Estrutural.ifc"
                  className="mt-1 w-full rounded-md border border-slate-200 px-3 py-2 text-xs"
                />
              </label>
            </div>
            <label className="block text-xs font-medium text-slate-700">
              Inspetor Responsável
              <input
                required
                minLength={2}
                maxLength={120}
                value={newInspector}
                onChange={(e) => setNewInspector(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-200 px-3 py-2 text-xs"
              />
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowNewModal(false)}
                className="rounded-md border border-slate-200 px-3 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="rounded-md bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700"
              >
                Criar Vistoria
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal Emissão de Laudo NBR 16747 Completo (PDF) */}
      {showReportModal && activeInspection && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              openNbr16747PrintableReport(activeInspection, displayedInspections, {
                creaCau: reportCrea.trim() || undefined,
                artRrt: reportArt.trim() || undefined,
                clientName: reportClient.trim() || undefined,
                technicalSummary: reportSummary.trim() || undefined,
              });
              setShowReportModal(false);
              setInfoToast(
                "Laudo NBR 16747 completo aberto para impressão/PDF com máscaras e evolução IFC."
              );
              setTimeout(() => setInfoToast(null), 4000);
            }}
            className="w-full max-w-lg rounded-xl bg-white p-5 shadow-xl space-y-3"
          >
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                Emitir Laudo Técnico ABNT NBR 16747 (PDF)
              </h2>
              <p className="text-[11px] text-slate-500">
                Inclui Matriz GUT priorizada, registro fotográfico com máscaras de segmentação,
                evolução temporal por GUID IFC e bloco de assinatura técnica.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <label className="block text-xs font-medium text-slate-700">
                Registro CREA / CAU
                <input
                  maxLength={60}
                  value={reportCrea}
                  onChange={(e) => setReportCrea(e.target.value)}
                  placeholder="Ex.: CREA-SP 5069123456"
                  className="mt-1 w-full rounded-md border border-slate-200 px-3 py-2 text-xs font-mono"
                />
              </label>
              <label className="block text-xs font-medium text-slate-700">
                Número da ART / RRT
                <input
                  maxLength={60}
                  value={reportArt}
                  onChange={(e) => setReportArt(e.target.value)}
                  placeholder="Ex.: ART 28027230261234567"
                  className="mt-1 w-full rounded-md border border-slate-200 px-3 py-2 text-xs font-mono"
                />
              </label>
            </div>

            <label className="block text-xs font-medium text-slate-700">
              Contratante / Condomínio / Construtora
              <input
                maxLength={160}
                value={reportClient}
                onChange={(e) => setReportClient(e.target.value)}
                placeholder="Ex.: Condomínio Edifício Horizonte"
                className="mt-1 w-full rounded-md border border-slate-200 px-3 py-2 text-xs"
              />
            </label>

            <label className="block text-xs font-medium text-slate-700">
              Parecer Técnico Conclusivo (opcional)
              <textarea
                rows={3}
                maxLength={2000}
                value={reportSummary}
                onChange={(e) => setReportSummary(e.target.value)}
                placeholder="Resumo executivo das condições gerais, urgências estruturais e recomendações de manutenção conforme NBR 16747 / NBR 15575..."
                className="mt-1 w-full rounded-md border border-slate-200 px-3 py-2 text-xs"
              />
            </label>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowReportModal(false)}
                className="rounded-md border border-slate-200 px-3 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 rounded-md bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700"
              >
                <FileText className="h-3.5 w-3.5" />
                Gerar Laudo Completo
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
