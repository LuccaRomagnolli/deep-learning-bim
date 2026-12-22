"""Data Engine: curadoria, QC de imagem, deduplicação, validação COCO, split anti-leakage e shards."""

from ml.data_engine.coco_validator import CocoValidationReport, validate_coco_dataset
from ml.data_engine.dedup import DeduplicationReport, deduplicate_images
from ml.data_engine.iaa import IAAReport, compute_inter_annotator_agreement
from ml.data_engine.image_qc import ImageQualityReport, evaluate_image_quality
from ml.data_engine.sharding import ShardManifest, extract_shards, pack_dataset_shards, verify_shards
from ml.data_engine.splitter import SplitSummary, stratified_group_split
from ml.data_engine.taxonomy import PathologyClass, TaxonomyConfig, load_taxonomy

__all__ = [
    "CocoValidationReport",
    "DeduplicationReport",
    "IAAReport",
    "ImageQualityReport",
    "PathologyClass",
    "ShardManifest",
    "SplitSummary",
    "TaxonomyConfig",
    "compute_inter_annotator_agreement",
    "deduplicate_images",
    "evaluate_image_quality",
    "extract_shards",
    "load_taxonomy",
    "pack_dataset_shards",
    "stratified_group_split",
    "validate_coco_dataset",
    "verify_shards",
]
