# Protocolo de Coleta Proprietária Brasileira (Acabamentos, Pisos, Pinturas e Esquadrias)

Este guia padroniza a coleta de campo, rotulagem poligonal e dupla revisão (IAA) para criar um dataset proprietário de altíssima confiabilidade voltado à realidade construtiva brasileira (**ABNT NBR 15575** e **ABNT NBR 16747**).

---

## 1. Por que a coleta proprietária é essencial?

Datasets públicos internacionais (`dacl10k`, `Concrete Crack Seg`, `SDNET2018`, `StructDamage`) cobrem muito bem concreto estrutural, trincas e corrosão, mas possuem cobertura quase zero para:

| Código Taxonomia | Patologia Brasileira | Meta Mínima (v2.0) | Exemplos típicos em obra / pós-entrega |
| :--- | :--- | :---: | :--- |
| `paint_blistering_peeling` | Bolhas / Descascamento de Pintura | ≥ 150 | Bolhas por umidade ascendente, saponificação, descascamento em massa corrida |
| `plaster_detachment` | Descolamento / Esfarelamento de Reboco | ≥ 150 | Estufamento de argamassa, desplacamento em fachada/parede interna |
| `tile_detachment_crack` | Cerâmica / Revestimento Solto ou Trincado | ≥ 150 | Placas soltas, estufadas, fissuradas em pisos, porcelanatos, banheiros e fachadas |
| `grout_sealant_failure` | Falha de Rejunte / Selante / Junta | ≥ 150 | Rejunte esfarelado, silicone ressecado/descolado em esquadrias, contramarcos e juntas |
| `constructive_defect_exec` | Falha Construtiva / Execução Inadequada | ≥ 150 | Desnível de contrapiso, desaprumo, degrau de acabamento, instalação fora de norma |
| `surface_stain_dirt` | Escorrimento / Sujidade Superficial | ≥ 150 | Manchas de escorrimento em peitoris, pingadeiras e fachadas sem proteção |

---

## 2. Regras de Captura em Campo (Anti-Viés e Pre-flight QC)

1. **Identificação da Obra (`site_id`) obrigatória**: use um código único por empreendimento (ex.: `OBRA-SP-2026-RES-ALFA`). O Data Engine **nunca** mistura fotos do mesmo `site_id` entre treino, validação e teste (anti-leakage).
2. **Distância e Escala**:
   - **Foto de detalhe (0,5 m – 1,5 m)** perpendicular à superfície (ângulo < 25°) para segmentação precisa de polígonos finos.
   - **Resolução mínima**: ≥ 1024×768 px (fotos < 512 px são reprovadas automaticamente no Pre-flight QC).
3. **Iluminação e Nitidez**:
   - Evite flash estourando porcelanato brilhante (`overexposed`) ou contraluz de janela.
   - Mantenha variância Laplaciana ≥ 65 (QC verde no app).
4. **Hard Negatives Saudáveis (obrigatório ≥ 20% do lote)**:
   - Fotografe superfícies **saudáveis que confundem modelos**: juntas de dilatação limpas, veios naturais de mármore/porcelanato, textura projetada/grafiato, sombras de esquadrias, marcas de fôrma intactas e rejuntes íntegros.
   - No app, marque qualquer detecção falsa nessas fotos como **Falso Positivo** + **Elegível para Active Learning**. Na exportação (`export-hitl`), a foto vira automaticamente um `is_negative_verified: true`.

---

## 3. Fluxo no App Cloud Run → Google Drive → Colab

1. **Captura & Anotação Manual**:
   - Na aba **Inspeção 2D**, clique em **Desenhar Polígono (Coleta BR)** sobre a foto para contornar qualquer defeito de acabamento que o modelo ainda não conheça, escolha a classe oficial e salve.
   - Revise cada achado com **Matriz GUT (NBR 16747)** e mantenha marcado **Elegível para Active Learning**.
2. **Exportação do Lote**:
   - Abra a aba **Coleta BR & Active Learning**, acompanhe a barra de progresso por classe e clique em:
     - **Baixar Pacote COCO-Seg (.zip)** → suba para `MyDrive/deep-learning-bim/02_annotations_staging/`.
     - ou **Exportar Lote HITL (.json)** → converta localmente ou no Colab com:
       ```bash
       python -m ml.data_engine.cli export-hitl \
         --bundle-json hitl_bundle.json \
         --output-dir data/proprietary_batch_01
       ```
3. **Dupla Revisão Obrigatória (IAA — Inter-Annotator Agreement)**:
   - Para o **Golden Test Set** (`03_curated_datasets/golden_test_set_v1/`) e amostras de alta criticidade, 2 engenheiros revisam independentemente o mesmo subconjunto (15%–20% das fotos).
   - Rode a auditoria automática:
     ```bash
     python -m ml.data_engine.cli audit-iaa \
       --annotator-a revisao_eng_a.json \
       --annotator-b revisao_eng_b.json
     ```
   - **Critério de aprovação**: `mean_matched_mask_iou >= 0.75` e `cohen_kappa >= 0.80`. Divergências são arbitradas antes de entrar no release `v2.0.0`.
