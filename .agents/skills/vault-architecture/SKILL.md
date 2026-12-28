---
name: vault-architecture
description: "Mapeia a arquitetura do Vault e planeja mudanças que atravessam Biblioteca, IndexedDB, Drive, PWA ou Worker. Ative para localizar fluxos e contratos, desenhar migrações ou escolher onde implementar uma mudança entre módulos."
---

# Arquitetura do Vault

1. Parta da ação do usuário, evento ou rota. Siga a chamada em `app.js` ou `backend/src/index.js` até o módulo que possui o estado, a gravação e a atualização da interface. Confirme com o código quando a documentação descrever uma fase anterior.
2. Localize o contrato que precisa sobreviver à mudança. Identifique formato persistido, escopo de conta, comportamento offline, compatibilidade com backups e limites entre navegador, Drive e Worker. Para cada nova fronteira, justifique quem passa a manter o estado e como a operação se recupera de falhas.
3. Prefira uma alteração reversível no módulo que já possui a regra. Considere dados existentes e rollback antes de propor outro framework, backend ou armazenamento.
4. Use o [mapa dos fluxos](references/mapa.md) quando a tarefa atravessar persistência, publicação, autenticação ou tradução local. Consulte [README do Vault](../../../README.md) para os fluxos do usuário.

## Limites e conclusão

Esta skill entrega decisões e contratos entre módulos. Diagnósticos de OCR, inferência, desempenho e revisão de código cabem às skills responsáveis. Termine com os pontos de entrada verificados, os contratos afetados, a forma de validar cada fronteira e as questões que dependem de acesso externo. Identifique propostas que exigem migração ou publicação para que possam ser autorizadas separadamente.
