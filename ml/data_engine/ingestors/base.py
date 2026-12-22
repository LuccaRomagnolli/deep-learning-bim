"""Interface base para adaptadores de ingestão de datasets com checagem de licença comercial."""

from __future__ import annotations

from abc import ABC, abstractmethod
from pathlib import Path
from typing import Any

from pydantic import BaseModel, Field

from ml.data_engine.taxonomy import (
    DatasetRegistryEntry,
    TaxonomyConfig,
    load_datasets_registry,
    load_taxonomy,
)


class IngestReport(BaseModel):
    dataset_name: str
    license: str
    commercial_allowed: bool
    images_ingested: int
    annotations_ingested: int
    hard_negatives_ingested: int
    skipped_unmapped_annotations: int = 0
    skipped_invalid_samples: int = 0
    class_counts: dict[str, int] = Field(default_factory=dict)


class DatasetIngestor(ABC):
    """Classe base para conversão de qualquer fonte bruta em COCO-Seg aderente à taxonomia v1."""

    dataset_name: str

    def __init__(
        self,
        taxonomy: TaxonomyConfig | None = None,
        commercial_only: bool = True,
    ) -> None:
        self.taxonomy = taxonomy or load_taxonomy()
        self.registry_entry = self._lookup_registry_entry()
        if commercial_only and not self.registry_entry.commercial_allowed:
            raise PermissionError(
                f"Dataset '{self.dataset_name}' possui licença '{self.registry_entry.license}' "
                "e está bloqueado em modo commercial_only=True."
            )

    def _lookup_registry_entry(self) -> DatasetRegistryEntry:
        reg = load_datasets_registry()
        for entry in reg.datasets:
            if entry.name == self.dataset_name:
                return entry
        raise KeyError(f"Dataset '{self.dataset_name}' não encontrado em configs/datasets_registry.yaml.")

    def map_class_to_id(self, raw_label: str) -> int | None:
        mapping = self.registry_entry.class_mapping
        if mapping == "*":
            cls = self.taxonomy.by_code.get(raw_label)
            return cls.id if cls else None
        # Busca exata ou case-insensitive
        target_code = mapping.get(raw_label)
        if target_code is None and raw_label not in mapping:
            lower_map = {k.lower(): v for k, v in mapping.items()}
            target_code = lower_map.get(raw_label.lower())
        if not target_code:
            return None
        return self.taxonomy.by_code[target_code].id

    def base_coco_skeleton(self) -> dict[str, Any]:
        return {
            "info": {
                "description": (
                    f"Ingested from {self.dataset_name} into deep-learning-bim v{self.taxonomy.version}"
                ),
                "taxonomy_version": self.taxonomy.version,
                "taxonomy_fingerprint": self.taxonomy.fingerprint(),
                "source_dataset": self.dataset_name,
                "license": self.registry_entry.license,
            },
            "licenses": [{"id": 1, "name": self.registry_entry.license, "url": self.registry_entry.reference_url}],
            "categories": [
                {"id": c.id, "name": c.code, "supercategory": c.group}
                for c in sorted(self.taxonomy.classes, key=lambda x: x.id)
            ],
            "images": [],
            "annotations": [],
        }

    @abstractmethod
    def ingest(self, source_dir: Path, max_samples: int | None = None) -> tuple[dict[str, Any], IngestReport]:
        """Lê `source_dir` e retorna `(coco_dict, IngestReport)` com caminhos absolutos em `source_path`."""
