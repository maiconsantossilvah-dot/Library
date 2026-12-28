---
name: vault-performance
description: "Mede e otimiza desempenho do Vault com evidência reproduzível. Ative para lentidão de navegação, travamentos, jank, pressão de memória, excesso de downloads ou comparação de custos de renderização e inferência."
---

# Desempenho do Vault

1. Defina cenário, sintoma observável, métrica e tolerância antes de escolher uma otimização. Localize se o custo está no catálogo, DOM, mídia, transportes ou worker com trace ou marcadores.
2. Compare baseline e mudança sobre o mesmo fixture, navegador, origem, tamanho da janela e estado de cache. Separe arranque frio, cache aquecido, download e inferência. Registre amostras brutas e o que cada métrica cobre.
3. Preserve escopos, ordem, qualidade, retomada de navegação e cancelamento ao reduzir trabalho. Confira a liberação de DOM, URLs Blob, observadores e workers antes de classificar crescimento como vazamento.
4. Use o [protocolo de benchmark](references/benchmark.md). Para o cenário de 50 abas, execute [bench-library.mjs](scripts/bench-library.mjs) a partir da raiz da Library. Para outros cenários, reaproveite a metodologia e medições que correspondam ao sintoma.

## Limites e conclusão

Benchmark compara custos dentro das condições informadas. Decisões de qualidade de OCR ou tradução precisam de critérios próprios. Encerre com medições antes e depois ou baseline claramente identificado, revisão, ambiente, comandos, dispersão, regressões verificadas e limitações de generalização.
