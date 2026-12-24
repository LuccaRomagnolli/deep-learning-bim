"""Testes unitários para backup contínuo de checkpoints no Drive e retomada (--resume auto)."""

from __future__ import annotations

import time
from pathlib import Path

import pytest

from ml.training.train import CheckpointDriveSyncer, resolve_resume_checkpoint


def test_checkpoint_drive_syncer_copies_atomically_and_tracks_updates(tmp_path: Path) -> None:
    src = tmp_path / "nvme_run"
    dst = tmp_path / "drive_backup"
    src.mkdir()

    syncer = CheckpointDriveSyncer(source_dir=src, drive_dest_dir=dst, poll_interval_s=0.05)
    syncer.start()
    try:
        ckpt = src / "checkpoint_best_ema.pth"
        ckpt.write_bytes(b"v1-weights")
        time.sleep(0.15)
        assert (dst / "checkpoint_best_ema.pth").read_bytes() == b"v1-weights"
        assert not list(dst.glob("*.tmp"))

        # Atualiza o arquivo com tamanho diferente -> deve re-sincronizar
        ckpt.write_bytes(b"v2-better-weights")
        time.sleep(0.15)
        assert (dst / "checkpoint_best_ema.pth").read_bytes() == b"v2-better-weights"
    finally:
        syncer.stop()

    assert "checkpoint_best_ema.pth" in syncer.synced_files


def test_resolve_resume_checkpoint_auto_prefers_local_then_drive(tmp_path: Path) -> None:
    local_dir = tmp_path / "local"
    drive_dir = tmp_path / "drive"
    local_dir.mkdir()
    drive_dir.mkdir()

    # Nenhum checkpoint ainda -> None
    assert resolve_resume_checkpoint("auto", local_dir, drive_dir) is None

    # Apenas no Drive -> copia para o NVMe local e retorna o caminho local
    (drive_dir / "checkpoint.pth").write_bytes(b"drive-state")
    resumed = resolve_resume_checkpoint("auto", local_dir, drive_dir)
    assert resumed == local_dir / "checkpoint.pth"
    assert resumed.read_bytes() == b"drive-state"

    # Caminho explícito inexistente -> FileNotFoundError
    with pytest.raises(FileNotFoundError):
        resolve_resume_checkpoint(str(tmp_path / "missing.pth"), local_dir, drive_dir)
