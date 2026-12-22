"""Empacotamento e verificação de shards .tar para transferência rápida Google Drive -> NVMe."""

from __future__ import annotations

import hashlib
import json
import tarfile
from datetime import UTC, datetime
from pathlib import Path

from pydantic import BaseModel, Field


class ShardEntry(BaseModel):
    filename: str
    sha256: str
    size_bytes: int
    file_count: int


class ShardManifest(BaseModel):
    dataset_version: str
    created_at: str
    total_files: int
    total_bytes: int
    shards: list[ShardEntry] = Field(default_factory=list)


def _file_sha256(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def pack_dataset_shards(
    source_dir: Path,
    output_dir: Path,
    dataset_version: str = "v1.0.0",
    max_shard_bytes: int = 500 * 1024 * 1024,
) -> ShardManifest:
    """Empacota diretório de dataset curado em shards .tar com manifesto SHA-256."""
    output_dir.mkdir(parents=True, exist_ok=True)
    all_files = sorted(p for p in source_dir.rglob("*") if p.is_file())
    if not all_files:
        raise ValueError(f"Nenhum arquivo encontrado em {source_dir}")

    shards: list[ShardEntry] = []
    shard_idx = 0
    current_files: list[Path] = []
    current_bytes = 0

    def flush_shard(files_batch: list[Path], idx: int) -> ShardEntry:
        shard_name = f"shard_{idx:04d}.tar"
        shard_path = output_dir / shard_name
        with tarfile.open(shard_path, mode="w") as tar:
            for fpath in files_batch:
                tar.add(fpath, arcname=str(fpath.relative_to(source_dir)))
        return ShardEntry(
            filename=shard_name,
            sha256=_file_sha256(shard_path),
            size_bytes=shard_path.stat().st_size,
            file_count=len(files_batch),
        )

    for fpath in all_files:
        fsize = fpath.stat().st_size
        if current_files and (current_bytes + fsize) > max_shard_bytes:
            shards.append(flush_shard(current_files, shard_idx))
            shard_idx += 1
            current_files = []
            current_bytes = 0
        current_files.append(fpath)
        current_bytes += fsize

    if current_files:
        shards.append(flush_shard(current_files, shard_idx))

    manifest = ShardManifest(
        dataset_version=dataset_version,
        created_at=datetime.now(UTC).isoformat(),
        total_files=len(all_files),
        total_bytes=sum(s.size_bytes for s in shards),
        shards=shards,
    )
    (output_dir / "manifest.json").write_text(
        manifest.model_dump_json(indent=2), encoding="utf-8"
    )
    return manifest


def verify_shards(shards_dir: Path) -> tuple[bool, list[str]]:
    """Verifica a integridade SHA-256 de todos os shards listados em manifest.json."""
    manifest_path = shards_dir / "manifest.json"
    if not manifest_path.exists():
        return False, ["manifest.json não encontrado."]

    manifest = ShardManifest.model_validate_json(manifest_path.read_text(encoding="utf-8"))
    errors: list[str] = []
    for entry in manifest.shards:
        spath = shards_dir / entry.filename
        if not spath.exists():
            errors.append(f"Shard ausente: {entry.filename}")
            continue
        actual_hash = _file_sha256(spath)
        if actual_hash != entry.sha256:
            errors.append(
                f"Corrupção detectada em {entry.filename}: esperado {entry.sha256[:12]}, "
                f"obtido {actual_hash[:12]}."
            )
    return len(errors) == 0, errors


def extract_shards(shards_dir: Path, destination_dir: Path) -> int:
    """Valida SHA-256 e extrai todos os shards .tar para o cache local NVMe."""
    ok, errors = verify_shards(shards_dir)
    if not ok:
        raise ValueError("Falha na verificação de integridade dos shards: " + "; ".join(errors))

    manifest = ShardManifest.model_validate(
        json.loads((shards_dir / "manifest.json").read_text(encoding="utf-8"))
    )
    destination_dir.mkdir(parents=True, exist_ok=True)
    extracted = 0
    for entry in manifest.shards:
        with tarfile.open(shards_dir / entry.filename, mode="r") as tar:
            tar.extractall(path=destination_dir, filter="data")
            extracted += entry.file_count
    return extracted
