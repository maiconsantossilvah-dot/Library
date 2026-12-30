# Leitura de tiras verticais

Tiras a partir de **1:5** usam a largura disponível no modo **Automático**. A imagem fica centralizada e mantém a proporção. A altura acompanha a imagem inteira e a área de leitura rola na vertical. Nas proporções convencionais, o visualizador preserva o ajuste à tela e o leitor de mangá preserva o ajuste à largura.

## Uso

- O seletor oferece **Automático**, **Ajustar à tela** (chamado **Página inteira** no mangá), **Ajustar à largura**, **Ajustar à altura**, **Tamanho original** e **Leitura vertical contínua**. No mangá, o modo contínuo mostra as páginas da pasta em sequência.
- Em **Preferências de leitura**, ajuste a largura máxima (240 a 2.400 px, padrão de 1.040 px) e a proporção mínima para detectar tiras (1:2 a 1:50). O visualizador de imagens mostra essas opções no painel de informações. Na leitura contínua, o modo se aplica à sessão e cada página pode ter sua própria largura.
- As preferências do navegador seguem esta ordem, da mais geral à mais específica. Todos os arquivos, categoria de proporção, pasta e arquivo. **Herdar preferência** remove o ajuste do escopo selecionado. O limite global define a categoria usada no salvamento. O limite efetivo define como o modo automático exibe aquele arquivo.
- Use o mouse ou `Page Up`, `Page Down`, `Home` e `End` para rolar. Use `+` e `-` para ampliar ou reduzir. A tela cheia começa pelo botão do visualizador ou do leitor. A porcentagem indica o avanço pela área rolável. A última posição é compartilhada entre o visualizador e o leitor no mesmo navegador.

## Diagnóstico e implementação

O visualizador limitava a imagem à altura da área disponível e aplicava zoom via transformação CSS. O leitor de mangá repetia o limite no modo **Página inteira**. O aumento visual não recalculava o ponto de leitura. Algumas imagens legadas também abriam pela prévia redimensionada. A regra compartilhada em `modules/image-reader.js` usa as dimensões naturais e mantém a posição em coordenadas relativas à imagem. `app.js`, `index.html`, `styles.css` e `styles/legacy.css` integram os controles, o arquivo de origem e as áreas roláveis. `sw.js` inclui o módulo no cache offline.

`modules/manga-preloader.js` mantém uma janela de até oito páginas de pré-carregamento e três carregamentos simultâneos por padrão. O descarte considera 48 MiB de dados de imagem retidos pelo pré-carregador do Drive e 32 milhões de pixels estimados. Uma página atual ou explicitamente solicitada pode exceder esses limites. A leitura contínua mantém as dimensões das páginas no documento e conecta as imagens perto da área visível. Ao sair dessa região, libera a URL temporária da imagem. O carregamento especulativo fora da janela pode ser cancelado.

A tradução local já reconhece o texto em faixas sobrepostas de cerca de 14%. Ela converte as detecções em coordenadas da página, elimina duplicatas e usa o worker e o cache existentes. A camada em `modules/manga-translator/translator.css` acompanha a imagem exibida. Ela aparece com o resultado da página concluída, preservando a ordenação das regiões e o contexto de tradução. A priorização das regiões visíveis dentro de uma única imagem foi avaliada e ficou fora desta implementação.

## Comparação

Chrome 159.0.8154.113 em 1.366 × 900, com 702 px de altura medida na área do visualizador. Valores arredondados.

| Imagem sintética       | Largura antes | Largura agora |
| ---------------------- | ------------: | ------------: |
| Quadrada (500 × 500)   |        500 px |        500 px |
| Horizontal (800 × 400) |        800 px |        800 px |
| Retrato (520 × 860)    |      405,1 px |      405,1 px |
| 1:5                    |        134 px |        500 px |
| 1:10                   |         67 px |        500 px |
| 1:25                   |       26,8 px |        500 px |
| 1:50                   |       13,4 px |        600 px |
| PNG de 480 × 32.000    |       10,0 px |        480 px |

Em um capítulo simulado de 100 páginas de 600 × 1.500, abrir a primeira página carregava e retinha os 100 resultados no pré-carregador anterior. A mesma simulação reteve oito com a nova janela. A contagem mede resultados retidos, sem medir a memória real do navegador. As larguras medem legibilidade potencial e aproveitamento da tela, sem medir tempo de processamento.

## Reprodução e limites

```powershell
node --test --test-concurrency=2 tests/*.test.mjs backend/test/*.test.mjs
node scripts/build.mjs
node tests/vertical-reader-browser.mjs --dist
node tests/library-tabs-browser.mjs --dist
$env:MANGA_ASSETS = 'C:/caminho/para/os/modelos-locais'
node tests/manga-browser.mjs --dist --strip
```

O teste do leitor usa imagens sintéticas, inclui uma janela de 390 × 800 e verifica modos, rolagem, zoom, tela cheia, retomada e preferências. O teste de tradução usa os modelos locais para reconhecer dois blocos de texto distantes em um PNG de 600 × 6.000, traduzir para português e verificar a ordem e o alinhamento após zoom, rolagem e redimensionamento. Para repetir a comparação com o código anterior, execute o mesmo teste do leitor com `--baseline` na revisão `abb07f6`.

O navegador ainda decodifica cada imagem exibida como um arquivo inteiro. O leitor preserva os originais e depende dos limites de decodificação e renderização de cada navegador e dispositivo. O PNG de 480 × 32.000 foi verificado no Chrome deste ambiente. A memória de GPU e a taxa de quadros em aparelhos físicos não foram medidas.
