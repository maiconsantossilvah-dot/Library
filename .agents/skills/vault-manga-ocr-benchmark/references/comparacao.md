# Manga OCR e a linha de base do Vault

## O que o ZIP mostra

`manga_ocr/ocr.py` carrega `kha-white/manga-ocr-base` por Transformers e PyTorch, converte o recorte para cinza e novamente para RGB, gera tokens e devolve uma string. Ele roda uma imagem de exemplo na inicialização. O pós-processamento remove espaços e normaliza reticências e caracteres ASCII/dígitos. Use o resultado bruto do modelo, quando o conseguir capturar, e a saída processada para distinguir erros de normalização. O retorno da API Python vem sem caixas por palavra e sem confiança calibrada por região. A confiança de Tesseract é outra métrica. [Código da revisão enviada](https://github.com/kha-white/manga-ocr/blob/c333b5d36e88d539d6b040b4c4cf90ad5ecd4f69/manga_ocr/ocr.py).

Os arquivos do projeto e a ficha de `kha-white/manga-ocr-base` declaram Apache-2.0. Registre separadamente a licença da conversão escolhida, seu processador/tokenizador e os termos do corpus que você efetivamente usar. As imagens de amostra do ZIP ficam fora das fixtures do Vault. [Licença do código](https://github.com/kha-white/manga-ocr/blob/c333b5d36e88d539d6b040b4c4cf90ad5ecd4f69/LICENSE) · [Ficha dos pesos](https://huggingface.co/kha-white/manga-ocr-base).

A árvore do Hub reportou 444.135.475 bytes para `pytorch_model.bin` na consulta inicial. Esse número descreve o binário de referência em PyTorch. Meça o conjunto completo de arquivos da conversão que o navegador realmente carregaria. [Árvore de artefatos](https://huggingface.co/kha-white/manga-ocr-base/tree/main).

## Protocolo pareado

- Fixe revisão de código e modelo, dispositivo, qualidade do Vault, recortes e lista de referências. Cada recorte deve indicar página, caixa, orientação, presença de furigana e se há realmente texto. Decida de antemão se a leitura das anotações é considerada parte do esperado.
- Calcule CER por categoria. Registre falsos positivos em recortes vazios separadamente, pois o CER não tem denominador nesse conjunto. Revise nomes próprios, caracteres semelhantes, pontuação e trechos inventados. As amostras selecionadas no README upstream servem para demonstração.
- Depois da comparação com caixas anotadas, repita a melhor configuração com os recortes reais do Vault. Separe os dois resultados. Assim, uma melhora em reconhecimento com caixa ideal não encobre perdas do detector.
- Cronometre aquisição inicial dos artefatos, inicialização em cache, primeira inferência e inferência quente. Separe o aquecimento da classe Python da inferência da amostra. Registre mediana, repetições e memória que a ferramenta efetivamente mede.
- Para propor navegador, verifique encoder, decoder, estados de geração quando aplicáveis, tokenizador e processador na versão do Transformers.js do Vault. Anexe um teste de paridade com o pipeline de referência e registre operadores, provider efetivo, tamanhos e fallback. A presença de uma exportação ONNX sozinha deixa a integração pendente. [Transformers.js 3.8.1](https://huggingface.co/docs/transformers.js/v3.8.1/en/index) · [ONNX Runtime Web](https://onnxruntime.ai/docs/tutorials/web/).
