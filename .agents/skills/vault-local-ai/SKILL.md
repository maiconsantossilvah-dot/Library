---
name: vault-local-ai
description: "Engenharia de inferência local no navegador do Vault. Ative para Workers, Transformers.js, ONNX Runtime Web, WebGPU ou WASM, distribuição verificável de pesos, consentimento de download, execução offline ou cancelamento da inferência."
---

# IA local do Vault

1. Comece em `engine-client.js`, `worker.js` e `assets.js`. Registre navegador, suporte efetivo, modo GPU/WASM, cache e se a falha ocorre no download, inicialização ou inferência.
2. Preserve o fluxo de Blob do leitor e envie ao worker somente o necessário para processar a imagem. Use o catálogo fixado por revisão, autorização de download, verificação de bytes e cache próprio antes de considerar outro carregador.
3. Investigue separadamente adaptador disponível, inicialização do modelo, frase de controle e inferência sob carga. Verifique cancelamento, fallback, descarte da sessão e reabertura. Reserve modelos e instalações pesados para tarefas autorizadas e estime o custo antes de prosseguir.
4. Use [runtime e caches](references/runtime.md) para a matriz local. A skill de dependências verifica licenças e artefatos novos; a skill de desempenho compara as medições em ambientes equivalentes.

## Limites e conclusão

Aqui o foco é execução e distribuição local. Alterações de precisão do OCR ou qualidade semântica da tradução requerem seus conjuntos de avaliação específicos. Conclua com caminho executado de fato, revisão, memória observável, bytes iniciais, tempos separados por etapa e resultado sob falha ou cancelamento. Indique quando uma condição de hardware ou rede ficou sem verificação.
