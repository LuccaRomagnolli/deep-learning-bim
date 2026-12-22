"""Auditoria de Concordância Inter-Anotadores (IAA) para dupla revisão cega."""

from __future__ import annotations

from typing import Any

import numpy as np
from PIL import Image, ImageDraw
from pydantic import BaseModel
from scipy.optimize import linear_sum_assignment


class IAAReport(BaseModel):
    images_compared: int
    matched_instances: int
    unmatched_annotator_a: int
    unmatched_annotator_b: int
    mean_mask_iou: float
    class_agreement_rate: float
    passes_golden_threshold: bool


def _rasterize_polygons(segmentation: list[list[float]], width: int, height: int) -> np.ndarray:
    canvas = Image.new("L", (width, height), 0)
    draw = ImageDraw.Draw(canvas)
    for poly in segmentation:
        pts = [(poly[i], poly[i + 1]) for i in range(0, len(poly), 2)]
        if len(pts) >= 3:
            draw.polygon(pts, fill=1)
    return np.asarray(canvas, dtype=bool)


def _mask_iou(m1: np.ndarray, m2: np.ndarray) -> float:
    inter = int(np.logical_and(m1, m2).sum())
    union = int(np.logical_or(m1, m2).sum())
    return float(inter / union) if union > 0 else 0.0


def compute_inter_annotator_agreement(
    coco_a: dict[str, Any],
    coco_b: dict[str, Any],
    iou_match_threshold: float = 0.50,
    golden_min_iou: float = 0.80,
    golden_min_class_agreement: float = 0.90,
) -> IAAReport:
    """Compara anotações poligonais independentes de dois revisores via matching húngaro."""
    imgs_a = {img["id"]: img for img in coco_a.get("images", [])}
    imgs_b = {img["id"]: img for img in coco_b.get("images", [])}
    common_ids = sorted(set(imgs_a.keys()) & set(imgs_b.keys()))

    anns_a: dict[int, list[dict[str, Any]]] = {}
    for ann in coco_a.get("annotations", []):
        anns_a.setdefault(ann["image_id"], []).append(ann)

    anns_b: dict[int, list[dict[str, Any]]] = {}
    for ann in coco_b.get("annotations", []):
        anns_b.setdefault(ann["image_id"], []).append(ann)

    matched_ious: list[float] = []
    class_matches = 0
    unmatched_a = 0
    unmatched_b = 0

    for img_id in common_ids:
        img = imgs_a[img_id]
        w, h = int(img["width"]), int(img["height"])
        # Downscale interno se muito grande para manter auditoria rápida
        scale = min(1.0, 512.0 / max(w, h))
        rw, rh = max(1, int(w * scale)), max(1, int(h * scale))

        list_a = anns_a.get(img_id, [])
        list_b = anns_b.get(img_id, [])

        if not list_a and not list_b:
            continue
        if not list_a:
            unmatched_b += len(list_b)
            continue
        if not list_b:
            unmatched_a += len(list_a)
            continue

        def scaled_polys(seg: list[list[float]], factor: float) -> list[list[float]]:
            return [[coord * factor for coord in poly] for poly in seg]

        masks_a = [_rasterize_polygons(scaled_polys(a["segmentation"], scale), rw, rh) for a in list_a]
        masks_b = [_rasterize_polygons(scaled_polys(b["segmentation"], scale), rw, rh) for b in list_b]

        iou_matrix = np.zeros((len(masks_a), len(masks_b)), dtype=np.float32)
        for i, ma in enumerate(masks_a):
            for j, mb in enumerate(masks_b):
                iou_matrix[i, j] = _mask_iou(ma, mb)

        row_ind, col_ind = linear_sum_assignment(-iou_matrix)
        matched_a_idx: set[int] = set()
        matched_b_idx: set[int] = set()

        for r, c in zip(row_ind, col_ind, strict=True):
            iou_val = float(iou_matrix[r, c])
            if iou_val >= iou_match_threshold:
                matched_a_idx.add(int(r))
                matched_b_idx.add(int(c))
                matched_ious.append(iou_val)
                if list_a[r]["category_id"] == list_b[c]["category_id"]:
                    class_matches += 1

        unmatched_a += len(list_a) - len(matched_a_idx)
        unmatched_b += len(list_b) - len(matched_b_idx)

    matched_count = len(matched_ious)
    mean_iou = float(np.mean(matched_ious)) if matched_count > 0 else 0.0
    class_agree = float(class_matches / matched_count) if matched_count > 0 else 0.0
    passes = (
        matched_count > 0
        and mean_iou >= golden_min_iou
        and class_agree >= golden_min_class_agreement
    )

    return IAAReport(
        images_compared=len(common_ids),
        matched_instances=matched_count,
        unmatched_annotator_a=unmatched_a,
        unmatched_annotator_b=unmatched_b,
        mean_mask_iou=round(mean_iou, 4),
        class_agreement_rate=round(class_agree, 4),
        passes_golden_threshold=passes,
    )
