# Alterações do tradutor de mangás

- `modules/manga-translator/{text-detector,ocr-engine,worker,engine-client}.js`. Detecção automática passa a usar evidência discriminante, histórico anterior limitado e agrupamento preservando balões estrangeiros. OCR usa geometria para comparar duplicatas na faixa e dá preferência a uma leitura integral na emenda.
- `modules/manga-translator/{translation-engine,translation-cache,index,catalog}.js`. Sinalização de saídas problemáticas, preservação da associação de falas, gravação de correções em transação e isolamento da revisão `layout-2`. A renderização consulta os elementos de imagem montados.
- `modules/manga-translator/{overlay-renderer,translator-ui,translator.css}`, `index.html` e `app.js`. Comparação rápida, glossário temporário, revisão com rótulos de idioma, limite tipográfico e preferência de direção horizontal.
- `sw.js`. Atualização de cache fonte para distribuir a versão em conjunto.
- `tests/{manga-translator.test,manga-browser,library-tabs-browser}.mjs`. Contratos de detecção, correção, tradução, glossário, direção e smoke com medição opcional e pesos locais.
- `docs/manga-translator.md` e os relatórios nesta pasta. Uso, decisões, protocolos e resultados observados.

A estratégia de rollback está em [Arquitetura](ARQUITETURA-TRADUTOR-MANGA.md). Os números e as limitações da comparação estão nos relatórios de [OCR](BENCHMARK-OCR.md) e [tradução](BENCHMARK-TRADUCAO.md).
