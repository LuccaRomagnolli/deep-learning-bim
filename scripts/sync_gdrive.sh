#!/usr/bin/env bash
set -euo pipefail

# Sincronização rápida entre Google Drive (1 TB) e cache NVMe local (Colab / RunPod / Workstation)
# Uso:
#   ./scripts/sync_gdrive.sh pull-shards v1.0.0 data/nvme_cache/v1.0.0
#   ./scripts/sync_gdrive.sh push-shards v1.0.0 data/shards/v1.0.0

ACTION="${1:-}"
VERSION="${2:-v1.0.0}"
TARGET_DIR="${3:-data/nvme_cache/${VERSION}}"
RCLONE_REMOTE="${RCLONE_REMOTE:-gdrive:deep-learning-bim}"

if [[ -z "${ACTION}" ]]; then
  echo "Uso: $0 <pull-shards|push-shards> <versao> [diretorio_local]"
  exit 1
fi

if ! command -v rclone >/dev/null 2>&1; then
  echo "ERRO: rclone não encontrado. Instale com: curl https://rclone.org/install.sh | sudo bash"
  exit 1
fi

case "${ACTION}" in
  pull-shards)
    SHARDS_TMP="/tmp/dl_bim_shards_${VERSION}"
    mkdir -p "${SHARDS_TMP}" "${TARGET_DIR}"
    echo "[1/3] Baixando shards .tar do Google Drive (${RCLONE_REMOTE}/04_training_shards/${VERSION})..."
    rclone copy "${RCLONE_REMOTE}/04_training_shards/${VERSION}" "${SHARDS_TMP}" --transfers=8 --progress
    echo "[2/3] Verificando integridade SHA-256..."
    python3 -m ml.data_engine.cli verify-shards --shards-dir "${SHARDS_TMP}"
    echo "[3/3] Extraindo shards para NVMe local (${TARGET_DIR})..."
    python3 -m ml.data_engine.cli extract-shards --shards-dir "${SHARDS_TMP}" --dest-dir "${TARGET_DIR}"
    echo "Concluído com sucesso!"
    ;;
  push-shards)
    echo "[1/2] Verificando integridade local antes do upload..."
    python3 -m ml.data_engine.cli verify-shards --shards-dir "${TARGET_DIR}"
    echo "[2/2] Enviando shards para Google Drive (${RCLONE_REMOTE}/04_training_shards/${VERSION})..."
    rclone copy "${TARGET_DIR}" "${RCLONE_REMOTE}/04_training_shards/${VERSION}" --transfers=4 --progress
    echo "Upload concluído!"
    ;;
  *)
    echo "Ação inválida: ${ACTION}. Use pull-shards ou push-shards."
    exit 1
    ;;
esac
