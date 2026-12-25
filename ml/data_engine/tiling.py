"""Fatiamento SAHI para treino/validação de patologias pequenas (trincas, corrosão, bicheiras).

Recorta imagens de alta resolução (> tile_size) em tiles sobrepostos (ex.: 672x672, overlap 20%),
preservando polígonos COCO válidos em cada tile e mantendo uma fração controlada de tiles
genuinamente limpos como Hard Negatives verificados (reduzindo FPR em superfícies saudáveis).
"""

from __future__ import annotations

import json
import random
from pathlib import Path
from typing import Any

from PIL import Image


def _clip_polygon_to_tile(
    flat_poly: list[float],
    tx1: int,
    ty1: int,
    tx2: int,
    ty2: int,
) -> tuple[list[float], list[float], float] | None:
    """Translada e recorta um polígono COCO [x1,y1,...] para o retângulo do tile."""
    if len(flat_poly) < 6:
        return None
    xs = flat_poly[0::2]
    ys = flat_poly[1::2]
    # Rejeição rápida se o polígono não intersecta o tile
    if max(xs) <= tx1 or min(xs) >= tx2 or max(ys) <= ty1 or min(ys) >= ty2:
        return None

    tile_w = tx2 - tx1
    tile_h = ty2 - ty1
    clipped: list[float] = []
    cxs: list[float] = []
    cys: list[float] = []
    for x, y in zip(xs, ys, strict=False):
        cx = max(0.0, min(float(tile_w), float(x) - tx1))
        cy = max(0.0, min(float(tile_h), float(y) - ty1))
        clipped.extend([round(cx, 2), round(cy, 2)])
        cxs.append(cx)
        cys.append(cy)

    # Área aproximada pelo método de Shoelace
    n = len(cxs)
    area2 = 0.0
    for i in range(n):
        j = (i + 1) % n
        area2 += cxs[i] * cys[j] - cxs[j] * cys[i]
    area = abs(area2) * 0.5
    if area < 48.0:
        return None

    bx1 = min(cxs)
    by1 = min(cys)
    bw = max(cxs) - bx1
    bh = max(cys) - by1
    if bw < 6.0 or bh < 6.0:
        return None
    return clipped, [round(bx1, 2), round(by1, 2), round(bw, 2), round(bh, 2)], round(area, 2)


def _compute_grid_starts(length: int, tile_size: int, overlap: float) -> list[int]:
    if length <= tile_size:
        return [0]
    stride = max(64, int(round(tile_size * (1.0 - overlap))))
    starts = list(range(0, max(1, length - tile_size + 1), stride))
    last = length - tile_size
    if starts[-1] != last:
        starts.append(last)
    return starts


def tile_coco_split(
    split_json: Path,
    images_src_dir: Path,
    output_images_dir: Path,
    output_json: Path,
    tile_size: int = 672,
    overlap: float = 0.20,
    min_dim_to_tile: int = 900,
    max_empty_tile_ratio: float = 0.18,
    seed: int = 42,
) -> dict[str, int]:
    """Gera versão fatiada SAHI de um split COCO-Seg (mantendo imagens menores intactas)."""
    rng = random.Random(seed)
    coco = json.loads(split_json.read_text(encoding="utf-8"))
    output_images_dir.mkdir(parents=True, exist_ok=True)
    output_json.parent.mkdir(parents=True, exist_ok=True)

    anns_by_img: dict[int, list[dict[str, Any]]] = {}
    for ann in coco.get("annotations", []):
        anns_by_img.setdefault(int(ann["image_id"]), []).append(ann)

    new_images: list[dict[str, Any]] = []
    new_annotations: list[dict[str, Any]] = []
    next_img_id = 1
    next_ann_id = 1
    tiled_source_count = 0
    kept_empty_tiles = 0
    positive_tiles = 0

    for img_rec in coco.get("images", []):
        fname = Path(str(img_rec["file_name"])).name
        src_path = images_src_dir / fname
        if not src_path.exists():
            continue
        orig_anns = anns_by_img.get(int(img_rec["id"]), [])

        with Image.open(src_path) as im:
            im_rgb = im.convert("RGB")
            w, h = im_rgb.size

            # Imagens pequenas ou já no tamanho alvo são copiadas diretamente
            if max(w, h) < min_dim_to_tile:
                dst_path = output_images_dir / fname
                if not dst_path.exists():
                    im_rgb.save(dst_path, quality=92)
                new_rec = dict(img_rec)
                new_rec["id"] = next_img_id
                new_rec["file_name"] = fname
                new_rec["width"] = w
                new_rec["height"] = h
                new_images.append(new_rec)
                for ann in orig_anns:
                    new_ann = dict(ann)
                    new_ann["id"] = next_ann_id
                    new_ann["image_id"] = next_img_id
                    new_annotations.append(new_ann)
                    next_ann_id += 1
                if orig_anns:
                    positive_tiles += 1
                else:
                    kept_empty_tiles += 1
                next_img_id += 1
                continue

            tiled_source_count += 1
            xs = _compute_grid_starts(w, tile_size, overlap)
            ys = _compute_grid_starts(h, tile_size, overlap)

            # Também preserva 1 visão global redimensionada da imagem original para contexto macro
            global_name = f"{Path(fname).stem}_global.jpg"
            global_path = output_images_dir / global_name
            scale = tile_size / float(max(w, h))
            gw = max(64, int(round(w * scale)))
            gh = max(64, int(round(h * scale)))
            if not global_path.exists():
                im_rgb.resize((gw, gh), Image.Resampling.BILINEAR).save(global_path, quality=90)

            global_anns: list[dict[str, Any]] = []
            for ann in orig_anns:
                seg_out: list[list[float]] = []
                total_scaled_area = 0.0
                all_gx: list[float] = []
                all_gy: list[float] = []
                for poly in ann.get("segmentation") or []:
                    if isinstance(poly, list) and len(poly) >= 6:
                        scaled_poly = [
                            round(float(v) * (gw / w if idx % 2 == 0 else gh / h), 2)
                            for idx, v in enumerate(poly)
                        ]
                        gxs = scaled_poly[0::2]
                        gys = scaled_poly[1::2]
                        n_pts = len(gxs)
                        a2 = 0.0
                        for i in range(n_pts):
                            j = (i + 1) % n_pts
                            a2 += gxs[i] * gys[j] - gxs[j] * gys[i]
                        p_area = abs(a2) * 0.5
                        if p_area < 24.0:
                            continue
                        seg_out.append(scaled_poly)
                        total_scaled_area += p_area
                        all_gx.extend(gxs)
                        all_gy.extend(gys)
                if not seg_out or total_scaled_area < 24.0 or not all_gx:
                    continue
                gbx1, gby1 = min(all_gx), min(all_gy)
                gbw, gbh = max(all_gx) - gbx1, max(all_gy) - gby1
                if gbw < 4.0 or gbh < 4.0:
                    continue
                global_anns.append(
                    {
                        **ann,
                        "id": next_ann_id,
                        "image_id": next_img_id,
                        "segmentation": seg_out,
                        "bbox": [round(gbx1, 2), round(gby1, 2), round(gbw, 2), round(gbh, 2)],
                        "area": round(total_scaled_area, 2),
                    }
                )
                next_ann_id += 1

            new_images.append(
                {
                    **img_rec,
                    "id": next_img_id,
                    "file_name": global_name,
                    "width": gw,
                    "height": gh,
                }
            )
            new_annotations.extend(global_anns)
            if global_anns:
                positive_tiles += 1
            else:
                kept_empty_tiles += 1
            next_img_id += 1

            # Recortes SAHI em resolução nativa para detalhes finos (trincas, corrosão, bicheiras)
            empty_candidates: list[tuple[int, int, int, int]] = []
            for ty1 in ys:
                for tx1 in xs:
                    tx2 = min(w, tx1 + tile_size)
                    ty2 = min(h, ty1 + tile_size)
                    tile_anns: list[dict[str, Any]] = []

                    for ann in orig_anns:
                        clipped_polys: list[list[float]] = []
                        total_area = 0.0
                        all_x: list[float] = []
                        all_y: list[float] = []
                        for poly in ann.get("segmentation") or []:
                            if not isinstance(poly, list):
                                continue
                            res = _clip_polygon_to_tile(poly, tx1, ty1, tx2, ty2)
                            if res is None:
                                continue
                            cpoly, _cbbox, carea = res
                            clipped_polys.append(cpoly)
                            total_area += carea
                            all_x.extend(cpoly[0::2])
                            all_y.extend(cpoly[1::2])
                        if not clipped_polys or not all_x:
                            continue
                        bx1, by1 = min(all_x), min(all_y)
                        bw, bh = max(all_x) - bx1, max(all_y) - by1
                        tile_anns.append(
                            {
                                **ann,
                                "id": next_ann_id,
                                "image_id": next_img_id,
                                "segmentation": clipped_polys,
                                "bbox": [round(bx1, 2), round(by1, 2), round(bw, 2), round(bh, 2)],
                                "area": round(total_area, 2),
                            }
                        )
                        next_ann_id += 1

                    if tile_anns:
                        tname = f"{Path(fname).stem}_t_{tx1}_{ty1}.jpg"
                        tpath = output_images_dir / tname
                        if not tpath.exists():
                            im_rgb.crop((tx1, ty1, tx2, ty2)).save(tpath, quality=92)
                        new_images.append(
                            {
                                **img_rec,
                                "id": next_img_id,
                                "file_name": tname,
                                "width": tx2 - tx1,
                                "height": ty2 - ty1,
                                "is_negative_verified": False,
                            }
                        )
                        new_annotations.extend(tile_anns)
                        positive_tiles += 1
                        next_img_id += 1
                    elif img_rec.get("is_negative_verified", False):
                        empty_candidates.append((tx1, ty1, tx2, ty2))

            # Mantém fração controlada de tiles saudáveis verificados (evita desbalanceamento)
            if empty_candidates:
                rng.shuffle(empty_candidates)
                allowed_empty = max(
                    0, int(positive_tiles * max_empty_tile_ratio) - kept_empty_tiles
                )
                for tx1, ty1, tx2, ty2 in empty_candidates[: min(2, max(1, allowed_empty))]:
                    if kept_empty_tiles >= max(10, int(max(1, positive_tiles) * max_empty_tile_ratio)):
                        break
                    tname = f"{Path(fname).stem}_neg_{tx1}_{ty1}.jpg"
                    tpath = output_images_dir / tname
                    if not tpath.exists():
                        im_rgb.crop((tx1, ty1, tx2, ty2)).save(tpath, quality=90)
                    new_images.append(
                        {
                            **img_rec,
                            "id": next_img_id,
                            "file_name": tname,
                            "width": tx2 - tx1,
                            "height": ty2 - ty1,
                            "is_negative_verified": True,
                        }
                    )
                    kept_empty_tiles += 1
                    next_img_id += 1

    out_coco = {
        "info": {
            **coco.get("info", {}),
            "sahi_tiled": True,
            "tile_size": tile_size,
            "overlap": overlap,
        },
        "licenses": coco.get("licenses", []),
        "categories": coco.get("categories", []),
        "images": new_images,
        "annotations": new_annotations,
    }
    output_json.write_text(json.dumps(out_coco, ensure_ascii=False), encoding="utf-8")
    return {
        "source_images": len(coco.get("images", [])),
        "tiled_source_images": tiled_source_count,
        "output_images": len(new_images),
        "output_annotations": len(new_annotations),
        "positive_tiles": positive_tiles,
        "empty_tiles": kept_empty_tiles,
    }
