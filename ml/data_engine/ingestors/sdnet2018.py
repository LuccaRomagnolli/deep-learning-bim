"""Adaptador SDNET2018 (CC-BY-4.0) para injeção comercial de Hard Negatives (concreto sem fissuras)."""

from __future__ import annotations

from pathlib import Path
from typing import Any

from PIL import Image

from ml.data_engine.ingestors.base import DatasetIngestor, IngestReport

# Pastas oficiais do SDNET2018 para concreto saudável (Uncracked): UD (Deck), UW (Wall), UP (Pavement)
UNCRACKED_DIR_NAMES = {"ud", "uw", "up", "uncracked", "u"}


class SDNET2018HardNegativeIngestor(DatasetIngestor):
    """Ingere superfícies saudáveis (UD/UW/UP) do SDNET2018 (CC-BY-4.0) como Hard Negatives."""

    dataset_name = "sdnet2018"

    def ingest(
        self,
        source_dir: Path,
        max_samples: int | None = None,
    ) -> tuple[dict[str, Any], IngestReport]:
        coco = self.base_coco_skeleton()
        candidates: list[Path] = []
        for p in sorted(source_dir.rglob("*")):
            if not p.is_file() or p.suffix.lower() not in {".jpg", ".jpeg", ".png"}:
                continue
            parent_low = p.parent.name.lower()
            if parent_low in UNCRACKED_DIR_NAMES or parent_low.startswith("u_"):
                candidates.append(p)

        if max_samples is not None:
            candidates = candidates[:max_samples]

        next_img_id = 1
        skipped_invalid = 0
        for img_path in candidates:
            try:
                with Image.open(img_path) as im:
                    width, height = im.size
            except Exception:
                skipped_invalid += 1
                continue

            # Agrupa pelo prefixo numérico da foto mãe (ex.: 7001-12.jpg -> sdnet2018_UW_7001)
            parent_tag = img_path.parent.name.upper()
            photo_group = img_path.stem.split("-")[0].split("_")[0]
            coco["images"].append(
                {
                    "id": next_img_id,
                    "file_name": f"sdnet2018_{parent_tag}_{img_path.name}",
                    "source_path": str(img_path.resolve()),
                    "width": width,
                    "height": height,
                    "site_id": f"sdnet2018_{parent_tag}_{photo_group}",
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
