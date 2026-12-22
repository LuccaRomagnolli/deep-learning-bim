"""Orquestrador de treinamento portável (Colab Pro+, RunPod, GPU local) com RF-DETR-Seg (Apache 2.0)."""

from __future__ import annotations

import argparse
import json
import random
import shutil
import warnings
from abc import ABC, abstractmethod
from datetime import UTC, datetime
from pathlib import Path

import numpy as np

from ml.data_engine.coco_validator import validate_coco_dataset
from ml.data_engine.taxonomy import TaxonomyConfig, load_taxonomy
from ml.training.config import TrainConfig, load_train_config


def set_deterministic_seed(seed: int) -> None:
    random.seed(seed)
    np.random.seed(seed)
    try:
        import torch

        torch.manual_seed(seed)
        if torch.cuda.is_available():
            torch.cuda.manual_seed_all(seed)
    except ImportError:
        pass


class SegmentationTrainerAdapter(ABC):
    """Interface pluggable para arquiteturas de segmentação de instâncias."""

    license_name: str = "Unknown"

    @abstractmethod
    def train(self, config: TrainConfig, taxonomy: TaxonomyConfig, output_dir: Path) -> Path:
        """Executa o treinamento e retorna o caminho do melhor checkpoint salvo."""


class RFDETRSegAdapter(SegmentationTrainerAdapter):
    """Adapter principal usando RF-DETR-Seg (Apache 2.0 — uso comercial liberado)."""

    license_name = "Apache-2.0"

    def train(self, config: TrainConfig, taxonomy: TaxonomyConfig, output_dir: Path) -> Path:
        try:
            from rfdetr import RFDETRSegMedium  # type: ignore[import-not-found]
        except ImportError as exc:
            raise RuntimeError(
                "Pacote 'rfdetr' não instalado. Instale o grupo de treino GPU: "
                "uv pip install -e '.[train]'"
            ) from exc

        output_dir.mkdir(parents=True, exist_ok=True)
        model = RFDETRSegMedium()
        model.train(
            dataset_dir=config.dataset.coco_root,
            epochs=config.training.epochs,
            batch_size=config.training.batch_size,
            grad_accum_steps=config.training.grad_accum_steps,
            lr=config.training.learning_rate,
            lr_encoder=config.training.lr_encoder,
            weight_decay=config.training.weight_decay,
            resolution=config.training.image_size,
            use_ema=config.training.use_ema,
            output_dir=str(output_dir),
        )
        best_ckpt = output_dir / "checkpoint_best_ema.pth"
        if not best_ckpt.exists():
            best_ckpt = output_dir / "checkpoint_best_total.pth"
        return best_ckpt


class UltralyticsSegAdapter(SegmentationTrainerAdapter):
    """Adapter opcional de benchmark (ATENÇÃO: licença AGPL-3.0)."""

    license_name = "AGPL-3.0"

    def train(self, config: TrainConfig, taxonomy: TaxonomyConfig, output_dir: Path) -> Path:
        warnings.warn(
            "Ultralytics usa licença AGPL-3.0. Para apps comerciais de código fechado, "
            "utilize RF-DETR-Seg (Apache 2.0) ou adquira licença comercial.",
            UserWarning,
            stacklevel=2,
        )
        try:
            from ultralytics import YOLO  # type: ignore[import-not-found]
        except ImportError as exc:
            raise RuntimeError(
                "Pacote 'ultralytics' não instalado. Instale com: uv pip install -e '.[benchmark]'"
            ) from exc

        weights = f"{config.architecture}.pt"
        model = YOLO(weights)
        results = model.train(
            data=str(Path(config.dataset.coco_root) / "dataset.yaml"),
            epochs=config.training.epochs,
            imgsz=config.training.image_size,
            batch=config.training.batch_size,
            project=str(output_dir),
            name=config.experiment_name,
            seed=config.seed,
        )
        return Path(results.save_dir) / "weights" / "best.pt"


def get_trainer_adapter(architecture: str) -> SegmentationTrainerAdapter:
    if architecture.startswith("rfdetr"):
        return RFDETRSegAdapter()
    if architecture.startswith("yolo"):
        return UltralyticsSegAdapter()
    raise ValueError(f"Arquitetura não suportada: {architecture}")


def run_training_pipeline(
    config_path: Path,
    output_dir: Path,
    dry_run: bool = False,
) -> dict:
    """Valida dados antes de gastar GPU, executa treino e sincroniza checkpoint para o Drive."""
    config = load_train_config(config_path)
    taxonomy = load_taxonomy(config.dataset.taxonomy_path)
    set_deterministic_seed(config.seed)

    coco_root = Path(config.dataset.coco_root)
    train_json = coco_root / f"{config.dataset.train_split}.json"
    val_json = coco_root / f"{config.dataset.val_split}.json"

    validation_summary: dict = {"skipped": dry_run}
    if not dry_run:
        for split_path in (train_json, val_json):
            if not split_path.exists():
                raise FileNotFoundError(f"Arquivo de split não encontrado: {split_path}")
            report = validate_coco_dataset(
                split_path,
                taxonomy,
                min_hard_negative_ratio=config.dataset.hard_negative_ratio_min,
            )
            if not report.valid:
                raise ValueError(
                    f"Dataset {split_path} falhou na validação rigorosa: "
                    f"{[i.model_dump() for i in report.issues if i.severity == 'error']}"
                )
        validation_summary = {"train_valid": True, "val_valid": True}

    adapter = get_trainer_adapter(config.architecture)
    run_meta = {
        "experiment_name": config.experiment_name,
        "architecture": config.architecture,
        "license": adapter.license_name,
        "taxonomy_version": taxonomy.version,
        "taxonomy_fingerprint": taxonomy.fingerprint(),
        "started_at": datetime.now(UTC).isoformat(),
        "dry_run": dry_run,
        "validation": validation_summary,
    }

    output_dir.mkdir(parents=True, exist_ok=True)
    if dry_run:
        run_meta["status"] = "dry_run_ready"
        (output_dir / "run_metadata.json").write_text(
            json.dumps(run_meta, indent=2), encoding="utf-8"
        )
        return run_meta

    best_ckpt = adapter.train(config, taxonomy, output_dir)
    run_meta["best_checkpoint"] = str(best_ckpt)
    run_meta["finished_at"] = datetime.now(UTC).isoformat()

    # Espelha o melhor checkpoint automaticamente no Google Drive quando configurado
    if config.training.drive_checkpoint_dir and best_ckpt.exists():
        drive_dest = Path(config.training.drive_checkpoint_dir) / config.experiment_name
        drive_dest.mkdir(parents=True, exist_ok=True)
        shutil.copy2(best_ckpt, drive_dest / best_ckpt.name)
        run_meta["drive_backup_path"] = str(drive_dest / best_ckpt.name)

    (output_dir / "run_metadata.json").write_text(
        json.dumps(run_meta, indent=2), encoding="utf-8"
    )
    return run_meta


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Treino de modelos de segmentação de patologias.")
    parser.add_argument("--config", type=Path, default=Path("configs/train_rfdetr_seg.yaml"))
    parser.add_argument("--output-dir", type=Path, default=Path("models/checkpoints/run_local"))
    parser.add_argument("--dry-run", action="store_true", help="Valida config e pipeline sem GPU.")
    args = parser.parse_args(argv)
    meta = run_training_pipeline(args.config, args.output_dir, dry_run=args.dry_run)
    print(json.dumps(meta, indent=2, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
