"use client";

import JSZip from "jszip";
import { OFFICIAL_TAXONOMY } from "./taxonomy";
import type { InspectionRead } from "./types";

export const BRAZILIAN_FINISHING_CODES = new Set([
  "paint_blistering_peeling",
  "plaster_detachment",
  "tile_detachment_crack",
  "grout_sealant_failure",
  "constructive_defect_exec",
  "surface_stain_dirt",
]);

export const TARGET_MIN_PER_CLASS = 150;

export interface ActiveLearningStats {
  totalEligibleFindings: number;
  approvedCount: number;
  reclassifiedCount: number;
  falsePositiveCount: number;
  verifiedHardNegativeImages: number;
  uniqueSites: number;
  finishingAnnotationsCount: number;
  perClassCounts: Record<string, number>;
}

export function computeActiveLearningStats(inspections: InspectionRead[]): ActiveLearningStats {
  const perClassCounts: Record<string, number> = {};
  for (const c of OFFICIAL_TAXONOMY) perClassCounts[c.code] = 0;

  let totalEligibleFindings = 0;
  let approvedCount = 0;
  let reclassifiedCount = 0;
  let falsePositiveCount = 0;
  let verifiedHardNegativeImages = 0;
  let finishingAnnotationsCount = 0;
  const siteIds = new Set<string>();

  for (const insp of inspections) {
    if (insp.id.startsWith("showcase-")) continue;
    for (const img of insp.images) {
      const eligible = img.findings.filter(
        (f) =>
          f.eligible_for_active_learning &&
          (f.review_status === "approved" ||
            f.review_status === "reclassified" ||
            f.review_status === "false_positive")
      );
      if (eligible.length === 0) continue;
      siteIds.add(insp.site_id);

      let positiveInImage = 0;
      for (const f of eligible) {
        totalEligibleFindings++;
        if (f.review_status === "false_positive") {
          falsePositiveCount++;
          continue;
        }
        positiveInImage++;
        if (f.review_status === "approved") approvedCount++;
        if (f.review_status === "reclassified") reclassifiedCount++;
        const finalCode = f.corrected_class_code || f.class_code;
        perClassCounts[finalCode] = (perClassCounts[finalCode] || 0) + 1;
        if (BRAZILIAN_FINISHING_CODES.has(finalCode)) {
          finishingAnnotationsCount++;
        }
      }

      if (positiveInImage === 0) {
        verifiedHardNegativeImages++;
      }
    }
  }

  return {
    totalEligibleFindings,
    approvedCount,
    reclassifiedCount,
    falsePositiveCount,
    verifiedHardNegativeImages,
    uniqueSites: siteIds.size,
    finishingAnnotationsCount,
    perClassCounts,
  };
}

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Gera o JSON compatível 1:1 com `python -m ml.data_engine.cli export-hitl --bundle-json ...`
 */
export function downloadHitlBundleJson(inspections: InspectionRead[]): number {
  const realInspections = inspections.filter((i) => !i.id.startsWith("showcase-"));
  const flatInspections = realInspections.map((i) => ({
    id: i.id,
    title: i.title,
    siteId: i.site_id,
    ifcProjectId: i.ifc_project_id || "",
    inspectorName: i.inspector_name,
  }));

  const flatImages: Array<Record<string, unknown>> = [];
  const flatFindings: Array<Record<string, unknown>> = [];

  for (const insp of realInspections) {
    for (const img of insp.images) {
      flatImages.push({
        id: img.id,
        inspectionId: insp.id,
        filename: img.filename,
        imageDataUrl: img.image_url,
        width: img.width,
        height: img.height,
        qcStatus: img.qc_status,
        ifcElementGuid: img.ifc_element_guid || "",
      });
      for (const f of img.findings) {
        if (!f.eligible_for_active_learning) continue;
        if (f.review_status === "pending") continue;
        flatFindings.push({
          id: f.id,
          inspectionId: insp.id,
          imageId: img.id,
          classCode: f.class_code,
          correctedClassCode: f.corrected_class_code || "",
          polygonNormJson: JSON.stringify(f.polygon_norm),
          reviewStatus: f.review_status,
          reviewerName: f.reviewer_name || "",
          reviewerNotes: f.reviewer_notes || "",
          eligibleForActiveLearning: f.eligible_for_active_learning,
          gutScore: f.gut_score,
          criticalityNbr16747: f.criticality_nbr16747,
        });
      }
    }
  }

  const payload = {
    exportedAt: new Date().toISOString(),
    taxonomyVersion: "1.0.0",
    inspections: flatInspections,
    images: flatImages,
    findings: flatFindings,
  };

  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
  const stamp = new Date().toISOString().slice(0, 10);
  triggerDownload(blob, `hitl_bundle_br_${stamp}.json`);
  return flatFindings.length;
}

/**
 * Gera um pacote `.zip` COCO-Seg v1 completo (annotations.json + images/* + batch_summary.json)
 * pronto para upload em `MyDrive/deep-learning-bim/02_annotations_staging/`.
 */
export async function downloadCocoSegZip(inspections: InspectionRead[]): Promise<number> {
  const realInspections = inspections.filter((i) => !i.id.startsWith("showcase-"));
  const zip = new JSZip();
  const imgFolder = zip.folder("images");
  const codeToId = new Map(OFFICIAL_TAXONOMY.map((c) => [c.code, c.id]));

  const cocoImages: Array<Record<string, unknown>> = [];
  const cocoAnnotations: Array<Record<string, unknown>> = [];

  let nextImgId = 1;
  let nextAnnId = 1;

  for (const insp of realInspections) {
    for (const img of insp.images) {
      const eligible = img.findings.filter(
        (f) => f.eligible_for_active_learning && f.review_status !== "pending"
      );
      if (eligible.length === 0) continue;
      if (!img.image_url.includes(",")) continue;

      const [header, b64] = img.image_url.split(",", 2);
      const ext = header.includes("png") ? ".png" : ".jpg";
      const fileName = `hitl_${img.id}${ext}`;
      imgFolder?.file(fileName, b64, { base64: true });

      const w = img.width || 1024;
      const h = img.height || 768;
      let validAnns = 0;

      for (const f of eligible) {
        if (f.review_status === "false_positive") continue;
        const finalCode = f.corrected_class_code || f.class_code;
        const catId = codeToId.get(finalCode);
        if (!catId || f.polygon_norm.length < 3) continue;

        const flatPoly: number[] = [];
        let minX = w;
        let minY = h;
        let maxX = 0;
        let maxY = 0;
        for (const [nx, ny] of f.polygon_norm) {
          const px = Number((Math.max(0, Math.min(1, nx)) * w).toFixed(2));
          const py = Number((Math.max(0, Math.min(1, ny)) * h).toFixed(2));
          flatPoly.push(px, py);
          if (px < minX) minX = px;
          if (py < minY) minY = py;
          if (px > maxX) maxX = px;
          if (py > maxY) maxY = py;
        }
        const bw = Math.max(1, Number((maxX - minX).toFixed(2)));
        const bh = Math.max(1, Number((maxY - minY).toFixed(2)));
        cocoAnnotations.push({
          id: nextAnnId++,
          image_id: nextImgId,
          category_id: catId,
          segmentation: [flatPoly],
          bbox: [Number(minX.toFixed(2)), Number(minY.toFixed(2)), bw, bh],
          area: Number((bw * bh * 0.78).toFixed(2)),
          iscrowd: 0,
        });
        validAnns++;
      }

      cocoImages.push({
        id: nextImgId++,
        file_name: fileName,
        width: w,
        height: h,
        site_id: insp.site_id,
        source_dataset: "proprietary_brazil_inspections",
        is_negative_verified: validAnns === 0,
      });
    }
  }

  const coco = {
    info: {
      description: "Lote proprietário brasileiro exportado do App Deep Learning BIM",
      taxonomy_version: "1.0.0",
      taxonomy_fingerprint: "nbr16747-v1",
      source_dataset: "proprietary_brazil_inspections",
      license: "Proprietary",
    },
    licenses: [{ id: 1, name: "Proprietary" }],
    categories: OFFICIAL_TAXONOMY.map((c) => ({
      id: c.id,
      name: c.code,
      supercategory: c.group,
    })),
    images: cocoImages,
    annotations: cocoAnnotations,
  };

  const stats = computeActiveLearningStats(inspections);
  zip.file("annotations.json", JSON.stringify(coco, null, 2));
  zip.file("batch_summary.json", JSON.stringify(stats, null, 2));
  zip.file(
    "README_DRIVE.txt",
    [
      "Deep Learning BIM — Lote Proprietário Brasileiro (Active Learning)",
      "1. Envie este ZIP (ou extraia seu conteúdo) para MyDrive/deep-learning-bim/02_annotations_staging/",
      "2. Para dupla revisão (IAA), compare 2 arquivos annotations.json com:",
      "   python -m ml.data_engine.cli audit-iaa --annotator-a eng_a.json --annotator-b eng_b.json",
      "3. Reempacote os shards v2.0.0 no Notebook Colab da Fase 2.",
    ].join("\n")
  );

  const blob = await zip.generateAsync({ type: "blob" });
  const stamp = new Date().toISOString().slice(0, 10);
  triggerDownload(blob, `coco_seg_proprietary_br_${stamp}.zip`);
  return cocoImages.length;
}
