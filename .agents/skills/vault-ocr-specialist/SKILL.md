---
name: vault-ocr-specialist
description: "Investiga detecção, segmentação, ordem de leitura e reconhecimento de texto no OCR local do leitor de mangás do Vault. Ative para balões omitidos, texto vertical, confiança incorreta, regiões duplicadas ou troca de dados e modos do Tesseract."
---

# OCR do Vault

1. Reproduza a página com fixture sintética ou material autorizado. Registre idioma, modo de qualidade, resolução original e faixa de pixels. Compare o resultado antes da tradução.
2. Isole a falha entre imagem decodificada, caixa detectada, recorte, reconhecimento e ordem final. Inspecione o par `text-detector.js` e `ocr-engine.js` para reconhecer a fronteira. Examine `image-preprocessor.js` antes de alterar escalas, faixas ou polaridade.
3. Mude uma variável por vez. Compare contra o pipeline atual, com corpus e configuração iguais, e revise os casos que passam a falhar. Separe horizontais, verticais, fundos desenhados, páginas sem texto e textos cruzando faixas.
4. Use o [protocolo de diagnóstico](references/diagnostico.md) para detalhes da ligação Tesseract e métricas. Se trocar dados ou binários, aplique a verificação de licenças e versões da skill de dependências antes de baixar ou recomendar a troca.

## Limites e conclusão

OCR entrega regiões, transcrição, ordem e incerteza. Se o original reconhecido está correto e o sentido se perde depois, a investigação pertence à tradução. Conclua com a etapa em que a perda ocorre, fixtures, diferença medida na cobertura ou no erro de transcrição, custo p95 quando a amostra o permite e casos pendentes. Diferencie resultado de inferência real e resultado de teste de código.
