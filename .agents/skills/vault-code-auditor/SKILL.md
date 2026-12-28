---
name: vault-code-auditor
description: Audita alterações ou áreas do Vault para encontrar bugs, regressões e riscos em persistência, escopo de contas, operações assíncronas, privacidade e publicação. Use em revisões de diff, PR, sincronização, OAuth, Cofre, Service Worker ou recuperação após falhas que exigem achados sustentados por evidência.
---

# Auditoria de código do Vault

1. Delimite o diff ou fluxo solicitado e identifique o ponto de entrada, os contratos afetados e os consumidores. Consulte documentação e testes antes de assumir o comportamento esperado.
2. Percorra a leitura, mutação, persistência e atualização de UI. Avalie estado antigo, caminhos concorrentes, cancelamento, falha parcial, retry, logout e troca rápida de conta conforme o fluxo.
3. Revise as fronteiras de confiança. Identifique qual origem, conta, aba, chave do catálogo ou artefato cada chamada pode acessar. Confirme invalidação e limpeza dos recursos vinculados à sessão.
4. Quando mudar um import ou asset de runtime, confira o carregamento em fonte, o build, caminhos em subdiretório e o Service Worker. Quando o risco envolver dados, confira compatibilidade com registros existentes e operações reversíveis.
5. Valide suspeitas com leitura reproduzível e, quando necessário, fixture mínima com dados sintéticos ou testes defensivos existentes. Marque hipóteses como tais. Classifique achados por impacto, condição de ocorrência e evidência.

## Entrega e limites

- Em uma revisão, entregue os achados primeiro, com arquivo e linha, condição que aciona o problema, impacto observável e correção sugerida. Registre testes executados e lacunas relevantes. Se a revisão não produzir achados, declare a cobertura.
- Preserve credenciais, conteúdo privado e dados reais. Redija evidências com dados sintéticos. Restrinja a auditoria de segurança à análise defensiva, aos contratos de autorização e à integração segura das primitivas existentes.
- Faça alterações somente quando o escopo incluir correção. Use `vault-testing` para escolher ou ampliar testes, `vault-architecture` para decisões estruturais e a especialidade de domínio para avaliar qualidade de OCR, tradução ou mídia.

Conclua quando as hipóteses prioritárias tiverem evidência, descarte justificado ou uma condição explícita para verificação. Abra [contratos de revisão](references/contratos.md) ao auditar sessão, armazenamento ou publicação.
