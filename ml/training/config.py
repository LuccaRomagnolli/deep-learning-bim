"""Schemas de configuração declarativa de treinamento."""

from __future__ import annotations

from pathlib import Path

import yaml
from pydantic import BaseModel, Field


class DatasetTrainConfig(BaseModel):
    taxonomy_path: str = "configs/taxonomy.yaml"
    coco_root: str = "data/nvme_cache/v1.0.0"
    train_split: str = "train"
    val_split: str = "val"
    test_split: str = "golden_test"
    hard_negative_ratio_min: float = Field(default=0.15, ge=0.0, le=0.5)


class HyperparamsConfig(BaseModel):
    epochs: int = Field(default=60, ge=1)
    batch_size: int = Field(default=8, ge=1)
    grad_accum_steps: int = Field(default=4, ge=1)
    image_size: int = Field(default=672, ge=256)
    learning_rate: float = 1e-4
    lr_encoder: float = 5e-5
    weight_decay: float = 1e-4
    use_ema: bool = True
    ema_decay: float = 0.999
    early_stopping_patience: int = 10
    checkpoint_every_n_epochs: int = 2
    drive_checkpoint_dir: str = ""


class AugmentationsConfig(BaseModel):
    horizontal_flip_p: float = 0.5
    vertical_flip_p: float = 0.0
    random_rotate_deg: float = 10.0
    brightness_contrast_limit: float = 0.12
    hue_shift_limit: int = 4
    saturation_shift_limit: int = 10
    motion_blur_p: float = 0.10
    jpeg_compression_p: float = 0.15


class SAHIConfig(BaseModel):
    enabled_above_px: int = 1280
    tile_size: int = 672
    overlap_ratio: float = Field(default=0.20, ge=0.0, lt=0.5)
    merge_iou_threshold: float = Field(default=0.45, gt=0.0, le=1.0)


class CalibrationTrainConfig(BaseModel):
    method: str = "temperature_scaling"
    optimize_thresholds_metric: str = "f2_for_critical_f1_for_other"
    target_max_ece: float = 0.05


class TrainConfig(BaseModel):
    experiment_name: str
    architecture: str = "rfdetr-seg-medium"
    license: str = "Apache-2.0"
    seed: int = 42
    dataset: DatasetTrainConfig = Field(default_factory=DatasetTrainConfig)
    training: HyperparamsConfig = Field(default_factory=HyperparamsConfig)
    augmentations: AugmentationsConfig = Field(default_factory=AugmentationsConfig)
    inference_sahi: SAHIConfig = Field(default_factory=SAHIConfig)
    calibration: CalibrationTrainConfig = Field(default_factory=CalibrationTrainConfig)


def load_train_config(path: str | Path) -> TrainConfig:
    with Path(path).open("r", encoding="utf-8") as fh:
        return TrainConfig.model_validate(yaml.safe_load(fh))
