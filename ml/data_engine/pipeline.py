"""Orquestrador ponta a ponta de release curada: Ingestão -> QC -> Dedup -> Split -> Shards .tar."""

from __future__ import annotations

import json
import shutil
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from pydantic import BaseModel, Field

from ml.data_engine.coco_validator import CocoValidationReport, validate_coco_dataset
from ml.data_engine.dedup import deduplicate_images
from ml.data_engine.image_qc import ImageQCThresholds, evaluate_image_quality
from ml.data_engine.ingestors import IngestReport, get_ingestor
from ml.data_engine.sharding import ShardManifest, pack_dataset_shards
from ml.data_engine.splitter import SplitSummary, stratified_group_split
from ml.data_engine.taxonomy import TaxonomyConfig, load_taxonomy


class ReleaseBuildReport(BaseModel):
    dataset_version: str
    created_at: str
    taxonomy_version: str
    taxonomy_fingerprint: str
    commercial_only: bool
    ingested_sources: list[IngestReport] = Field(default_factory=list)
    total_raw_images: int
    rejected_qc_fail: int
    removed_exact_duplicates: int
    perceptual_clusters_detected: int
    validation: CocoValidationReport
    split_summary: SplitSummary
    shard_manifest: ShardManifest


def build_curated_release(
    sources: list[tuple[str, Path]],
    output_root: Path,
    dataset_version: str = "v1.0.0",
    taxonomy: TaxonomyConfig | None = None,
    commercial_only: bool = True,
    drop_qc_fail: bool = True,
    qc_thresholds: ImageQCThresholds | None = None,
    max_hamming_distance: int = 6,
    shard_size_mb: int = 500,
    seed: int = 42,
) -> ReleaseBuildReport:
    """Constrói uma release imutável e auditada pronta para upload no Google Drive (1 TB).

    Etapas executadas em ordem:
    1. Ingestão padronizada de cada fonte com checagem de licença comercial.
    2. Image QC automático (descarta fotos borradas/corrompidas se `drop_qc_fail=True`).
    3. Deduplicação exata (SHA-256) e agrupamento perceptual (dHash).
    4. Merge unificado em formato COCO-Seg + validação rigorosa contra `configs/taxonomy.yaml`.
    5. Split estratificado anti-leakage (`train.json`, `val.json`, `test.json`).
    6. Empacotamento em shards `.tar` com `manifest.json` (SHA-256).
    """
    tax = taxonomy or load_taxonomy()
    curated_dir = output_root / "curated" / dataset_version
    images_out_dir = curated_dir / "images"
    shards_out_dir = output_root / "shards" / dataset_version
    images_out_dir.mkdir(parents=True, exist_ok=True)

    ingested_reports: list[IngestReport] = []
    merged_images: list[dict[str, Any]] = []
    merged_annotations: list[dict[str, Any]] = []

    next_img_id = 1
    next_ann_id = 1

    # 1. Ingestão de todas as fontes
    for ds_name, src_dir in sources:
        ingestor_cls = get_ingestor(ds_name)
        ingestor = ingestor_cls(taxonomy=tax, commercial_only=commercial_only)
        ds_coco, rep = ingestor.ingest(src_dir)
        ingested_reports.append(rep)

        old_to_new_img: dict[int, int] = {}
        for img in ds_coco["images"]:
            new_img = dict(img)
            old_id = img["id"]
            new_img["id"] = next_img_id
            old_to_new_img[old_id] = next_img_id
            merged_images.append(new_img)
            next_img_id += 1

        for ann in ds_coco["annotations"]:
            if ann["image_id"] not in old_to_new_img:
                continue
            new_ann = dict(ann)
            new_ann["id"] = next_ann_id
            new_ann["image_id"] = old_to_new_img[ann["image_id"]]
            merged_annotations.append(new_ann)
            next_ann_id += 1

    total_raw = len(merged_images)
    anns_by_img: dict[int, list[dict[str, Any]]] = {}
    for ann in merged_annotations:
        anns_by_img.setdefault(ann["image_id"], []).append(ann)

    # 2. Image QC automático
    qc_passed_images: list[dict[str, Any]] = []
    rejected_qc = 0
    for img in merged_images:
        src_path = Path(img["source_path"])
        qc_rep = evaluate_image_quality(src_path, thresholds=qc_thresholds)
        img["qc_status"] = qc_rep.status
        img["qc_score"] = qc_rep.quality_score
        if drop_qc_fail and qc_rep.status == "fail":
            rejected_qc += 1
            continue
        qc_passed_images.append(img)

    # 3. Deduplicação exata (SHA-256) e perceptual (dHash)
    paths = [Path(im["source_path"]) for im in qc_passed_images]
    dedup_rep = deduplicate_images(paths, max_hamming_distance=max_hamming_distance)
    sig_by_path = {s.path: s for s in dedup_rep.signatures}

    # Mantém, em caso de duplicata exata (SHA-256), a imagem com maior quantidade de anotações
    by_sha: dict[str, list[dict[str, Any]]] = {}
    for img in qc_passed_images:
        sig = sig_by_path[str(Path(img["source_path"]))]
        img["sha256"] = sig.sha256
        img["dedup_group_id"] = sig.dedup_group_id
        by_sha.setdefault(sig.sha256, []).append(img)

    final_images: list[dict[str, Any]] = []
    removed_exact_dups = 0
    for _sha, candidates in by_sha.items():
        candidates.sort(key=lambda im: len(anns_by_img.get(im["id"], [])), reverse=True)
        final_images.append(candidates[0])
        removed_exact_dups += len(candidates) - 1

    # Copia imagens aprovadas para curated/<version>/images/ com nomes únicos e reindexa IDs
    kept_old_ids = {im["id"] for im in final_images}
    clean_images: list[dict[str, Any]] = []
    clean_annotations: list[dict[str, Any]] = []
    reindex_map: dict[int, int] = {}

    for new_idx, img in enumerate(final_images, start=1):
        src_path = Path(img["source_path"])
        dest_name = f"{new_idx:06d}_{img['file_name']}"
        shutil.copy2(src_path, images_out_dir / dest_name)
        reindex_map[img["id"]] = new_idx
        clean_images.append(
            {
                "id": new_idx,
                "file_name": dest_name,
                "width": img["width"],
                "height": img["height"],
                "site_id": img["site_id"],
                "source_dataset": img["source_dataset"],
                "sha256": img["sha256"],
                "dedup_group_id": img["dedup_group_id"],
                "qc_status": img["qc_status"],
                "qc_score": img["qc_score"],
                "is_negative_verified": img.get("is_negative_verified", False),
            }
        )

    new_ann_idx = 1
    for ann in merged_annotations:
        if ann["image_id"] not in kept_old_ids:
            continue
        clean_annotations.append(
            {
                **ann,
                "id": new_ann_idx,
                "image_id": reindex_map[ann["image_id"]],
            }
        )
        new_ann_idx += 1

    unified_coco = {
        "info": {
            "description": f"Curated release {dataset_version} for deep-learning-bim",
            "version": dataset_version,
            "taxonomy_version": tax.version,
            "taxonomy_fingerprint": tax.fingerprint(),
            "created_at": datetime.now(UTC).isoformat(),
        },
        "licenses": [],
        "categories": [
            {"id": c.id, "name": c.code, "supercategory": c.group}
            for c in sorted(tax.classes, key=lambda x: x.id)
        ],
        "images": clean_images,
        "annotations": clean_annotations,
    }

    # 4. Validação rigorosa
    val_report = validate_coco_dataset(unified_coco, tax, images_dir=images_out_dir)
    if not val_report.valid:
        errors = [i.model_dump() for i in val_report.issues if i.severity == "error"]
        raise ValueError(f"Release curada falhou na validação COCO-Seg: {errors}")

    (curated_dir / "unified.json").write_text(
        json.dumps(unified_coco, indent=2, ensure_ascii=False), encoding="utf-8"
    )

    # 5. Split estratificado anti-leakage
    splits, split_summary = stratified_group_split(unified_coco, seed=seed)
    for split_name, split_coco in splits.items():
        (curated_dir / f"{split_name}.json").write_text(
            json.dumps(split_coco, indent=2, ensure_ascii=False), encoding="utf-8"
        )

    # 6. Empacotamento em shards .tar + SHA-256 prontos para Google Drive
    manifest = pack_dataset_shards(
        source_dir=curated_dir,
        output_dir=shards_out_dir,
        dataset_version=dataset_version,
        max_shard_bytes=shard_size_mb * 1024 * 1024,
    )

    report = ReleaseBuildReport(
        dataset_version=dataset_version,
        created_at=datetime.now(UTC).isoformat(),
        taxonomy_version=tax.version,
        taxonomy_fingerprint=tax.fingerprint(),
        commercial_only=commercial_only,
        ingested_sources=ingested_reports,
        total_raw_images=total_raw,
        rejected_qc_fail=rejected_qc,
        removed_exact_duplicates=removed_exact_dups,
        perceptual_clusters_detected=len(dedup_rep.near_duplicate_clusters),
        validation=val_report,
        split_summary=split_summary,
        shard_manifest=manifest,
    )
    (curated_dir / "release_report.json").write_text(
        report.model_dump_json(indent=2), encoding="utf-8"
    )
    return report
