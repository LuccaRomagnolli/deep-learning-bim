"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { Building, Layers, MapPin, Upload } from "lucide-react";
import {
  createDemoBimModel,
  parseIfcStepFile,
  type BimElement3D,
  type ParsedIfcModel,
} from "@/lib/ifcParser";
import type { FindingRead, InspectionImageRead } from "@/lib/types";

interface BimViewer3DProps {
  images: InspectionImageRead[];
  selectedGuid: string;
  onSelectElement: (el: BimElement3D) => void;
}

interface ElementStatus {
  count: number;
  maxGut: number;
  criticality: "critico" | "regular" | "minimo" | "clean";
  findings: FindingRead[];
}

function getElementHeatColor(status: ElementStatus, isSelected: boolean): number {
  if (isSelected) return 0x0f5c4d;
  if (status.criticality === "critico") return 0xdc2626;
  if (status.criticality === "regular") return 0xd97706;
  if (status.criticality === "minimo") return 0x187965;
  return 0xd6d3cb;
}

const FRIENDLY_URGENCY_BADGE: Record<
  ElementStatus["criticality"],
  { label: string; cls: string }
> = {
  critico: { label: "Urgente", cls: "bg-red-600 text-white" },
  regular: { label: "Atenção", cls: "bg-amber-500 text-white" },
  minimo: { label: "Observar", cls: "bg-brand-600 text-white" },
  clean: { label: "Sem alertas", cls: "bg-canvas text-ink-muted" },
};

export function BimViewer3D({ images, selectedGuid, onSelectElement }: BimViewer3DProps) {
  const [model, setModel] = useState<ParsedIfcModel>(() => createDemoBimModel());
  const [storeyFilter, setStoreyFilter] = useState<string>("all");
  const [xray, setXray] = useState<boolean>(false);
  const [webglError, setWebglError] = useState<boolean>(false);

  const mountRef = useRef<HTMLDivElement | null>(null);
  const onSelectRef = useRef(onSelectElement);
  onSelectRef.current = onSelectElement;

  const statusByGuid = useMemo(() => {
    const map = new Map<string, ElementStatus>();
    for (const img of images) {
      const guid = img.ifc_element_guid;
      if (!guid) continue;
      const activeFindings = img.findings.filter((f) => f.review_status !== "false_positive");
      const prev = map.get(guid) ?? {
        count: 0,
        maxGut: 0,
        criticality: "clean" as const,
        findings: [],
      };
      for (const f of activeFindings) {
        prev.count += 1;
        prev.maxGut = Math.max(prev.maxGut, f.gut_score);
        prev.findings.push(f);
        if (f.criticality_nbr16747 === "critico" || f.gut_score >= 48) {
          prev.criticality = "critico";
        } else if (prev.criticality !== "critico" && f.criticality_nbr16747 === "regular") {
          prev.criticality = "regular";
        } else if (prev.criticality === "clean") {
          prev.criticality = "minimo";
        }
      }
      map.set(guid, prev);
    }
    return map;
  }, [images]);

  const visibleElements = useMemo(
    () =>
      storeyFilter === "all"
        ? model.elements
        : model.elements.filter((el) => el.storey === storeyFilter),
    [model.elements, storeyFilter]
  );

  const selectedElement =
    model.elements.find((e) => e.guid === selectedGuid) ?? visibleElements[0] ?? null;

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
    } catch {
      setWebglError(true);
      return;
    }
    setWebglError(false);

    const width = container.clientWidth || 720;
    const height = 430;
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setClearColor(0x161c1a, 1);

    container.innerHTML = "";
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(45, width / height, 0.1, 200);
    camera.position.set(14, 11, 15);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.target.set(0, 2.8, 0);
    controls.update();

    scene.add(new THREE.AmbientLight(0xffffff, 0.78));
    const dirLight = new THREE.DirectionalLight(0xfffaf0, 0.9);
    dirLight.position.set(15, 25, 18);
    scene.add(dirLight);
    const fillLight = new THREE.DirectionalLight(0xa7cfc2, 0.35);
    fillLight.position.set(-14, 10, -12);
    scene.add(fillLight);

    const grid = new THREE.GridHelper(24, 24, 0x2d3835, 0x1f2825);
    scene.add(grid);

    const meshes: THREE.Mesh[] = [];
    const meshToElement = new Map<THREE.Object3D, BimElement3D>();

    for (const el of visibleElements) {
      const status = statusByGuid.get(el.guid) ?? {
        count: 0,
        maxGut: 0,
        criticality: "clean" as const,
        findings: [],
      };
      const isSelected = el.guid === selectedGuid;
      const geom = new THREE.BoxGeometry(el.size[0], el.size[1], el.size[2]);
      const baseColor = getElementHeatColor(status, isSelected);
      const isSlabOrWall = el.ifcType === "IFCSLAB" || el.ifcType === "IFCWALL";
      const opacity = isSelected
        ? 0.96
        : status.count > 0
          ? 0.92
          : xray
            ? 0.25
            : isSlabOrWall
              ? 0.68
              : 0.9;

      const mat = new THREE.MeshStandardMaterial({
        color: baseColor,
        roughness: 0.55,
        metalness: 0.08,
        transparent: opacity < 1,
        opacity,
        emissive: isSelected ? 0x0b473b : status.criticality === "critico" ? 0x7f1d1d : 0x000000,
        emissiveIntensity: isSelected ? 0.35 : status.criticality === "critico" ? 0.28 : 0,
      });

      const mesh = new THREE.Mesh(geom, mat);
      mesh.position.set(el.position[0], el.position[1], el.position[2]);
      scene.add(mesh);

      const edges = new THREE.EdgesGeometry(geom);
      const lineMat = new THREE.LineBasicMaterial({
        color: isSelected ? 0xffffff : status.count > 0 ? 0xfef2f2 : 0x4b5552,
      });
      mesh.add(new THREE.LineSegments(edges, lineMat));

      meshes.push(mesh);
      meshToElement.set(mesh, el);
    }

    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();

    function handleClick(ev: MouseEvent) {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(meshes, false);
      if (hits.length > 0) {
        const hitEl = meshToElement.get(hits[0].object);
        if (hitEl) onSelectRef.current(hitEl);
      }
    }

    renderer.domElement.addEventListener("click", handleClick);

    let rafId = 0;
    const animate = () => {
      rafId = requestAnimationFrame(animate);
      controls.update();
      renderer.render(scene, camera);
    };
    animate();

    const handleResize = () => {
      if (!container) return;
      const w = container.clientWidth || 720;
      camera.aspect = w / height;
      camera.updateProjectionMatrix();
      renderer.setSize(w, height);
    };
    window.addEventListener("resize", handleResize);

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener("resize", handleResize);
      renderer.domElement.removeEventListener("click", handleClick);
      controls.dispose();
      meshes.forEach((m) => {
        m.geometry.dispose();
        (m.material as THREE.Material).dispose();
      });
      renderer.dispose();
    };
  }, [visibleElements, statusByGuid, selectedGuid, xray]);

  async function handleIfcUpload(file: File) {
    const text = await file.text();
    const parsed = parseIfcStepFile(text, file.name);
    setModel(parsed);
    setStoreyFilter("all");
  }

  const selectedStatus = selectedElement ? statusByGuid.get(selectedElement.guid) : undefined;

  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
      <div className="xl:col-span-8 vistora-card p-5 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-canvas-line pb-3">
          <div className="flex items-center gap-2.5">
            <Building className="h-5 w-5 text-brand-600" />
            <div>
              <h3 className="text-sm font-bold text-ink">Mapa 3D do Imóvel</h3>
              <p className="text-xs text-ink-secondary">
                Veja onde os problemas estão concentrados ou clique em um local para marcá-lo.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={storeyFilter}
              onChange={(e) => setStoreyFilter(e.target.value)}
              aria-label="Filtrar por andar"
              className="rounded-xl border border-canvas-line bg-white px-3 py-1.5 text-xs font-medium text-ink"
            >
              <option value="all">Todos os andares ({model.storeys.length})</option>
              {model.storeys.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => setXray((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                xray
                  ? "border-brand-600 bg-brand-50 text-brand-800"
                  : "border-canvas-line text-ink hover:bg-canvas-subtle"
              }`}
            >
              <Layers className="h-3.5 w-3.5" />
              Visão interna
            </button>
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-canvas-line bg-canvas px-3 py-1.5 text-xs font-semibold text-ink hover:bg-canvas-subtle">
              <Upload className="h-3.5 w-3.5 text-brand-600" />
              Importar planta 3D (.ifc)
              <input
                type="file"
                accept=".ifc"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void handleIfcUpload(f);
                  e.target.value = "";
                }}
              />
            </label>
          </div>
        </div>

        {webglError ? (
          <div className="rounded-2xl border border-dashed border-canvas-line bg-canvas p-8 text-center text-xs text-ink-secondary">
            A visualização 3D não está disponível neste dispositivo, mas você pode escolher o local
            na lista ao lado normalmente.
          </div>
        ) : (
          <div
            ref={mountRef}
            className="w-full overflow-hidden rounded-2xl border border-canvas-line bg-stone-950"
            style={{ height: 430 }}
          />
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-secondary">
          <div className="flex flex-wrap items-center gap-3">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-red-600" /> Urgente
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-amber-500" /> Atenção
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-brand-500" /> Observar
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-brand-700 ring-2 ring-brand-200" />{" "}
              Local selecionado
            </span>
          </div>
          <span className="text-ink-muted">Arraste para girar · Clique em uma parte para selecionar</span>
        </div>
      </div>

      {/* Lista lateral amigável de ambientes/estruturas */}
      <div className="xl:col-span-4 vistora-card p-5 flex flex-col gap-3">
        <h3 className="text-sm font-bold text-ink">Partes e ambientes do imóvel</h3>

        {selectedElement && (
          <div className="rounded-2xl border border-brand-200 bg-brand-50/70 p-3.5 text-xs space-y-1">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 font-bold text-ink">
                <MapPin className="h-3.5 w-3.5 text-brand-700" />
                {selectedElement.name}
              </span>
              <span className="rounded-full bg-white px-2.5 py-0.5 text-[11px] font-medium text-brand-800 border border-brand-200">
                {selectedElement.storey}
              </span>
            </div>
            <p className="text-ink-secondary pt-1">
              {selectedStatus && selectedStatus.count > 0
                ? `${selectedStatus.count} ${
                    selectedStatus.count === 1 ? "problema registrado" : "problemas registrados"
                  } neste ponto.`
                : "Nenhum problema registrado neste ponto até agora."}
            </p>
          </div>
        )}

        <div className="max-h-[340px] overflow-y-auto space-y-1.5 pr-1">
          {visibleElements.map((el) => {
            const st = statusByGuid.get(el.guid);
            const active = el.guid === selectedGuid;
            const badge = FRIENDLY_URGENCY_BADGE[st?.criticality ?? "clean"];
            return (
              <button
                key={el.guid}
                type="button"
                onClick={() => onSelectElement(el)}
                className={`w-full rounded-xl border p-2.5 text-left text-xs transition ${
                  active
                    ? "border-brand-600 bg-brand-50/70"
                    : "border-canvas-line hover:bg-canvas"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-ink truncate">{el.name}</span>
                  <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${badge.cls}`}>
                    {st && st.count > 0 ? `${badge.label} (${st.count})` : "Sem alertas"}
                  </span>
                </div>
                <div className="mt-0.5 text-[11px] text-ink-muted">{el.storey}</div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
