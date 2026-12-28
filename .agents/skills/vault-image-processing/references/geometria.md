# Geometria e fixtures

| Etapa | Inspeção |
| --- | --- |
| Seleção de capa | Verifique capa manual e regras de seleção e ordenação em `modules/folder-covers.js` e `modules/page-order.js`. Confirme qual origem aparece no cartão antes de avaliar nitidez. |
| Preview da estante | Em `modules/shelf-cover-previews.js`, diferencie URL inicial e upgrade gerado a partir do Blob. Confira `createImageBitmap`, fallback da imagem, observação sob demanda, cache/deduplicação e limpeza. Leia os limites atuais no código antes de propor outra dimensão. |
| Exportação raster | `captureCover` em `modules/video-scenes.js` também serve a outros fluxos. Confira dimensões, recorte, formato realmente retornado, tamanho, transparência e limites de canvas. |
| OCR e overlays | Em `image-preprocessor.js`, `text-detector.js`, `ocr-engine.js` e `overlay-renderer.js`, registre o espaço de cada retângulo, offsets dos tiles e ponto de normalização. Compare coordenadas antes e depois do ajuste à imagem. |

Use `tests/folder-covers.test.mjs` para seleção. O cenário `tests/library-tabs-browser.mjs` cria um JPEG sintético com orientação EXIF 6 e verifica dimensões orientadas, upgrade e cache. Para regressão visual de recorte, use uma figura assimétrica com marcadores nos cantos para detectar rotação, espelhamento ou perda de conteúdo. [createImageBitmap](https://developer.mozilla.org/en-US/docs/Web/API/Window/createImageBitmap) · [OffscreenCanvas](https://developer.mozilla.org/en-US/docs/Web/API/OffscreenCanvas) · [Blob URLs](https://developer.mozilla.org/en-US/docs/Web/URI/Reference/Schemes/blob).
