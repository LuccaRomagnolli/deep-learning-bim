"""SAHI (Slicing Aided Hyper Inference) para detecção de microfissuras em fotos de alta resolução."""

from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True)
class TileBox:
    x1: int
    y1: int
    x2: int
    y2: int

    @property
    def width(self) -> int:
        return self.x2 - self.x1

    @property
    def height(self) -> int:
        return self.y2 - self.y1


def generate_sahi_tiles(
    image_width: int,
    image_height: int,
    tile_size: int = 672,
    overlap_ratio: float = 0.20,
) -> list[TileBox]:
    """Gera janelas deslizantes com sobreposição cobrindo 100% da imagem de alta resolução."""
    if image_width <= tile_size and image_height <= tile_size:
        return [TileBox(0, 0, image_width, image_height)]

    step = max(1, int(tile_size * (1.0 - overlap_ratio)))

    def axis_starts(total: int) -> list[int]:
        if total <= tile_size:
            return [0]
        starts = list(range(0, max(1, total - tile_size + 1), step))
        last = total - tile_size
        if starts[-1] != last:
            starts.append(last)
        return starts

    xs = axis_starts(image_width)
    ys = axis_starts(image_height)

    tiles: list[TileBox] = []
    for y in ys:
        for x in xs:
            tiles.append(
                TileBox(
                    x1=x,
                    y1=y,
                    x2=min(image_width, x + tile_size),
                    y2=min(image_height, y + tile_size),
                )
            )
    return tiles


def box_iou_xyxy(box_a: list[float], box_b: list[float]) -> float:
    ax1, ay1, ax2, ay2 = box_a
    bx1, by1, bx2, by2 = box_b
    ix1, iy1 = max(ax1, bx1), max(ay1, by1)
    ix2, iy2 = min(ax2, bx2), min(ay2, by2)
    inter = max(0.0, ix2 - ix1) * max(0.0, iy2 - iy1)
    area_a = max(0.0, ax2 - ax1) * max(0.0, ay2 - ay1)
    area_b = max(0.0, bx2 - bx1) * max(0.0, by2 - by1)
    union = area_a + area_b - inter
    return inter / union if union > 0.0 else 0.0


def merge_tiled_detections(
    detections: list[dict],
    iou_threshold: float = 0.45,
) -> list[dict]:
    """Mescla detecções sobrepostas da mesma classe provenientes de tiles vizinhos (NMS por classe)."""
    if not detections:
        return []

    ordered = sorted(detections, key=lambda d: d["confidence_raw"], reverse=True)
    kept: list[dict] = []
    for cand in ordered:
        duplicate = False
        for existing in kept:
            if (
                existing["class_code"] == cand["class_code"]
                and box_iou_xyxy(existing["bbox_xyxy"], cand["bbox_xyxy"]) >= iou_threshold
            ):
                duplicate = True
                break
        if not duplicate:
            kept.append(cand)
    return kept
