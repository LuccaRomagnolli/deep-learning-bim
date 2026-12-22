"use client";

import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Box,
  Building2,
  Camera,
  Download,
  Image as ImageIcon,
  ListOrdered,
  Plus,
  ShieldCheck,
  Upload,
} from "lucide-react";
import {
  analyzeInspectionPhoto,
  createInspection,
  fetchActiveModel,
  fetchInspections,
  fetchTaxonomy,
  getBcfExportUrl,
} from "@/lib/api";
import type {
  ActiveModelInfo,
  FindingRead,
  InspectionImageRead,
  InspectionRead,
  PathologyClass,
} from "@/lib/types";
import { BimViewer3D } from "./BimViewer3D";
import { MaskCanvas } from "./MaskCanvas";
import { ReviewPanel } from "./ReviewPanel";

type WorkspaceTab = "inspect2d" | "bim3d" | "gut";

export function InspectionWorkspace() {
  const [modelInfo, setModelInfo] = useState<ActiveModelInfo | null>(null);
  const [taxonomy, setTaxonomy] = useState<PathologyClass[]>([]);
  const [inspections, setInspections] = useState<InspectionRead[]>([]);
  const [activeInspectionId, setActiveInspectionId] = useState<string | null>(null);
  const [activeImageId, setActiveImageId] = useState<string | null>(null);
  const [selectedFinding, setSelectedFinding] = useState<FindingRead | null>(null);
  const [activeTab, setActiveTab] = useState<WorkspaceTab>("inspect2d");

  const [loading, setLoading] = useState<boolean>(true);
  const [apiError, setApiError] = useState<string | null>(null);

  // Formulário Nova Inspeção
  const [showNewModal, setShowNewModal] = useState<boolean>(false);
  const [newTitle, setNewTitle] = useState("");
  const [newSiteId, setNewSiteId] = useState("");
  const [newIfcProject, setNewIfcProject] = useState("");
  const [newIfcModel, setNewIfcModel] = useState("");
  const [newInspector, setNewInspector] = useState("Eng. Lucca Romagnolli");

  // Formulário Upload & Vínculo BIM
  const [ifcGuid, setIfcGuid] = useState("");
  const [storey, setStorey] = useState("");
  const [spaceName, setSpaceName] = useState("");
  const [uploading, setUploading] = useState(false);

  async function loadInitial() {
    setLoading(true);
    setApiError(null);
    try {
      const [m, t, insps] = await Promise.all([
        fetchActiveModel(),
        fetchTaxonomy(),
        fetchInspections(),
      ]);
      setModelInfo(m);
      setTaxonomy(t.classes);
      setInspections(insps);
      if (insps.length > 0) {
        setActiveInspectionId(insps[0].id);
        if (insps[0].images.length > 0) {
          setActiveImageId(insps[0].images[0].id);
          setSelectedFinding(insps[0].images[0].findings[0] ?? null);
        }
      }
    } catch (err) {
      setApiError(
        err instanceof Error
          ? err.message
          : "Não foi possível conectar à API FastAPI."
      );
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadInitial();
  }, []);

  const activeInspection = inspections.find((i) => i.id === activeInspectionId) ?? null;
  const activeImage =
    activeInspection?.images.find((im) => im.id === activeImageId) ??
    activeInspection?.images[0] ??
    null;

  // Lista global priorizada pela Matriz GUT (ABNT NBR 16747) para a obra ativa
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

  async function handleCreateInspection(e: React.FormEvent) {
    e.preventDefault();
    if (!newTitle.trim() || !newSiteId.trim()) return;
    try {
      const created = await createInspection({
        title: newTitle.trim(),
        site_id: newSiteId.trim(),
        ifc_project_id: newIfcProject.trim() || undefined,
        ifc_model_name: newIfcModel.trim() || undefined,
        inspector_name: newInspector.trim() || "Eng. Inspetor",
      });
      setInspections((prev) => [created, ...prev]);
      setActiveInspectionId(created.id);
      setActiveImageId(null);
      setSelectedFinding(null);
      setShowNewModal(false);
      setNewTitle("");
      setNewSiteId("");
      setNewIfcProject("");
      setNewIfcModel("");
    } catch (err) {
      setApiError(err instanceof Error ? err.message : "Erro ao criar inspeção.");
    }
  }

  async function handlePhotoUpload(file: File) {
    if (!activeInspection) return;
    setUploading(true);
    setApiError(null);
    try {
      const formData = new FormData();
      formData.append("file", file);
      if (ifcGuid.trim()) formData.append("ifc_element_guid", ifcGuid.trim());
      if (storey.trim()) formData.append("storey", storey.trim());
      if (spaceName.trim()) formData.append("space_name", spaceName.trim());

      const analyzed: InspectionImageRead = await analyzeInspectionPhoto(
        activeInspection.id,
        formData
      );
      setInspections((prev) =>
        prev.map((insp) =>
          insp.id === activeInspection.id
            ? { ...insp, images: [analyzed, ...insp.images] }
            : insp
        )
      );
      setActiveImageId(analyzed.id);
      setSelectedFinding(analyzed.findings[0] ?? null);
      setActiveTab("inspect2d");
    } catch (err) {
      setApiError(err instanceof Error ? err.message : "Erro ao analisar foto.");
    } finally {
      setUploading(false);
    }
  }

  function handleFindingUpdated(updated: FindingRead) {
    setInspections((prev) =>
      prev.map((insp) => ({
        ...insp,
        images: insp.images.map((im) => ({
          ...im,
          findings: im.findings.map((f) => (f.id === updated.id ? updated : f)),
        })),
      }))
    );
    setSelectedFinding(updated);
  }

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
                deep-learning-bim · Inspeção Predial de Alta Confiabilidade
              </h1>
              <p className="text-[11px] text-slate-300">
                Segmentação de Patologias, Matriz GUT ABNT NBR 16747 e Visualizador 3D BIM/IFC
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {modelInfo && (
              <div className="hidden md:flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-800/80 px-3 py-1.5 text-xs">
                <ShieldCheck className="h-4 w-4 text-emerald-400" />
                <span className="font-mono text-slate-200">{modelInfo.model_version}</span>
                <span className="text-slate-400">|</span>
                <span className="text-slate-300">{modelInfo.license}</span>
                <span className="text-slate-400">|</span>
                <span className="text-slate-300">T={modelInfo.calibration_temperature}</span>
              </div>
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
      {modelInfo && !modelInfo.is_production_trained && (
        <div className="border-b border-amber-200 bg-amber-50 px-4 py-2 text-xs text-amber-900">
          <div className="mx-auto flex max-w-7xl items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
            <span>
              <strong>Transparência de Confiabilidade:</strong> {modelInfo.notice} Metas Quality Gate:
              mAP@50 Mask ≥ {(modelInfo.quality_gate_targets.min_map50_mask * 100).toFixed(0)}%,
              Recall Crítico ≥ {(modelInfo.quality_gate_targets.min_critical_recall * 100).toFixed(0)}%,
              FPR Saudável ≤ {(modelInfo.quality_gate_targets.max_healthy_fpr * 100).toFixed(0)}%,
              ECE ≤ {modelInfo.quality_gate_targets.max_ece}.
            </span>
          </div>
        </div>
      )}

      {apiError && (
        <div className="mx-auto mt-4 w-full max-w-7xl px-4">
          <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800">
            <strong>Erro de conexão/API:</strong> {apiError}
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
              <span className="text-xs text-slate-400">{inspections.length}</span>
            </div>

            {loading ? (
              <p className="text-xs text-slate-500 py-4 text-center">Carregando vistorias...</p>
            ) : inspections.length === 0 ? (
              <div className="rounded-lg border border-dashed border-slate-200 p-4 text-center">
                <p className="text-xs text-slate-600 mb-2">Nenhuma vistoria cadastrada.</p>
                <button
                  type="button"
                  onClick={() => setShowNewModal(true)}
                  className="rounded-md bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
                >
                  Criar primeira vistoria
                </button>
              </div>
            ) : (
              <div className="space-y-2">
                {inspections.map((insp) => {
                  const selected = insp.id === activeInspection?.id;
                  return (
                    <button
                      key={insp.id}
                      type="button"
                      onClick={() => {
                        setActiveInspectionId(insp.id);
                        const firstImg = insp.images[0] ?? null;
                        setActiveImageId(firstImg?.id ?? null);
                        setSelectedFinding(firstImg?.findings[0] ?? null);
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
            )}
          </div>

          {/* Card de Exportação BCF */}
          {activeInspection && (
            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm space-y-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Integração BIM / BCF 2.1
              </h3>
              <p className="text-xs text-slate-600">
                Exporte os achados priorizados pela Matriz GUT (NBR 16747) com vínculo de GUID IFC
                para Revit, Navisworks ou BIMcollab.
              </p>
              <a
                href={getBcfExportUrl(activeInspection.id)}
                className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-slate-900 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-800"
              >
                <Download className="h-4 w-4" />
                Baixar Pacote .bcfzip
              </a>
            </div>
          )}
        </aside>

        {/* Área Principal */}
        <section className="lg:col-span-9 space-y-4">
          {!activeInspection ? (
            <div className="rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center">
              <h2 className="text-base font-semibold text-slate-900">
                Pronto para iniciar sua vistoria técnica
              </h2>
              <p className="mt-1 text-xs text-slate-600 max-w-md mx-auto">
                Crie uma vistoria identificando o código da obra (<code>site_id</code>) — essencial
                para manter o split anti-leakage quando as revisões alimentarem o treino no Google Drive.
              </p>
              <button
                type="button"
                onClick={() => setShowNewModal(true)}
                className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700"
              >
                <Plus className="h-4 w-4" />
                Criar Nova Vistoria
              </button>
            </div>
          ) : (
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

                  {/* Tabs: 2D / 3D BIM / Matriz GUT */}
                  <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-xs">
                    <button
                      type="button"
                      onClick={() => setActiveTab("inspect2d")}
                      className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 font-semibold transition ${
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
                      className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 font-semibold transition ${
                        activeTab === "bim3d"
                          ? "bg-white text-blue-700 shadow-sm"
                          : "text-slate-600 hover:text-slate-900"
                      }`}
                    >
                      <Box className="h-3.5 w-3.5" />
                      Visualizador 3D BIM/IFC
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveTab("gut")}
                      className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 font-semibold transition ${
                        activeTab === "gut"
                          ? "bg-white text-red-700 shadow-sm"
                          : "text-slate-600 hover:text-slate-900"
                      }`}
                    >
                      <ListOrdered className="h-3.5 w-3.5" />
                      Matriz GUT ({gutRankedFindings.length})
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-4">
                  <input
                    type="text"
                    placeholder="IFC Element GUID (clique no 3D)"
                    value={ifcGuid}
                    onChange={(e) => setIfcGuid(e.target.value)}
                    className="rounded-md border border-slate-200 px-2.5 py-2 text-xs font-mono"
                  />
                  <input
                    type="text"
                    placeholder="Pavimento (ex.: Subsolo 1)"
                    value={storey}
                    onChange={(e) => setStorey(e.target.value)}
                    className="rounded-md border border-slate-200 px-2.5 py-2 text-xs"
                  />
                  <input
                    type="text"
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

                {/* Mini galeria de fotos da vistoria */}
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
                            setSelectedFinding(img.findings[0] ?? null);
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
              {activeTab === "bim3d" ? (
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
                  <div className="flex items-center justify-between">
                    <div>
                      <h3 className="text-sm font-bold text-slate-900">
                        Priorização de Manutenção — Matriz GUT (ABNT NBR 16747)
                      </h3>
                      <p className="text-xs text-slate-500">
                        Ordenação automática por maior pontuação G × U × T. Clique em uma linha para auditar na foto.
                      </p>
                    </div>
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
                                setSelectedFinding(finding);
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
                </div>
              ) : activeImage ? (
                <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
                  <div className="xl:col-span-8">
                    <MaskCanvas
                      image={activeImage}
                      selectedFindingId={selectedFinding?.id ?? null}
                      onSelectFinding={(f) => setSelectedFinding(f)}
                    />
                  </div>
                  <div className="xl:col-span-4">
                    <ReviewPanel
                      findings={activeImage.findings}
                      selectedFinding={selectedFinding}
                      taxonomy={taxonomy}
                      defaultReviewerName={activeInspection.inspector_name}
                      onSelectFinding={(f) => setSelectedFinding(f)}
                      onFindingUpdated={handleFindingUpdated}
                    />
                  </div>
                </div>
              ) : (
                <div className="rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center text-xs text-slate-500">
                  <Upload className="mx-auto mb-2 h-6 w-6 text-slate-400" />
                  Envie uma foto da vistoria acima ou clique em <strong>Visualizador 3D BIM/IFC</strong> para selecionar um elemento estrutural antes de fotografar.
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
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="Ex.: Vistoria Estrutural e Fachada — Torre A"
                className="mt-1 w-full rounded-md border border-slate-200 px-3 py-2 text-xs"
              />
            </label>
            <label className="block text-xs font-medium text-slate-700">
              Identificador da Obra (`site_id`, usado no anti-leakage) *
              <input
                required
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
                  value={newIfcProject}
                  onChange={(e) => setNewIfcProject(e.target.value)}
                  placeholder="2O2Fr$t4X7Zf8NOew3FNr2"
                  className="mt-1 w-full rounded-md border border-slate-200 px-3 py-2 text-xs font-mono"
                />
              </label>
              <label className="block text-xs font-medium text-slate-700">
                Modelo IFC (opcional)
                <input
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
    </div>
  );
}
