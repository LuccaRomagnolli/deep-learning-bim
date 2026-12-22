"""Adaptadores de ingestão de datasets públicos e proprietários para o formato COCO-Seg v1."""

from ml.data_engine.ingestors.base import DatasetIngestor, IngestReport
from ml.data_engine.ingestors.concrete_crack_seg import ConcreteCrackSegIngestor
from ml.data_engine.ingestors.dacl10k import Dacl10kIngestor
from ml.data_engine.ingestors.s2ds import S2DSIngestor
from ml.data_engine.ingestors.sdnet2018 import SDNET2018HardNegativeIngestor
from ml.data_engine.ingestors.structdamage import StructDamageHardNegativeIngestor

INGESTOR_REGISTRY: dict[str, type[DatasetIngestor]] = {
    "dacl10k": Dacl10kIngestor,
    "s2ds": S2DSIngestor,
    "sdnet2018": SDNET2018HardNegativeIngestor,
    "concrete_crack_seg_cai": ConcreteCrackSegIngestor,
    "structdamage_2026": StructDamageHardNegativeIngestor,
}


def get_ingestor(dataset_name: str) -> type[DatasetIngestor]:
    if dataset_name not in INGESTOR_REGISTRY:
        available = ", ".join(sorted(INGESTOR_REGISTRY.keys()))
        raise ValueError(f"Dataset '{dataset_name}' não suportado. Disponíveis: {available}")
    return INGESTOR_REGISTRY[dataset_name]


__all__ = [
    "ConcreteCrackSegIngestor",
    "Dacl10kIngestor",
    "DatasetIngestor",
    "INGESTOR_REGISTRY",
    "IngestReport",
    "S2DSIngestor",
    "SDNET2018HardNegativeIngestor",
    "StructDamageHardNegativeIngestor",
    "get_ingestor",
]
