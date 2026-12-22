"""Utilitários geométricos: conversão de máscaras binárias em polígonos COCO-Seg simplificados."""

from __future__ import annotations

import math

import numpy as np
from scipy.ndimage import binary_erosion, label

from ml.data_engine.coco_validator import polygon_area


def _point_line_distance(pt: tuple[float, float], start: tuple[float, float], end: tuple[float, float]) -> float:
    if start == end:
        return math.hypot(pt[0] - start[0], pt[1] - start[1])
    dx = end[0] - start[0]
    dy = end[1] - start[1]
    num = abs(dy * pt[0] - dx * pt[1] + end[0] * start[1] - end[1] * start[0])
    return num / math.hypot(dx, dy)


def rdp_simplify(points: list[tuple[float, float]], epsilon: float = 1.5) -> list[tuple[float, float]]:
    """Simplificação Ramer-Douglas-Peucker para polígonos enxutos mantendo fidelidade geométrica."""
    if len(points) <= 3:
        return points
    max_dist = -1.0
    max_idx = 0
    for i in range(1, len(points) - 1):
        d = _point_line_distance(points[i], points[0], points[-1])
        if d > max_dist:
            max_dist = d
            max_idx = i
    if max_dist > epsilon:
        left = rdp_simplify(points[: max_idx + 1], epsilon)
        right = rdp_simplify(points[max_idx:], epsilon)
        return left[:-1] + right
    return [points[0], points[-1]]


def _trace_boundary_moore(mask: np.ndarray) -> list[tuple[float, float]]:
    """Extrai contorno ordenado (sentido horário) de um componente binário via Moore-Neighbor."""
    padded = np.pad(mask.astype(np.uint8), pad_width=1, mode="constant", constant_values=0)
    ys, xs = np.where(padded > 0)
    if len(ys) == 0:
        return []

    # Primeiro pixel de fronteira (topo mais à esquerda)
    start = (int(ys[0]), int(xs[0]))
    # 8 vizinhos em sentido horário começando à esquerda (W, NW, N, NE, E, SE, S, SW)
    dirs = [(0, -1), (-1, -1), (-1, 0), (-1, 1), (0, 1), (1, 1), (1, 0), (1, -1)]

    contour: list[tuple[float, float]] = [(float(start[1] - 1), float(start[0] - 1))]
    curr = start
    back_idx = 0  # veio da esquerda (garantidamente 0)
    max_steps = int(mask.size) * 4

    for _ in range(max_steps):
        found = False
        for offset in range(8):
            idx = (back_idx + offset) % 8
            ny, nx = curr[0] + dirs[idx][0], curr[1] + dirs[idx][1]
            if padded[ny, nx] > 0:
                curr = (ny, nx)
                # Ponto de entrada para próxima iteração (vizinho imediatamente anterior ao encontrado)
                back_idx = (idx + 5) % 8
                found = True
                break
        if not found:
            break
        if curr == start:
            break
        contour.append((float(curr[1] - 1), float(curr[0] - 1)))

    return contour


def mask_to_coco_polygons(
    binary_mask: np.ndarray,
    min_area_px: float = 24.0,
    simplify_epsilon: float = 1.5,
) -> list[tuple[list[list[float]], list[float], float]]:
    """Extrai instâncias conectadas de uma máscara binária e converte em polígonos COCO-Seg.

    Retorna lista de tuplas `(segmentation_polygons, bbox_xywh, area_px)`.
    """
    mask = np.asarray(binary_mask, dtype=bool)
    if not np.any(mask):
        return []

    labeled, num_features = label(mask)
    instances: list[tuple[list[list[float]], list[float], float]] = []

    for comp_id in range(1, num_features + 1):
        comp = labeled == comp_id
        pixel_area = float(np.sum(comp))
        if pixel_area < min_area_px:
            continue

        ys, xs = np.where(comp)
        x_min, x_max = float(xs.min()), float(xs.max())
        y_min, y_max = float(ys.min()), float(ys.max())
        if (x_max - x_min) < 2.0 or (y_max - y_min) < 2.0:
            continue

        # Recorta na bounding box do componente para acelerar Moore-Neighbor
        sub = comp[int(y_min) : int(y_max) + 1, int(x_min) : int(x_max) + 1]
        # Se for apenas uma linha muito fina (1px), usa envoltória da fronteira
        contour_local = _trace_boundary_moore(sub)
        if len(contour_local) < 3:
            # Fallback para pixels de fronteira em ordem angular
            border = sub & ~binary_erosion(sub)
            bys, bxs = np.where(border)
            if len(bxs) < 3:
                continue
            cx, cy = float(bxs.mean()), float(bys.mean())
            angles = np.arctan2(bys - cy, bxs - cx)
            order = np.argsort(angles)
            contour_local = [(float(bxs[i]), float(bys[i])) for i in order]

        # Simplifica preservando fechamento
        if len(contour_local) > 12:
            simplified = rdp_simplify(contour_local + [contour_local[0]], epsilon=simplify_epsilon)
            if len(simplified) >= 4 and simplified[0] == simplified[-1]:
                simplified = simplified[:-1]
            pts = simplified if len(simplified) >= 3 else contour_local
        else:
            pts = contour_local

        flat_poly: list[float] = []
        for lx, ly in pts:
            flat_poly.append(round(lx + x_min, 2))
            flat_poly.append(round(ly + y_min, 2))

        poly_area = polygon_area(flat_poly)
        if poly_area < min_area_px:
            # Polígono muito fino (ex.: microfissura 1px): cria retângulo envolvente mínimo
            flat_poly = [
                x_min,
                y_min,
                x_max,
                y_min,
                x_max,
                y_max,
                x_min,
                y_max,
            ]
            poly_area = polygon_area(flat_poly)
            if poly_area < min_area_px:
                continue

        bbox_xywh = [
            round(x_min, 2),
            round(y_min, 2),
            round(max(1.0, x_max - x_min), 2),
            round(max(1.0, y_max - y_min), 2),
        ]
        instances.append(([flat_poly], bbox_xywh, round(poly_area, 2)))

    return instances


def normalize_polygon_xy(
    points: list[list[float]],
    width: int,
    height: int,
    min_area_px: float = 16.0,
) -> tuple[list[float], list[float], float] | None:
    """Clampa lista de pontos `[[x, y], ...]` aos limites da imagem e retorna `(flat_poly, bbox_xywh, area)`."""
    if len(points) < 3:
        return None
    flat: list[float] = []
    xs: list[float] = []
    ys: list[float] = []
    for pt in points:
        if len(pt) < 2:
            continue
        x = min(max(float(pt[0]), 0.0), float(width))
        y = min(max(float(pt[1]), 0.0), float(height))
        xs.append(x)
        ys.append(y)
        flat.extend([round(x, 2), round(y, 2)])

    if len(xs) < 3:
        return None
    area = polygon_area(flat)
    if area < min_area_px:
        return None
    x_min, x_max = min(xs), max(xs)
    y_min, y_max = min(ys), max(ys)
    if (x_max - x_min) < 1.0 or (y_max - y_min) < 1.0:
        return None
    bbox_xywh = [
        round(x_min, 2),
        round(y_min, 2),
        round(x_max - x_min, 2),
        round(y_max - y_min, 2),
    ]
    return flat, bbox_xywh, round(area, 2)
