"""Exportador ONNX com sidecar de metadados (versão, taxonomia, temperatura e limiares)."""

from __future__ import annotations

import json
from datetime import UTC, datetime
from pathlib import Path

import numpy as np
from pydantic import BaseModel, Field

from ml.data_engine.taxonomy import TaxonomyConfig


class ONNXModelBundleMetadata(BaseModel):
    model_version: str
    architecture: str
    license: str
    taxonomy_version: str
    taxonomy_fingerprint: str
    image_size: int
    temperature: float = 1.0
    class_codes: list[str]
    confirm_thresholds: dict[str, float] = Field(default_factory=dict)
    review_thresholds: dict[str, float] = Field(default_factory=dict)
    exported_at: str


def write_onnx_bundle_metadata(
    onnx_path: Path,
    taxonomy: TaxonomyConfig,
    model_version: str,
    architecture: str = "rfdetr-seg-medium",
    license_name: str = "Apache-2.0",
    image_size: int = 672,
    temperature: float = 1.0,
) -> Path:
    """Grava arquivo sidecar .metadata.json ao lado do ONNX garantindo paridade treino <-> produção."""
    meta = ONNXModelBundleMetadata(
        model_version=model_version,
        architecture=architecture,
        license=license_name,
        taxonomy_version=taxonomy.version,
        taxonomy_fingerprint=taxonomy.fingerprint(),
        image_size=image_size,
        temperature=temperature,
        class_codes=[c.code for c in sorted(taxonomy.classes, key=lambda x: x.id)],
        confirm_thresholds={c.code: c.confirm_threshold for c in taxonomy.classes},
        review_thresholds={c.code: c.review_threshold for c in taxonomy.classes},
        exported_at=datetime.now(UTC).isoformat(),
    )
    meta_path = onnx_path.with_suffix(".metadata.json")
    meta_path.parent.mkdir(parents=True, exist_ok=True)
    meta_path.write_text(meta.model_dump_json(indent=2), encoding="utf-8")
    return meta_path


def verify_numerical_parity(
    torch_outputs: np.ndarray,
    onnx_outputs: np.ndarray,
    atol: float = 1e-3,
    rtol: float = 1e-3,
) -> tuple[bool, float]:
    """Garante que o modelo exportado para ONNX reproduz o PyTorch dentro da tolerância."""
    diff = np.abs(np.asarray(torch_outputs, dtype=np.float32) - np.asarray(onnx_outputs, dtype=np.float32))
    max_abs_diff = float(np.max(diff)) if diff.size > 0 else 0.0
    ok = bool(np.allclose(torch_outputs, onnx_outputs, atol=atol, rtol=rtol))
    return ok, round(max_abs_diff, 6)


def load_bundle_metadata(meta_path: Path) -> ONNXModelBundleMetadata:
    return ONNXModelBundleMetadata.model_validate(json.loads(meta_path.read_text(encoding="utf-8")))
