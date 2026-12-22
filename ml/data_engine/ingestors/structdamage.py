"""Adaptador StructDamage (2026, CC-BY-4.0) para mineração de Hard Negatives verificados."""

from __future__ import annotations

from pathlib import Path
from typing import Any

from PIL import Image

from ml.data_engine.ingestors.base import DatasetIngestor, IngestReport

HEALTHY_FOLDER_KEYWORDS = ("negative", "healthy", "non_crack", "no_crack", "uncracked", "intact")


class StructDamageHardNegativeIngestor(DatasetIngestor):
    """Ingere superfícies saudáveis do StructDamage (CC-BY-4.0) como Hard Negatives verificados.

    Como o StructDamage é um dataset de classificação por pasta, usamos suas amostras saudáveis
    diretamente para reduzir a taxa de falsos positivos (FPR) no modelo de segmentação.
    """

    dataset_name = "structdamage_2026"

    def ingest(self, source_dir: Path, max_samples: int | None = None) -> tuple[dict[str, Any], IngestReport]:
        coco = self.base_coco_skeleton()
        candidate_files: list[Path] = []
        for p in sorted(source_dir.rglob("*")):
            if not p.is_file() or p.suffix.lower() not in {".jpg", ".jpeg", ".png", ".webp"}:
                continue
            parent_lower = p.parent.name.lower()
            if any(k in parent_lower for k in HEALTHY_FOLDER_KEYWORDS):
                candidate_files.append(p)

        if max_samples is not None:
            candidate_files = candidate_files[:max_samples]

        next_img_id = 1
        skipped_invalid = 0
        for img_path in candidate_files:
            try:
                with Image.open(img_path) as im:
                    width, height = im.size
            except Exception:
                skipped_invalid += 1
                continue

            coco["images"].append(
                {
                    "id": next_img_id,
                    "file_name": f"structdmg_neg_{img_path.parent.name}_{img_path.name}",
                    "source_path": str(img_path.resolve()),
                    "width": width,
                    "height": height,
                    "site_id": f"structdmg_{img_path.parent.name}",
                    "source_dataset": self.dataset_name,
                    "is_negative_verified": True,
                }
            )
            next_img_id += 1

        report = IngestReport(
            dataset_name=self.dataset_name,
            license=self.registry_entry.license,
            commercial_allowed=self.registry_entry.commercial_allowed,
            images_ingested=len(coco["images"]),
            annotations_ingested=0,
            hard_negatives_ingested=len(coco["images"]),
            skipped_invalid_samples=skipped_invalid,
            class_counts={},
        )
        return coco, report
