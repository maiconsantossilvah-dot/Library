---
name: vault-testing
description: Planeja, executa e interpreta testes e regressões do Vault. Use para escolher entre Node, jsdom, IndexedDB simulado e navegador Chromium, reproduzir falhas de testes, validar fonte e build ou verificar cenários de abas, catálogo, Drive simulado, leitor e tradução.
---

# Testes do Vault

1. Escreva o comportamento observável e cubra o ponto de entrada usado no Vault. Registre resultado esperado, fixture, preparação, modo de publicação e como identificar a falha. Comece pelo teste existente mais próximo.
2. Use Node para lógica determinística. Use os padrões de jsdom, fake-indexeddb ou backend local para contratos de UI, persistência e OAuth simulados. Reserve navegador real para APIs, foco, paginação, scroll, fullscreen, canvas ou workers que dependem do motor do navegador.
3. Escolha dados sintéticos ou fixtures autorizadas e controle a origem, slots, identidade, cache e ordem de operações. Cubra migração de registros, falha parcial, concorrência, cancelamento ou retry quando o comportamento exigir.
4. Execute primeiro o teste focal. Rode a suíte aplicável quando a mudança atravessar módulos. Confira fonte e build quando imports ESM, Service Worker, workers ou base de publicação estiverem em risco.
5. Registre comando, revisão, ambiente, quantidade de casos, modo, fixture e resultado real. Declare quais integrações foram simuladas. Para falhas intermitentes, preserve o primeiro erro e isole estado, relógio, rede, timeout ou coleta de métricas antes de repetir.

## Entrega e limites

- Acrescente um teste se solicitado, exigido pelo projeto ou necessário para detectar uma regressão específica. Prefira uma asserção de estado observável a temporizações fixas e detalhes internos.
- Use contextos limpos, sem contas e conteúdo privado. Verifique volume de download e assets locais antes de `test:manga`. Peça autorização antes de baixar modelos pesados.
- Encaminhe critérios de acurácia às skills de OCR e tradução e medições de latência e memória a `vault-performance`. Avise sobre resultados parciais quando houver um bloqueio verificável.

Conclua quando o cenário relevante tiver evidência de passagem ou reprodução e as lacunas estiverem registradas. Consulte [matriz de comandos](references/matriz.md) antes de executar cenários de navegador ou tradução.
