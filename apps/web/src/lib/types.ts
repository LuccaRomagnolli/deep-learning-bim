export type SeverityLevel = "low" | "medium" | "high" | "critical";
export type QCStatus = "pass" | "warn" | "fail";
export type DecisionZone = "confirmed" | "needs_review" | "rejected";
export type ReviewStatus = "pending" | "approved" | "reclassified" | "false_positive";
export type CriticalityNBR16747 = "critico" | "regular" | "minimo";
export type PathologyOrigin = "endogena" | "exogena" | "natural" | "funcional";

export interface PathologyClass {
  id: number;
  code: string;
  label_pt: string;
  group: string;
  default_severity: SeverityLevel;
  critical_safety: boolean;
  confirm_threshold: number;
  review_threshold: number;
  color_hex: string;
  description: string;
}

export interface TaxonomyResponse {
  version: string;
  standard_reference: string;
  fingerprint: string;
  classes: PathologyClass[];
}

export interface ImageQualityReport {
  width: number;
  height: number;
  laplacian_variance: number;
  mean_brightness: number;
  contrast_std: number;
  underexposed_ratio: number;
  overexposed_ratio: number;
  quality_score: number;
  status: QCStatus;
  flags: string[];
  recommendations: string[];
}

export interface FindingRead {
  id: string;
  image_id: string;
  class_code: string;
  label_pt: string;
  group_name: string;
  severity: SeverityLevel;
  color_hex: string;
  bbox_xyxy: number[];
  polygon_norm: number[][];
  mask_area_ratio: number;
  confidence_raw: number;
  confidence_calibrated: number;
  decision_zone: DecisionZone;
  model_version: string;
  // ABNT NBR 16747
  criticality_nbr16747: CriticalityNBR16747;
  pathology_origin: PathologyOrigin;
  gut_gravity: number;
  gut_urgency: number;
  gut_tendency: number;
  gut_score: number;
  recommended_action: string | null;
  // HITL
  review_status: ReviewStatus;
  corrected_class_code: string | null;
  reviewer_name: string | null;
  reviewer_notes: string | null;
  eligible_for_active_learning: boolean;
  reviewed_at: string | null;
}

export interface InspectionImageRead {
  id: string;
  inspection_id: string;
  filename: string;
  image_url: string;
  sha256: string;
  width: number;
  height: number;
  qc_status: QCStatus;
  qc_report: ImageQualityReport;
  model_version: string;
  model_mode: string;
  ifc_element_guid: string | null;
  storey: string | null;
  space_name: string | null;
  created_at: string;
  findings: FindingRead[];
}

export interface InspectionRead {
  id: string;
  title: string;
  site_id: string;
  ifc_project_id: string | null;
  ifc_model_name: string | null;
  inspector_name: string;
  status: string;
  created_at: string;
  images: InspectionImageRead[];
}

export interface ActiveModelInfo {
  model_version: string;
  architecture: string;
  license: string;
  model_mode: string;
  is_production_trained: boolean;
  taxonomy_version: string;
  taxonomy_fingerprint: string;
  calibration_temperature: number;
  sahi_enabled_above_px: number;
  notice: string;
  quality_gate_targets: Record<string, number>;
}
