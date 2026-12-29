# Auditoria do tradutor de mangás

## Baseline

- Repositório `Library`, branch `main`, revisão `c707be1c838e6c57c2e36c318544997360b1f371`. Havia skills de terceiros e do Vault ainda fora do Git e uma atualização anterior de `docs/vault-engineering-skills.md`. O código de produção partiu da revisão registrada. A busca no repositório não encontrou `AGENTS.md`.
- A suíte inicial passou **110 testes** em Node 24.14.1 com concorrência 2. Uma cópia isolada de HEAD passou o smoke real do Chrome para japonês, chinês simplificado e tradicional, coreano e inglês. O total verificado no catálogo é **514.774.514 bytes**, autorizados pelo usuário e baixados uma vez. O navegador do teste usa páginas sintéticas.
- O leitor já oferecia paginação e modo contínuo, zoom, ajuste à largura, tela cheia, retomada, camada de tradução, toque, revisão de texto, pré-carregamento e cache. O app é estático com esbuild opcional, Web Worker de módulo, IndexedDB e Cache Storage.

| Achado reproduzido | Causa | Evidência de regressão |
| --- | --- | --- |
| Han curto era interpretado como chinês simplificado | `script` votava pela simples presença de Han | Fixtures com Han compartilhado, kana, hangul e chinês distintivo |
| Um fragmento da emenda vencia o balão completo | A ordenação por confiança precedia a deduplicação geométrica | Caixa completa, fragmento mais confiante e outro balão de mesmo texto |
| Uma falha de saída bloqueava todas as falas da página | Inferência invalidava o trabalho inteiro quando o resultado era vazio | Pipeline injetado com uma fala vazia e outras válidas |
| Alterar a versão do cache ocultava traduções corrigidas | `getPage` exigia revisão idêntica, e uma gravação automática substituía a linha | IndexedDB com correção antiga, troca de hash e escrita concorrente |
| Legendas podiam cair abaixo de 4 px | Busca partia de 4 px e aplicava fator redutor na preferência padrão | Teste de fonte e fallback com página sintética |

## Recursos consultados

- Descoberta local nas pastas `.agents/skills`, `~/.agents/skills` e `~/.codex/skills`. Uso de Superpowers Systematic Debugging e Test-Driven Development para reprodução prévia, Reforge AI Evals `eval-code` para contratos determinísticos e UI/UX Pro Max para consulta local a legibilidade, contraste e foco.
- Skills do Vault consultadas para as decisões de implementação. `vault-testing`, `vault-manga-region-detection`, `vault-manga-ocr-benchmark`, `vault-manga-dialogue-consistency` e `vault-manga-reader-typesetting`. A matriz de testes e os mapas dos ZIPs foram usados como cookbooks locais.
- Impeccable e ImageTrans foram localizados. Impeccable depende de um motor externo para execução, e ImageTrans pressupõe seu aplicativo e um pipeline que o Vault não executa. O trabalho usa o Playwright e as ferramentas do projeto. A pesquisa oficial de PaddleOCR integrou a comparação de candidatos. [PaddleOCR](https://www.paddleocr.ai/main/en/version3.x/pipeline_usage/OCR.html) · [Playwright](https://playwright.dev/docs/browser-contexts).

Veja [arquitetura](ARQUITETURA-TRADUTOR-MANGA.md), [OCR](BENCHMARK-OCR.md), [tradução](BENCHMARK-TRADUCAO.md) e [mudanças](CHANGELOG-TRADUTOR-MANGA.md).

## Verificação da entrega

- `npm test` passou **115 testes**. `npm run check`, `npm run build` e o servidor local em fonte foram verificados com as dependências existentes.
- A tentativa de `npm ci --offline --ignore-scripts` em pasta isolada parou porque a instalação global do npm não encontra `minipass-pipeline`. As versões instaladas de esbuild, Playwright Core, jsdom, fake-indexeddb e axe-core correspondem ao lockfile. A instalação limpa permanece pendente.
- O Chromium validou o fluxo em fonte e no build em `/Library/`. O smoke de abas e leitor no build também verificou a direção horizontal e a preservação da página em tela cheia. O smoke de tradução validou inferência com os pesos reutilizados, cache frio e aquecido, falha offline, pausa, página mista e correções.
- A execução adicional de `npm run test:manga -- --dist --gpu` passou e registrou carregamentos em WebGPU e WebAssembly. O dado indica os provedores observados durante o smoke, sem medir o tempo de cada provedor ou atribuir a ele cada saída.
- As capturas desktop e mobile foram geradas antes e depois no mesmo corpus sintético. Estão disponíveis como os pares `vault-antes-*.png` e `vault-depois-*.png` na entrega.
