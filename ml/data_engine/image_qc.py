"""Pre-flight Image Quality Control (QC) para curadoria de treino e entrada de inferência."""

from __future__ import annotations

import io
from pathlib import Path
from typing import Literal

import numpy as np
from PIL import Image, ImageOps
from pydantic import BaseModel, Field
from scipy.ndimage import laplace


class ImageQCThresholds(BaseModel):
    min_width: int = 512
    min_height: int = 512
    recommended_min_side: int = 1024
    fail_blur_variance: float = 25.0
    warn_blur_variance: float = 65.0
    min_mean_brightness: float = 35.0
    max_mean_brightness: float = 225.0
    max_clipped_ratio: float = 0.25


class ImageQualityReport(BaseModel):
    width: int
    height: int
    laplacian_variance: float = Field(description="Variância do Laplaciano (nitidez).")
    mean_brightness: float = Field(description="Luminância média [0..255].")
    contrast_std: float = Field(description="Desvio padrão da luminância.")
    underexposed_ratio: float = Field(ge=0.0, le=1.0)
    overexposed_ratio: float = Field(ge=0.0, le=1.0)
    quality_score: float = Field(ge=0.0, le=1.0)
    status: Literal["pass", "warn", "fail"]
    flags: list[str] = Field(default_factory=list)
    recommendations: list[str] = Field(default_factory=list)


def _open_image_normalized(source: str | Path | bytes | Image.Image) -> Image.Image:
    if isinstance(source, Image.Image):
        img = source
    elif isinstance(source, bytes):
        img = Image.open(io.BytesIO(source))
    else:
        img = Image.open(source)
    return ImageOps.exif_transpose(img).convert("RGB")


def evaluate_image_quality(
    source: str | Path | bytes | Image.Image,
    thresholds: ImageQCThresholds | None = None,
) -> ImageQualityReport:
    """Avalia nitidez, exposição, contraste e resolução de uma foto de vistoria."""
    cfg = thresholds or ImageQCThresholds()
    img = _open_image_normalized(source)
    width, height = img.size

    # Calcula métricas em escala padronizada (mantendo proporção até max 1024 px) para consistência
    # da variância do Laplaciano entre câmeras de 12 MP e 48 MP.
    gray_img = img.convert("L")
    max_side = max(width, height)
    if max_side > 1024:
        scale = 1024.0 / max_side
        eval_img = gray_img.resize(
            (max(1, int(width * scale)), max(1, int(height * scale))),
            Image.Resampling.BILINEAR,
        )
    else:
        eval_img = gray_img

    gray = np.asarray(eval_img, dtype=np.float32)
    lap = laplace(gray)
    lap_var = float(np.var(lap))
    mean_bright = float(np.mean(gray))
    contrast_std = float(np.std(gray))
    under_ratio = float(np.mean(gray < 18.0))
    over_ratio = float(np.mean(gray > 240.0))

    flags: list[str] = []
    recs: list[str] = []
    severity = 0  # 0=pass, 1=warn, 2=fail

    if width < cfg.min_width or height < cfg.min_height:
        flags.append("low_resolution")
        recs.append(
            f"Resolução ({width}x{height}) abaixo do mínimo ({cfg.min_width}x{cfg.min_height}); "
            "capture mais próximo ou sem compressão."
        )
        severity = max(severity, 2)
    elif min(width, height) < cfg.recommended_min_side:
        flags.append("suboptimal_resolution")
        recs.append("Resolução abaixo de 1024 px pode reduzir precisão em microfissuras.")
        severity = max(severity, 1)

    if lap_var < cfg.fail_blur_variance:
        flags.append("severe_blur")
        recs.append("Foto muito desfocada/tremida. Refaça a captura com foco firme na superfície.")
        severity = max(severity, 2)
    elif lap_var < cfg.warn_blur_variance:
        flags.append("moderate_blur")
        recs.append("Nitidez moderada; detecções serão encaminhadas para revisão técnica.")
        severity = max(severity, 1)

    if mean_bright < cfg.min_mean_brightness or under_ratio > cfg.max_clipped_ratio:
        flags.append("underexposed")
        recs.append("Ambiente muito escuro; utilize iluminação auxiliar ou flash difuso.")
        severity = max(severity, 2 if mean_bright < 22.0 else 1)

    if mean_bright > cfg.max_mean_brightness or over_ratio > cfg.max_clipped_ratio:
        flags.append("overexposed")
        recs.append("Superexposição/estouro de luz; evite reflexo direto ou contraluz.")
        severity = max(severity, 2 if mean_bright > 242.0 else 1)

    if contrast_std < 12.0:
        flags.append("low_contrast")
        recs.append("Contraste muito baixo na superfície analisada.")
        severity = max(severity, 1)

    # Score contínuo [0..1]
    sharpness_score = min(1.0, lap_var / max(cfg.warn_blur_variance * 2.5, 1.0))
    exposure_penalty = abs(mean_bright - 128.0) / 128.0
    exposure_score = max(0.0, 1.0 - exposure_penalty * 0.9 - (under_ratio + over_ratio) * 0.5)
    res_score = min(1.0, min(width, height) / float(cfg.recommended_min_side))
    quality_score = float(np.clip(0.5 * sharpness_score + 0.3 * exposure_score + 0.2 * res_score, 0.0, 1.0))

    status: Literal["pass", "warn", "fail"] = (
        "fail" if severity == 2 else ("warn" if severity == 1 else "pass")
    )

    return ImageQualityReport(
        width=width,
        height=height,
        laplacian_variance=round(lap_var, 2),
        mean_brightness=round(mean_bright, 2),
        contrast_std=round(contrast_std, 2),
        underexposed_ratio=round(under_ratio, 4),
        overexposed_ratio=round(over_ratio, 4),
        quality_score=round(quality_score, 4),
        status=status,
        flags=flags,
        recommendations=recs,
    )
