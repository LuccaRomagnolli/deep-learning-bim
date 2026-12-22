"""Adaptador de ingestão para o S2DS (Structural Defects Dataset — máscaras pixel-level)."""

from __future__ import annotations

from pathlib import Path
from typing import Any

import numpy as np
from PIL import Image

from ml.data_engine.ingestors.base import DatasetIngestor, IngestReport
from ml.data_engine.ingestors.mask_utils import mask_to_coco_polygons

# Mapeamento padrão de IDs de pixel do S2DS (0 = background, 1..5 = danos, 6 = control point)
DEFAULT_S2DS_INDEX_MAP: dict[int, str] = {
    1: "crack",
    2: "spalling",
    3: "corrosion",
    4: "efflorescence",
    5: "vegetation",
}


class S2DSIngestor(DatasetIngestor):
    """Converte máscaras pixel-level do S2DS em instâncias poligonais COCO-Seg."""

    dataset_name = "s2ds"

    def ingest(
        self,
        source_dir: Path,
        max_samples: int | None = None,
        index_map: dict[int, str] | None = None,
    ) -> tuple[dict[str, Any], IngestReport]:
        coco = self.base_coco_skeleton()
        px_map = index_map or DEFAULT_S2DS_INDEX_MAP

        images_dir = source_dir / "images" if (source_dir / "images").exists() else source_dir
        masks_dir = (
            source_dir / "masks"
            if (source_dir / "masks").exists()
            else (source_dir / "labels" if (source_dir / "labels").exists() else source_dir)
        )

        mask_index: dict[str, Path] = {}
        for mp in masks_dir.rglob("*.png"):
            mask_index[mp.stem] = mp
            mask_index[mp.stem.replace("_mask", "").replace("_label", "")] = mp

        image_files = sorted(
            p
            for p in images_dir.rglob("*")
            if p.is_file()
            and p.suffix.lower() in {".jpg", ".jpeg", ".png"}
            and p.parent != masks_dir
        )
        if not image_files and images_dir == masks_dir:
            image_files = sorted(
                p
                for p in source_dir.rglob("*")
                if p.suffix.lower() in {".jpg", ".jpeg"} and not p.stem.endswith("_mask")
            )
        if max_samples is not None:
            image_files = image_files[:max_samples]

        next_img_id = 1
        next_ann_id = 1
        skipped_invalid = 0
        hard_negatives = 0
        class_counts: dict[str, int] = {c.code: 0 for c in self.taxonomy.classes}

        for img_path in image_files:
            mask_path = mask_index.get(img_path.stem)
            if mask_path is None or not mask_path.exists():
                skipped_invalid += 1
                continue

            with Image.open(img_path) as im:
                width, height = im.size
            with Image.open(mask_path) as m_im:
                if m_im.size != (width, height):
                    m_im = m_im.resize((width, height), Image.Resampling.NEAREST)
                mask_arr = np.asarray(m_im)
                if mask_arr.ndim == 3:
                    mask_arr = mask_arr[:, :, 0]

            img_anns: list[dict[str, Any]] = []
            for px_val, raw_label in px_map.items():
                cat_id = self.map_class_to_id(raw_label)
                if cat_id is None:
                    continue
                bin_mask = mask_arr == px_val
                if not np.any(bin_mask):
                    continue
                for seg, bbox_xywh, area in mask_to_coco_polygons(bin_mask):
                    img_anns.append(
                        {
                            "id": next_ann_id,
                            "image_id": next_img_id,
                            "category_id": cat_id,
                            "segmentation": seg,
                            "bbox": bbox_xywh,
                            "area": area,
                            "iscrowd": 0,
                        }
                    )
                    class_counts[self.taxonomy.by_id[cat_id].code] += 1
                    next_ann_id += 1

            is_neg = len(img_anns) == 0
            if is_neg:
                hard_negatives += 1

            site_prefix = img_path.stem.split("_")[0]
            coco["images"].append(
                {
                    "id": next_img_id,
                    "file_name": f"s2ds_{img_path.name}",
                    "source_path": str(img_path.resolve()),
                    "width": width,
                    "height": height,
                    "site_id": f"s2ds_{site_prefix}",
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
            skipped_invalid_samples=skipped_invalid,
            class_counts={k: v for k, v in class_counts.items() if v > 0},
        )
        return coco, report
