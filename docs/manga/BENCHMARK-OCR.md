# Benchmark de OCR

## Protocolo executado

O corpus sintético está em `tests/manga-browser.mjs`. São cinco imagens de 800 × 930 geradas por Canvas e uma página vazia. Inglês inclui fala sobre fundo claro e legenda sobre textura escura. Japonês e os dois chineses usam colunas verticais, e coreano usa texto horizontal. A referência é o texto usado para desenhar as imagens. O CER é a distância de edição por pontos de código, depois de NFKC, minúsculas e remoção de espaços e pontuação. O teste retém o OCR bruto no JSON. A unidade é a página com falas concatenadas em ordem.

| Origem | Regiões antes / depois | Erros / referência antes | Erros / referência depois | Tempo até conclusão antes / depois |
| --- | ---: | ---: | ---: | ---: |
| Inglês | 2 / 2 | 0 / 38 | 0 / 38 | 3.726 / 3.829 ms |
| Japonês | 1 / 1 | 0 / 10 | 0 / 10 | 4.719 / 4.306 ms |
| Chinês simplificado | 1 / 1 | 0 / 6 | 0 / 6 | 4.438 / 4.310 ms |
| Chinês tradicional | 1 / 1 | 0 / 6 | 0 / 6 | 4.163 / 4.180 ms |
| Coreano | 1 / 1 | 0 / 10 | 0 / 10 | 4.115 / 4.104 ms |

O total normalizado foi **0 erros em 70 caracteres** nas duas versões. Houve uma execução por versão para este comparativo. Os tempos incluem OCR, tradução, cache e interface, desde o clique até conclusão. Eles são observações descritivas, sem estimativa de ganho sustentado, RAM ou VRAM. Modelos públicos locais, Chrome 159.0.8154.113 em modo padrão do teste com GPU desabilitada no lançamento, Node 24.14.1, Windows x64, Ryzen 5 5600GT e 16,96 GB de RAM instalada conforme o sistema.

A revisão também testa a seleção automática em página sintética que contém japonês e inglês, ausência de texto, ambiguidade Han, e o caso de fragmento na borda por caixas sintéticas. Para o caso misto, após falha inicial, até dois recortes verticais duvidosos ganharam uma leitura japonesa dedicada nos perfis equilibrado e alto. A prova de navegador observou os dois idiomas nas respectivas falas. A prova de emenda unitária mede a associação geométrica e não substitui uma tira anotada com inferência real.

## Como reproduzir

- Disponibilize o conjunto local de pesos do catálogo em `MANGA_ASSETS`. Os arquivos usam as chaves do catálogo, substituindo cada `/` por `-`. O teste valida a integridade e bloqueia HTTP externo quando essa variável está definida.
- Defina `MANGA_METRICS` como caminho absoluto de um JSON no ambiente de teste e execute `npm run test:manga`. `MANGA_SCREENSHOT` pode apontar para um prefixo de saída sem extensão. Para repetir na baseline, copie esse mesmo harness para uma cópia isolada de `c707be1` e execute com `-- --baseline`.
- Em corpus maior, separe páginas de desenvolvimento e validação. Faça associação um a um das caixas por IoU, registre recall, precisão, CER bruto e normalizado, WER para escritos adequados, inserções, omissões, erros de ordem e percentis por dispositivo. Inclua vertical, furigana, fontes decorativas, inclinação, curvatura, compressão, balões irregulares e texto sobre arte. Esses cenários extrapolam a amostra atual.

## Candidatos

| Candidato | Evidência pública | Próxima prova |
| --- | --- | --- |
| Manga OCR | Modelo japonês Apache-2.0, binário PyTorch de cerca de 444 MB. | Mesmo recorte, CER por categoria e paridade de tokenizer/encoder/decoder no navegador. [Ficha](https://huggingface.co/kha-white/manga-ocr-base) |
| Comic Text Detector | Código GPL v3 e ONNX de cerca de 95 MB na release beta-0.3. Licença do peso específico ainda em aberto. | Objetos, linhas e máscara contra detecção atual, com geometria e perfis fixos. [Projeto](https://github.com/dmMaze/comic-text-detector) · [Release](https://github.com/zyddnys/manga-image-translator/releases/tag/beta-0.3) |
| PaddleOCR | Pipeline oficial com detecção e reconhecimento configuráveis. | Fixar o subconjunto de modelos por escrita, revisar operadores e runtime de navegador, licenciar e medir o artefato de cada variante. [Documentação](https://www.paddleocr.ai/main/en/version3.x/pipeline_usage/OCR.html) |

Manga/Image Translator e BallonsTranslator são referências de orquestração e revisão local. As rotas do Vault permaneceram em Tesseract.js Core e dicionários existentes. [Manga/Image Translator](https://github.com/zyddnys/manga-image-translator) · [BallonsTranslator](https://github.com/dmMaze/BallonsTranslator).
