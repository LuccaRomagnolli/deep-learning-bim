# Manual de Rotulagem Rigorosa — `deep-learning-bim`

Este protocolo garante que todos os exemplos rotulados armazenados no Google Drive sejam consistentes, auditáveis e livres de ruído de anotação.

## 1. Princípios Gerais

1. **Unidade de Divisão (Anti-Leakage):** Toda imagem deve obrigatoriamente carregar `site_id` (identificador da obra/edificação) e `capture_date`. Fotos do mesmo pavimento/parede nunca podem ser divididas entre treino e validação/teste.
2. **Qualidade Mínima de Captura:**
   - Resolução mínima recomendada: `1024x768` px (mínimo absoluto `512x512`).
   - Sem desfoque de movimento severo (`laplacian_variance >= 60`).
   - Enquadramento perpendicular à superfície sempre que possível; se houver referência métrica (fissurômetro ou marcador ArUco), registrar em `metadata.scale_mm_per_px`.
3. **Hard Negatives (Superfícies Saudáveis):**
   - Entre **15% e 25%** de cada lote deve conter fotos de superfícies **sem patologias**, incluindo "falsos amigos" (juntas de dilatação íntegras, rejuntes saudáveis, marcas de fôrma de concreto aparente, sombras lineares, fios/cabos).
   - Essas imagens são marcadas com `is_negative_verified: true` e `annotations: []`.

## 2. Regras de Polígono por Família

### Estrutural & Concreto
- **`crack_structural`**: Contornar a abertura com margem estreita (2–5 px) seguindo toda a extensão contínua. Se a fissura cruzar um desplacamento, anotar ambas as instâncias sem apagar a fissura.
- **`spalling`**: Contornar toda a região onde houve perda de cobrimento/lascamento do concreto.
- **`exposed_rebar`**: Contornar exclusivamente o trecho metálico visível da armadura (pode sobrepor-se ao `spalling`).
- **`rebar_corrosion`**: Contornar barras oxidadas e/ou halo ferruginoso ativo decorrente da corrosão da armadura.
- **`honeycombing`**: Contornar o nicho poroso com agregados graúdos expostos e vazios de concretagem.

### Umidade & Biodeterioração
- **`water_infiltration`**: Contornar a mancha úmida ou aura de percolação; **não** confundir com sombra projetada (verificar continuidade da iluminação).
- **`mold_fungi`**: Contornar colônias escuras/esverdeadas de bolor. Quando houver mofo sobre infiltração, anotar ambos.
- **`efflorescence`**: Contornar apenas depósitos cristalinos/esbranquiçados salinos. Não confundir com respingo de tinta branca ou massa corrida.

### Acabamento & Problemas Construtivos
- **`paint_blistering_peeling`**: Contornar bolhas, descascamentos ou película destacada. Se o reboco sob a tinta também estiver solto/esfarelando, anotar **`plaster_detachment`**.
- **`tile_detachment_crack`**: Contornar a(s) placa(s) trincada(s) ou destacada(s), não a parede inteira.
- **`grout_sealant_failure`**: Contornar o trecho de rejunte falho/ausente ou junta com mastique rompido.

## 3. Protocolo de Dupla Revisão (Golden Test Set & Lotes Críticos)

1. **Anotação Dupla Cega:** 100% do *Golden Test Set* e no mínimo 15% de cada novo lote próprio são anotados independentemente por 2 revisores (ou Engenheiro A + Engenheiro B).
2. **Métrica de Concordância (IAA):** Calculada via `python -m ml.data_engine.cli audit-iaa`:
   - Meta mínima: **Mask IoU médio >= 0.80** e **Concordância de Classe >= 0.90**.
3. **Adjudicação:** Divergências abaixo de `IoU 0.75` ou conflito de classe vão para revisão final por engenheiro sênior antes de entrar no snapshot versionado.
4. **Proibição de Contaminação Licenciária:** Datasets não-comerciais (ex.: `CODEBRIM`, CC-BY-NC-SA) ficam isolados em subpastas separadas e nunca são incluídos nos shards de release comercial do app.
