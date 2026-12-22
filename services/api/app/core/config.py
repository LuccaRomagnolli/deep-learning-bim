"""Configurações da API FastAPI carregadas por variáveis de ambiente."""

from __future__ import annotations

from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_prefix="DLBIM_", env_file=".env", extra="ignore")

    app_name: str = "deep-learning-bim API"
    app_version: str = "0.1.0"
    database_url: str = "sqlite+aiosqlite:///./deep_learning_bim.db"
    upload_dir: Path = Path("uploads")
    taxonomy_path: Path | None = None
    model_onnx_path: Path | None = None
    cors_origins: str = "http://localhost:3000,http://127.0.0.1:3000"
    sahi_enabled_above_px: int = 1280
    sahi_tile_size: int = 672
    sahi_overlap_ratio: float = 0.20

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]


settings = Settings()
