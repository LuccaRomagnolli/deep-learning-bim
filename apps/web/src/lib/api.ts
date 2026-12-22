import type {
  ActiveModelInfo,
  CriticalityNBR16747,
  FindingRead,
  InspectionImageRead,
  InspectionRead,
  PathologyOrigin,
  ReviewStatus,
  TaxonomyResponse,
} from "./types";

export const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_DIRECT_URL?.replace(/\/$/, "") || "";

async function handleJson<T>(res: Response): Promise<T> {
  if (!res.ok) {
    const text = await res.text();
    throw new Error(text || `Erro HTTP ${res.status}`);
  }
  return (await res.json()) as T;
}

export async function fetchActiveModel(): Promise<ActiveModelInfo> {
  const res = await fetch(`${API_BASE_URL}/api/v1/models/active`, { cache: "no-store" });
  return handleJson<ActiveModelInfo>(res);
}

export async function fetchTaxonomy(): Promise<TaxonomyResponse> {
  const res = await fetch(`${API_BASE_URL}/api/v1/taxonomy`, { cache: "no-store" });
  return handleJson<TaxonomyResponse>(res);
}

export async function fetchInspections(): Promise<InspectionRead[]> {
  const res = await fetch(`${API_BASE_URL}/api/v1/inspections`, { cache: "no-store" });
  return handleJson<InspectionRead[]>(res);
}

export async function createInspection(payload: {
  title: string;
  site_id: string;
  ifc_project_id?: string;
  ifc_model_name?: string;
  inspector_name: string;
}): Promise<InspectionRead> {
  const res = await fetch(`${API_BASE_URL}/api/v1/inspections`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return handleJson<InspectionRead>(res);
}

export async function analyzeInspectionPhoto(
  inspectionId: string,
  formData: FormData
): Promise<InspectionImageRead> {
  const res = await fetch(`${API_BASE_URL}/api/v1/inspections/${inspectionId}/analyze`, {
    method: "POST",
    body: formData,
  });
  return handleJson<InspectionImageRead>(res);
}

export async function submitFindingReview(
  findingId: string,
  payload: {
    review_status: Exclude<ReviewStatus, "pending">;
    corrected_class_code?: string | null;
    reviewer_name: string;
    reviewer_notes?: string | null;
    eligible_for_active_learning: boolean;
    criticality_nbr16747?: CriticalityNBR16747;
    pathology_origin?: PathologyOrigin;
    gut_gravity?: number;
    gut_urgency?: number;
    gut_tendency?: number;
    recommended_action?: string | null;
  }
): Promise<FindingRead> {
  const res = await fetch(`${API_BASE_URL}/api/v1/findings/${findingId}/review`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return handleJson<FindingRead>(res);
}

export function getBcfExportUrl(inspectionId: string): string {
  return `${API_BASE_URL}/api/v1/inspections/${inspectionId}/export/bcf`;
}

export function resolveImageUrl(imageUrl: string): string {
  if (imageUrl.startsWith("http")) return imageUrl;
  return `${API_BASE_URL}${imageUrl}`;
}
