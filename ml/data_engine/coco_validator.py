"""Validação rigorosa de datasets COCO Instance Segmentation e Hard Negatives."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from pydantic import BaseModel, Field

from ml.data_engine.taxonomy import TaxonomyConfig


class ValidationIssue(BaseModel):
    severity: str  # "error" | "warning"
    code: str
    message: str
    image_id: int | None = None
    annotation_id: int | None = None


class CocoValidationReport(BaseModel):
    valid: bool
    num_images: int
    num_annotations: int
    num_verified_hard_negatives: int
    hard_negative_ratio: float
    class_counts: dict[str, int] = Field(default_factory=dict)
    issues: list[ValidationIssue] = Field(default_factory=list)


def polygon_area(coords: list[float]) -> float:
    """Área de polígono 2D via fórmula de Shoelace a partir de lista plana [x1, y1, x2, y2, ...]."""
    if len(coords) < 6 or len(coords) % 2 != 0:
        return 0.0
    xs = coords[0::2]
    ys = coords[1::2]
    n = len(xs)
    area = 0.0
    for i in range(n):
        j = (i + 1) % n
        area += xs[i] * ys[j] - xs[j] * ys[i]
    return abs(area) * 0.5


def validate_coco_dataset(
    coco_json: dict[str, Any] | Path,
    taxonomy: TaxonomyConfig,
    images_dir: Path | None = None,
    min_polygon_area_px: float = 16.0,
    min_hard_negative_ratio: float = 0.10,
) -> CocoValidationReport:
    """Valida integridade estrutural, polígonos, bounds, taxonomia e hard negatives."""
    if isinstance(coco_json, Path):
        data = json.loads(coco_json.read_text(encoding="utf-8"))
    else:
        data = coco_json

    issues: list[ValidationIssue] = []
    images = data.get("images", [])
    annotations = data.get("annotations", [])
    categories = data.get("categories", [])

    valid_cat_ids = set(taxonomy.by_id.keys())
    cat_id_to_code = {c.id: c.code for c in taxonomy.classes}

    for cat in categories:
        cid = cat.get("id")
        cname = cat.get("name")
        if cid not in valid_cat_ids:
            issues.append(
                ValidationIssue(
                    severity="error",
                    code="unknown_category_id",
                    message=f"Categoria ID={cid} ({cname}) não existe na taxonomia oficial.",
                )
            )
        elif cname and cname != cat_id_to_code[cid]:
            issues.append(
                ValidationIssue(
                    severity="error",
                    code="category_name_mismatch",
                    message=(
                        f"Categoria ID={cid} tem nome '{cname}', mas taxonomia espera "
                        f"'{cat_id_to_code[cid]}'."
                    ),
                )
            )

    images_by_id: dict[int, dict[str, Any]] = {}
    for img in images:
        img_id = img.get("id")
        if img_id in images_by_id:
            issues.append(
                ValidationIssue(
                    severity="error",
                    code="duplicate_image_id",
                    message=f"image_id duplicado: {img_id}",
                    image_id=img_id,
                )
            )
        images_by_id[img_id] = img

        w, h = img.get("width", 0), img.get("height", 0)
        if w <= 0 or h <= 0:
            issues.append(
                ValidationIssue(
                    severity="error",
                    code="invalid_image_dimensions",
                    message=f"Dimensões inválidas ({w}x{h}).",
                    image_id=img_id,
                )
            )
        if not img.get("site_id"):
            issues.append(
                ValidationIssue(
                    severity="warning",
                    code="missing_site_id",
                    message="Imagem sem 'site_id' (recomendado para split anti-leakage por obra).",
                    image_id=img_id,
                )
            )
        if images_dir is not None and img.get("file_name"):
            if not (images_dir / img["file_name"]).exists():
                issues.append(
                    ValidationIssue(
                        severity="error",
                        code="missing_image_file",
                        message=f"Arquivo não encontrado: {img['file_name']}",
                        image_id=img_id,
                    )
                )

    anns_per_image: dict[int, int] = {img_id: 0 for img_id in images_by_id}
    class_counts: dict[str, int] = {c.code: 0 for c in taxonomy.classes}
    seen_ann_ids: set[int] = set()

    for ann in annotations:
        ann_id = ann.get("id")
        img_id = ann.get("image_id")
        cat_id = ann.get("category_id")

        if ann_id in seen_ann_ids:
            issues.append(
                ValidationIssue(
                    severity="error",
                    code="duplicate_annotation_id",
                    message=f"annotation_id duplicado: {ann_id}",
                    image_id=img_id,
                    annotation_id=ann_id,
                )
            )
        seen_ann_ids.add(ann_id)

        if img_id not in images_by_id:
            issues.append(
                ValidationIssue(
                    severity="error",
                    code="orphan_annotation",
                    message=f"Anotação referencia image_id={img_id} inexistente.",
                    image_id=img_id,
                    annotation_id=ann_id,
                )
            )
            continue

        anns_per_image[img_id] += 1
        img = images_by_id[img_id]
        w, h = float(img["width"]), float(img["height"])

        if cat_id not in valid_cat_ids:
            issues.append(
                ValidationIssue(
                    severity="error",
                    code="invalid_annotation_category",
                    message=f"category_id={cat_id} fora da taxonomia.",
                    image_id=img_id,
                    annotation_id=ann_id,
                )
            )
        else:
            class_counts[cat_id_to_code[cat_id]] += 1

        bbox = ann.get("bbox")
        if not bbox or len(bbox) != 4 or bbox[2] <= 0 or bbox[3] <= 0:
            issues.append(
                ValidationIssue(
                    severity="error",
                    code="invalid_bbox",
                    message=f"BBox inválido: {bbox}",
                    image_id=img_id,
                    annotation_id=ann_id,
                )
            )

        seg = ann.get("segmentation")
        if not isinstance(seg, list) or len(seg) == 0:
            issues.append(
                ValidationIssue(
                    severity="error",
                    code="missing_polygon_segmentation",
                    message="Segmentação poligonal obrigatória para instância.",
                    image_id=img_id,
                    annotation_id=ann_id,
                )
            )
        else:
            total_poly_area = 0.0
            for poly in seg:
                if not isinstance(poly, list) or len(poly) < 6 or len(poly) % 2 != 0:
                    issues.append(
                        ValidationIssue(
                            severity="error",
                            code="invalid_polygon_vertices",
                            message="Polígono deve conter número par >= 6 de coordenadas.",
                            image_id=img_id,
                            annotation_id=ann_id,
                        )
                    )
                    continue
                xs = poly[0::2]
                ys = poly[1::2]
                if min(xs) < -1.0 or max(xs) > w + 1.0 or min(ys) < -1.0 or max(ys) > h + 1.0:
                    issues.append(
                        ValidationIssue(
                            severity="error",
                            code="polygon_out_of_bounds",
                            message="Coordenadas do polígono ultrapassam dimensões da imagem.",
                            image_id=img_id,
                            annotation_id=ann_id,
                        )
                    )
                total_poly_area += polygon_area(poly)

            if total_poly_area < min_polygon_area_px:
                issues.append(
                    ValidationIssue(
                        severity="error",
                        code="degenerate_polygon_area",
                        message=(
                            f"Área do polígono ({total_poly_area:.1f} px²) abaixo do mínimo "
                            f"({min_polygon_area_px} px²)."
                        ),
                        image_id=img_id,
                        annotation_id=ann_id,
                    )
                )

    verified_negatives = 0
    for img_id, img in images_by_id.items():
        if anns_per_image[img_id] == 0:
            if img.get("is_negative_verified") is True:
                verified_negatives += 1
            else:
                issues.append(
                    ValidationIssue(
                        severity="warning",
                        code="unverified_empty_image",
                        message=(
                            "Imagem sem anotações não está marcada com 'is_negative_verified: true'."
                        ),
                        image_id=img_id,
                    )
                )

    num_images = len(images_by_id)
    neg_ratio = verified_negatives / num_images if num_images > 0 else 0.0
    if num_images > 0 and neg_ratio < min_hard_negative_ratio:
        issues.append(
            ValidationIssue(
                severity="warning",
                code="low_hard_negative_ratio",
                message=(
                    f"Proporção de Hard Negatives verificados ({neg_ratio:.1%}) abaixo do "
                    f"recomendado ({min_hard_negative_ratio:.0%})."
                ),
            )
        )

    has_errors = any(i.severity == "error" for i in issues)
    return CocoValidationReport(
        valid=not has_errors,
        num_images=num_images,
        num_annotations=len(annotations),
        num_verified_hard_negatives=verified_negatives,
        hard_negative_ratio=round(neg_ratio, 4),
        class_counts=class_counts,
        issues=issues,
    )
