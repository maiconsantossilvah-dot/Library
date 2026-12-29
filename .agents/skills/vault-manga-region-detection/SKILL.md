---
name: vault-manga-region-detection
description: Avalia a localização e o agrupamento de falas no Vault usando Comic Text Detector como referência. Use para comparar caixas, linhas, máscaras e ordem na página, ou para investigar balões unidos, texto ausente e duplicatas nas emendas de tiras longas.
---

# Localizar falas em páginas de mangá

1. Anote por página as falas, linhas e ordem esperadas, incluindo ausência de texto e falas iguais em caixas diferentes. Fixe zoom ou tamanho de imagem para as comparações. Use `tilePlan`, `detect`, `recognizedLines` e `ordered` para rastrear onde o Vault perde, une, divide ou repete uma região.
2. Compare uma mudança geométrica por vez. Comece por remapeamento de coordenadas, sobreposição de faixas e agrupamento consistente pela orientação. Se um candidato externo entrar no teste, preserve separadamente os limites do bloco, as linhas e a máscara. Converta tudo para o mesmo sistema de coordenadas antes de medir.
3. Compare precisão e cobertura com associação um a um por IoU e limiar declarado. Registre fragmentos, fusões, duplicação e erros de ordem separadamente. Ao investigar a causa, mantenha o reconhecedor fixo e compare os recortes produzidos.
4. Entregue exemplos comparáveis, custo e uma decisão sobre ajustes no detector atual ou prova isolada de modelo. Para código de produção, mantenha as caixas proporcionais esperadas pelo leitor e verifique cache, revisão manual e fallback.

Leia [geometria, artefatos e fixtures](references/ctd.md) para comparações com o CTD. Para julgar a transcrição de uma caixa correta, use `vault-manga-ocr-benchmark`. Evite introduzir runtime ou pesos no Vault antes de verificar suporte, licença do artefato e benefício medido.
