"""Ponte Active Learning: converte revisões HITL exportadas do Firestore em COCO-Seg v1 para o Drive."""

from __future__ import annotations

import base64
import json
from collections import Counter
from pathlib import Path
from typing import Any

from ml.data_engine.ingestors.mask_utils import normalize_polygon_xy
from ml.data_engine.taxonomy import TaxonomyConfig, load_taxonomy

BRAZILIAN_FINISHING_CLASSES: tuple[str, ...] = (
    "paint_blistering_peeling",
    "plaster_detachment",
    "tile_detachment_crack",
    "grout_sealant_failure",
    "constructive_defect_exec",
    "surface_stain_dirt",
)

RECOMMENDED_MIN_PER_CLASS = 150


def compute_brazilian_coverage_report(
    coco: dict[str, Any],
    taxonomy: TaxonomyConfig | None = None,
    min_per_class: int = RECOMMENDED_MIN_PER_CLASS,
) -> dict[str, Any]:
    """Calcula cobertura por classe, foco em acabamentos brasileiros e Hard Negatives verificados."""
    tax = taxonomy or load_taxonomy()
    id_to_code = {c.id: c.code for c in tax.classes}
    counts: Counter[str] = Counter()
    for ann in coco.get("annotations", []):
        code = id_to_code.get(int(ann.get("category_id", -1)))
        if code:
            counts[code] += 1

    images = coco.get("images", [])
    hard_negatives = sum(1 for im in images if im.get("is_negative_verified"))
    unique_sites = sorted({str(im.get("site_id", "unknown")) for im in images})

    per_class = []
    for cls in sorted(tax.classes, key=lambda c: c.id):
        n = int(counts.get(cls.code, 0))
        per_class.append(
            {
                "code": cls.code,
                "label_pt": cls.label_pt,
                "group": cls.group,
                "is_brazilian_finishing": cls.code in BRAZILIAN_FINISHING_CLASSES,
                "count": n,
                "target_min": min_per_class,
                "coverage_pct": round(min(100.0, (n / max(1, min_per_class)) * 100.0), 1),
            }
        )

    finishing_total = sum(int(counts.get(code, 0)) for code in BRAZILIAN_FINISHING_CLASSES)
    return {
        "taxonomy_version": tax.version,
        "total_images": len(images),
        "total_annotations": len(coco.get("annotations", [])),
        "verified_hard_negatives": hard_negatives,
        "unique_sites_count": len(unique_sites),
        "unique_sites": unique_sites,
        "brazilian_finishing_annotations": finishing_total,
        "recommended_min_per_class": min_per_class,
        "ready_for_brazilian_v2_finetune": (
            len(unique_sites) >= 5
            and all(int(counts.get(code, 0)) >= min_per_class for code in BRAZILIAN_FINISHING_CLASSES)
        ),
        "per_class": per_class,
    }


def export_hitl_records_to_coco(
    inspections: list[dict[str, Any]],
    images: list[dict[str, Any]],
    findings: list[dict[str, Any]],
    output_dir: Path,
    taxonomy: TaxonomyConfig | None = None,
    only_active_learning: bool = True,
) -> dict[str, Any]:
    """Converte documentos Firestore (`inspections`, `inspection_images`, `pathology_findings`)
    aprovados/reclassificados por engenheiros em um lote COCO-Seg pronto para `build-release`.
    """
    tax = taxonomy or load_taxonomy()
    images_out = output_dir / "images"
    images_out.mkdir(parents=True, exist_ok=True)

    insp_by_id = {str(i["id"]): i for i in inspections}
    findings_by_img: dict[str, list[dict[str, Any]]] = {}
    for f in findings:
        if only_active_learning and not f.get("eligibleForActiveLearning"):
            continue
        if f.get("reviewStatus") not in {"approved", "reclassified", "false_positive"}:
            continue
        findings_by_img.setdefault(str(f["imageId"]), []).append(f)

    coco: dict[str, Any] = {
        "info": {
            "description": "Active Learning HITL batch exported from deep-learning-bim cloud app",
            "taxonomy_version": tax.version,
            "taxonomy_fingerprint": tax.fingerprint(),
            "source_dataset": "proprietary_brazil_inspections",
            "license": "Proprietary",
        },
        "licenses": [{"id": 1, "name": "Proprietary"}],
        "categories": [
            {"id": c.id, "name": c.code, "supercategory": c.group}
            for c in sorted(tax.classes, key=lambda x: x.id)
        ],
        "images": [],
        "annotations": [],
    }

    next_img_id = 1
    next_ann_id = 1

    for img in images:
        img_doc_id = str(img["id"])
        img_findings = findings_by_img.get(img_doc_id, [])
        if not img_findings:
            continue

        data_url = str(img.get("imageDataUrl") or "")
        if "," not in data_url:
            continue
        header, b64_data = data_url.split(",", 1)
        ext = ".png" if "png" in header else ".jpg"
        out_name = f"hitl_{img_doc_id}{ext}"
        (images_out / out_name).write_bytes(base64.b64decode(b64_data))

        w = int(img.get("width") or 1024)
        h = int(img.get("height") or 768)
        insp = insp_by_id.get(str(img.get("inspectionId") or ""), {})
        site_id = str(insp.get("siteId") or f"hitl_site_{img.get('inspectionId', 'unknown')}")

        valid_anns: list[dict[str, Any]] = []
        all_false_positives = True
        for f in img_findings:
            if f.get("reviewStatus") == "false_positive":
                continue
            all_false_positives = False
            final_code = str(f.get("correctedClassCode") or f.get("classCode") or "")
            cls_cfg = tax.by_code.get(final_code)
            if cls_cfg is None:
                continue
            try:
                poly_norm = json.loads(str(f.get("polygonNormJson") or "[]"))
            except Exception:
                continue
            pts_px = [[float(px) * w, float(py) * h] for px, py in poly_norm]
            norm = normalize_polygon_xy(pts_px, width=w, height=h)
            if norm is None:
                continue
            flat_poly, bbox_xywh, area = norm
            valid_anns.append(
                {
                    "id": next_ann_id,
                    "image_id": next_img_id,
                    "category_id": cls_cfg.id,
                    "segmentation": [flat_poly],
                    "bbox": bbox_xywh,
                    "area": area,
                    "iscrowd": 0,
                }
            )
            next_ann_id += 1

        # Se todos os achados foram marcados como Falso Positivo pelo engenheiro,
        # a imagem vira um valioso Hard Negative verificado para o próximo treino!
        is_hard_neg = all_false_positives and len(valid_anns) == 0
        coco["images"].append(
            {
                "id": next_img_id,
                "file_name": out_name,
                "width": w,
                "height": h,
                "site_id": site_id,
                "source_dataset": "proprietary_brazil_inspections",
                "is_negative_verified": is_hard_neg,
            }
        )
        coco["annotations"].extend(valid_anns)
        next_img_id += 1

    (output_dir / "hitl_annotations.json").write_text(
        json.dumps(coco, indent=2, ensure_ascii=False), encoding="utf-8"
    )
    coverage = compute_brazilian_coverage_report(coco, taxonomy=tax)
    (output_dir / "proprietary_batch_report.json").write_text(
        json.dumps(coverage, indent=2, ensure_ascii=False), encoding="utf-8"
    )
    return coco


def export_hitl_bundle_file(
    bundle_json_path: Path,
    output_dir: Path,
    taxonomy: TaxonomyConfig | None = None,
    only_active_learning: bool = True,
) -> tuple[dict[str, Any], dict[str, Any]]:
    """Lê um arquivo JSON exportado pelo App Cloud Run (`{inspections, images, findings}`)
    e gera a estrutura COCO-Seg + `proprietary_batch_report.json` pronta para o Google Drive.
    """
    raw = json.loads(bundle_json_path.read_text(encoding="utf-8"))
    inspections = list(raw.get("inspections", []))
    images = list(raw.get("images", []))
    findings = list(raw.get("findings", []))
    coco = export_hitl_records_to_coco(
        inspections=inspections,
        images=images,
        findings=findings,
        output_dir=output_dir,
        taxonomy=taxonomy,
        only_active_learning=only_active_learning,
    )
    report = json.loads((output_dir / "proprietary_batch_report.json").read_text(encoding="utf-8"))
    return coco, report
