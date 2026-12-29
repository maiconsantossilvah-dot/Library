# Benchmark de tradução

## Comparação feita

O mesmo corpus e os mesmos pesos q8 foram usados na baseline e na versão atual. O teste confere traduções esperadas por padrões mínimos e guarda a saída real. O glossário e as correções ficam desativados na captura das amostras. Todas as saídas abaixo foram iguais nas duas execuções.

| Origem | Rota efetiva | Saída na fixture |
| --- | --- | --- |
| Inglês | en → pt-BR | Olá, meu amigo! Como vai? · Muito obrigado! |
| Japonês | ja → en → pt-BR | Olá. Como vai? |
| Chinês simplificado | zh → en → pt-BR | Como vai? Obrigado. |
| Chinês tradicional | zh → en → pt-BR | Como vai? Obrigado. |
| Coreano | ko → en → pt-BR | Olá, obrigado! |

Os tempos comparáveis, ambiente e métricas de OCR estão no [benchmark de OCR](BENCHMARK-OCR.md). O teste determinístico com saídas controladas verificou ordem, falas mistas, alteração de números, tradução vazia, repetição de texto em balões diferentes e glossário. Isso prova os contratos, mas não mede naturalidade narrativa. A amostra real confirma que essas cinco traduções sobreviveram à mudança. Os testes editoriais de fidelidade, naturalidade e coerência permanecem inconclusivos sem corpus maior e revisão bilíngue independente.

## Rotas estudadas

- **Marian atual.** Helsinki-NLP ja-en, ko-en e en-ROMANCE declaram Apache-2.0. A ficha de zh-en declara Apache-2.0 ou CC BY 4.0, e o guia do Vault conserva a atribuição CC BY. O código fixa conversões Xenova e integra q8 em Transformers.js 3.8.1 com WASM e WebGPU. Os modelos atuais foram os únicos executados. [Inventário](../manga-translator.md) · [ONNX Runtime Web](https://onnxruntime.ai/docs/tutorials/web/ep-webgpu.html).
- **M2M100 418M.** Ficha original MIT. A conversão Xenova publica ONNX para Transformers.js. Candidato para rotas diretas entre idiomas do corpus, sujeito à verificação de pt-BR em comparação ao português geral e à auditoria da conversão utilizada. A API de listagem de arquivos devolveu 429 na consulta de tamanhos. Medidas de RAM, VRAM, bytes da variante e paridade ficam em aberto. [Original](https://huggingface.co/facebook/m2m100_418M) · [Conversão](https://huggingface.co/Xenova/m2m100_418M).
- **NLLB 200 distilled 600M.** Ficha CC BY-NC 4.0. Pode servir como comparação acadêmica, com termos e finalidade revistos antes de distribuição. Compatibilidade com o runtime e custos do perfil móvel ficam em aberto. [Ficha](https://huggingface.co/facebook/nllb-200-distilled-600M).
- **MADLAD-400 3B MT.** Ficha Apache-2.0. Avaliação opcional em runtime local isolado se uma variante quantizada, CPU/GPU e memória disponível forem confirmadas. A escolha de um runtime teria impacto substancial e requer evidência e autorização. [Ficha](https://huggingface.co/google/madlad400-3b-mt).

## Avaliação linguística futura

Use balões sintéticos ou autorizados com transcrição fixa, referência PT-BR revisada e pares de exemplos para humor, ironia, pronomes, honoríficos, gênero indeterminado, nomes, números e negações. Separe teste de tradução pura do pipeline com OCR. Para cada condição, mantenha o ID da fala e compare contagem, vazios, duplicatas, ordem e fidelidade. Faça comparação cega com a mesma entrada entre rotas diretas, pivô e modelos que aceitam contexto.

Classifique erro crítico quando muda significado central, grave quando prejudica compreensão, moderado quando afeta naturalidade e leve para estilo. Fase editorial deve avaliar fidelidade 30%, naturalidade 20%, OCR 20%, coerência 15%, integração visual 10% e desempenho 5%. Privacidade, licenças, custo e integridade são restrições à escolha. Portanto, os dados atuais não recebem nota ponderada. Reforge `eval-code` orientou verificações determinísticas, e revisão humana fica como condição para resultado editorial.
