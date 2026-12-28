# Matriz de comandos

| Alvo | Comando a partir da raiz | Evidência |
| --- | --- | --- |
| Suíte Node | `npm test` | Testes do frontend e do backend. |
| Teste focal | `node --test tests/library-tabs.test.mjs` | Modelo de estado das abas sem navegador. Troque pelo arquivo do fluxo em investigação. |
| Backend | `npm run backend:test` | OAuth simulado, estado, sessão e persistência local de teste. |
| Sintaxe | `npm run check` | Arquivos explicitamente listados em `package.json`. Use `node --check caminho` para outros módulos. |
| Estante e leitor | `npm run test:tabs` | Teste Playwright Core em fonte e Chromium instalado, sem conexão Drive real. Use `npm run build` seguido de `npm run test:tabs -- --dist` para o build. |
| Publicação | `node --test tests/static-publishing.test.mjs` | Contratos de arquivos, caminhos e Service Worker. |
| Tradução local | `node --test tests/manga-translator.test.mjs` | Unidades e fixtures leves definidas no teste. Use `npm run test:manga` apenas após verificar a disponibilidade de assets e a autorização de downloads. |

Para smoke de tradução, leia as opções reais de `tests/manga-browser.mjs`, inclusive `MANGA_ASSETS` e `--gpu` quando aplicável. O teste atual pode preencher caches por downloads após o consentimento simulado. Para um teste offline, confirme antes que o conjunto completo esteja disponível e valide os bloqueios de requisição. Informe a rota e registre a opção de GPU separadamente do provider efetivamente observado. Execute o teste completo somente com política de rede explícita para impedir downloads inesperados.

Para UI, confira os asserts e as limitações de `tests/accessibility.test.mjs`, em particular o que depende de layout e renderização. Use contexto limpo no navegador, seletores por função/nome quando representarem o contrato e traces temporários apenas com fixtures. [Node test runner](https://nodejs.org/api/test.html) · [Contextos Playwright](https://playwright.dev/docs/browser-contexts) · [Playwright Trace Viewer](https://playwright.dev/docs/trace-viewer).
