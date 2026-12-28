---
name: vault-translation-specialist
description: "Avalia e melhora a tradução local de falas do leitor de mangás do Vault após o OCR. Ative para sentido, nomes, tratamento de interlocutores, frases omitidas ou repetidas, pares de idiomas, tradução por pivô e correções manuais."
---

# Tradução do Vault

1. Congele a transcrição de entrada e uma tradução humana de referência para separar erro de OCR de erro de tradução. Registre idioma de origem, destino, rota, revisão e saída de cada trecho.
2. Trace `catalog.js` para a rota, `translation-engine.js` para a segmentação e inferência e `translation-cache.js` para reuso. Se a tradução está correta no registro, investigue a sobreposição em `overlay-renderer.js`.
3. Faça comparações pareadas com o mesmo corpus. Revise fidelidade, fluência, termos, nomes, negações, marcadores de falante, frases perdidas e repetições. Registre latência, quantidade de arquivos ausentes e custo de troca de modelo quando uma rota alternativa for considerada.
4. Antes de mudar modelo, tokenizer ou pesos, confirme a compatibilidade na revisão proposta e verifique a licença da origem e da conversão. Use [rotas e avaliação](references/rotas.md) para reproduzir o comportamento atual.

## Limites e conclusão

Esta skill avalia o texto após o reconhecimento. Para leitura deficiente da imagem, use a skill de OCR. Para dispositivos de execução, downloads e fallback, use a skill de IA local. Termine com exemplos comparáveis, condições da execução, impacto em dados persistidos e qualquer revisão humana ou inferência ainda necessária.
