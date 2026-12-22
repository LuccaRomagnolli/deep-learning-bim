"""Deduplicação exata (SHA-256) e perceptual (dHash) com agrupamento anti-leakage."""

from __future__ import annotations

import hashlib
from pathlib import Path

import numpy as np
from PIL import Image, ImageOps
from pydantic import BaseModel, Field


class ImageSignature(BaseModel):
    path: str
    sha256: str
    dhash_int: int
    dhash_hex: str
    dedup_group_id: str


class DeduplicationReport(BaseModel):
    total_images: int
    exact_duplicate_groups: list[list[str]] = Field(default_factory=list)
    near_duplicate_clusters: list[list[str]] = Field(default_factory=list)
    signatures: list[ImageSignature] = Field(default_factory=list)


def compute_sha256(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 16), b""):
            h.update(chunk)
    return h.hexdigest()


def compute_dhash(path: Path, hash_size: int = 8) -> int:
    """Computa perceptual difference hash (64-bit) robusto a compressão/redimensionamento leve."""
    with Image.open(path) as raw:
        img = ImageOps.exif_transpose(raw).convert("L")
        resized = img.resize((hash_size + 1, hash_size), Image.Resampling.LANCZOS)
        pixels = np.asarray(resized, dtype=np.int16)
    diff = pixels[:, 1:] > pixels[:, :-1]
    bits = diff.flatten()
    value = 0
    for bit in bits:
        value = (value << 1) | int(bit)
    return value


def hamming_distance(hash_a: int, hash_b: int) -> int:
    return (hash_a ^ hash_b).bit_count()


class _UnionFind:
    def __init__(self, n: int) -> None:
        self.parent = list(range(n))

    def find(self, x: int) -> int:
        while self.parent[x] != x:
            self.parent[x] = self.parent[self.parent[x]]
            x = self.parent[x]
        return x

    def union(self, a: int, b: int) -> None:
        ra, rb = self.find(a), self.find(b)
        if ra != rb:
            self.parent[rb] = ra


def deduplicate_images(
    image_paths: list[Path],
    max_hamming_distance: int = 6,
) -> DeduplicationReport:
    """Identifica duplicatas exatas (SHA-256) e clusters perceptuais (dHash) para evitar leakage."""
    n = len(image_paths)
    if n == 0:
        return DeduplicationReport(total_images=0)

    sha_list = [compute_sha256(p) for p in image_paths]
    dhash_list = [compute_dhash(p) for p in image_paths]

    sha_groups: dict[str, list[int]] = {}
    for idx, sha in enumerate(sha_list):
        sha_groups.setdefault(sha, []).append(idx)

    exact_duplicate_groups = [
        [str(image_paths[i]) for i in idxs] for idxs in sha_groups.values() if len(idxs) > 1
    ]

    uf = _UnionFind(n)
    # Une duplicatas exatas e quase-duplicatas perceptuais
    for idxs in sha_groups.values():
        for i in range(1, len(idxs)):
            uf.union(idxs[0], idxs[i])

    for i in range(n):
        hi = dhash_list[i]
        for j in range(i + 1, n):
            if hamming_distance(hi, dhash_list[j]) <= max_hamming_distance:
                uf.union(i, j)

    clusters: dict[int, list[int]] = {}
    for idx in range(n):
        clusters.setdefault(uf.find(idx), []).append(idx)

    near_duplicate_clusters = [
        [str(image_paths[i]) for i in idxs] for idxs in clusters.values() if len(idxs) > 1
    ]

    signatures: list[ImageSignature] = []
    for idx, path in enumerate(image_paths):
        root = uf.find(idx)
        group_id = f"dg_{sha_list[root][:12]}"
        signatures.append(
            ImageSignature(
                path=str(path),
                sha256=sha_list[idx],
                dhash_int=dhash_list[idx],
                dhash_hex=f"{dhash_list[idx]:016x}",
                dedup_group_id=group_id,
            )
        )

    return DeduplicationReport(
        total_images=n,
        exact_duplicate_groups=exact_duplicate_groups,
        near_duplicate_clusters=near_duplicate_clusters,
        signatures=signatures,
    )
