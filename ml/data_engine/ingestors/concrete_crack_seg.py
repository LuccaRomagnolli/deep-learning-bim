"""Adaptador para Concrete Crack Segmentation (Cai et al. / DeepCrack / máscaras binárias)."""

from __future__ import annotations

from pathlib import Path
from typing import Any

import numpy as np
from PIL import Image

from ml.data_engine.ingestors.base import DatasetIngestor, IngestReport
from ml.data_engine.ingestors.mask_utils import mask_to_coco_polygons


class ConcreteCrackSegIngestor(DatasetIngestor):
    """Converte pares imagem + máscara binária de fissura em COCO-Seg + Hard Negatives."""

    dataset_name = "concrete_crack_seg_cai"

    def ingest(self, source_dir: Path, max_samples: int | None = None) -> tuple[dict[str, Any], IngestReport]:
        coco = self.base_coco_skeleton()
        crack_cat_id = self.map_class_to_id("crack")
        assert crack_cat_id is not None

        images_dir = source_dir / "images" if (source_dir / "images").exists() else source_dir / "JPEGImages"
        masks_dir = (
            source_dir / "masks"
            if (source_dir / "masks").exists()
            else source_dir / "SegmentationClass"
        )
        if not images_dir.exists() or not masks_dir.exists():
            raise FileNotFoundError(
                f"Esperadas subpastas images/ e masks/ (ou JPEGImages/ e SegmentationClass/) em {source_dir}"
            )

        mask_index = {mp.stem: mp for mp in masks_dir.rglob("*") if mp.suffix.lower() in {".png", ".jpg", ".bmp"}}
        image_files = sorted(
            p for p in images_dir.rglob("*") if p.suffix.lower() in {".jpg", ".jpeg", ".png", ".webp"}
        )
        if max_samples is not None:
            image_files = image_files[:max_samples]

        next_img_id = 1
        next_ann_id = 1
        skipped_invalid = 0
        hard_negatives = 0
        crack_count = 0

        for img_path in image_files:
            mask_path = mask_index.get(img_path.stem)
            if mask_path is None:
                skipped_invalid += 1
                continue

            with Image.open(img_path) as im:
                width, height = im.size
            with Image.open(mask_path) as m_im:
                gray = m_im.convert("L")
                if gray.size != (width, height):
                    gray = gray.resize((width, height), Image.Resampling.NEAREST)
                bin_mask = np.asarray(gray) > 127

            img_anns: list[dict[str, Any]] = []
            for seg, bbox_xywh, area in mask_to_coco_polygons(bin_mask, min_area_px=20.0):
                img_anns.append(
                    {
                        "id": next_ann_id,
                        "image_id": next_img_id,
                        "category_id": crack_cat_id,
                        "segmentation": seg,
                        "bbox": bbox_xywh,
                        "area": area,
                        "iscrowd": 0,
                    }
                )
                crack_count += 1
                next_ann_id += 1

            is_neg = len(img_anns) == 0
            if is_neg:
                hard_negatives += 1

            site_group = img_path.parent.name if img_path.parent != images_dir else img_path.stem.split("_")[0]
            coco["images"].append(
                {
                    "id": next_img_id,
                    "file_name": f"crackseg_{img_path.name}",
                    "source_path": str(img_path.resolve()),
                    "width": width,
                    "height": height,
                    "site_id": f"crackseg_{site_group}",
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
            class_counts={"crack_structural": crack_count} if crack_count else {},
        )
        return coco, report
