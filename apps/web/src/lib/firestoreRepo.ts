"use client";

import {
  Timestamp,
  addDoc,
  collection,
  doc,
  onSnapshot,
  query,
  serverTimestamp,
  updateDoc,
  where,
  type Unsubscribe,
} from "firebase/firestore";
import { OperationType, db, handleFirestoreError } from "./firebase";
import { getTaxonomyByCode } from "./taxonomy";
import type {
  CriticalityNBR16747,
  FindingRead,
  InspectionImageRead,
  InspectionRead,
  PathologyOrigin,
  ReviewStatus,
} from "./types";
import type { ClientAnalysisResult } from "./visionClient";

function tsToIso(val: unknown): string {
  if (val instanceof Timestamp) return val.toDate().toISOString();
  if (typeof val === "string") return val;
  return new Date().toISOString();
}

export function subscribeUserInspections(
  ownerId: string,
  onData: (inspections: InspectionRead[]) => void,
  onError: (err: Error) => void
): Unsubscribe {
  let rawInspections: Array<{ id: string; data: Record<string, unknown> }> = [];
  let rawImages: Array<{ id: string; data: Record<string, unknown> }> = [];
  let rawFindings: Array<{ id: string; data: Record<string, unknown> }> = [];

  const emitMerged = () => {
    const findingsByImage = new Map<string, FindingRead[]>();
    for (const { id, data } of rawFindings) {
      const imageId = String(data.imageId || "");
      let poly: number[][] = [];
      try {
        poly = JSON.parse(String(data.polygonNormJson || "[]")) as number[][];
      } catch {
        poly = [];
      }
      const cls = getTaxonomyByCode(
        String(data.correctedClassCode || data.classCode || "crack_structural")
      );
      const item: FindingRead = {
        id,
        image_id: imageId,
        class_code: String(data.classCode || cls.code),
        label_pt: String(data.labelPt || cls.label_pt),
        group_name: String(data.groupName || cls.group),
        severity: (data.severity as FindingRead["severity"]) || cls.default_severity,
        color_hex: String(data.colorHex || cls.color_hex),
        bbox_xyxy: [0, 0, 100, 100],
        polygon_norm: poly,
        mask_area_ratio: Number(data.maskAreaRatio ?? 0),
        confidence_raw: Number(data.confidenceRaw ?? 0),
        confidence_calibrated: Number(data.confidenceCalibrated ?? 0),
        decision_zone: (data.decisionZone as FindingRead["decision_zone"]) || "needs_review",
        model_version: String(data.modelVersion || "preview-diagnostic-0.1.0"),
        criticality_nbr16747:
          (data.criticalityNbr16747 as CriticalityNBR16747) || "regular",
        pathology_origin: (data.pathologyOrigin as PathologyOrigin) || "endogena",
        gut_gravity: Number(data.gutGravity ?? 3),
        gut_urgency: Number(data.gutUrgency ?? 3),
        gut_tendency: Number(data.gutTendency ?? 2),
        gut_score: Number(data.gutScore ?? 18),
        recommended_action: data.recommendedAction ? String(data.recommendedAction) : null,
        review_status: (data.reviewStatus as ReviewStatus) || "pending",
        corrected_class_code: data.correctedClassCode ? String(data.correctedClassCode) : null,
        reviewer_name: data.reviewerName ? String(data.reviewerName) : null,
        reviewer_notes: data.reviewerNotes ? String(data.reviewerNotes) : null,
        eligible_for_active_learning: Boolean(data.eligibleForActiveLearning),
        reviewed_at: data.updatedAt ? tsToIso(data.updatedAt) : null,
      };
      const arr = findingsByImage.get(imageId) ?? [];
      arr.push(item);
      findingsByImage.set(imageId, arr);
    }

    const imagesByInsp = new Map<string, InspectionImageRead[]>();
    for (const { id, data } of rawImages) {
      const inspId = String(data.inspectionId || "");
      const imgItem: InspectionImageRead = {
        id,
        inspection_id: inspId,
        filename: String(data.filename || "foto.jpg"),
        image_url: String(data.imageDataUrl || ""),
        sha256: id,
        width: Number(data.width ?? 1024),
        height: Number(data.height ?? 768),
        qc_status: (data.qcStatus as InspectionImageRead["qc_status"]) || "pass",
        qc_report: {
          width: Number(data.width ?? 1024),
          height: Number(data.height ?? 768),
          laplacian_variance: Number(data.laplacianVariance ?? 0),
          mean_brightness: Number(data.meanBrightness ?? 128),
          contrast_std: 30,
          underexposed_ratio: 0,
          overexposed_ratio: 0,
          quality_score: Number(data.qualityScore ?? 0.8),
          status: (data.qcStatus as InspectionImageRead["qc_status"]) || "pass",
          flags: Array.isArray(data.qcFlags) ? (data.qcFlags as string[]) : [],
          recommendations: Array.isArray(data.qcRecommendations)
            ? (data.qcRecommendations as string[])
            : [],
        },
        model_version: String(data.modelVersion || "preview-diagnostic-0.1.0"),
        model_mode: String(data.modelMode || "untrained_diagnostic_preview"),
        ifc_element_guid: data.ifcElementGuid ? String(data.ifcElementGuid) : null,
        storey: data.storey ? String(data.storey) : null,
        space_name: data.spaceName ? String(data.spaceName) : null,
        created_at: tsToIso(data.createdAt),
        findings: findingsByImage.get(id) ?? [],
      };
      const arr = imagesByInsp.get(inspId) ?? [];
      arr.push(imgItem);
      imagesByInsp.set(inspId, arr);
    }

    const merged: InspectionRead[] = rawInspections
      .map(({ id, data }) => ({
        id,
        title: String(data.title || "Vistoria"),
        site_id: String(data.siteId || ""),
        ifc_project_id: data.ifcProjectId ? String(data.ifcProjectId) : null,
        ifc_model_name: data.ifcModelName ? String(data.ifcModelName) : null,
        inspector_name: String(data.inspectorName || "Eng. Inspetor"),
        status: String(data.status || "open"),
        created_at: tsToIso(data.createdAt),
        images: (imagesByInsp.get(id) ?? []).sort((a, b) =>
          b.created_at.localeCompare(a.created_at)
        ),
      }))
      .sort((a, b) => b.created_at.localeCompare(a.created_at));

    onData(merged);
  };

  const qInsp = query(collection(db, "inspections"), where("ownerId", "==", ownerId));
  const qImgs = query(collection(db, "inspection_images"), where("ownerId", "==", ownerId));
  const qFinds = query(collection(db, "pathology_findings"), where("ownerId", "==", ownerId));

  const u1 = onSnapshot(
    qInsp,
    (snap) => {
      rawInspections = snap.docs.map((d) => ({ id: d.id, data: d.data() }));
      emitMerged();
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, "inspections");
      } catch (e) {
        onError(e instanceof Error ? e : new Error(String(e)));
      }
    }
  );
  const u2 = onSnapshot(
    qImgs,
    (snap) => {
      rawImages = snap.docs.map((d) => ({ id: d.id, data: d.data() }));
      emitMerged();
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, "inspection_images");
      } catch (e) {
        onError(e instanceof Error ? e : new Error(String(e)));
      }
    }
  );
  const u3 = onSnapshot(
    qFinds,
    (snap) => {
      rawFindings = snap.docs.map((d) => ({ id: d.id, data: d.data() }));
      emitMerged();
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, "pathology_findings");
      } catch (e) {
        onError(e instanceof Error ? e : new Error(String(e)));
      }
    }
  );

  return () => {
    u1();
    u2();
    u3();
  };
}

export async function createInspectionDoc(
  ownerId: string,
  payload: {
    title: string;
    site_id: string;
    ifc_project_id?: string;
    ifc_model_name?: string;
    inspector_name: string;
  }
): Promise<string> {
  try {
    const ref = await addDoc(collection(db, "inspections"), {
      ownerId,
      title: payload.title.trim().slice(0, 200),
      siteId: payload.site_id.trim().slice(0, 120),
      ifcProjectId: (payload.ifc_project_id || "").trim().slice(0, 120),
      ifcModelName: (payload.ifc_model_name || "").trim().slice(0, 200),
      inspectorName: (payload.inspector_name || "Eng. Inspetor").trim().slice(0, 120),
      status: "open",
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return ref.id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, "inspections");
  }
}

export async function saveAnalyzedPhotoDocs(
  ownerId: string,
  inspectionId: string,
  filename: string,
  analysis: ClientAnalysisResult,
  bimMeta: { ifcElementGuid?: string; storey?: string; spaceName?: string }
): Promise<{ imageId: string; firstFindingId: string | null }> {
  let imageId = "";
  try {
    const imgRef = await addDoc(collection(db, "inspection_images"), {
      ownerId,
      inspectionId,
      filename: filename.slice(0, 255),
      imageDataUrl: analysis.imageDataUrl,
      width: analysis.width,
      height: analysis.height,
      qcStatus: analysis.qcReport.status,
      laplacianVariance: analysis.qcReport.laplacian_variance,
      meanBrightness: analysis.qcReport.mean_brightness,
      qualityScore: analysis.qcReport.quality_score,
      qcFlags: analysis.qcReport.flags.slice(0, 10),
      qcRecommendations: analysis.qcReport.recommendations.slice(0, 10),
      modelVersion: analysis.modelVersion,
      modelMode: analysis.modelMode,
      ifcElementGuid: (bimMeta.ifcElementGuid || "").trim().slice(0, 64),
      storey: (bimMeta.storey || "").trim().slice(0, 120),
      spaceName: (bimMeta.spaceName || "").trim().slice(0, 120),
      createdAt: serverTimestamp(),
    });
    imageId = imgRef.id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, "inspection_images");
  }

  let firstFindingId: string | null = null;
  for (const f of analysis.findings) {
    try {
      const fRef = await addDoc(collection(db, "pathology_findings"), {
        ownerId,
        inspectionId,
        imageId,
        classCode: f.classCode,
        labelPt: f.labelPt,
        groupName: f.groupName,
        severity: f.severity,
        colorHex: f.colorHex,
        polygonNormJson: JSON.stringify(f.polygonNorm),
        maskAreaRatio: f.maskAreaRatio,
        confidenceRaw: f.confidenceRaw,
        confidenceCalibrated: f.confidenceCalibrated,
        decisionZone: f.decisionZone,
        modelVersion: f.modelVersion,
        criticalityNbr16747: f.criticalityNbr16747,
        pathologyOrigin: f.pathologyOrigin,
        gutGravity: f.gutGravity,
        gutUrgency: f.gutUrgency,
        gutTendency: f.gutTendency,
        gutScore: f.gutScore,
        recommendedAction: f.recommendedAction.slice(0, 600),
        reviewStatus: "pending",
        correctedClassCode: "",
        reviewerName: "",
        reviewerNotes: "",
        eligibleForActiveLearning: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      if (!firstFindingId) firstFindingId = fRef.id;
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, "pathology_findings");
    }
  }

  return { imageId, firstFindingId };
}

export async function updateFindingReviewDoc(
  findingId: string,
  payload: {
    reviewStatus: Exclude<ReviewStatus, "pending">;
    correctedClassCode?: string | null;
    reviewerName: string;
    reviewerNotes?: string | null;
    eligibleForActiveLearning: boolean;
    criticalityNbr16747: CriticalityNBR16747;
    pathologyOrigin: PathologyOrigin;
    gutGravity: number;
    gutUrgency: number;
    gutTendency: number;
    recommendedAction?: string | null;
  }
): Promise<void> {
  const path = `pathology_findings/${findingId}`;
  try {
    const updateBody: Record<string, unknown> = {
      reviewStatus: payload.reviewStatus,
      correctedClassCode:
        payload.reviewStatus === "reclassified" && payload.correctedClassCode
          ? payload.correctedClassCode
          : "",
      reviewerName: payload.reviewerName.trim().slice(0, 120),
      reviewerNotes: (payload.reviewerNotes || "").trim().slice(0, 2000),
      eligibleForActiveLearning: payload.eligibleForActiveLearning,
      criticalityNbr16747: payload.criticalityNbr16747,
      pathologyOrigin: payload.pathologyOrigin,
      gutGravity: payload.gutGravity,
      gutUrgency: payload.gutUrgency,
      gutTendency: payload.gutTendency,
      gutScore: payload.gutGravity * payload.gutUrgency * payload.gutTendency,
      recommendedAction: (payload.recommendedAction || "").trim().slice(0, 600),
      updatedAt: serverTimestamp(),
    };
    if (payload.reviewStatus === "reclassified" && payload.correctedClassCode) {
      const cls = getTaxonomyByCode(payload.correctedClassCode);
      updateBody.labelPt = cls.label_pt;
      updateBody.groupName = cls.group;
      updateBody.severity = cls.default_severity;
      updateBody.colorHex = cls.color_hex;
    }
    await updateDoc(doc(db, "pathology_findings", findingId), updateBody);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}
