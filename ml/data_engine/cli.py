"""CLI unificada do Data Engine (ingestão, build-release, validação, QC, dedup, split, shards e IAA)."""

from __future__ import annotations

import argparse
import json
from pathlib import Path

from ml.data_engine.coco_validator import validate_coco_dataset
from ml.data_engine.dedup import deduplicate_images
from ml.data_engine.firestore_exporter import export_hitl_bundle_file
from ml.data_engine.iaa import compute_inter_annotator_agreement
from ml.data_engine.image_qc import evaluate_image_quality
from ml.data_engine.ingestors import INGESTOR_REGISTRY, get_ingestor
from ml.data_engine.pipeline import build_curated_release
from ml.data_engine.sharding import extract_shards, pack_dataset_shards, verify_shards
from ml.data_engine.splitter import stratified_group_split
from ml.data_engine.taxonomy import load_taxonomy
from ml.data_engine.tiling import tile_coco_split


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="deep-learning-bim-data",
        description="Data Engine para curadoria rigorosa de datasets de patologias construtivas.",
    )
    sub = parser.add_subparsers(dest="command", required=True)

    p_ing = sub.add_parser("ingest", help="Converte um dataset público bruto para COCO-Seg v1.")
    p_ing.add_argument("--dataset", choices=sorted(INGESTOR_REGISTRY.keys()), required=True)
    p_ing.add_argument("--source-dir", type=Path, required=True)
    p_ing.add_argument("--output-json", type=Path, required=True)
    p_ing.add_argument("--max-samples", type=int, default=None)

    p_rel = sub.add_parser(
        "build-release",
        help="Executa pipeline completo (Ingestão -> QC -> Dedup -> Split -> Shards .tar).",
    )
    p_rel.add_argument(
        "--source",
        action="append",
        required=True,
        help="Par no formato dataset_name=/caminho/pasta (pode repetir várias vezes).",
    )
    p_rel.add_argument("--output-root", type=Path, required=True)
    p_rel.add_argument("--version", type=str, default="v1.0.0")
    p_rel.add_argument("--shard-size-mb", type=int, default=500)
    p_rel.add_argument("--keep-qc-fail", action="store_true")
    p_rel.add_argument("--seed", type=int, default=42)

    p_val = sub.add_parser("validate", help="Valida dataset COCO-Seg contra a taxonomia oficial.")
    p_val.add_argument("--coco-json", type=Path, required=True)
    p_val.add_argument("--images-dir", type=Path, default=None)
    p_val.add_argument("--taxonomy", type=Path, default=None)

    p_qc = sub.add_parser("qc", help="Avalia qualidade (nitidez/exposição) de imagens em pasta.")
    p_qc.add_argument("--images-dir", type=Path, required=True)
    p_qc.add_argument("--output-json", type=Path, default=None)

    p_dedup = sub.add_parser("dedup", help="Detecta duplicatas exatas e perceptuais (dHash).")
    p_dedup.add_argument("--images-dir", type=Path, required=True)
    p_dedup.add_argument("--max-hamming", type=int, default=6)

    p_split = sub.add_parser("split", help="Gera splits train/val/test anti-leakage por obra.")
    p_split.add_argument("--coco-json", type=Path, required=True)
    p_split.add_argument("--output-dir", type=Path, required=True)
    p_split.add_argument("--seed", type=int, default=42)

    p_pack = sub.add_parser("pack-shards", help="Empacota dataset curado em shards .tar + SHA-256.")
    p_pack.add_argument("--coco-dir", type=Path, required=True)
    p_pack.add_argument("--output-dir", type=Path, required=True)
    p_pack.add_argument("--version", type=str, default="v1.0.0")
    p_pack.add_argument("--shard-size-mb", type=int, default=500)

    p_ver = sub.add_parser("verify-shards", help="Valida integridade SHA-256 de shards .tar.")
    p_ver.add_argument("--shards-dir", type=Path, required=True)

    p_ext = sub.add_parser("extract-shards", help="Valida e extrai shards para cache NVMe local.")
    p_ext.add_argument("--shards-dir", type=Path, required=True)
    p_ext.add_argument("--dest-dir", type=Path, required=True)

    p_iaa = sub.add_parser("audit-iaa", help="Calcula concordância inter-anotadores (dupla revisão).")
    p_iaa.add_argument("--annotator-a", type=Path, required=True)
    p_iaa.add_argument("--annotator-b", type=Path, required=True)

    p_hitl = sub.add_parser(
        "export-hitl",
        help="Converte lote HITL (.json exportado do App Cloud Run) em COCO-Seg + relatório BR.",
    )
    p_hitl.add_argument("--bundle-json", type=Path, required=True)
    p_hitl.add_argument("--output-dir", type=Path, required=True)
    p_hitl.add_argument("--include-all-reviewed", action="store_true")

    p_tile = sub.add_parser(
        "tile-dataset",
        help="Fatia splits train/val de alta resolução em tiles SAHI 672x672 (preserva test.json intacto).",
    )
    p_tile.add_argument("--curated-dir", type=Path, required=True)
    p_tile.add_argument("--output-dir", type=Path, required=True)
    p_tile.add_argument("--tile-size", type=int, default=672)
    p_tile.add_argument("--overlap", type=float, default=0.20)
    p_tile.add_argument("--min-dim-to-tile", type=int, default=900)
    p_tile.add_argument("--max-empty-ratio", type=float, default=0.18)

    return parser


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)

    if args.command == "ingest":
        ingestor = get_ingestor(args.dataset)()
        coco, report = ingestor.ingest(args.source_dir, max_samples=args.max_samples)
        args.output_json.parent.mkdir(parents=True, exist_ok=True)
        args.output_json.write_text(json.dumps(coco, indent=2, ensure_ascii=False), encoding="utf-8")
        print(report.model_dump_json(indent=2))
        return 0

    if args.command == "build-release":
        parsed_sources: list[tuple[str, Path]] = []
        for item in args.source:
            if "=" not in item:
                raise ValueError(f"Formato inválido '{item}'. Use dataset_name=/caminho/pasta.")
            name, raw_path = item.split("=", 1)
            parsed_sources.append((name.strip(), Path(raw_path.strip())))
        report = build_curated_release(
            sources=parsed_sources,
            output_root=args.output_root,
            dataset_version=args.version,
            drop_qc_fail=not args.keep_qc_fail,
            shard_size_mb=args.shard_size_mb,
            seed=args.seed,
        )
        print(report.model_dump_json(indent=2))
        return 0

    if args.command == "validate":
        tax = load_taxonomy(args.taxonomy)
        report = validate_coco_dataset(args.coco_json, tax, images_dir=args.images_dir)
        print(report.model_dump_json(indent=2))
        return 0 if report.valid else 1

    if args.command == "qc":
        imgs = sorted(
            p for p in args.images_dir.rglob("*")
            if p.suffix.lower() in {".jpg", ".jpeg", ".png", ".webp"}
        )
        results = {str(p): evaluate_image_quality(p).model_dump() for p in imgs}
        payload = json.dumps(results, indent=2, ensure_ascii=False)
        if args.output_json:
            args.output_json.write_text(payload, encoding="utf-8")
        else:
            print(payload)
        return 0

    if args.command == "dedup":
        imgs = sorted(
            p for p in args.images_dir.rglob("*")
            if p.suffix.lower() in {".jpg", ".jpeg", ".png", ".webp"}
        )
        report = deduplicate_images(imgs, max_hamming_distance=args.max_hamming)
        print(report.model_dump_json(indent=2))
        return 0

    if args.command == "split":
        coco = json.loads(args.coco_json.read_text(encoding="utf-8"))
        splits, summary = stratified_group_split(coco, seed=args.seed)
        args.output_dir.mkdir(parents=True, exist_ok=True)
        for split_name, split_data in splits.items():
            (args.output_dir / f"{split_name}.json").write_text(
                json.dumps(split_data, indent=2, ensure_ascii=False), encoding="utf-8"
            )
        print(summary.model_dump_json(indent=2))
        return 0 if summary.leakage_verified_zero else 1

    if args.command == "pack-shards":
        manifest = pack_dataset_shards(
            source_dir=args.coco_dir,
            output_dir=args.output_dir,
            dataset_version=args.version,
            max_shard_bytes=args.shard_size_mb * 1024 * 1024,
        )
        print(manifest.model_dump_json(indent=2))
        return 0

    if args.command == "verify-shards":
        ok, errors = verify_shards(args.shards_dir)
        print(json.dumps({"ok": ok, "errors": errors}, indent=2, ensure_ascii=False))
        return 0 if ok else 1

    if args.command == "extract-shards":
        count = extract_shards(args.shards_dir, args.dest_dir)
        print(json.dumps({"extracted_files": count}, indent=2))
        return 0

    if args.command == "audit-iaa":
        a = json.loads(args.annotator_a.read_text(encoding="utf-8"))
        b = json.loads(args.annotator_b.read_text(encoding="utf-8"))
        report = compute_inter_annotator_agreement(a, b)
        print(report.model_dump_json(indent=2))
        return 0 if report.passes_golden_threshold else 1

    if args.command == "export-hitl":
        _, report = export_hitl_bundle_file(
            bundle_json_path=args.bundle_json,
            output_dir=args.output_dir,
            only_active_learning=not args.include_all_reviewed,
        )
        print(json.dumps(report, indent=2, ensure_ascii=False))
        return 0

    if args.command == "tile-dataset":
        import shutil

        curated = args.curated_dir
        out_dir = args.output_dir
        out_imgs = out_dir / "images"
        out_imgs.mkdir(parents=True, exist_ok=True)
        stats: dict[str, dict[str, int]] = {}
        for split_name in ("train", "val"):
            src_json = curated / f"{split_name}.json"
            if not src_json.exists():
                continue
            stats[split_name] = tile_coco_split(
                split_json=src_json,
                images_src_dir=curated / "images",
                output_images_dir=out_imgs,
                output_json=out_dir / f"{split_name}.json",
                tile_size=args.tile_size,
                overlap=args.overlap,
                min_dim_to_tile=args.min_dim_to_tile,
                max_empty_tile_ratio=args.max_empty_ratio,
            )
        # Preserva test.json (Golden Test Set) intacto para comparação justa entre releases
        test_json = curated / "test.json"
        if test_json.exists():
            shutil.copy2(test_json, out_dir / "test.json")
            test_coco = json.loads(test_json.read_text(encoding="utf-8"))
            for im in test_coco.get("images", []):
                fname = Path(str(im["file_name"])).name
                src_im = curated / "images" / fname
                dst_im = out_imgs / fname
                if src_im.exists() and not dst_im.exists():
                    shutil.copy2(src_im, dst_im)
        print(json.dumps(stats, indent=2, ensure_ascii=False))
        return 0

    return 1


if __name__ == "__main__":
    raise SystemExit(main())
