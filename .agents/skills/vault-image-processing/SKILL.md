---
name: vault-image-processing
description: Investiga e corrige processamento de imagens do Vault. Use para capa errada ou pouco nítida, orientação EXIF, página retrato ou paisagem, recorte, ordem de decodificação, tamanho de preview, transparência, canvas, bitmap e mapeamento geométrico entre imagem original, tiles e overlays do leitor.
---

# Processamento de imagens do Vault

1. Reproduza com uma imagem sintética ou autorizada. Registre origem, formato, dimensões decodificadas, orientação, alpha e dimensão visual. Identifique se a falha está na seleção, decodificação, recorte, codificação, CSS, cache ou transformação de coordenadas.
2. Rastreie o fluxo real. Para capas, siga seleção em `folder-covers.js`, observação e download em `shelf-cover-previews.js` e desenho em `captureCover` de `video-scenes.js`. Para o leitor, separe a geometria da página do processamento de OCR e do desenho de overlays.
3. Valide onde a orientação EXIF é aplicada para evitar rotação dupla. Derive razão de aspecto das dimensões orientadas, mantenha o original e documente recorte, escala, tamanho, formato de saída e comportamento em caso de falha. Evite ampliar fontes pequenas ou recomprimir um preview quando o Blob original estiver disponível.
4. Respeite cancelamento, deduplicação e limites do pipeline. Libere bitmaps e URLs de objeto conforme a propriedade desses recursos. Mantenha o fallback do navegador e a resolução de imagens vinculadas à conta pelos caminhos autorizados do projeto.
5. Compare retrato, paisagem, imagem rotacionada por EXIF, arquivo pequeno, transparência e falha de decodificação quando aplicável. Para overlays, verifique cantos e caixas de referência sob zoom, scroll e fullscreen conforme o fluxo.

## Entrega e limites

- Conclua com a causa por etapa, o resultado visual e dimensional verificado e evidência de que original, cache e fallback preservam seus contratos.
- Use `vault-ocr-specialist` para decidir binarização e reconhecer texto, `vault-ui-ux` para interação e hierarquia visual e `vault-performance` para medir custo. Isole a verificação com fixtures e evite usar conteúdo ou imagens privadas em relatórios.

Abra [geometria e fixtures](references/geometria.md) para testes de orientação, exportação ou alinhamento.
