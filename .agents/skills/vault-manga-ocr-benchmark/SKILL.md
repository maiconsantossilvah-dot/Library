---
name: vault-manga-ocr-benchmark
description: Compara o Manga OCR de kha-white com o Tesseract do Vault em recortes japoneses anotados. Use para decidir se vale oferecer um reconhecedor alternativo para texto vertical, furigana ou fundos difíceis e para investigar a viabilidade do modelo no navegador.
---

# Comparar reconhecedores japoneses

1. Use o Tesseract do Vault como referência. Leia `ocr-engine.js` para identificar binarização, opções de qualidade, PSM e os dados `jpn` e `jpn_vert`.
2. Compare os reconhecedores com o mesmo recorte, transcrição esperada e política de normalização. Inclua vertical, horizontal, furigana, fundos difíceis, recortes vazios e escrita fora do japonês. Separe erros na caixa dos erros de leitura. Use `vault-manga-region-detection` quando o recorte for a variável.
3. Guarde a saída bruta e publique CER com e sem a normalização escolhida, além de omissões e texto espúrio. Separe qualidade, custo de inicialização e custo por recorte. Registre as limitações do dispositivo e das amostras de teste.
4. Se a qualidade justificar investigar integração, confirme os artefatos e o fluxo completo de pré-processamento, geração e decodificação na versão do runtime do Vault. Teste WASM, WebGPU, descarte e cancelamento conforme o dispositivo. Preserve o Tesseract para outros idiomas e como fallback até comprovar a alternativa.

Use [o protocolo e o mapa das fontes](references/comparacao.md) antes de preparar um benchmark ou avaliar portabilidade. Esta skill entrega uma decisão baseada em evidência sobre reconhecimento de recortes. A tradução, a escolha das regiões e o fornecimento de modelos ao worker têm validação própria. Solicite autorização para instalar dependências pesadas ou baixar pesos.
