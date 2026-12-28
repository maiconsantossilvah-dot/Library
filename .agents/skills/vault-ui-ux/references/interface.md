# Pontos de entrada e verificação da interface

- **Cascata.** Confira a ordem dos imports em `styles.css` e regras existentes em `styles/tokens.css`, `styles/interface.css` e `styles/legacy.css`. O tradutor tem CSS adicional em `modules/manga-translator/translator.css`. Examine o resultado no navegador e os breakpoints reais.
- **Catálogo.** Comece em `index.html`, `app.js`, `modules/interface.js`, `modules/library-tab-bar.js` e `modules/library-panes.js`. Teste toolbar e navegação, história por painel, página atual, troca de aba, retorno após abrir item e restore de scroll.
- **Leitor.** Verifique modos paginado e vertical, teclado, zoom e fechamento. Exercite botão de tela cheia e atalho, Escape, saída nativa do navegador, fechamento do leitor e posição da mesma página após cada transição.
- **Acessibilidade.** Use `tests/accessibility.test.mjs` para contratos automatizados existentes. Confirme manualmente resposta ao teclado, contraste real, foco após fechar diálogos e anúncios de estado urgentes com tecnologia assistiva quando o ambiente permitir. [WCAG 2.2](https://www.w3.org/TR/WCAG22/) · [Fullscreen API](https://developer.mozilla.org/en-US/docs/Web/API/Fullscreen_API).
