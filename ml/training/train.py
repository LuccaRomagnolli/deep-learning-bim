"""Orquestrador de treinamento portável (Colab Pro+, RunPod, GPU local) com RF-DETR-Seg (Apache 2.0)."""

from __future__ import annotations

import argparse
import inspect
import json
import os
import random
import shutil
import threading
import warnings
from abc import ABC, abstractmethod
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import numpy as np

from ml.data_engine.coco_validator import validate_coco_dataset
from ml.data_engine.taxonomy import TaxonomyConfig, load_taxonomy
from ml.export.onnx_export import write_onnx_bundle_metadata
from ml.training.config import TrainConfig, load_train_config

CHECKPOINT_SYNC_PATTERNS = (
    "checkpoint.pth",
    "checkpoint_best_total.pth",
    "checkpoint_best_ema.pth",
    "checkpoint_best_regular.pth",
    "last.ckpt",
    "*.ckpt",
)


class CheckpointDriveSyncer:
    """Sincroniza checkpoints continuamente do NVMe local para o Google Drive durante o treino.

    Usa cópia atômica (`.tmp` -> `os.replace`) e um thread daemon em segundo plano para
    garantir que nenhum progresso seja perdido caso a sessão do Colab expire antes do fim.
    """

    def __init__(
        self,
        source_dir: Path,
        drive_dest_dir: Path,
        poll_interval_s: float = 30.0,
    ) -> None:
        self.source_dir = source_dir
        self.drive_dest_dir = drive_dest_dir
        self.poll_interval_s = poll_interval_s
        self._stop_event = threading.Event()
        self._thread: threading.Thread | None = None
        self._synced_state: dict[str, tuple[int, int]] = {}
        self.synced_files: list[str] = []

    def _candidate_files(self) -> list[Path]:
        found: dict[str, Path] = {}
        if not self.source_dir.exists():
            return []
        for pattern in CHECKPOINT_SYNC_PATTERNS:
            for path in self.source_dir.glob(pattern):
                if path.is_file() and not path.name.endswith(".tmp"):
                    found[path.name] = path
        return sorted(found.values(), key=lambda p: p.name)

    def sync_once(self) -> list[str]:
        """Copia apenas checkpoints novos ou modificados para o diretório de backup."""
        copied: list[str] = []
        candidates = self._candidate_files()
        if not candidates:
            return copied
        self.drive_dest_dir.mkdir(parents=True, exist_ok=True)
        for src in candidates:
            try:
                stat = src.stat()
            except OSError:
                continue
            sig = (stat.st_size, stat.st_mtime_ns)
            if stat.st_size == 0 or self._synced_state.get(src.name) == sig:
                continue
            dst = self.drive_dest_dir / src.name
            tmp = self.drive_dest_dir / f".{src.name}.tmp"
            try:
                shutil.copy2(src, tmp)
                os.replace(tmp, dst)
                self._synced_state[src.name] = sig
                copied.append(src.name)
                if src.name not in self.synced_files:
                    self.synced_files.append(src.name)
            except OSError as exc:
                warnings.warn(
                    f"Aviso no backup contínuo de {src.name} para {self.drive_dest_dir}: {exc}",
                    RuntimeWarning,
                    stacklevel=2,
                )
                if tmp.exists():
                    try:
                        tmp.unlink()
                    except OSError:
                        pass
        return copied

    def _run_loop(self) -> None:
        while not self._stop_event.wait(self.poll_interval_s):
            self.sync_once()

    def start(self) -> None:
        if self._thread is not None:
            return
        self._thread = threading.Thread(
            target=self._run_loop, name="checkpoint-drive-syncer", daemon=True
        )
        self._thread.start()

    def stop(self) -> list[str]:
        self._stop_event.set()
        if self._thread is not None:
            self._thread.join(timeout=5.0)
            self._thread = None
        return self.sync_once()


def resolve_resume_checkpoint(
    resume_arg: str | None,
    output_dir: Path,
    drive_dest_dir: Path | None = None,
) -> Path | None:
    """Resolve checkpoint de retomada (`--resume auto` ou caminho explícito)."""
    if not resume_arg:
        return None
    if resume_arg != "auto":
        explicit = Path(resume_arg)
        if not explicit.exists():
            raise FileNotFoundError(f"Checkpoint para retomada não encontrado: {explicit}")
        return explicit

    search_dirs = [output_dir]
    if drive_dest_dir is not None:
        search_dirs.append(drive_dest_dir)
    for directory in search_dirs:
        if not directory.exists():
            continue
        for fname in ("checkpoint.pth", "last.ckpt"):
            candidate = directory / fname
            if candidate.exists() and candidate.stat().st_size > 0:
                if directory != output_dir:
                    output_dir.mkdir(parents=True, exist_ok=True)
                    local_copy = output_dir / fname
                    shutil.copy2(candidate, local_copy)
                    for best_name in (
                        "checkpoint_best_total.pth",
                        "checkpoint_best_ema.pth",
                        "checkpoint_best_regular.pth",
                    ):
                        best_src = directory / best_name
                        best_dst = output_dir / best_name
                        if best_src.exists() and not best_dst.exists():
                            shutil.copy2(best_src, best_dst)
                    return local_copy
                return candidate
    return None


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


def prepare_rfdetr_coco_layout(
    curated_dir: Path,
    rfdetr_dir: Path,
    taxonomy: TaxonomyConfig,
    train_split: str = "train",
    val_split: str = "val",
    test_split: str = "test",
) -> dict[str, Any]:
    """Converte o layout curado (`curated/v1.0.0/{images,train.json,val.json,test.json}`)
    para o layout COCO exigido pelo `rfdetr` (`train/_annotations.coco.json`, `valid/_annotations.coco.json`,
    `test/_annotations.coco.json`), remapeando category IDs de forma contígua (0..N-1) e
    gravando `rfdetr_class_map.json` para paridade 1:1 com a exportação ONNX.
    """
    images_src_dir = curated_dir / "images"
    sorted_classes = sorted(taxonomy.classes, key=lambda c: c.id)
    old_to_zero_id = {cls.id: idx for idx, cls in enumerate(sorted_classes)}
    rfdetr_categories = [
        {"id": idx, "name": cls.code, "supercategory": cls.group}
        for idx, cls in enumerate(sorted_classes)
    ]

    split_mapping = [
        (train_split, "train"),
        (val_split, "valid"),
        (test_split, "test"),
    ]

    summary: dict[str, Any] = {
        "rfdetr_dir": str(rfdetr_dir),
        "class_codes_ordered": [cls.code for cls in sorted_classes],
        "splits": {},
    }

    rfdetr_dir.mkdir(parents=True, exist_ok=True)
    for src_name, dst_name in split_mapping:
        src_json = curated_dir / f"{src_name}.json"
        if not src_json.exists():
            continue

        coco = json.loads(src_json.read_text(encoding="utf-8"))
        split_out = rfdetr_dir / dst_name
        split_out.mkdir(parents=True, exist_ok=True)

        remapped_images: list[dict[str, Any]] = []
        valid_img_ids: set[int] = set()
        for img in coco.get("images", []):
            fname = Path(str(img["file_name"])).name
            src_img = images_src_dir / fname
            if not src_img.exists():
                src_img = curated_dir / str(img["file_name"])
            if not src_img.exists():
                continue

            dst_img = split_out / fname
            if not dst_img.exists():
                try:
                    os.symlink(src_img.resolve(), dst_img)
                except OSError:
                    shutil.copy2(src_img, dst_img)

            new_img = dict(img)
            new_img["file_name"] = fname
            remapped_images.append(new_img)
            valid_img_ids.add(int(img["id"]))

        remapped_anns: list[dict[str, Any]] = []
        for ann in coco.get("annotations", []):
            if int(ann["image_id"]) not in valid_img_ids:
                continue
            old_cat = int(ann["category_id"])
            if old_cat not in old_to_zero_id:
                continue
            new_ann = dict(ann)
            new_ann["category_id"] = old_to_zero_id[old_cat]
            remapped_anns.append(new_ann)

        out_coco = {
            "info": coco.get("info", {}),
            "licenses": coco.get("licenses", []),
            "categories": rfdetr_categories,
            "images": remapped_images,
            "annotations": remapped_anns,
        }
        (split_out / "_annotations.coco.json").write_text(
            json.dumps(out_coco, indent=2, ensure_ascii=False), encoding="utf-8"
        )
        summary["splits"][dst_name] = {
            "images": len(remapped_images),
            "annotations": len(remapped_anns),
        }

    (rfdetr_dir / "rfdetr_class_map.json").write_text(
        json.dumps(summary, indent=2, ensure_ascii=False), encoding="utf-8"
    )
    return summary


class SegmentationTrainerAdapter(ABC):
    """Interface pluggable para arquiteturas de segmentação de instâncias."""

    license_name: str = "Unknown"

    @abstractmethod
    def train(
        self,
        config: TrainConfig,
        taxonomy: TaxonomyConfig,
        output_dir: Path,
        resume_ckpt: Path | None = None,
        pretrain_weights: Path | None = None,
    ) -> Path:
        """Executa o treinamento e retorna o caminho do melhor checkpoint salvo."""


def _resolve_rfdetr_seg_cls(architecture: str) -> Any:
    """Resolve a classe RF-DETR-Seg (Apache 2.0) conforme a arquitetura configurada."""
    try:
        import rfdetr  # type: ignore[import-not-found]
    except ImportError as exc:
        raise RuntimeError(
            "Pacote 'rfdetr[train,onnx]' não instalado. Instale o grupo de treino GPU: "
            "pip install -e '.[train]'"
        ) from exc

    arch = architecture.lower()
    if "large" in arch and hasattr(rfdetr, "RFDETRSegLarge"):
        return rfdetr.RFDETRSegLarge
    if "xlarge" in arch and hasattr(rfdetr, "RFDETRSegXLarge"):
        return rfdetr.RFDETRSegXLarge
    if "small" in arch and hasattr(rfdetr, "RFDETRSegSmall"):
        return rfdetr.RFDETRSegSmall
    return rfdetr.RFDETRSegMedium


class RFDETRSegAdapter(SegmentationTrainerAdapter):
    """Adapter principal usando RF-DETR-Seg (Apache 2.0 — uso comercial liberado)."""

    license_name = "Apache-2.0"

    def train(
        self,
        config: TrainConfig,
        taxonomy: TaxonomyConfig,
        output_dir: Path,
        resume_ckpt: Path | None = None,
        pretrain_weights: Path | None = None,
    ) -> Path:
        model_cls = _resolve_rfdetr_seg_cls(config.architecture)

        coco_root = Path(config.dataset.coco_root)
        rfdetr_dataset_dir = coco_root / "rfdetr_coco"
        if not (rfdetr_dataset_dir / "train" / "_annotations.coco.json").exists():
            prepare_rfdetr_coco_layout(
                curated_dir=coco_root,
                rfdetr_dir=rfdetr_dataset_dir,
                taxonomy=taxonomy,
                train_split=config.dataset.train_split,
                val_split=config.dataset.val_split,
                test_split=config.dataset.test_split,
            )

        output_dir.mkdir(parents=True, exist_ok=True)
        init_kwargs: dict[str, Any] = {"resolution": config.training.image_size}
        # Transfer Learning Stage-2: inicializa pesos a partir de checkpoint anterior (ex.: v1.1.0)
        if pretrain_weights is not None and pretrain_weights.exists() and resume_ckpt is None:
            try:
                model = model_cls(
                    resolution=config.training.image_size,
                    pretrain_weights=str(pretrain_weights),
                    num_classes=len(taxonomy.classes),
                )
            except Exception as exc:
                warnings.warn(
                    f"Não foi possível carregar pretrain_weights={pretrain_weights} "
                    f"({exc}); iniciando com pesos DINOv2 COCO-2017 padrão.",
                    RuntimeWarning,
                    stacklevel=2,
                )
                model = model_cls(**init_kwargs)
        else:
            model = model_cls(**init_kwargs)

        train_kwargs: dict[str, Any] = {
            "dataset_dir": str(rfdetr_dataset_dir),
            "epochs": config.training.epochs,
            "batch_size": config.training.batch_size,
            "grad_accum_steps": config.training.grad_accum_steps,
            "lr": config.training.learning_rate,
            "lr_encoder": config.training.lr_encoder,
            "weight_decay": config.training.weight_decay,
            "resolution": config.training.image_size,
            "use_ema": config.training.use_ema,
            "output_dir": str(output_dir),
        }

        sig = inspect.signature(model.train)
        has_kwargs = any(
            p.kind == inspect.Parameter.VAR_KEYWORD for p in sig.parameters.values()
        )
        optional_params: dict[str, Any] = {
            "early_stopping": True,
            "early_stopping_patience": config.training.early_stopping_patience,
            "multi_scale": True,
            "warmup_epochs": 2.0,
        }
        for key, val in optional_params.items():
            if key in sig.parameters or has_kwargs:
                train_kwargs[key] = val

        if resume_ckpt is not None and ("resume" in sig.parameters or has_kwargs):
            train_kwargs["resume"] = str(resume_ckpt)
        model.train(**train_kwargs)
        for name in (
            "checkpoint_best_total.pth",
            "checkpoint_best_ema.pth",
            "checkpoint_best_regular.pth",
        ):
            candidate = output_dir / name
            if candidate.exists():
                return candidate
        return output_dir / "checkpoint_best_total.pth"


def export_rfdetr_checkpoint_to_onnx(
    checkpoint_path: Path,
    export_dir: Path,
    taxonomy: TaxonomyConfig,
    model_version: str = "v1.0.0-rfdetr-seg-m",
    architecture: str = "rfdetr-seg-medium",
    image_size: int = 672,
    temperature: float = 1.15,
    output_name: str = "rfdetr_seg_v1",
) -> tuple[Path, Path]:
    """Exporta um checkpoint treinado do RF-DETR-Seg para ONNX + `.metadata.json` pronto para o App."""
    model_cls = _resolve_rfdetr_seg_cls(architecture)

    export_dir.mkdir(parents=True, exist_ok=True)
    model = model_cls(
        pretrain_weights=str(checkpoint_path),
        resolution=image_size,
        num_classes=len(taxonomy.classes),
    )
    model.export(
        format="onnx",
        output_dir=str(export_dir),
        output_name=output_name,
        opset_version=17,
        notes={
            "model_version": model_version,
            "architecture": architecture,
            "taxonomy_version": taxonomy.version,
            "taxonomy_fingerprint": taxonomy.fingerprint(),
            "temperature": temperature,
        },
    )
    onnx_path = export_dir / f"{output_name}.onnx"
    if not onnx_path.exists():
        found = sorted(export_dir.glob("*.onnx"))
        if found:
            onnx_path = found[0]
    meta_path = write_onnx_bundle_metadata(
        onnx_path=onnx_path,
        taxonomy=taxonomy,
        model_version=model_version,
        architecture=architecture,
        license_name="Apache-2.0",
        image_size=image_size,
        temperature=temperature,
    )
    return onnx_path, meta_path


class UltralyticsSegAdapter(SegmentationTrainerAdapter):
    """Adapter opcional de benchmark (ATENÇÃO: licença AGPL-3.0)."""

    license_name = "AGPL-3.0"

    def train(
        self,
        config: TrainConfig,
        taxonomy: TaxonomyConfig,
        output_dir: Path,
        resume_ckpt: Path | None = None,
        pretrain_weights: Path | None = None,
    ) -> Path:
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

        weights = str(resume_ckpt) if resume_ckpt is not None else f"{config.architecture}.pt"
        model = YOLO(weights)
        results = model.train(
            data=str(Path(config.dataset.coco_root) / "dataset.yaml"),
            epochs=config.training.epochs,
            imgsz=config.training.image_size,
            batch=config.training.batch_size,
            project=str(output_dir),
            name=config.experiment_name,
            seed=config.seed,
            resume=resume_ckpt is not None,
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
    epochs_override: int | None = None,
    batch_size_override: int | None = None,
    grad_accum_override: int | None = None,
    image_size_override: int | None = None,
    coco_root_override: Path | None = None,
    experiment_name_override: str | None = None,
    architecture_override: str | None = None,
    lr_override: float | None = None,
    lr_encoder_override: float | None = None,
    pretrain_weights: Path | None = None,
    resume_arg: str | None = None,
    export_onnx_dir: Path | None = None,
) -> dict:
    """Valida dados antes de gastar GPU, executa treino com backup contínuo no Drive e exporta ONNX."""
    config = load_train_config(config_path)
    if epochs_override is not None:
        config.training.epochs = epochs_override
    if batch_size_override is not None:
        config.training.batch_size = batch_size_override
    if grad_accum_override is not None:
        config.training.grad_accum_steps = grad_accum_override
    if image_size_override is not None:
        config.training.image_size = image_size_override
    if coco_root_override is not None:
        config.dataset.coco_root = str(coco_root_override)
    if experiment_name_override is not None:
        config.experiment_name = experiment_name_override
    if architecture_override is not None:
        config.architecture = architecture_override
    if lr_override is not None:
        config.training.learning_rate = lr_override
    if lr_encoder_override is not None:
        config.training.lr_encoder = lr_encoder_override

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
    drive_dest = (
        Path(config.training.drive_checkpoint_dir) / config.experiment_name
        if config.training.drive_checkpoint_dir
        else None
    )
    resume_ckpt = (
        resolve_resume_checkpoint(resume_arg, output_dir, drive_dest) if not dry_run else None
    )

    run_meta: dict[str, Any] = {
        "experiment_name": config.experiment_name,
        "architecture": config.architecture,
        "license": adapter.license_name,
        "taxonomy_version": taxonomy.version,
        "taxonomy_fingerprint": taxonomy.fingerprint(),
        "started_at": datetime.now(UTC).isoformat(),
        "dry_run": dry_run,
        "epochs": config.training.epochs,
        "batch_size": config.training.batch_size,
        "grad_accum_steps": config.training.grad_accum_steps,
        "image_size": config.training.image_size,
        "learning_rate": config.training.learning_rate,
        "lr_encoder": config.training.lr_encoder,
        "pretrain_weights": str(pretrain_weights) if pretrain_weights is not None else None,
        "resumed_from": str(resume_ckpt) if resume_ckpt is not None else None,
        "validation": validation_summary,
    }

    output_dir.mkdir(parents=True, exist_ok=True)
    if dry_run:
        run_meta["status"] = "dry_run_ready"
        (output_dir / "run_metadata.json").write_text(
            json.dumps(run_meta, indent=2), encoding="utf-8"
        )
        return run_meta

    # Backup contínuo em segundo plano para nunca perder progresso no Google Colab
    syncer: CheckpointDriveSyncer | None = None
    if drive_dest is not None:
        drive_dest.mkdir(parents=True, exist_ok=True)
        syncer = CheckpointDriveSyncer(
            source_dir=output_dir,
            drive_dest_dir=drive_dest,
            poll_interval_s=30.0,
        )
        syncer.start()

    try:
        best_ckpt = adapter.train(
            config,
            taxonomy,
            output_dir,
            resume_ckpt=resume_ckpt,
            pretrain_weights=pretrain_weights,
        )
    finally:
        if syncer is not None:
            syncer.stop()

    run_meta["best_checkpoint"] = str(best_ckpt)
    run_meta["finished_at"] = datetime.now(UTC).isoformat()

    # Espelha o melhor checkpoint + metadados no Google Drive quando configurado
    if drive_dest is not None and best_ckpt.exists():
        drive_dest.mkdir(parents=True, exist_ok=True)
        shutil.copy2(best_ckpt, drive_dest / best_ckpt.name)
        run_meta["drive_backup_path"] = str(drive_dest / best_ckpt.name)
        if syncer is not None:
            run_meta["continuous_synced_files"] = list(syncer.synced_files)

    if export_onnx_dir is not None and best_ckpt.exists() and config.architecture.startswith("rfdetr"):
        onnx_path, meta_path = export_rfdetr_checkpoint_to_onnx(
            checkpoint_path=best_ckpt,
            export_dir=export_onnx_dir,
            taxonomy=taxonomy,
            model_version=f"{config.experiment_name}",
            architecture=config.architecture,
            image_size=config.training.image_size,
        )
        run_meta["exported_onnx"] = str(onnx_path)
        run_meta["exported_metadata"] = str(meta_path)

    meta_text = json.dumps(run_meta, indent=2)
    (output_dir / "run_metadata.json").write_text(meta_text, encoding="utf-8")
    if drive_dest is not None:
        (drive_dest / "run_metadata.json").write_text(meta_text, encoding="utf-8")
    if export_onnx_dir is not None:
        export_onnx_dir.mkdir(parents=True, exist_ok=True)
        (export_onnx_dir / "run_metadata.json").write_text(meta_text, encoding="utf-8")
    return run_meta


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Treino de modelos de segmentação de patologias.")
    parser.add_argument("--config", type=Path, default=Path("configs/train_rfdetr_seg.yaml"))
    parser.add_argument("--output-dir", type=Path, default=Path("models/checkpoints/run_local"))
    parser.add_argument("--epochs", type=int, default=None, help="Sobrescreve número de épocas.")
    parser.add_argument("--batch-size", type=int, default=None, help="Sobrescreve batch_size.")
    parser.add_argument("--grad-accum-steps", type=int, default=None, help="Sobrescreve grad_accum_steps.")
    parser.add_argument("--image-size", type=int, default=None, help="Sobrescreve image_size (múltiplo de 36).")
    parser.add_argument("--coco-root", type=Path, default=None, help="Sobrescreve dataset.coco_root.")
    parser.add_argument("--experiment-name", type=str, default=None, help="Sobrescreve experiment_name.")
    parser.add_argument(
        "--architecture",
        type=str,
        default=None,
        help="Sobrescreve arquitetura (ex.: rfdetr-seg-medium, rfdetr-seg-large).",
    )
    parser.add_argument("--lr", type=float, default=None, help="Sobrescreve learning_rate.")
    parser.add_argument("--lr-encoder", type=float, default=None, help="Sobrescreve lr_encoder.")
    parser.add_argument(
        "--pretrain-weights",
        type=Path,
        default=None,
        help="Checkpoint anterior (.pth) para Transfer Learning Stage-2 (ignorado se --resume achar ckpt).",
    )
    parser.add_argument(
        "--resume",
        type=str,
        default=None,
        help="Retoma treino a partir de 'auto' (busca checkpoint.pth local/Drive) ou caminho explícito.",
    )
    parser.add_argument(
        "--export-onnx-dir",
        type=Path,
        default=None,
        help="Pasta de saída para exportar automaticamente .onnx + .metadata.json após treino.",
    )
    parser.add_argument("--dry-run", action="store_true", help="Valida config e pipeline sem GPU.")
    args = parser.parse_args(argv)
    meta = run_training_pipeline(
        args.config,
        args.output_dir,
        dry_run=args.dry_run,
        epochs_override=args.epochs,
        batch_size_override=args.batch_size,
        grad_accum_override=args.grad_accum_steps,
        image_size_override=args.image_size,
        coco_root_override=args.coco_root,
        experiment_name_override=args.experiment_name,
        architecture_override=args.architecture,
        lr_override=args.lr,
        lr_encoder_override=args.lr_encoder,
        pretrain_weights=args.pretrain_weights,
        resume_arg=args.resume,
        export_onnx_dir=args.export_onnx_dir,
    )
    print(json.dumps(meta, indent=2, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
