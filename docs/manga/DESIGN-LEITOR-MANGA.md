# Design do leitor de mangás

- **Leitura.** Horizontal, vertical, largura, página inteira, tamanho original, zoom e tela cheia continuam usando o leitor existente. Em horizontal, o botão **E → D / D → E** troca a direção das setas físicas e dos botões laterais sem reordenar os arquivos ou mudar a página. A preferência fica neste navegador.
- **Comparação.** Com uma tradução da página disponível, **Ver original** aparece na barra do leitor e alterna a camada sem abrir o painel, baixar pesos ou recalcular OCR.
- **Sobreposição.** A tipografia mantém quebras manuais e mede largura e altura após o balanceamento CSS. O piso de 12 px serve às caixas de tradução, enquanto o painel traz a fala completa em tamanho maior. Quando a caixa é pequena, uma borda indica a tradução ao tocar. O texto integral permanece no nome acessível do botão e no painel.
- **Revisão.** Cada fala identifica seu idioma, a pontuação de OCR e as sinalizações disponíveis. Toque ou use o painel para ler, copiar e corrigir. O valor do OCR serve para triagem. Ele não mede a qualidade semântica.
- **Glossário.** Em **Glossário desta sessão**, cada linha recebe uma regra `termo = substituição`. A regra atua literalmente sobre a tradução exibida no capítulo, preserva correções manuais e expira ao fechar o leitor ou mudar o destino.

A validação usa página sintética com fundo claro e escuro, zoom, mudança de viewport, tela cheia, navegação por teclas e retomada. [CSS Text Level 4](https://www.w3.org/TR/css-text-4/#text-wrap-style) · [WCAG 2.2](https://www.w3.org/TR/WCAG22/).
