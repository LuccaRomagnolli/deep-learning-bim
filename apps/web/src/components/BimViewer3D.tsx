"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { Box, Layers, Upload } from "lucide-react";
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
  if (isSelected) return 0x2563eb;
  if (status.criticality === "critico") return 0xef4444;
  if (status.criticality === "regular") return 0xf59e0b;
  if (status.criticality === "minimo") return 0x0ea5e9;
  return 0xcbd5e1;
}

export function BimViewer3D({ images, selectedGuid, onSelectElement }: BimViewer3DProps) {
  const [model, setModel] = useState<ParsedIfcModel>(() => createDemoBimModel());
  const [storeyFilter, setStoreyFilter] = useState<string>("all");
  const [xray, setXray] = useState<boolean>(false);
  const [webglError, setWebglError] = useState<boolean>(false);

  const mountRef = useRef<HTMLDivElement | null>(null);
  const onSelectRef = useRef(onSelectElement);
  onSelectRef.current = onSelectElement;

  // Mapeia patologias da vistoria atual por IFC Element GUID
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
        if (f.criticality_nbr16747 === "critico" || f.gut_score >= 60) {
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
    renderer.setClearColor(0x0f172a, 1);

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

    // Iluminação arquitetônica limpa
    scene.add(new THREE.AmbientLight(0xffffff, 0.72));
    const dirLight = new THREE.DirectionalLight(0xffffff, 0.9);
    dirLight.position.set(15, 25, 18);
    scene.add(dirLight);
    const fillLight = new THREE.DirectionalLight(0x93c5fd, 0.35);
    fillLight.position.set(-14, 10, -12);
    scene.add(fillLight);

    // Grade de referência BIM
    const grid = new THREE.GridHelper(24, 24, 0x334155, 0x1e293b);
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
              ? 0.65
              : 0.9;

      const mat = new THREE.MeshStandardMaterial({
        color: baseColor,
        roughness: 0.55,
        metalness: 0.1,
        transparent: opacity < 1,
        opacity,
        emissive: isSelected ? 0x1d4ed8 : status.criticality === "critico" ? 0x7f1d1d : 0x000000,
        emissiveIntensity: isSelected ? 0.35 : status.criticality === "critico" ? 0.3 : 0,
      });

      const mesh = new THREE.Mesh(geom, mat);
      mesh.position.set(el.position[0], el.position[1], el.position[2]);
      scene.add(mesh);

      // Arestas arquitetônicas para leitura nítida de engenharia
      const edges = new THREE.EdgesGeometry(geom);
      const lineMat = new THREE.LineBasicMaterial({
        color: isSelected ? 0xffffff : status.count > 0 ? 0xfef2f2 : 0x475569,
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
      <div className="xl:col-span-8 rounded-xl border border-slate-200 bg-white p-4 shadow-sm space-y-3">
        {/* Barra de controles 3D */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2">
            <Box className="h-4 w-4 text-blue-600" />
            <div>
              <h3 className="text-xs font-bold text-slate-900">{model.projectName}</h3>
              <p className="text-[11px] font-mono text-slate-500">
                IfcProject: {model.projectGuid} · {visibleElements.length} elementos visíveis
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={storeyFilter}
              onChange={(e) => setStoreyFilter(e.target.value)}
              className="rounded-md border border-slate-200 bg-white px-2 py-1 text-xs text-slate-700"
            >
              <option value="all">Todos pavimentos ({model.storeys.length})</option>
              {model.storeys.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => setXray((v) => !v)}
              className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-xs font-medium ${
                xray
                  ? "border-blue-600 bg-blue-50 text-blue-700"
                  : "border-slate-200 text-slate-700 hover:bg-slate-50"
              }`}
            >
              <Layers className="h-3.5 w-3.5" />
              Raio-X
            </button>
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md bg-slate-900 px-2.5 py-1 text-xs font-semibold text-white hover:bg-slate-800">
              <Upload className="h-3.5 w-3.5" />
              Carregar .ifc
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

        {/* Viewport Three.js WebGL */}
        {webglError ? (
          <div className="rounded-lg border border-dashed border-slate-300 bg-slate-900 p-8 text-center text-xs text-slate-300">
            WebGL indisponível neste navegador. Selecione qualquer elemento IFC na lista ao lado
            para vincular o GUID à vistoria.
          </div>
        ) : (
          <div
            ref={mountRef}
            className="w-full overflow-hidden rounded-lg border border-slate-800 bg-slate-950"
            style={{ height: 430 }}
          />
        )}

        {/* Legenda de mapa de calor NBR 16747 */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
          <div className="flex flex-wrap items-center gap-3">
            <span className="inline-flex items-center gap-1">
              <span className="h-2.5 w-2.5 rounded-sm bg-red-500" /> Crítico (NBR 16747 / GUT ≥ 60)
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2.5 w-2.5 rounded-sm bg-amber-500" /> Regular
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2.5 w-2.5 rounded-sm bg-sky-500" /> Mínimo
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2.5 w-2.5 rounded-sm bg-blue-600" /> Selecionado
            </span>
          </div>
          <span>Arraste para orbitar · Scroll para zoom · Clique para vincular GUID</span>
        </div>
      </div>

      {/* Painel Lateral de Elementos IFC e Patologias Vinculadas */}
      <div className="xl:col-span-4 rounded-xl border border-slate-200 bg-white p-4 shadow-sm flex flex-col gap-3">
        <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
          Elementos BIM / Vínculo IFC
        </h3>

        {selectedElement && (
          <div className="rounded-lg border border-blue-200 bg-blue-50/60 p-3 text-xs space-y-1">
            <div className="flex items-center justify-between">
              <span className="font-bold text-slate-900">{selectedElement.name}</span>
              <span className="rounded bg-white px-1.5 py-0.5 font-mono text-[10px] text-blue-800 border border-blue-200">
                {selectedElement.ifcType}
              </span>
            </div>
            <p className="font-mono text-[11px] text-slate-700">GUID: {selectedElement.guid}</p>
            <p className="text-[11px] text-slate-600">Pavimento: {selectedElement.storey}</p>
            <div className="pt-1.5 flex items-center justify-between border-t border-blue-100">
              <span className="text-[11px] font-semibold text-blue-900">
                {selectedStatus ? `${selectedStatus.count} achados (GUT máx. ${selectedStatus.maxGut})` : "Sem patologias vinculadas"}
              </span>
            </div>
          </div>
        )}

        <div className="max-h-[340px] overflow-y-auto space-y-1.5 pr-1">
          {visibleElements.map((el) => {
            const st = statusByGuid.get(el.guid);
            const active = el.guid === selectedGuid;
            return (
              <button
                key={el.guid}
                type="button"
                onClick={() => onSelectElement(el)}
                className={`w-full rounded-lg border p-2 text-left text-xs transition ${
                  active
                    ? "border-blue-600 bg-blue-50/70"
                    : "border-slate-200 hover:bg-slate-50"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-slate-900 truncate">{el.name}</span>
                  {st && st.count > 0 ? (
                    <span
                      className={`rounded px-1.5 py-0.5 text-[10px] font-bold text-white ${
                        st.criticality === "critico"
                          ? "bg-red-600"
                          : st.criticality === "regular"
                            ? "bg-amber-500"
                            : "bg-sky-500"
                      }`}
                    >
                      GUT {st.maxGut}
                    </span>
                  ) : (
                    <span className="text-[10px] text-slate-400">OK</span>
                  )}
                </div>
                <div className="mt-0.5 flex items-center justify-between text-[10px] text-slate-500">
                  <span className="font-mono truncate max-w-[160px]">{el.guid}</span>
                  <span>{el.storey}</span>
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
