"""Split estratificado anti-leakage agrupado por obra (site_id) e cluster perceptual."""

from __future__ import annotations

import random
from collections import Counter
from typing import Any

from pydantic import BaseModel, Field


class SplitSummary(BaseModel):
    train_images: int
    val_images: int
    test_images: int
    train_groups: int
    val_groups: int
    test_groups: int
    leakage_verified_zero: bool
    class_distribution: dict[str, dict[int, int]] = Field(default_factory=dict)


def _group_key(image: dict[str, Any]) -> str:
    """Chave de agrupamento: prioriza site_id/building_id e dedup_group_id para impedir leakage."""
    site = image.get("site_id") or image.get("building_id")
    dedup = image.get("dedup_group_id")
    if site and dedup:
        # Se houver dedup_group entre obras (ex: foto duplicada), unimos via union-find externo;
        # aqui combinamos garantindo que toda a obra fique no mesmo split.
        return f"site::{site}"
    if site:
        return f"site::{site}"
    if dedup:
        return f"dedup::{dedup}"
    return f"img::{image['id']}"


def stratified_group_split(
    coco_data: dict[str, Any],
    train_ratio: float = 0.70,
    val_ratio: float = 0.15,
    test_ratio: float = 0.15,
    seed: int = 42,
) -> tuple[dict[str, dict[str, Any]], SplitSummary]:
    """Divide dataset COCO em train/val/test sem vazamento entre obras ou clusters visuais.

    Usa algoritmo guloso estratificado sobre grupos (obras + componentes conexos de deduplicação),
    alocando primeiro os grupos com classes mais raras para preservar representatividade.
    """
    if abs((train_ratio + val_ratio + test_ratio) - 1.0) > 1e-6:
        raise ValueError("train_ratio + val_ratio + test_ratio deve somar 1.0")

    images: list[dict[str, Any]] = coco_data.get("images", [])
    annotations: list[dict[str, Any]] = coco_data.get("annotations", [])
    categories = coco_data.get("categories", [])

    # Union-Find para unir imagens que compartilham site_id OU dedup_group_id
    parent: dict[int, int] = {img["id"]: img["id"] for img in images}

    def find(x: int) -> int:
        while parent[x] != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x

    def union(a: int, b: int) -> None:
        ra, rb = find(a), find(b)
        if ra != rb:
            parent[rb] = ra

    by_site: dict[str, list[int]] = {}
    by_dedup: dict[str, list[int]] = {}
    for img in images:
        iid = img["id"]
        site = img.get("site_id") or img.get("building_id")
        if site:
            by_site.setdefault(str(site), []).append(iid)
        dedup = img.get("dedup_group_id")
        if dedup:
            by_dedup.setdefault(str(dedup), []).append(iid)

    for bucket in list(by_site.values()) + list(by_dedup.values()):
        for i in range(1, len(bucket)):
            union(bucket[0], bucket[i])

    # Agrupa imagens por componente conexo
    group_images: dict[int, list[dict[str, Any]]] = {}
    for img in images:
        group_images.setdefault(find(img["id"]), []).append(img)

    anns_by_img: dict[int, list[dict[str, Any]]] = {}
    global_class_counts: Counter[int] = Counter()
    for ann in annotations:
        anns_by_img.setdefault(ann["image_id"], []).append(ann)
        global_class_counts[ann["category_id"]] += 1

    group_class_counts: dict[int, Counter[int]] = {}
    for gid, g_imgs in group_images.items():
        c: Counter[int] = Counter()
        for img in g_imgs:
            for ann in anns_by_img.get(img["id"], []):
                c[ann["category_id"]] += 1
        group_class_counts[gid] = c

    rng = random.Random(seed)
    group_ids = list(group_images.keys())
    rng.shuffle(group_ids)

    # Ordena grupos colocando primeiro os que contêm classes mais raras e maior tamanho
    def rarity_sort_key(gid: int) -> tuple[int, int]:
        counts = group_class_counts[gid]
        rarest = min((global_class_counts[cid] for cid in counts), default=10**9)
        return (rarest, -len(group_images[gid]))

    group_ids.sort(key=rarity_sort_key)

    ratios = {"train": train_ratio, "val": val_ratio, "test": test_ratio}
    total_imgs = len(images)
    target_imgs = {k: total_imgs * r for k, r in ratios.items()}
    target_class = {
        split: {cid: cnt * r for cid, cnt in global_class_counts.items()}
        for split, r in ratios.items()
    }

    assigned_groups: dict[str, list[int]] = {"train": [], "val": [], "test": []}
    split_img_counts: dict[str, int] = {"train": 0, "val": 0, "test": 0}
    split_class_counts: dict[str, Counter[int]] = {
        "train": Counter(),
        "val": Counter(),
        "test": Counter(),
    }

    for gid in group_ids:
        g_size = len(group_images[gid])
        g_cls = group_class_counts[gid]

        best_split = "train"
        best_score = -1e18
        for split in ("train", "val", "test"):
            if ratios[split] <= 0:
                continue
            # Déficit proporcional de classes + déficit proporcional de imagens
            cls_need = 0.0
            for cid, cnt in g_cls.items():
                denom = max(target_class[split].get(cid, 1.0), 1.0)
                cls_need += ((target_class[split].get(cid, 0.0) - split_class_counts[split][cid]) / denom) * cnt
            img_denom = max(target_imgs[split], 1.0)
            img_need = (target_imgs[split] - split_img_counts[split]) / img_denom
            score = cls_need * 2.0 + img_need * max(1.0, g_size / 2.0)
            if score > best_score:
                best_score = score
                best_split = split

        assigned_groups[best_split].append(gid)
        split_img_counts[best_split] += g_size
        split_class_counts[best_split].update(g_cls)

    splits_coco: dict[str, dict[str, Any]] = {}
    site_sets: dict[str, set[str]] = {}
    dedup_sets: dict[str, set[str]] = {}

    for split in ("train", "val", "test"):
        s_imgs: list[dict[str, Any]] = []
        s_anns: list[dict[str, Any]] = []
        s_sites: set[str] = set()
        s_dedups: set[str] = set()
        for gid in assigned_groups[split]:
            for img in group_images[gid]:
                s_imgs.append(img)
                s_anns.extend(anns_by_img.get(img["id"], []))
                site = img.get("site_id") or img.get("building_id")
                if site:
                    s_sites.add(str(site))
                if img.get("dedup_group_id"):
                    s_dedups.add(str(img["dedup_group_id"]))
        site_sets[split] = s_sites
        dedup_sets[split] = s_dedups
        splits_coco[split] = {
            "info": coco_data.get("info", {}),
            "licenses": coco_data.get("licenses", []),
            "categories": categories,
            "images": s_imgs,
            "annotations": s_anns,
        }

    # Verificação formal de zero leakage entre pares de splits
    pairs = [("train", "val"), ("train", "test"), ("val", "test")]
    leakage_free = all(
        site_sets[a].isdisjoint(site_sets[b]) and dedup_sets[a].isdisjoint(dedup_sets[b])
        for a, b in pairs
    )

    summary = SplitSummary(
        train_images=len(splits_coco["train"]["images"]),
        val_images=len(splits_coco["val"]["images"]),
        test_images=len(splits_coco["test"]["images"]),
        train_groups=len(assigned_groups["train"]),
        val_groups=len(assigned_groups["val"]),
        test_groups=len(assigned_groups["test"]),
        leakage_verified_zero=leakage_free,
        class_distribution={
            split: dict(split_class_counts[split]) for split in ("train", "val", "test")
        },
    )
    return splits_coco, summary
