# Roadmap do tradutor de mangás

| Fase | Resultado desta entrega | Condição para ampliar |
| --- | --- | --- |
| 0 · Baseline | Contratos analisados, fontes verificadas e smoke real em cinco idiomas | Ampliar corpus anotado por gênero e estilo |
| 1 · Correções críticas | Correções manuais protegidas, saídas inválidas isoladas e deduplicação de fragmentos | Verificar edições simultâneas em navegador real com mais de um perfil |
| 2 · OCR e idioma | Evidência de escrita, recuo em Han ambíguo e reconhecimento complementar de balões | Rodar OCR alternativo com recortes pareados após validar licença, runtime e peso |
| 3 · Linguística | Glossário na camada, associação por fala e sinalizações determinísticas | Comparar rotas diretas e contexto por página com revisão bilíngue |
| 4 · Visual | Fallback reversível em caixas pequenas, quebras intencionais e comparação | Testar máscara/inpainting com arte anotada e prova de preservação de textura |
| 5 · Leitor | Direção horizontal reversível, comparação na barra e revisão por idioma | Avaliar spread duplo e edição de caixas com dados de uso |
| 6 · Desempenho | Renderização consulta imagens montadas e reaproveita cache e memoização | Medir percentis, heap, RAM do navegador e GPU em dispositivos representativos |
| 7 · Validação | Suíte Node, Chromium e comparação com pesos fixos | Validação cega com revisores e holdout maior |

Para linguagem, compare primeiro balão isolado com glossário, depois página com identificadores, janela anterior limitada e memória por obra. A memória persistente só se justifica se houver ganho medido, procedência editável, invalidação e isolamento. A evolução do OCR deve separar erro de encontrar uma caixa do erro de lê-la. [Protocolo de OCR](BENCHMARK-OCR.md) · [Protocolo linguístico](BENCHMARK-TRADUCAO.md).
