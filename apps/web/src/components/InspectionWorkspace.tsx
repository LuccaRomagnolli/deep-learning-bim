"use client";

import { useEffect, useMemo, useState } from "react";
import { onAuthStateChanged, type User } from "firebase/auth";
import {
  BookOpen,
  Building,
  Building2,
  Camera,
  CheckCircle2,
  ChevronDown,
  ClipboardList,
  Clock,
  Download,
  ExternalLink,
  FileText,
  Home,
  LogIn,
  LogOut,
  MapPin,
  Plus,
  RefreshCw,
  Settings2,
  Sparkles,
  TrendingUp,
  UserCheck,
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
  BRAND,
  LOCATION_PRESETS,
  getFriendlyPathology,
  getFriendlyUrgency,
  getIrisStatusCopy,
} from "@/lib/friendlyCopy";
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
import { PathologyGuidePanel } from "./PathologyGuidePanel";
import { ReviewPanel, type ReviewSubmitPayload } from "./ReviewPanel";

type WorkspaceTab = "diagnose" | "careplan" | "map3d" | "guide" | "specialist";
type SpecialistSubTab = "iris" | "training";

function makeSampleConcreteDataUrl(variant: 1 | 2): string {
  if (typeof document === "undefined") return "";
  const c = document.createElement("canvas");
  c.width = 720;
  c.height = 540;
  const ctx = c.getContext("2d");
  if (!ctx) return "";
  ctx.fillStyle = variant === 1 ? "#a8a59e" : "#b8b5ae";
  ctx.fillRect(0, 0, 720, 540);
  for (let i = 0; i < 3600; i++) {
    const x = (i * 97) % 720;
    const y = (i * 53) % 540;
    const v = 138 + ((i * 29) % 42);
    ctx.fillStyle = `rgb(${v},${v - 1},${v - 4})`;
    ctx.fillRect(x, y, 3, 3);
  }
  if (variant === 1) {
    ctx.strokeStyle = "#262320";
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(140, 70);
    ctx.lineTo(250, 190);
    ctx.lineTo(350, 320);
    ctx.lineTo(480, 465);
    ctx.stroke();
    ctx.fillStyle = "rgba(65,58,51,0.5)";
    ctx.beginPath();
    ctx.ellipse(560, 180, 82, 68, 0, 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.fillStyle = "rgba(45,68,78,0.45)";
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
    title: "Exemplo: Edifício Aurora — Bloco A",
    site_id: "EDIFICIO-AURORA-A",
    ifc_project_id: "2O2Fr$t4X7Zf8NOew3FNr2",
    ifc_model_name: "TorreA_Estrutural.ifc",
    inspector_name: "Equipe Vistora",
    status: "open",
    created_at: now,
    images: [
      {
        id: "showcase-img-1",
        inspection_id: "showcase-demo",
        filename: "pilar_garagem_trinca.png",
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
        model_version: "rfdetr_seg_pathology_v1.1.0",
        model_mode: "onnx_browser_hosted",
        ifc_element_guid: "3cUahvA8f8gP9xLkQ0mN1B",
        storey: "Subsolo 1",
        space_name: "Pilar da Garagem (P14)",
        created_at: now,
        findings: [
          {
            id: "showcase-f-1",
            image_id: "showcase-img-1",
            class_code: "crack_structural",
            label_pt: "Fissura / Trinca / Rachadura",
            group_name: "structural_concrete",
            severity: "high",
            color_hex: "#DC2626",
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
            decision_zone: "confirmed",
            model_version: "rfdetr_seg_pathology_v1.1.0",
            criticality_nbr16747: "critico",
            pathology_origin: "endogena",
            gut_gravity: 5,
            gut_urgency: 5,
            gut_tendency: 4,
            gut_score: 100,
            recommended_action:
              "Solicitar avaliação de um engenheiro civil para verificar a estrutura antes de qualquer pintura.",
            review_status: "approved",
            corrected_class_code: null,
            reviewer_name: "Equipe Vistora",
            reviewer_notes: "Trinca inclinada visível a olho nu no pilar próximo à vaga 14.",
            eligible_for_active_learning: true,
            reviewed_at: now,
          },
        ],
      },
      {
        id: "showcase-img-2",
        inspection_id: "showcase-demo",
        filename: "parede_externa_umidade.png",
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
        model_version: "rfdetr_seg_pathology_v1.1.0",
        model_mode: "onnx_browser_hosted",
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
            model_version: "rfdetr_seg_pathology_v1.1.0",
            criticality_nbr16747: "regular",
            pathology_origin: "exogena",
            gut_gravity: 3,
            gut_urgency: 3,
            gut_tendency: 3,
            gut_score: 27,
            recommended_action:
              "Revisar vedação externa e impermeabilizar antes de repintar a parede.",
            review_status: "pending",
            corrected_class_code: null,
            reviewer_name: null,
            reviewer_notes: "Mancha escurece sempre após dias de chuva forte.",
            eligible_for_active_learning: true,
            reviewed_at: null,
          },
        ],
      },
    ],
  };
}

function slugifySiteId(title: string, customRef: string): string {
  const base = (customRef.trim() || title.trim() || "IMOVEL")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .toUpperCase()
    .slice(0, 48);
  return base.length >= 2 ? base : `IMOVEL-${new Date().getFullYear()}`;
}

function VistoraBrandMark() {
  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
      className="h-10 w-10 shrink-0 rounded-xl shadow-sm"
    >
      <rect width="64" height="64" rx="16" fill="#0F5C4D" />
      <path
        d="M16 48V29C16 20.163 23.163 13 32 13C40.837 13 48 20.163 48 29V48"
        stroke="#F7F5F0"
        strokeWidth="3.5"
        strokeLinecap="round"
      />
      <path d="M13 48H51" stroke="#F7F5F0" strokeWidth="3.5" strokeLinecap="round" />
      <circle cx="32" cy="31" r="9.5" stroke="#F7F5F0" strokeWidth="3" />
      <circle cx="32" cy="31" r="4.5" fill="#D96B43" />
      <circle cx="34.5" cy="28.5" r="1.5" fill="#F7F5F0" />
    </svg>
  );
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
  const [activeTab, setActiveTab] = useState<WorkspaceTab>("diagnose");
  const [specialistSubTab, setSpecialistSubTab] = useState<SpecialistSubTab>("iris");

  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [infoToast, setInfoToast] = useState<string | null>(null);

  // Formulário Nova Vistoria (amigável)
  const [showNewModal, setShowNewModal] = useState<boolean>(false);
  const [newTitle, setNewTitle] = useState("");
  const [newSiteRef, setNewSiteRef] = useState("");
  const [newIfcProject, setNewIfcProject] = useState("");
  const [newIfcModel, setNewIfcModel] = useState("");
  const [newInspector, setNewInspector] = useState("Responsável pela vistoria");
  const [showNewModalAdvanced, setShowNewModalAdvanced] = useState(false);

  // Localização amigável da foto
  const [selectedPreset, setSelectedPreset] = useState<string>("Pilar ou Viga");
  const [ifcGuid, setIfcGuid] = useState("3cUahvA8f8gP9xLkQ0mN1B");
  const [storey, setStorey] = useState("Subsolo 1");
  const [spaceName, setSpaceName] = useState("Pilar P14");
  const [showLocationFields, setShowLocationFields] = useState(false);
  const [uploading, setUploading] = useState(false);

  // Motor da Íris (carregado automaticamente da infra Cloud Run)
  const [loadedOnnx, setLoadedOnnx] = useState<LoadedOnnxSessionInfo | null>(null);
  const [hostedProgress, setHostedProgress] = useState<HostedLoadProgress | null>(null);
  const [remoteEndpointUrl, setRemoteEndpointUrl] = useState<string>("");
  const [drawMode, setDrawMode] = useState<boolean>(false);

  // Funcionamento sem internet (obra/subsolo)
  const [isOnline, setIsOnline] = useState<boolean>(true);
  const [pendingOffline, setPendingOffline] = useState<OfflinePendingUpload[]>([]);
  const [syncingOffline, setSyncingOffline] = useState<boolean>(false);

  // Modal Relatório em PDF
  const [showReportModal, setShowReportModal] = useState<boolean>(false);
  const [showEngineerSignoff, setShowEngineerSignoff] = useState<boolean>(false);
  const [reportCrea, setReportCrea] = useState<string>("");
  const [reportArt, setReportArt] = useState<string>("");
  const [reportClient, setReportClient] = useState<string>("");
  const [reportSummary, setReportSummary] = useState<string>("");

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

  useEffect(() => {
    let unsubData: (() => void) | null = null;
    const unsubAuth = onAuthStateChanged(auth, (u) => {
      unsubData?.();
      unsubData = null;
      setUser(u);
      setAuthReady(true);
      if (u) {
        setStandaloneLink(null);
        setNewInspector(u.displayName || u.email || "Responsável pela vistoria");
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

  const prioritizedFindings = useMemo(() => {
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

  const irisStatus = getIrisStatusCopy(loadedOnnx, hostedProgress, remoteEndpointUrl);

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
            title: `Vistoria salva sem internet (${item.siteId})`,
            site_id: item.siteId || `IMOVEL-${new Date().getFullYear()}-OFFLINE`,
            inspector_name: u.displayName || u.email || "Responsável pela vistoria",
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
        setInfoToast(
          `${synced} foto(s) tirada(s) sem internet foram salvas na sua conta com sucesso.`
        );
        setTimeout(() => setInfoToast(null), 4500);
      }
    } catch (err) {
      setErrorBanner(
        err instanceof Error ? err.message : "Não foi possível sincronizar as fotos pendentes."
      );
    } finally {
      setSyncingOffline(false);
    }
  }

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
      setInfoToast(
        `Olá, ${u.displayName || u.email}! Suas vistorias e fotos agora ficam salvas na sua conta.`
      );
      setTimeout(() => setInfoToast(null), 4000);
    }
  }

  async function handleCreateInspection(e: React.FormEvent) {
    e.preventDefault();
    if (!newTitle.trim()) return;
    setErrorBanner(null);
    const u = await ensureSignedIn();
    if (!u) return;

    const computedSiteId = slugifySiteId(newTitle, newSiteRef);

    try {
      const id = await createInspectionDoc(u.uid, {
        title: newTitle.trim(),
        site_id: computedSiteId,
        ifc_project_id: newIfcProject.trim() || undefined,
        ifc_model_name: newIfcModel.trim() || undefined,
        inspector_name: newInspector.trim() || u.displayName || "Responsável pela vistoria",
      });
      setActiveInspectionId(id);
      setActiveImageId(null);
      setSelectedFindingId(null);
      setShowNewModal(false);
      setNewTitle("");
      setNewSiteRef("");
      setNewIfcProject("");
      setNewIfcModel("");
      setActiveTab("diagnose");
      setInfoToast("Novo imóvel cadastrado! Agora envie a primeira foto para a Íris analisar.");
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
          : `IMOVEL-${new Date().getFullYear()}-01`;
      const currentTitle =
        activeInspection && activeInspection.id !== "showcase-demo"
          ? activeInspection.title
          : "Minha Primeira Vistoria";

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
          `Sem internet no momento: a Íris analisou "${file.name}" e guardou no seu aparelho para salvar assim que o sinal voltar.`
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
          inspector_name: u.displayName || u.email || "Responsável pela vistoria",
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
      setActiveTab("diagnose");
      const count = analysis.findings.length;
      setInfoToast(
        count > 0
          ? `Análise concluída! A Íris encontrou ${count} ${
              count === 1 ? "ponto de atenção" : "pontos de atenção"
            } na foto.`
          : "Análise concluída! A Íris não encontrou sinais críticos aparentes nesta foto."
      );
      setTimeout(() => setInfoToast(null), 4500);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : "Erro ao analisar e salvar a foto.");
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
        "Você está explorando o imóvel de exemplo. Envie uma foto sua ou clique em Nova Vistoria para salvar confirmações reais."
      );
      return;
    }

    await updateFindingReviewDoc(findingId, payload);
    setInfoToast(
      payload.reviewStatus === "false_positive"
        ? "Ponto descartado do diagnóstico e do relatório."
        : "Diagnóstico confirmado e salvo no seu Plano de Cuidados."
    );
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
        "Envie uma foto do seu imóvel (ou crie uma vistoria) antes de salvar marcações próprias."
      );
      return;
    }

    const findingId = await createManualFindingDoc(u.uid, {
      inspectionId: activeInspection.id,
      imageId: activeImage.id,
      classCode: payload.classCode,
      polygonNorm: payload.polygonNorm,
      reviewerName:
        u.displayName || activeInspection.inspector_name || "Responsável pela vistoria",
      reviewerNotes: payload.notes,
    });
    setSelectedFindingId(findingId);
    setInfoToast("Problema marcado na foto e incluído no diagnóstico!");
    setTimeout(() => setInfoToast(null), 4000);
  }

  const urgentTotal = prioritizedFindings.filter(
    ({ finding }) => getFriendlyUrgency(finding).level === "urgent"
  ).length;

  return (
    <div className="min-h-screen flex flex-col">
      {/* Cabeçalho Vistora — limpo, acolhedor e sem siglas técnicas */}
      <header className="sticky top-0 z-20 border-b border-canvas-line bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3.5 sm:px-6">
          <div className="flex items-center gap-3">
            <VistoraBrandMark />
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-lg font-extrabold tracking-tight text-ink">{BRAND.appName}</h1>
                <span className="rounded-full bg-brand-50 px-2.5 py-0.5 text-xs font-semibold text-brand-700">
                  com a {BRAND.modelName}
                </span>
              </div>
              <p className="text-xs text-ink-secondary">{BRAND.tagline}</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {!isOnline && (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-300 bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-900">
                <WifiOff className="h-3.5 w-3.5" />
                Sem internet (salvando no aparelho)
              </span>
            )}

            <button
              id="iris-status-pill"
              type="button"
              onClick={() => {
                setActiveTab("specialist");
                setSpecialistSubTab("iris");
              }}
              className={`inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-semibold transition ${
                irisStatus.state === "ready"
                  ? "border-brand-200 bg-brand-50 text-brand-800 hover:bg-brand-100"
                  : irisStatus.state === "loading"
                    ? "border-clay-100 bg-clay-50 text-clay-700"
                    : "border-canvas-line bg-canvas text-ink-secondary hover:bg-canvas-subtle"
              }`}
              title="Ver detalhes sobre a assistente visual Íris"
            >
              {irisStatus.state === "loading" ? (
                <RefreshCw className="h-3.5 w-3.5 animate-spin text-clay-600" />
              ) : (
                <Sparkles className="h-3.5 w-3.5 text-brand-600" />
              )}
              <span>{irisStatus.shortLabel}</span>
            </button>

            {authReady && user ? (
              <div className="flex items-center gap-2">
                <span className="hidden md:inline text-xs font-medium text-ink-secondary max-w-[150px] truncate">
                  {user.displayName || user.email}
                </span>
                <button
                  id="sign-out-btn"
                  type="button"
                  onClick={() => void signOutUser()}
                  className="vistora-btn-secondary px-3 py-1.5 text-xs"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  Sair
                </button>
              </div>
            ) : (
              <button
                id="sign-in-btn"
                type="button"
                onClick={() => void handleSignInClick()}
                className="vistora-btn-secondary px-3.5 py-2 text-xs font-semibold"
              >
                <LogIn className="h-3.5 w-3.5 text-brand-600" />
                Entrar com Google
              </button>
            )}

            <button
              id="new-inspection-btn"
              type="button"
              onClick={() => setShowNewModal(true)}
              className="vistora-btn-primary px-3.5 py-2 text-xs"
            >
              <Plus className="h-4 w-4" />
              Nova Vistoria
            </button>
          </div>
        </div>

        {/* Barra discreta apenas enquanto a Íris carrega pela primeira vez */}
        {irisStatus.state === "loading" && (
          <div className="border-t border-canvas-line bg-canvas px-4 py-2 text-xs text-ink-secondary">
            <div className="mx-auto flex max-w-7xl items-center justify-between gap-3">
              <span>{irisStatus.bannerMessage}</span>
              <div className="flex items-center gap-2">
                <div className="h-1.5 w-28 overflow-hidden rounded-full bg-canvas-line">
                  <div
                    className="h-full bg-brand-600 transition-all duration-300"
                    style={{ width: `${irisStatus.percent}%` }}
                  />
                </div>
                <span className="font-semibold text-brand-700">{irisStatus.percent}%</span>
              </div>
            </div>
          </div>
        )}
      </header>

      {/* Fila de fotos sem internet */}
      {(!isOnline || pendingOffline.length > 0) && (
        <div className="border-b border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-950">
          <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <WifiOff className="h-4 w-4 shrink-0 text-amber-700" />
              <span>
                {!isOnline
                  ? "Você está sem internet: pode continuar tirando fotos normalmente — a Íris analisa no aparelho e salva depois."
                  : `${pendingOffline.length} foto(s) tirada(s) sem internet pronta(s) para salvar na sua conta.`}
              </span>
            </div>
            {isOnline && pendingOffline.length > 0 && (
              <button
                type="button"
                disabled={syncingOffline}
                onClick={() => void syncPendingOfflineUploads()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-brand-600 px-3 py-1 text-xs font-semibold text-white hover:bg-brand-700 disabled:opacity-50"
              >
                <RefreshCw className={`h-3 w-3 ${syncingOffline ? "animate-spin" : ""}`} />
                {syncingOffline ? "Salvando..." : "Salvar agora"}
              </button>
            )}
          </div>
        </div>
      )}

      {standaloneLink && (
        <div className="mx-auto mt-3 w-full max-w-7xl px-4 sm:px-6">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-brand-200 bg-brand-50 px-4 py-3 text-xs text-brand-900">
            <span>Para concluir o login com Google, abra o Vistora em uma nova aba.</span>
            <a
              href={standaloneLink}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-xl bg-brand-600 px-3.5 py-1.5 font-semibold text-white hover:bg-brand-700"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              Abrir em nova aba para entrar
            </a>
          </div>
        </div>
      )}

      {infoToast && (
        <div className="mx-auto mt-3 w-full max-w-7xl px-4 sm:px-6">
          <div className="flex items-center gap-2 rounded-2xl border border-brand-200 bg-brand-50 px-4 py-3 text-xs font-medium text-brand-900">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-brand-700" />
            <span>{infoToast}</span>
          </div>
        </div>
      )}

      {errorBanner && (
        <div className="mx-auto mt-3 w-full max-w-7xl px-4 sm:px-6">
          <div
            role="alert"
            className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-900"
          >
            <strong>Atenção:</strong> {errorBanner}
          </div>
        </div>
      )}

      {/* Conteúdo Principal */}
      <main className="mx-auto grid w-full max-w-7xl flex-1 grid-cols-1 gap-6 px-4 py-6 sm:px-6 lg:grid-cols-12">
        {/* Coluna Lateral: Seus Imóveis + Emissão Rápida de Relatório */}
        <aside className="lg:col-span-3 space-y-4">
          <div className="vistora-card p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-ink-secondary">
                <Home className="h-4 w-4 text-brand-600" />
                Imóveis e Vistorias
              </h2>
              <span className="rounded-full bg-canvas px-2 py-0.5 text-xs font-semibold text-ink-secondary">
                {displayedInspections.length}
              </span>
            </div>

            {isShowcaseMode && (
              <div className="rounded-xl bg-canvas p-3 text-xs leading-relaxed text-ink-secondary">
                {user
                  ? "Este é um exemplo interativo. Clique em Nova Vistoria ou envie uma foto para criar a sua."
                  : "Explore o exemplo abaixo à vontade. Entre com sua conta Google quando quiser salvar suas próprias fotos."}
              </div>
            )}

            <div className="space-y-2">
              {displayedInspections.map((insp) => {
                const selected = insp.id === activeInspection?.id;
                const totalProblems = insp.images.reduce(
                  (acc, im) =>
                    acc + im.findings.filter((f) => f.review_status !== "false_positive").length,
                  0
                );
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
                    className={`w-full rounded-xl border p-3 text-left transition ${
                      selected
                        ? "border-brand-600 bg-brand-50/70"
                        : "border-canvas-line hover:bg-canvas"
                    }`}
                  >
                    <p className="text-sm font-bold text-ink leading-snug">{insp.title}</p>
                    <div className="mt-1.5 flex items-center justify-between text-xs text-ink-secondary">
                      <span>
                        {insp.images.length} {insp.images.length === 1 ? "foto" : "fotos"}
                      </span>
                      <span>
                        {totalProblems}{" "}
                        {totalProblems === 1 ? "ponto encontrado" : "pontos encontrados"}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Card de Relatório Simples e Claro */}
          {activeInspection && (
            <div className="vistora-card p-4 space-y-3">
              <div className="space-y-1">
                <h3 className="text-sm font-bold text-ink">Relatório pronto para compartilhar</h3>
                <p className="text-xs leading-relaxed text-ink-secondary">
                  Gere um documento organizado com as fotos marcadas pela <strong>Íris</strong>,
                  prioridades e orientações de reparo para enviar ao síndico, proprietário ou
                  profissional.
                </p>
              </div>
              <button
                id="open-report-modal-btn"
                type="button"
                onClick={() => setShowReportModal(true)}
                className="vistora-btn-primary w-full text-xs"
              >
                <FileText className="h-4 w-4" />
                Gerar Relatório em PDF
              </button>
            </div>
          )}
        </aside>

        {/* Área Principal do Diagnóstico */}
        <section className="lg:col-span-9 space-y-5">
          {activeInspection && (
            <>
              {/* Navegação Principal Limpa */}
              <div className="vistora-card p-3 sm:p-4 flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    id="tab-diagnose"
                    type="button"
                    onClick={() => setActiveTab("diagnose")}
                    className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
                      activeTab === "diagnose"
                        ? "bg-brand-600 text-white shadow-sm"
                        : "text-ink-secondary hover:bg-canvas hover:text-ink"
                    }`}
                  >
                    <Camera className="h-4 w-4" />
                    Diagnóstico por Foto
                  </button>

                  <button
                    id="tab-careplan"
                    type="button"
                    onClick={() => setActiveTab("careplan")}
                    className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
                      activeTab === "careplan"
                        ? "bg-brand-600 text-white shadow-sm"
                        : "text-ink-secondary hover:bg-canvas hover:text-ink"
                    }`}
                  >
                    <ClipboardList className="h-4 w-4" />
                    Plano de Cuidados ({prioritizedFindings.length})
                    {urgentTotal > 0 && activeTab !== "careplan" && (
                      <span className="rounded-full bg-red-100 px-1.5 py-0.5 text-[10px] font-bold text-red-700">
                        {urgentTotal} urgente{urgentTotal > 1 ? "s" : ""}
                      </span>
                    )}
                  </button>

                  <button
                    id="tab-map3d"
                    type="button"
                    onClick={() => setActiveTab("map3d")}
                    className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
                      activeTab === "map3d"
                        ? "bg-brand-600 text-white shadow-sm"
                        : "text-ink-secondary hover:bg-canvas hover:text-ink"
                    }`}
                  >
                    <Building className="h-4 w-4" />
                    Mapa 3D
                  </button>

                  <button
                    id="tab-guide"
                    type="button"
                    onClick={() => setActiveTab("guide")}
                    className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
                      activeTab === "guide"
                        ? "bg-brand-600 text-white shadow-sm"
                        : "text-ink-secondary hover:bg-canvas hover:text-ink"
                    }`}
                  >
                    <BookOpen className="h-4 w-4" />
                    Guia de Patologias
                  </button>
                </div>

                {/* Acesso discreto para especialistas/engenheiros */}
                <button
                  id="tab-specialist"
                  type="button"
                  onClick={() => setActiveTab("specialist")}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-medium transition ${
                    activeTab === "specialist"
                      ? "bg-ink text-white"
                      : "text-ink-muted hover:bg-canvas hover:text-ink"
                  }`}
                >
                  <Settings2 className="h-3.5 w-3.5" />
                  Avançado
                </button>
              </div>

              {/* ABA 1: DIAGNÓSTICO POR FOTO (Fluxo Guiado Centrado no Usuário) */}
              {activeTab === "diagnose" && (
                <div className="space-y-5">
                  {/* Bloco Guiado de Captura de Patologia */}
                  <div className="vistora-card p-5 sm:p-6 space-y-4">
                    <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
                      <div className="space-y-1 max-w-xl">
                        <h2 className="text-lg font-bold text-ink">
                          Viu uma trinca, mancha ou acabamento soltando?
                        </h2>
                        <p className="text-sm text-ink-secondary">
                          Escolha onde fica o local, envie uma foto e a{" "}
                          <strong className="text-ink">Íris</strong> destaca o problema e explica o
                          que fazer em segundos.
                        </p>
                      </div>

                      <label
                        id="primary-photo-upload-cta"
                        className="vistora-btn-primary cursor-pointer px-5 py-3 text-sm shrink-0 shadow-lift"
                      >
                        {uploading ? (
                          <>
                            <RefreshCw className="h-4 w-4 animate-spin" />
                            <span>A Íris está analisando…</span>
                          </>
                        ) : (
                          <>
                            <Camera className="h-5 w-5" />
                            <span>Fotografar ou enviar imagem</span>
                          </>
                        )}
                        <input
                          id="photo-file-input"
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

                    {/* Seletor rápido de local em 1 toque (sem pedir códigos nem GUIDs) */}
                    <div className="space-y-2.5 border-t border-canvas-line pt-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-ink">
                          Onde fica o local da próxima foto?
                        </span>
                        <button
                          type="button"
                          onClick={() => setShowLocationFields((v) => !v)}
                          className="inline-flex items-center gap-1 text-xs font-medium text-brand-700 hover:text-brand-800"
                        >
                          <span>
                            {showLocationFields ? "Ocultar detalhes do cômodo" : "Personalizar cômodo ou andar"}
                          </span>
                          <ChevronDown
                            className={`h-3.5 w-3.5 transition-transform ${
                              showLocationFields ? "rotate-180" : ""
                            }`}
                          />
                        </button>
                      </div>

                      <div className="flex flex-wrap gap-2">
                        {LOCATION_PRESETS.map((preset) => {
                          const active = selectedPreset === preset.label;
                          return (
                            <button
                              key={preset.label}
                              type="button"
                              onClick={() => {
                                setSelectedPreset(preset.label);
                                setSpaceName(preset.spaceName);
                                setStorey(preset.storey);
                                setIfcGuid(preset.ifcGuid);
                              }}
                              className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
                                active
                                  ? "bg-brand-100 text-brand-900 ring-1 ring-brand-600/30"
                                  : "border border-canvas-line bg-canvas text-ink-secondary hover:bg-canvas-subtle"
                              }`}
                            >
                              {preset.label}
                            </button>
                          );
                        })}
                      </div>

                      {showLocationFields && (
                        <div className="grid grid-cols-1 gap-2.5 pt-1 sm:grid-cols-2">
                          <label className="block text-xs font-medium text-ink-secondary">
                            Nome do cômodo ou local
                            <input
                              type="text"
                              maxLength={120}
                              placeholder="Ex.: Quarto do casal, Garagem vaga 14"
                              value={spaceName}
                              onChange={(e) => setSpaceName(e.target.value)}
                              className="vistora-input mt-1 py-2 text-xs"
                            />
                          </label>
                          <label className="block text-xs font-medium text-ink-secondary">
                            Andar ou bloco (opcional)
                            <input
                              type="text"
                              maxLength={120}
                              placeholder="Ex.: Térreo, 3º andar, Bloco B"
                              value={storey}
                              onChange={(e) => setStorey(e.target.value)}
                              className="vistora-input mt-1 py-2 text-xs"
                            />
                          </label>
                        </div>
                      )}
                    </div>

                    {/* Galeria horizontal de fotos deste imóvel */}
                    {activeInspection.images.length > 0 && (
                      <div className="flex items-center gap-2 overflow-x-auto border-t border-canvas-line pt-3.5 pb-1">
                        <span className="shrink-0 text-xs font-semibold text-ink-muted pr-1">
                          Fotos ({activeInspection.images.length}):
                        </span>
                        {activeInspection.images.map((img, index) => {
                          const active = img.id === activeImage?.id;
                          const activeCount = img.findings.filter(
                            (f) => f.review_status !== "false_positive"
                          ).length;
                          return (
                            <button
                              key={img.id}
                              type="button"
                              onClick={() => {
                                setActiveImageId(img.id);
                                setSelectedFindingId(img.findings[0]?.id ?? null);
                              }}
                              className={`shrink-0 rounded-xl border px-3 py-2 text-left text-xs transition ${
                                active
                                  ? "border-brand-600 bg-brand-50 text-brand-900 font-semibold"
                                  : "border-canvas-line bg-canvas text-ink-secondary hover:bg-canvas-subtle"
                              }`}
                            >
                              <div className="truncate max-w-[165px]">
                                {img.space_name || `Foto ${index + 1}`}
                              </div>
                              <div className="text-[11px] text-ink-muted font-normal">
                                {activeCount === 0
                                  ? "Sem alertas"
                                  : `${activeCount} ${
                                      activeCount === 1 ? "ponto detectado" : "pontos detectados"
                                    }`}
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* Resultado Visual: Foto com Destaques + Cartões de Diagnóstico da Íris */}
                  {activeImage ? (
                    <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
                      <div className="xl:col-span-7">
                        <MaskCanvas
                          image={activeImage}
                          selectedFindingId={selectedFinding?.id ?? null}
                          drawMode={drawMode}
                          onToggleDrawMode={setDrawMode}
                          onSelectFinding={(f) => setSelectedFindingId(f.id)}
                          onCreateManualFinding={handleCreateManualFinding}
                        />
                      </div>
                      <div className="xl:col-span-5">
                        <ReviewPanel
                          findings={activeImage.findings}
                          selectedFinding={selectedFinding}
                          taxonomy={OFFICIAL_TAXONOMY}
                          defaultReviewerName={
                            user?.displayName ||
                            activeInspection.inspector_name ||
                            "Responsável pela vistoria"
                          }
                          onSelectFinding={(f) => setSelectedFindingId(f.id)}
                          onSubmitReview={handleReviewSubmit}
                        />
                      </div>
                    </div>
                  ) : (
                    <div className="vistora-card p-12 text-center space-y-3">
                      <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-50 text-brand-600">
                        <Camera className="h-6 w-6" />
                      </div>
                      <h3 className="text-base font-bold text-ink">
                        Pronto para analisar a primeira foto deste imóvel
                      </h3>
                      <p className="mx-auto max-w-md text-sm text-ink-secondary">
                        Clique em <strong>Fotografar ou enviar imagem</strong> acima. A Íris analisa
                        a superfície na hora e monta o plano de cuidados automaticamente.
                      </p>
                    </div>
                  )}
                </div>
              )}

              {/* ABA 2: PLANO DE CUIDADOS (Substitui a antiga "Matriz GUT" por linguagem humana) */}
              {activeTab === "careplan" && (
                <div className="space-y-5">
                  <div className="vistora-card p-5 sm:p-6 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <h3 className="text-lg font-bold text-ink">
                          Plano de Cuidados — O que resolver primeiro
                        </h3>
                        <p className="text-sm text-ink-secondary">
                          A Íris organizou os problemas encontrados em{" "}
                          <strong>{activeInspection.title}</strong> do mais urgente ao mais simples.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setShowReportModal(true)}
                        className="vistora-btn-primary text-xs"
                      >
                        <FileText className="h-4 w-4" />
                        Baixar Relatório em PDF
                      </button>
                    </div>

                    {prioritizedFindings.length === 0 ? (
                      <div className="rounded-2xl border border-dashed border-canvas-line bg-canvas p-10 text-center text-sm text-ink-secondary">
                        Nenhum problema pendente registrado neste imóvel até o momento.
                      </div>
                    ) : (
                      <div className="space-y-3">
                        {prioritizedFindings.map(({ image, finding }, idx) => {
                          const friendly = getFriendlyPathology(
                            finding.corrected_class_code || finding.class_code
                          );
                          const urg = getFriendlyUrgency(finding);
                          return (
                            <div
                              key={finding.id}
                              onClick={() => {
                                setActiveImageId(image.id);
                                setSelectedFindingId(finding.id);
                                setActiveTab("diagnose");
                              }}
                              className="cursor-pointer rounded-2xl border border-canvas-line bg-white p-4 transition hover:border-brand-500 hover:shadow-soft"
                            >
                              <div className="flex flex-wrap items-start justify-between gap-2">
                                <div className="flex items-center gap-2.5">
                                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-canvas text-xs font-bold text-ink">
                                    {idx + 1}
                                  </span>
                                  <div>
                                    <h4 className="text-base font-bold text-ink">
                                      {friendly.friendlyName}
                                    </h4>
                                    <p className="flex items-center gap-1.5 text-xs text-ink-secondary">
                                      <MapPin className="h-3.5 w-3.5 text-brand-600" />
                                      {[image.space_name, image.storey]
                                        .filter(Boolean)
                                        .join(" · ") || image.filename}
                                    </p>
                                  </div>
                                </div>

                                <span
                                  className={`rounded-full px-3 py-1 text-xs font-semibold ${urg.badgeCls}`}
                                >
                                  {urg.label} · {urg.actionTag}
                                </span>
                              </div>

                              <p className="mt-3 text-sm text-ink-secondary leading-relaxed">
                                <strong className="text-ink">Recomendação:</strong>{" "}
                                {finding.recommended_action || friendly.whatToDo}
                              </p>

                              <div className="mt-3 flex flex-wrap items-center gap-4 text-xs text-ink-muted">
                                <span className="inline-flex items-center gap-1.5">
                                  <UserCheck className="h-3.5 w-3.5 text-brand-600" />
                                  Quem procurar: <strong className="text-ink">{friendly.whoToCall}</strong>
                                </span>
                                <span className="inline-flex items-center gap-1.5">
                                  <Clock className="h-3.5 w-3.5 text-clay-600" />
                                  Prazo: <strong className="text-ink">{friendly.suggestedTimeframe}</strong>
                                </span>
                                <span className="ml-auto font-semibold text-brand-700">
                                  Ver na foto →
                                </span>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {/* Evolução ao longo do tempo em linguagem humana */}
                    {ifcTimeline.length > 0 && (
                      <div className="mt-6 border-t border-canvas-line pt-5 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <h4 className="flex items-center gap-2 text-sm font-bold text-ink">
                            <TrendingUp className="h-4 w-4 text-brand-600" />
                            Acompanhamento dos locais vistoriados
                          </h4>
                          <span className="text-xs text-ink-muted">
                            Compara fotos antigas e novas do mesmo local
                          </span>
                        </div>
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                          {ifcTimeline.map((entry) => {
                            const badge =
                              entry.trend === "worsening"
                                ? {
                                    label: "Aumentou desde a última foto",
                                    cls: "bg-red-50 text-red-800 border-red-200",
                                  }
                                : entry.trend === "improving"
                                  ? {
                                      label: "Melhorou",
                                      cls: "bg-brand-50 text-brand-800 border-brand-200",
                                    }
                                  : entry.trend === "stable"
                                    ? {
                                        label: "Estável",
                                        cls: "bg-canvas text-ink-secondary border-canvas-line",
                                      }
                                    : {
                                        label: "Primeira foto registrada",
                                        cls: "bg-canvas text-ink-secondary border-canvas-line",
                                      };
                            return (
                              <div
                                key={entry.ifcGuid}
                                className="rounded-xl border border-canvas-line bg-canvas/60 p-3.5 text-xs space-y-1.5"
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <span className="font-bold text-ink truncate">
                                    {entry.spaceLabel}
                                  </span>
                                  <span
                                    className={`shrink-0 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${badge.cls}`}
                                  >
                                    {badge.label}
                                  </span>
                                </div>
                                <p className="text-ink-secondary">
                                  {entry.records.length}{" "}
                                  {entry.records.length === 1
                                    ? "foto registrada neste local"
                                    : "fotos comparadas ao longo do tempo"}
                                </p>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* ABA 3: MAPA 3D DO IMÓVEL */}
              {activeTab === "map3d" && (
                <BimViewer3D
                  images={activeInspection.images}
                  selectedGuid={ifcGuid}
                  onSelectElement={(el) => {
                    setIfcGuid(el.guid);
                    setStorey(el.storey);
                    setSpaceName(el.name);
                  }}
                />
              )}

              {/* ABA 4: GUIA VISUAL DE PATOLOGIAS */}
              {activeTab === "guide" && (
                <PathologyGuidePanel
                  onStartPhotoWithContext={(suggestedCategory) => {
                    setSpaceName(suggestedCategory);
                    setActiveTab("diagnose");
                  }}
                />
              )}

              {/* ABA 5: ÁREA AVANÇADA / PARA ESPECIALISTAS (Esconde ONNX, BCF e Active Learning do fluxo comum) */}
              {activeTab === "specialist" && (
                <div className="space-y-4">
                  <div className="vistora-card p-5 flex flex-wrap items-center justify-between gap-3">
                    <div className="space-y-0.5">
                      <h3 className="text-base font-bold text-ink">
                        Opções para Engenheiros e Especialistas
                      </h3>
                      <p className="text-xs text-ink-secondary">
                        Recursos técnicos opcionais: funcionamento interno da Íris, exportação para
                        softwares de engenharia (.bcfzip) e curadoria de imagens.
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setSpecialistSubTab("iris")}
                        className={`rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
                          specialistSubTab === "iris"
                            ? "bg-brand-600 text-white"
                            : "border border-canvas-line bg-canvas text-ink-secondary hover:bg-canvas-subtle"
                        }`}
                      >
                        Sobre a Íris (IA)
                      </button>
                      <button
                        type="button"
                        onClick={() => setSpecialistSubTab("training")}
                        className={`rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
                          specialistSubTab === "training"
                            ? "bg-brand-600 text-white"
                            : "border border-canvas-line bg-canvas text-ink-secondary hover:bg-canvas-subtle"
                        }`}
                      >
                        Curadoria de Imagens & Treino
                      </button>
                      <button
                        type="button"
                        onClick={() => void downloadInspectionBcfZip(activeInspection)}
                        className="vistora-btn-secondary py-2 text-xs"
                      >
                        <Download className="h-3.5 w-3.5 text-brand-600" />
                        Exportar BIM (.bcfzip)
                      </button>
                    </div>
                  </div>

                  {specialistSubTab === "iris" ? (
                    <ModelControlPanel
                      remoteEndpointUrl={remoteEndpointUrl}
                      onChangeRemoteEndpointUrl={setRemoteEndpointUrl}
                      onModelStateChange={setLoadedOnnx}
                      hostedProgress={hostedProgress}
                      onHostedProgressChange={setHostedProgress}
                    />
                  ) : (
                    <ActiveLearningPanel
                      inspections={displayedInspections}
                      onJumpToDrawMode={() => {
                        setActiveTab("diagnose");
                        setDrawMode(true);
                      }}
                    />
                  )}
                </div>
              )}
            </>
          )}
        </section>
      </main>

      {/* Modal Nova Vistoria — Simples e Humano */}
      {showNewModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/50 p-4 backdrop-blur-xs">
          <form
            onSubmit={handleCreateInspection}
            className="w-full max-w-md rounded-2xl border border-canvas-line bg-white p-6 shadow-lift space-y-4"
          >
            <div className="space-y-1">
              <h2 className="flex items-center gap-2 text-base font-bold text-ink">
                <Building2 className="h-5 w-5 text-brand-600" />
                Cadastrar Imóvel ou Vistoria
              </h2>
              <p className="text-xs text-ink-secondary">
                Dê um nome fácil de reconhecer para organizar suas fotos e gerar o relatório.
              </p>
            </div>

            <label className="block text-xs font-semibold text-ink">
              Nome do imóvel ou local *
              <input
                required
                minLength={3}
                maxLength={200}
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="Ex.: Apartamento 42 — Edifício Aurora"
                className="vistora-input mt-1.5"
              />
            </label>

            <label className="block text-xs font-semibold text-ink">
              Bloco, endereço ou referência (opcional)
              <input
                maxLength={120}
                value={newSiteRef}
                onChange={(e) => setNewSiteRef(e.target.value)}
                placeholder="Ex.: Bloco A, Rua das Palmeiras"
                className="vistora-input mt-1.5"
              />
            </label>

            <label className="block text-xs font-semibold text-ink">
              Quem está realizando a vistoria
              <input
                required
                minLength={2}
                maxLength={120}
                value={newInspector}
                onChange={(e) => setNewInspector(e.target.value)}
                className="vistora-input mt-1.5"
              />
            </label>

            <div className="border-t border-canvas-line pt-2">
              <button
                type="button"
                onClick={() => setShowNewModalAdvanced((v) => !v)}
                className="inline-flex items-center gap-1 text-xs font-medium text-ink-muted hover:text-ink"
              >
                <span>Vincular arquivo de engenharia 3D (opcional)</span>
                <ChevronDown
                  className={`h-3.5 w-3.5 transition-transform ${
                    showNewModalAdvanced ? "rotate-180" : ""
                  }`}
                />
              </button>

              {showNewModalAdvanced && (
                <div className="mt-2.5 grid grid-cols-2 gap-2">
                  <label className="block text-xs text-ink-secondary">
                    Código do projeto 3D
                    <input
                      maxLength={120}
                      value={newIfcProject}
                      onChange={(e) => setNewIfcProject(e.target.value)}
                      placeholder="Opcional"
                      className="vistora-input mt-1 py-2 text-xs"
                    />
                  </label>
                  <label className="block text-xs text-ink-secondary">
                    Nome do arquivo .ifc
                    <input
                      maxLength={200}
                      value={newIfcModel}
                      onChange={(e) => setNewIfcModel(e.target.value)}
                      placeholder="Ex.: predio.ifc"
                      className="vistora-input mt-1 py-2 text-xs"
                    />
                  </label>
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setShowNewModal(false)}
                className="vistora-btn-secondary text-xs"
              >
                Cancelar
              </button>
              <button type="submit" className="vistora-btn-primary text-xs">
                Começar Vistoria
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal Gerar Relatório em PDF */}
      {showReportModal && activeInspection && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/50 p-4 backdrop-blur-xs">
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
              setInfoToast("Relatório aberto! Escolha Salvar como PDF na janela de impressão.");
              setTimeout(() => setInfoToast(null), 4000);
            }}
            className="w-full max-w-lg rounded-2xl border border-canvas-line bg-white p-6 shadow-lift space-y-4"
          >
            <div className="space-y-1">
              <h2 className="text-base font-bold text-ink">Gerar Relatório da Vistoria (PDF)</h2>
              <p className="text-xs text-ink-secondary">
                Reúne todas as fotos com os destaques da <strong>Íris</strong>, prioridades de
                reparo e recomendações práticas em linguagem clara.
              </p>
            </div>

            <label className="block text-xs font-semibold text-ink">
              Para quem é este relatório? (opcional)
              <input
                maxLength={160}
                value={reportClient}
                onChange={(e) => setReportClient(e.target.value)}
                placeholder="Ex.: Condomínio Edifício Aurora, Proprietário, Construtora"
                className="vistora-input mt-1.5"
              />
            </label>

            <label className="block text-xs font-semibold text-ink">
              Observações gerais ou conclusão (opcional)
              <textarea
                rows={3}
                maxLength={2000}
                value={reportSummary}
                onChange={(e) => setReportSummary(e.target.value)}
                placeholder="Ex.: Vistoria realizada após período de chuvas para avaliar infiltração na fachada norte e garagem..."
                className="vistora-input mt-1.5"
              />
            </label>

            <div className="border-t border-canvas-line pt-2">
              <button
                type="button"
                onClick={() => setShowEngineerSignoff((v) => !v)}
                className="inline-flex items-center gap-1 text-xs font-medium text-brand-700 hover:text-brand-800"
              >
                <span>Sou engenheiro/arquiteto e quero incluir CREA/CAU e ART/RRT</span>
                <ChevronDown
                  className={`h-3.5 w-3.5 transition-transform ${
                    showEngineerSignoff ? "rotate-180" : ""
                  }`}
                />
              </button>

              {showEngineerSignoff && (
                <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <label className="block text-xs font-medium text-ink-secondary">
                    Registro CREA / CAU
                    <input
                      maxLength={60}
                      value={reportCrea}
                      onChange={(e) => setReportCrea(e.target.value)}
                      placeholder="Ex.: CREA-SP 5069123456"
                      className="vistora-input mt-1 py-2 text-xs"
                    />
                  </label>
                  <label className="block text-xs font-medium text-ink-secondary">
                    Número da ART / RRT
                    <input
                      maxLength={60}
                      value={reportArt}
                      onChange={(e) => setReportArt(e.target.value)}
                      placeholder="Ex.: ART 28027230261234567"
                      className="vistora-input mt-1 py-2 text-xs"
                    />
                  </label>
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setShowReportModal(false)}
                className="vistora-btn-secondary text-xs"
              >
                Cancelar
              </button>
              <button type="submit" className="vistora-btn-primary text-xs">
                <FileText className="h-4 w-4" />
                Abrir Relatório para PDF
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
