# Configuração do Google Drive (1 TB) com DVC, Shards e Treino GPU

Este guia explica como usar seu **Google Drive (1 TB)** como *Data Lake* versionado e escalável sem sofrer com lentidão de I/O durante o treinamento no **Google Colab Pro/Pro+** ou em **Cloud GPU (RunPod / GCP)**.

## 1. Estrutura de Pastas no Google Drive

Crie a pasta raiz `deep-learning-bim` no seu Google Drive com a seguinte hierarquia:

```text
MyDrive/deep-learning-bim/
├── 01_raw_sources/          # Datasets públicos originais + proprietary_batches/
├── 02_annotations_staging/  # Exportações Label Studio / CVAT / revisões HITL
├── 03_curated_datasets/     # Releases COCO-Seg auditadas + golden_test_set_v1/
├── 04_training_shards/      # Arquivos .tar (~500 MB) + manifest.json (SHA-256)
├── 05_dvc_storage/          # Pasta destino do remote DVC (copie o Folder ID da URL)
└── 06_models_and_reports/   # Checkpoints, pesos ONNX, calibradores e Model Cards
```

## 2. Configurar DVC com Google Drive

```bash
uv pip install -e ".[train]"
dvc init
dvc remote add -d gdrive_1tb gdrive://<SEU_FOLDER_ID_DE_05_DVC_STORAGE>
# Recomendado: use seu próprio OAuth Client ID no Google Cloud Console para evitar limites compartilhados
dvc remote modify gdrive_1tb gdrive_client_id "<CLIENT_ID>"
dvc remote modify gdrive_1tb gdrive_client_secret "<CLIENT_SECRET>"
```

Para versionar uma release curada:
```bash
python -m ml.data_engine.cli pack-shards \
  --coco-dir data/curated/v1.0.0 \
  --output-dir data/shards/v1.0.0 \
  --shard-size-mb 500

dvc add data/shards/v1.0.0
git add data/shards/v1.0.0.dvc .gitignore
git commit -m "data: release v1.0.0 curated pathology shards"
dvc push
```

## 3. Regra de Ouro para Treino Rápido (Colab / RunPod)

> **Nunca** treine lendo dezenas de milhares de arquivos `.jpg` soltos direto de `/content/drive/MyDrive/...`.

Use o script `scripts/sync_gdrive.sh` ou o notebook `notebooks/colab_train_pipeline.ipynb`:
1. Copia os arquivos `.tar` (poucos arquivos grandes = velocidade máxima no Drive/rclone) para o disco NVMe local (`/content/nvme_cache` ou `/workspace/nvme_cache`).
2. Verifica automaticamente o hash **SHA-256** de cada shard via `verify-shards`.
3. Extrai no SSD local em segundos e executa o treino com `num_workers >= 4`.
4. Salva checkpoints incrementais a cada N épocas de volta em `06_models_and_reports/checkpoints/` no Drive.
