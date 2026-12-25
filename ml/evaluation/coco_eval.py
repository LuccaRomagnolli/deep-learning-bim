"""Avaliador COCO-Seg real para segmentação de instâncias, Recall/F2 crítico e calibração ECE."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

import numpy as np

from ml.evaluation.calibration import TemperatureScaler
from ml.evaluation.quality_gate import ModelMetrics


@dataclass
class PredictionRecord:
    """Predição normalizada de uma instância para avaliação COCO e calibração."""

    image_id: int
    category_id: int
    score: float
    bbox_xywh: tuple[float, float, float, float]
    mask: np.ndarray | None = None  # bool/uint8 (H, W)
    mask_rle: dict[str, Any] | None = None  # COCO RLE compacto (evita OOM em 4K)


def _box_iou_xywh(
    a: tuple[float, float, float, float],
    b: tuple[float, float, float, float],
) -> float:
    ax1, ay1, aw, ah = a
    bx1, by1, bw, bh = b
    ax2, ay2 = ax1 + max(0.0, aw), ay1 + max(0.0, ah)
    bx2, by2 = bx1 + max(0.0, bw), by1 + max(0.0, bh)

    ix1 = max(ax1, bx1)
    iy1 = max(ay1, by1)
    ix2 = min(ax2, bx2)
    iy2 = min(ay2, by2)
    inter = max(0.0, ix2 - ix1) * max(0.0, iy2 - iy1)
    if inter <= 0.0:
        return 0.0
    union = max(0.0, aw) * max(0.0, ah) + max(0.0, bw) * max(0.0, bh) - inter
    return float(inter / union) if union > 0.0 else 0.0


def _polygon_to_mask(segmentation: Any, height: int, width: int) -> np.ndarray | None:
    """Converte polígono COCO [[x1,y1,...]] ou RLE em máscara booleana (H, W)."""
    if segmentation is None or height <= 0 or width <= 0:
        return None
    try:
        from pycocotools import mask as mask_utils  # type: ignore[import-not-found]

        if isinstance(segmentation, list) and segmentation:
            rles = mask_utils.frPyObjects(segmentation, height, width)
            rle = mask_utils.merge(rles)
            return np.asarray(mask_utils.decode(rle), dtype=bool)
        if isinstance(segmentation, dict) and "counts" in segmentation:
            return np.asarray(mask_utils.decode(segmentation), dtype=bool)
    except Exception:
        pass

    # Fallback leve via Pillow caso pycocotools não esteja instalado no ambiente
    if isinstance(segmentation, list) and segmentation:
        try:
            from PIL import Image, ImageDraw

            canvas = Image.new("L", (width, height), 0)
            draw = ImageDraw.Draw(canvas)
            for poly in segmentation:
                if isinstance(poly, list) and len(poly) >= 6:
                    pts = [(float(poly[i]), float(poly[i + 1])) for i in range(0, len(poly) - 1, 2)]
                    draw.polygon(pts, fill=1)
            return np.asarray(canvas, dtype=bool)
        except Exception:
            return None
    return None


def _mask_iou(m1: np.ndarray, m2: np.ndarray) -> float:
    if m1.shape != m2.shape:
        return 0.0
    inter = np.logical_and(m1, m2).sum()
    if inter == 0:
        return 0.0
    union = np.logical_or(m1, m2).sum()
    return float(inter / union) if union > 0 else 0.0


def _compute_ap_101(recalls: np.ndarray, precisions: np.ndarray) -> float:
    """Interpolação COCO de 101 pontos de recall."""
    if recalls.size == 0:
        return 0.0
    mrec = np.concatenate(([0.0], recalls, [1.0]))
    mpre = np.concatenate(([1.0], precisions, [0.0]))
    for i in range(mpre.size - 1, 0, -1):
        mpre[i - 1] = max(mpre[i - 1], mpre[i])
    recall_thresholds = np.linspace(0.0, 1.0, 101)
    ap_vals = []
    for t in recall_thresholds:
        inds = np.where(mrec >= t)[0]
        ap_vals.append(float(mpre[inds[0]]) if inds.size > 0 else 0.0)
    return float(np.mean(ap_vals))


def _evaluate_ap_numpy(
    gt_coco: dict[str, Any],
    predictions: list[PredictionRecord],
    iou_thresholds: list[float],
    use_masks: bool,
) -> tuple[float, float, dict[int, float]]:
    """Calcula AP@50, AP@50:95 e AP@50 por categoria usando matching guloso estilo COCO."""
    img_dims = {
        int(im["id"]): (int(im.get("height", 0)), int(im.get("width", 0)))
        for im in gt_coco.get("images", [])
    }
    gt_by_cat_img: dict[tuple[int, int], list[dict[str, Any]]] = {}
    gt_count_by_cat: dict[int, int] = {}

    for ann in gt_coco.get("annotations", []):
        if int(ann.get("iscrowd", 0)) == 1:
            continue
        cat_id = int(ann["category_id"])
        img_id = int(ann["image_id"])
        h, w = img_dims.get(img_id, (0, 0))
        entry: dict[str, Any] = {
            "bbox": tuple(float(v) for v in ann["bbox"][:4]),
            "mask": _polygon_to_mask(ann.get("segmentation"), h, w) if use_masks else None,
        }
        gt_by_cat_img.setdefault((cat_id, img_id), []).append(entry)
        gt_count_by_cat[cat_id] = gt_count_by_cat.get(cat_id, 0) + 1

    preds_by_cat: dict[int, list[PredictionRecord]] = {}
    for pred in predictions:
        preds_by_cat.setdefault(pred.category_id, []).append(pred)

    active_cats = sorted(gt_count_by_cat.keys())
    if not active_cats:
        return 0.0, 0.0, {}

    ap_matrix = np.zeros((len(iou_thresholds), len(active_cats)), dtype=np.float64)
    ap50_by_cat: dict[int, float] = {}

    for c_idx, cat_id in enumerate(active_cats):
        cat_preds = sorted(preds_by_cat.get(cat_id, []), key=lambda p: p.score, reverse=True)
        total_gt = gt_count_by_cat[cat_id]
        if not cat_preds or total_gt == 0:
            ap50_by_cat[cat_id] = 0.0
            continue

        for t_idx, iou_thr in enumerate(iou_thresholds):
            matched_gt: dict[tuple[int, int], list[bool]] = {
                (cat_id, img_id): [False] * len(gts)
                for (c, img_id), gts in gt_by_cat_img.items()
                if c == cat_id
            }
            tp = np.zeros(len(cat_preds), dtype=np.float64)
            fp = np.zeros(len(cat_preds), dtype=np.float64)

            for p_idx, pred in enumerate(cat_preds):
                gts = gt_by_cat_img.get((cat_id, pred.image_id), [])
                best_iou = 0.0
                best_g_idx = -1
                flags = matched_gt.get((cat_id, pred.image_id), [])
                for g_idx, gt in enumerate(gts):
                    if flags[g_idx]:
                        continue
                    if use_masks and pred.mask is not None and gt["mask"] is not None:
                        iou = _mask_iou(pred.mask, gt["mask"])
                    else:
                        iou = _box_iou_xywh(pred.bbox_xywh, gt["bbox"])
                    if iou > best_iou:
                        best_iou = iou
                        best_g_idx = g_idx
                if best_iou >= iou_thr and best_g_idx >= 0:
                    tp[p_idx] = 1.0
                    flags[best_g_idx] = True
                else:
                    fp[p_idx] = 1.0

            cum_tp = np.cumsum(tp)
            cum_fp = np.cumsum(fp)
            recalls = cum_tp / float(total_gt)
            precisions = cum_tp / np.maximum(cum_tp + cum_fp, 1e-12)
            ap_val = _compute_ap_101(recalls, precisions)
            ap_matrix[t_idx, c_idx] = ap_val
            if abs(iou_thr - 0.50) < 1e-6:
                ap50_by_cat[cat_id] = round(ap_val, 4)

    map50 = float(np.mean(ap_matrix[0])) if ap_matrix.size else 0.0
    map50_95 = float(np.mean(ap_matrix)) if ap_matrix.size else 0.0
    return map50, map50_95, ap50_by_cat


def _try_pycocotools_eval(
    gt_coco: dict[str, Any],
    predictions: list[PredictionRecord],
) -> tuple[float, float, float, dict[int, float]] | None:
    """Usa pycocotools oficial (COCOeval) quando disponível; retorna None caso contrário."""
    try:
        from pycocotools import mask as mask_utils  # type: ignore[import-not-found]
        from pycocotools.coco import COCO  # type: ignore[import-not-found]
        from pycocotools.cocoeval import COCOeval  # type: ignore[import-not-found]
    except ImportError:
        return None

    if not predictions or not gt_coco.get("annotations"):
        return (0.0, 0.0, 0.0, {})

    coco_gt = COCO()
    coco_gt.dataset = gt_coco
    coco_gt.createIndex()

    bbox_dts: list[dict[str, Any]] = []
    segm_dts: list[dict[str, Any]] = []
    for pred in predictions:
        base = {
            "image_id": int(pred.image_id),
            "category_id": int(pred.category_id),
            "bbox": [float(v) for v in pred.bbox_xywh],
            "score": float(pred.score),
        }
        bbox_dts.append(base)
        if pred.mask_rle is not None:
            segm_item = dict(base)
            segm_item["segmentation"] = pred.mask_rle
            segm_dts.append(segm_item)
        elif pred.mask is not None:
            rle = mask_utils.encode(np.asfortranarray(pred.mask.astype(np.uint8)))
            rle["counts"] = rle["counts"].decode("utf-8")
            segm_item = dict(base)
            segm_item["segmentation"] = rle
            segm_dts.append(segm_item)

    coco_dt_box = coco_gt.loadRes(bbox_dts)
    eval_box = COCOeval(coco_gt, coco_dt_box, "bbox")
    eval_box.evaluate()
    eval_box.accumulate()
    eval_box.summarize()
    map50_box = max(0.0, float(eval_box.stats[1]))

    per_cat_ap50: dict[int, float] = {}
    if segm_dts:
        coco_dt_segm = coco_gt.loadRes(segm_dts)
        eval_segm = COCOeval(coco_gt, coco_dt_segm, "segm")
        eval_segm.evaluate()
        eval_segm.accumulate()
        eval_segm.summarize()
        map50_95_mask = max(0.0, float(eval_segm.stats[0]))
        map50_mask = max(0.0, float(eval_segm.stats[1]))
        precision = eval_segm.eval["precision"]  # [T, R, K, A, M]
        cat_ids = eval_segm.params.catIds
        for k_idx, cat_id in enumerate(cat_ids):
            vals = precision[0, :, k_idx, 0, -1]
            valid = vals[vals > -1]
            if valid.size > 0:
                per_cat_ap50[int(cat_id)] = round(float(np.mean(valid)), 4)
    else:
        map50_mask = map50_box
        map50_95_mask = max(0.0, float(eval_box.stats[0]))

    return (map50_mask, map50_95_mask, map50_box, per_cat_ap50)


def _apply_class_nms(
    predictions: list[PredictionRecord],
    iou_threshold: float = 0.55,
) -> list[PredictionRecord]:
    """Suprime queries duplicadas da mesma classe/imagem (alinhado ao pós-processamento ONNX)."""
    by_img_cat: dict[tuple[int, int], list[PredictionRecord]] = {}
    for pred in predictions:
        by_img_cat.setdefault((pred.image_id, pred.category_id), []).append(pred)

    kept: list[PredictionRecord] = []
    for preds in by_img_cat.values():
        ordered = sorted(preds, key=lambda p: p.score, reverse=True)
        selected: list[PredictionRecord] = []
        for cand in ordered:
            if all(_box_iou_xywh(cand.bbox_xywh, prev.bbox_xywh) < iou_threshold for prev in selected):
                selected.append(cand)
        kept.extend(selected)
    return kept


def evaluate_coco_predictions(
    gt_coco: dict[str, Any],
    predictions: list[PredictionRecord],
    critical_cat_ids: set[int],
    cat_id_to_code: dict[int, str],
    latencies_ms: list[float],
    golden_set_iaa_iou: float = 0.80,
    healthy_fp_threshold: float = 0.50,
    iou_match_threshold: float = 0.50,
    nms_iou_threshold: float = 0.55,
) -> tuple[ModelMetrics, float, dict[str, Any]]:
    """Executa avaliação COCO real, Recall/F2 em classes críticas, FPR saudável e Temperature Scaling.

    Retorna `(ModelMetrics, calibrated_temperature, details_dict)`.
    """
    if nms_iou_threshold > 0.0 and predictions:
        predictions = _apply_class_nms(predictions, iou_threshold=nms_iou_threshold)
    iou_grid = [round(0.50 + 0.05 * i, 2) for i in range(10)]
    coco_res = _try_pycocotools_eval(gt_coco, predictions)
    backend = "pycocotools"
    if coco_res is not None:
        map50_mask, map50_95_mask, map50_box, per_cat_ap50 = coco_res
    else:
        backend = "numpy_coco_fallback"
        map50_box, _, _ = _evaluate_ap_numpy(gt_coco, predictions, iou_grid, use_masks=False)
        has_masks = any(p.mask is not None for p in predictions)
        map50_mask, map50_95_mask, per_cat_ap50 = _evaluate_ap_numpy(
            gt_coco, predictions, iou_grid, use_masks=has_masks
        )

    # Matching por instância (IoU >= 0.50) para Recall/F2 críticos e pares (prob, is_tp) da calibração
    gt_by_img: dict[int, list[dict[str, Any]]] = {}
    for ann in gt_coco.get("annotations", []):
        if int(ann.get("iscrowd", 0)) == 1:
            continue
        gt_by_img.setdefault(int(ann["image_id"]), []).append(ann)

    preds_by_img: dict[int, list[PredictionRecord]] = {}
    for pred in predictions:
        preds_by_img.setdefault(pred.image_id, []).append(pred)

    # FPR em superfícies saudáveis (imagens com 0 anotações GT)
    healthy_total = 0
    healthy_fp = 0
    for im in gt_coco.get("images", []):
        im_id = int(im["id"])
        if not gt_by_img.get(im_id):
            healthy_total += 1
            im_preds = preds_by_img.get(im_id, [])
            if any(p.score >= healthy_fp_threshold for p in im_preds):
                healthy_fp += 1
    healthy_fpr = round(healthy_fp / max(1, healthy_total), 4)

    # Varredura de threshold para otimizar F2 em classes críticas (conforme train_rfdetr_seg.yaml)
    best_crit_thr = 0.25
    best_crit_f2 = -1.0
    best_crit_recall = 0.0
    best_crit_precision = 0.0
    total_crit_gt = sum(
        1
        for anns in gt_by_img.values()
        for a in anns
        if int(a["category_id"]) in critical_cat_ids
    )

    for thr in np.linspace(0.10, 0.70, 13):
        tp_c = 0
        fp_c = 0
        for im_id, im_preds in preds_by_img.items():
            gts_c = [
                a for a in gt_by_img.get(im_id, []) if int(a["category_id"]) in critical_cat_ids
            ]
            used = [False] * len(gts_c)
            filtered = sorted(
                [p for p in im_preds if p.category_id in critical_cat_ids and p.score >= float(thr)],
                key=lambda x: x.score,
                reverse=True,
            )
            for p in filtered:
                best_iou = 0.0
                best_idx = -1
                for idx, g in enumerate(gts_c):
                    if used[idx] or int(g["category_id"]) != p.category_id:
                        continue
                    iou = _box_iou_xywh(p.bbox_xywh, tuple(float(v) for v in g["bbox"][:4]))
                    if iou > best_iou:
                        best_iou = iou
                        best_idx = idx
                if best_iou >= iou_match_threshold and best_idx >= 0:
                    used[best_idx] = True
                    tp_c += 1
                else:
                    fp_c += 1
        rec = tp_c / max(1, total_crit_gt)
        prec = tp_c / max(1, tp_c + fp_c)
        f2 = (5.0 * prec * rec) / max(1e-12, 4.0 * prec + rec)
        if f2 > best_crit_f2:
            best_crit_f2 = f2
            best_crit_recall = rec
            best_crit_precision = prec
            best_crit_thr = float(round(float(thr), 2))

    # Pares (prob, is_tp) em todas as classes (threshold >= 0.20) para Temperature Scaling real
    y_probs: list[float] = []
    y_true: list[int] = []
    for im_id, im_preds in preds_by_img.items():
        gts = gt_by_img.get(im_id, [])
        used = [False] * len(gts)
        for p in sorted(im_preds, key=lambda x: x.score, reverse=True):
            if p.score < 0.20:
                continue
            best_iou = 0.0
            best_idx = -1
            for idx, g in enumerate(gts):
                if used[idx] or int(g["category_id"]) != p.category_id:
                    continue
                iou = _box_iou_xywh(p.bbox_xywh, tuple(float(v) for v in g["bbox"][:4]))
                if iou > best_iou:
                    best_iou = iou
                    best_idx = idx
            is_tp = 1 if (best_iou >= iou_match_threshold and best_idx >= 0) else 0
            if is_tp:
                used[best_idx] = True
            y_probs.append(float(p.score))
            y_true.append(is_tp)

    temperature = 1.0
    ece_before = 0.0
    ece_after = 0.0
    if len(y_probs) >= 20 and len(set(y_true)) == 2:
        p_arr = np.clip(np.array(y_probs, dtype=np.float64), 1e-5, 1.0 - 1e-5)
        logits = np.log(p_arr / (1.0 - p_arr))
        cal_res = TemperatureScaler().fit(logits, np.array(y_true, dtype=np.int32))
        temperature = round(float(cal_res.temperature), 4)
        ece_before = round(float(cal_res.ece_before), 4)
        ece_after = round(float(cal_res.ece_after), 4)

    p95_ms = round(float(np.percentile(latencies_ms, 95)) if latencies_ms else 120.0, 2)
    per_class_named = {
        cat_id_to_code.get(cid, str(cid)): ap for cid, ap in sorted(per_cat_ap50.items())
    }

    metrics = ModelMetrics(
        map50_mask=round(min(1.0, max(0.0, map50_mask)), 4),
        map50_95_mask=round(min(1.0, max(0.0, map50_95_mask)), 4),
        map50_box=round(min(1.0, max(0.0, map50_box)), 4),
        critical_recall=round(min(1.0, max(0.0, best_crit_recall)), 4),
        critical_f2=round(min(1.0, max(0.0, max(0.0, best_crit_f2))), 4),
        healthy_fpr=healthy_fpr,
        ece=ece_after,
        golden_set_iaa_iou=golden_set_iaa_iou,
        latency_p95_ms=max(0.1, p95_ms),
        per_class_ap50_mask=per_class_named,
    )
    details = {
        "eval_backend": backend,
        "total_images": len(gt_coco.get("images", [])),
        "total_predictions": len(predictions),
        "healthy_images": healthy_total,
        "healthy_false_positives": healthy_fp,
        "critical_gt_instances": total_crit_gt,
        "optimal_critical_threshold": best_crit_thr,
        "critical_precision_at_optimal_thr": round(best_crit_precision, 4),
        "calibration_samples": len(y_probs),
        "ece_before": ece_before,
        "ece_after": ece_after,
        "temperature": temperature,
    }
    return metrics, temperature, details
