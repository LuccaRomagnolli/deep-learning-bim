"""Adaptador de ingestão para o dataset dacl10k (polígonos de patologias estruturais)."""

from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any

from PIL import Image

from ml.data_engine.ingestors.base import DatasetIngestor, IngestReport
from ml.data_engine.ingestors.mask_utils import normalize_polygon_xy


def _infer_dacl_site_id(image_name: str) -> str:
    """Agrupa fotos da mesma estrutura/ponte usando prefixo estrutural do nome no dacl10k."""
    stem = Path(image_name).stem
    # Ex.: dacl10k_v2_train_0012_bridge04 -> bridge04 ou prefixo numérico agrupado
    match = re.search(r"(bridge[_-]?\d+|struct[_-]?\d+|site[_-]?\w+)", stem, re.IGNORECASE)
    if match:
        return f"dacl10k_{match.group(1).lower()}"
    parts = stem.split("_")
    if len(parts) >= 2:
        return f"dacl10k_{'_'.join(parts[:-1])}"
    return f"dacl10k_{stem}"


class Dacl10kIngestor(DatasetIngestor):
    """Converte anotações poligonais JSON do dacl10k para COCO-Seg na taxonomia v1."""

    dataset_name = "dacl10k"

    def ingest(self, source_dir: Path, max_samples: int | None = None) -> tuple[dict[str, Any], IngestReport]:
        coco = self.base_coco_skeleton()
        ann_files = sorted(source_dir.rglob("*.json"))
        if max_samples is not None:
            ann_files = ann_files[:max_samples]

        # Indexa todas as imagens disponíveis para lookup O(1)
        image_index: dict[str, Path] = {}
        for ext in ("*.jpg", "*.jpeg", "*.png", "*.webp"):
            for img_path in source_dir.rglob(ext):
                image_index[img_path.name] = img_path
                image_index[img_path.stem] = img_path

        next_img_id = 1
        next_ann_id = 1
        skipped_unmapped = 0
        skipped_invalid = 0
        hard_negatives = 0
        class_counts: dict[str, int] = {c.code: 0 for c in self.taxonomy.classes}

        for ann_path in ann_files:
            try:
                raw = json.loads(ann_path.read_text(encoding="utf-8"))
            except Exception:
                skipped_invalid += 1
                continue

            img_name = raw.get("imageName") or raw.get("imagePath") or f"{ann_path.stem}.jpg"
            img_path = image_index.get(Path(img_name).name) or image_index.get(ann_path.stem)
            if img_path is None or not img_path.exists():
                skipped_invalid += 1
                continue

            width = int(raw.get("imageWidth") or 0)
            height = int(raw.get("imageHeight") or 0)
            if width <= 0 or height <= 0:
                with Image.open(img_path) as im:
                    width, height = im.size

            # Suporta formato oficial dacl10k (`objects`) e formato LabelMe (`shapes`)
            raw_objects = raw.get("objects") or raw.get("shapes") or []
            img_anns: list[dict[str, Any]] = []

            for obj in raw_objects:
                raw_cls = obj.get("classTitle") or obj.get("label") or ""
                cat_id = self.map_class_to_id(str(raw_cls))
                if cat_id is None:
                    skipped_unmapped += 1
                    continue

                pts = obj.get("points")
                if isinstance(pts, dict):
                    pts = pts.get("exterior") or []
                if not isinstance(pts, list):
                    continue

                norm = normalize_polygon_xy(pts, width=width, height=height)
                if norm is None:
                    continue
                flat_poly, bbox_xywh, area = norm
                img_anns.append(
                    {
                        "id": next_ann_id,
                        "image_id": next_img_id,
                        "category_id": cat_id,
                        "segmentation": [flat_poly],
                        "bbox": bbox_xywh,
                        "area": area,
                        "iscrowd": 0,
                    }
                )
                class_counts[self.taxonomy.by_id[cat_id].code] += 1
                next_ann_id += 1

            # Somente marca como Hard Negative verificado se a imagem realmente não tiver NENHUM objeto
            # (evita contaminar negativos com fotos que tinham grafite/danos não mapeados)
            is_neg = len(img_anns) == 0 and len(raw_objects) == 0
            if is_neg:
                hard_negatives += 1

            coco["images"].append(
                {
                    "id": next_img_id,
                    "file_name": f"dacl10k_{img_path.name}",
                    "source_path": str(img_path.resolve()),
                    "width": width,
                    "height": height,
                    "site_id": _infer_dacl_site_id(img_path.name),
                    "source_dataset": self.dataset_name,
                    "is_negative_verified": is_neg,
                }
            )
            coco["annotations"].extend(img_anns)
            next_img_id += 1

        report = IngestReport(
            dataset_name=self.dataset_name,
            license=self.registry_entry.license,
            commercial_allowed=self.registry_entry.commercial_allowed,
            images_ingested=len(coco["images"]),
            annotations_ingested=len(coco["annotations"]),
            hard_negatives_ingested=hard_negatives,
            skipped_unmapped_annotations=skipped_unmapped,
            skipped_invalid_samples=skipped_invalid,
            class_counts={k: v for k, v in class_counts.items() if v > 0},
        )
        return coco, report
