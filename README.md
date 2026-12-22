# deep-learning-bim

Plataforma escalável de **Deep Learning para Inspeção Predial e BIM** voltada à detecção e **segmentação de instâncias** de patologias estruturais, problemas construtivos, falhas de acabamento e degradação, com foco rigoroso em **confiabilidade científica** e vínculo opcional a elementos **BIM/IFC (BCF)**.

## Arquitetura do Monorepo

- `configs/` — Taxonomia oficial v1 (`taxonomy.yaml`), registro de datasets públicos/proprietários (`datasets_registry.yaml`), Quality Gates (`quality_gates.yaml`) e hiperparâmetros de treino (`train_rfdetr_seg.yaml`).
- `ml/data_engine/` — Pipeline Data-Centric: QC de imagem (nitidez/exposição), deduplicação exata (`SHA-256`) e perceptual (`dHash`), validação rigorosa COCO-Seg + *Hard Negatives*, split anti-leakage por `site_id`, empacotamento em shards `.tar` para Google Drive (1 TB) e auditoria de concordância inter-anotadores (IAA).
- `ml/training/`, `ml/evaluation/`, `ml/export/` — Treino portável (`RF-DETR-Seg` **Apache 2.0** + adapter pluggable), calibração pós-treino (*Temperature Scaling* + ECE), Quality Gate de promoção com geração de **Model Card**, wrapper de auditoria de rótulos e exportação **ONNX**.
- `services/api/` — Backend escalável **FastAPI + SQLAlchemy (PostgreSQL / SQLite)** com Pre-flight Image QC, motor de inferência desacoplado (ONNX Runtime + SAHI tiling), 3 zonas de decisão (`confirmed`, `needs_review`, `rejected`), fluxo **Human-in-the-Loop (HITL)** e exportador **BCF (`.bcfzip`)**.
- `apps/web/` — Aplicativo **Web / PWA (Next.js + TypeScript + Tailwind)** responsivo para vistoria em campo e revisão técnica com Canvas interativo de máscaras, vínculo BIM/IFC e painel de confiabilidade.
- `notebooks/` & `scripts/` — Pipeline pronto para **Google Colab Pro/Pro+** e **Cloud GPU (RunPod/GCP)** sincronizado com **Google Drive (1 TB)**.

## Início Rápido (Local)

### 1. Backend + ML Data Engine (Python 3.12 + `uv`)
```bash
uv venv && source .venv/bin/activate
uv pip install -e ".[api,dev]"
uv run pytest tests/ -v
uv run uvicorn services.api.app.main:app --reload --port 8000
```

### 2. Web App / PWA (Next.js)
```bash
cd apps/web
npm install
npm run dev
```

### 3. Docker Compose (PostgreSQL + Redis + API + Web)
```bash
docker compose -f infra/docker-compose.yml up --build
```

## Documentação Complementar
- [Manual de Rotulagem Rigorosa](docs/labeling_guidelines.md)
- [Configuração Google Drive (1 TB) + DVC + Shards](docs/google_drive_setup.md)
