# Arquitetura do tradutor de mangás

```text
Imagem do leitor → Blob → pré-processamento em faixas → OCR → regiões ordenadas
                                                             ↓
Camada acessível ← revisão ← IndexedDB ← validação ← tradução por fala e idioma
```

- `index.js` coordena fila, cache, tela e consentimento. `engine-client.js` cria e encerra o worker. A mensagem entrega imagem, dimensões e opções. O worker recebe como pista somente o idioma observado na página anterior da mesma conta na sessão. Resultados já herdados ficam fora dessa cadeia, e páginas futuras ficam fora da consulta.
- `image-preprocessor.js` limita pixels e resolve escala e faixas. `text-detector.js` ordena caixas e prefere a fala inteira quando um fragmento de borda está sobreposto e seu texto está contido no original. A seleção automática usa sinais de escrita, aceita balões estrangeiros independentes da leitura principal e pede seleção manual quando faltam evidências.
- `translation-engine.js` conserva a associação de cada resultado à região de entrada. O agrupamento por etapa e por modelo reaproveita inferências iguais. Japonês, chinês e coreano pivotam pelo inglês quando o destino é português. Resultado vazio ou repetição excessiva em WASM fica com indicação de revisão. A divergência numérica e resultados suspeitos de cópia são sinalizados para revisão humana.
- `translation-cache.js` mantém a chave por conta, imagem, origem, destino e qualidade. Confere hash e versão. Uma linha corrigida da mesma imagem permanece disponível em versões novas. Escritas automáticas preservam correções existentes. Uma edição atualiza somente a região confirmada num único acesso de leitura e gravação no IndexedDB. Alterar fonte, opacidade ou glossário de sessão atualiza a apresentação sem reprocessar a imagem.
- `overlay-renderer.js` posiciona botões por coordenadas proporcionais e mede o texto. Abaixo do limite de legibilidade, a arte fica visível com alvo clicável. O glossário de sessão modifica somente a apresentação, precedido por correções manuais, e o seletor de idiomas conserva escolha manual.

## Rollback

Reverter os arquivos do [changelog](CHANGELOG-TRADUTOR-MANGA.md) em conjunto, mantendo o banco de traduções e de modelos. A versão `layout-2` isola resultados automáticos da anterior. O schema permaneceu igual. Uma versão anterior do app pode deixar de mostrar registros gravados na revisão mais nova até reaplicar a atualização, por isso valide a versão do leitor antes de limpar qualquer cache. Para o app servido em fonte, use uma nova versão do cache do Service Worker ao republicar o rollback. O build usa nomes de assets derivados de conteúdo.
