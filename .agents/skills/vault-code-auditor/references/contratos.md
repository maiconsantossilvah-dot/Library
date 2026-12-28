# Contratos de revisão

| Fluxo | Pontos de inspeção | Caminhos de regressão |
| --- | --- | --- |
| Conta e autenticação | `modules/drive-credential-provider.js`, `modules/google-drive.js`, `backend/src/{http,oauth,session,database}.js`, `docs/AUTENTICACAO-PERSISTENTE.md` | Resposta atrasada após trocar de conta, logout e invalidação, cancelamento do OAuth, estado consumido em paralelo, escopo de arquivo e origem do retorno. |
| Catálogo e sincronização | `modules/local-store.js`, `modules/library-transfer.js`, `tests/account-scope.test.mjs`, `tests/storage.test.mjs` | Escrita concorrente, restauração antiga, tombstone, operação repetida, falha parcial em transferências, dados misturados entre slots. |
| Privacidade e Cofre | `modules/privacy.js`, `modules/private-vault.js`, `modules/vault-interface.js`, `tests/private-vault.test.mjs` | Bloqueio ao perder visibilidade, limpeza de previews e mensagens, caminhos negados quando o Cofre fecha. |
| Publicação | `scripts/build.mjs`, `sw.js`, `tests/static-publishing.test.mjs` | Raiz e subdiretório, atualização do cache, dependência transitiva ou worker ausente no pacote, registros antigos após atualização. |

Mantenha evidências pequenas. Quando houver uma falha parcial, mostre o estado antes da operação, após a falha e após um retry autorizado. Para riscos de privacidade, use fixtures com contas fictícias e verifique a ausência de conteúdo no resultado, em logs e na UI. [Escopos da API do Drive](https://developers.google.com/workspace/drive/api/guides/api-specific-auth) · [Transações IndexedDB](https://developer.mozilla.org/en-US/docs/Web/API/IndexedDB_API/Using_IndexedDB).
