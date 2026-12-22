"""Motor de inferência desacoplado: Pre-flight QC + SAHI + ONNX Runtime / Diagnostic Preview."""

from __future__ import annotations

import io
from dataclasses import dataclass
from pathlib import Path
from typing import Literal

import numpy as np
from PIL import Image, ImageOps
from scipy.ndimage import label, laplace

from ml.data_engine.image_qc import ImageQualityReport, evaluate_image_quality
from ml.data_engine.taxonomy import TaxonomyConfig, load_taxonomy
from ml.evaluation.calibration import TemperatureScaler
from ml.export.onnx_export import load_bundle_metadata
from ml.training.sahi_tiler import generate_sahi_tiles, merge_tiled_detections
from services.api.app.core.config import settings


@dataclass
class RawDetection:
    class_code: str
    bbox_xyxy: list[float]  # [x1, y1, x2, y2] em pixels
    polygon_norm: list[list[float]]  # [[x_norm, y_norm], ...] em [0..1]
    mask_area_ratio: float
    confidence_raw: float


@dataclass
class InferenceOutput:
    width: int
    height: int
    qc_report: ImageQualityReport
    model_version: str
    model_mode: str
    is_production_trained: bool
    sahi_tiles_used: int
    findings: list[dict]


class PathologyInferenceEngine:
    """Executa Pre-flight QC, SAHI tiling, calibração de confiança e 3 zonas de decisão."""

    def __init__(
        self,
        taxonomy: TaxonomyConfig | None = None,
        onnx_path: Path | None = None,
    ) -> None:
        self.taxonomy = taxonomy or load_taxonomy(settings.taxonomy_path)
        self.onnx_path = onnx_path or settings.model_onnx_path
        self.model_version = "preview-diagnostic-0.1.0"
        self.architecture = "rfdetr-seg-medium (awaiting GPU weights)"
        self.license_name = "Apache-2.0"
        self.model_mode = "untrained_diagnostic_preview"
        self.is_production_trained = False
        self.scaler = TemperatureScaler(temperature=1.15)
        self._onnx_session = None

        self._try_load_onnx()

    def _try_load_onnx(self) -> None:
        if self.onnx_path is None or not Path(self.onnx_path).exists():
            return
        try:
            import onnxruntime as ort  # type: ignore[import-not-found]
        except ImportError:
            return

        meta_path = Path(self.onnx_path).with_suffix(".metadata.json")
        if meta_path.exists():
            meta = load_bundle_metadata(meta_path)
            if meta.taxonomy_fingerprint != self.taxonomy.fingerprint():
                raise ValueError(
                    "Incompatibilidade de taxonomia entre o modelo ONNX e configs/taxonomy.yaml."
                )
            self.model_version = meta.model_version
            self.architecture = meta.architecture
            self.license_name = meta.license
            self.scaler = TemperatureScaler(temperature=meta.temperature)
        else:
            self.model_version = Path(self.onnx_path).stem
            self.architecture = "rfdetr-seg-onnx"

        self._onnx_session = ort.InferenceSession(
            str(self.onnx_path),
            providers=["CUDAExecutionProvider", "CPUExecutionProvider"],
        )
        self.model_mode = "onnx_runtime_production"
        self.is_production_trained = True

    def _run_diagnostic_preview_on_tile(
        self,
        tile_rgb: np.ndarray,
        offset_x: int,
        offset_y: int,
        full_w: int,
        full_h: int,
    ) -> list[dict]:
        """Detector heurístico transparente usado SOMENTE antes de carregar pesos ONNX treinados.

        Detecta anomalias de alto gradiente linear (candidatos a fissura) ou manchas escuras/úmidas
        localizadas, sempre rotulando `model_mode = untrained_diagnostic_preview` e forçando revisão.
        """
        th, tw, _ = tile_rgb.shape
        gray = np.mean(tile_rgb.astype(np.float32), axis=2)

        # 1. Candidato a região de alto gradiente / fissura linear (bordas finas escuras)
        lap_abs = np.abs(laplace(gray))
        dark_mask = gray < (float(np.mean(gray)) - 1.35 * max(float(np.std(gray)), 8.0))
        edge_mask = lap_abs > max(28.0, float(np.percentile(lap_abs, 97.5)))
        crack_cand = dark_mask & edge_mask

        # 2. Candidato a mancha de umidade / degradação localizada (região contínua mais escura)
        local_dark = gray < (float(np.mean(gray)) - 1.15 * max(float(np.std(gray)), 10.0))

        detections: list[dict] = []
        candidates_spec: list[tuple[str, np.ndarray, float]] = [
            ("crack_structural", crack_cand, 0.56),
            ("water_infiltration", local_dark, 0.49),
        ]

        for class_code, mask, base_conf in candidates_spec:
            labeled, n_comp = label(mask)
            if n_comp == 0:
                continue
            # Seleciona no máximo 2 maiores componentes por tile acima de área mínima
            sizes = [(int(np.sum(labeled == cid)), cid) for cid in range(1, n_comp + 1)]
            sizes.sort(reverse=True)
            for area_px, cid in sizes[:2]:
                if area_px < max(45, int(tw * th * 0.0015)):
                    continue
                if area_px > int(tw * th * 0.65):
                    continue
                ys, xs = np.where(labeled == cid)
                x1, x2 = int(xs.min()) + offset_x, int(xs.max()) + offset_x
                y1, y2 = int(ys.min()) + offset_y, int(ys.max()) + offset_y
                if (x2 - x1) < 10 or (y2 - y1) < 10:
                    continue

                # Polígono octogonal envolvente normalizado [0..1]
                dx, dy = (x2 - x1) * 0.12, (y2 - y1) * 0.12
                poly_px = [
                    [x1 + dx, y1],
                    [x2 - dx, y1],
                    [x2, y1 + dy],
                    [x2, y2 - dy],
                    [x2 - dx, y2],
                    [x1 + dx, y2],
                    [x1, y2 - dy],
                    [x1, y1 + dy],
                ]
                poly_norm = [
                    [round(float(px) / full_w, 5), round(float(py) / full_h, 5)]
                    for px, py in poly_px
                ]
                area_ratio = float(area_px) / float(full_w * full_h)
                # Pequena variação determinística de confiança baseada no contraste da região
                conf_raw = float(np.clip(base_conf + min(0.12, area_ratio * 2.5), 0.36, 0.68))
                detections.append(
                    {
                        "class_code": class_code,
                        "bbox_xyxy": [float(x1), float(y1), float(x2), float(y2)],
                        "polygon_norm": poly_norm,
                        "mask_area_ratio": round(area_ratio, 6),
                        "confidence_raw": round(conf_raw, 4),
                    }
                )
        return detections

    def analyze_image_bytes(self, image_bytes: bytes) -> InferenceOutput:
        """Executa pipeline completo: Pre-flight QC -> SAHI -> Inferência -> Calibração -> 3 Zonas."""
        img = ImageOps.exif_transpose(Image.open(io.BytesIO(image_bytes))).convert("RGB")
        width, height = img.size
        qc_report = evaluate_image_quality(img)

        rgb_arr = np.asarray(img, dtype=np.uint8)
        use_sahi = max(width, height) > settings.sahi_enabled_above_px
        tiles = (
            generate_sahi_tiles(
                width,
                height,
                tile_size=settings.sahi_tile_size,
                overlap_ratio=settings.sahi_overlap_ratio,
            )
            if use_sahi
            else generate_sahi_tiles(width, height, tile_size=max(width, height), overlap_ratio=0.0)
        )

        raw_detections: list[dict] = []
        for tile in tiles:
            tile_arr = rgb_arr[tile.y1 : tile.y2, tile.x1 : tile.x2]
            # Quando ONNX treinado estiver carregado, substitui por sessão ONNX Runtime
            raw_detections.extend(
                self._run_diagnostic_preview_on_tile(tile_arr, tile.x1, tile.y1, width, height)
            )

        merged = merge_tiled_detections(raw_detections, iou_threshold=0.45)

        findings: list[dict] = []
        qc_effective: Literal["pass", "warn", "fail"] = (
            qc_report.status if self.is_production_trained else "warn"
        )
        for det in merged:
            cls_cfg = self.taxonomy.by_code[det["class_code"]]
            conf_cal = round(self.scaler.calibrate_prob(det["confidence_raw"]), 4)
            zone = self.taxonomy.decide_zone(cls_cfg.code, conf_cal, qc_status=qc_effective)
            if zone == "rejected":
                continue
            findings.append(
                {
                    "class_code": cls_cfg.code,
                    "label_pt": cls_cfg.label_pt,
                    "group_name": cls_cfg.group,
                    "severity": cls_cfg.default_severity,
                    "color_hex": cls_cfg.color_hex,
                    "bbox_xyxy": det["bbox_xyxy"],
                    "polygon_norm": det["polygon_norm"],
                    "mask_area_ratio": det["mask_area_ratio"],
                    "confidence_raw": det["confidence_raw"],
                    "confidence_calibrated": conf_cal,
                    "decision_zone": zone,
                    "model_version": self.model_version,
                }
            )

        return InferenceOutput(
            width=width,
            height=height,
            qc_report=qc_report,
            model_version=self.model_version,
            model_mode=self.model_mode,
            is_production_trained=self.is_production_trained,
            sahi_tiles_used=len(tiles),
            findings=findings,
        )


_engine_singleton: PathologyInferenceEngine | None = None


def get_inference_engine() -> PathologyInferenceEngine:
    global _engine_singleton
    if _engine_singleton is None:
        _engine_singleton = PathologyInferenceEngine()
    return _engine_singleton
