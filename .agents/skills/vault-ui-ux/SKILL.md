---
name: vault-ui-ux
description: Projeta e revisa interações e acessibilidade da interface web do Vault. Use para navegação em abas e pastas, paginação e estado da estante, atividades, diálogos, responsividade, modos de leitor, tela cheia, foco, teclado, temas e feedback visual.
---

# Interface e experiência de uso do Vault

1. Identifique o fluxo e o contexto do usuário. Leia o HTML, o módulo que coordena eventos e o estado e as folhas CSS que determinam a cascata. Use a linguagem visual, controles e rótulos em português do Vault.
2. Mapeie estado ativo, origem da navegação, retorno, foco, scroll e persistência. Valide a ação no painel certo, inclusive ao alternar abas, navegar para fora de uma pasta ou abrir o leitor em outra janela ou viewport quando o projeto oferecer o fluxo.
3. Preserve convenções da interface. Abra Atividades automaticamente somente quando um erro exigir o painel e por ação explícita quando o usuário quiser consultar o histórico. Na estante, preserve a paginação de 25 mangás e a posição ao retornar. No leitor, a troca de fullscreen deve preservar o ponto de leitura.
4. Use controles nativos com nome acessível, indicadores de foco, estados atualizados e ordem de teclado previsível. Coordene Escape com a pilha de modais e fullscreen. Trate fechamento e falha de APIs de navegador e recupere foco no ponto de entrada quando aplicável.
5. Valide no navegador em viewport ampla e estreita, usando mouse e teclado. Exercite estados de carregamento, lista vazia, erro, tema/contraste e zoom conforme o fluxo. Registre dimensões, navegador e sequência reproduzível.

## Entrega e limites

- Conclua quando a interação for verificável pela entrada normal, o retorno preservar contexto e o teste refletir as mudanças e as regressões relevantes.
- Use `vault-image-processing` para nitidez, orientação e recorte de mídia, `vault-performance` para medições e `vault-testing` para desenho da suíte. Preserve padrões e comportamentos existentes fora do fluxo solicitado.

Abra [pontos de entrada e verificação](references/interface.md) quando o fluxo envolver catálogo, leitor ou modais.
