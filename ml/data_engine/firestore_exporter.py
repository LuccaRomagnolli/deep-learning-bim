"""Ponte Active Learning: converte revisões HITL exportadas do Firestore em COCO-Seg v1 para o Drive."""

from __future__ import annotations

import base64
import json
from pathlib import Path
from typing import Any

from ml.data_engine.ingestors.mask_utils import normalize_polygon_xy
from ml.data_engine.taxonomy import TaxonomyConfig, load_taxonomy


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
    return coco
