---
name: vault-dependency-research
description: Investiga bibliotecas, modelos, CDNs e ferramentas para adoção ou atualização no Vault. Use para confirmar APIs e compatibilidade em versões específicas, obter evidências comparativas, verificar licenças diretas, transitivas e de pesos ou avaliar custo, tamanho e manutenção antes de recomendar uma dependência.
---

# Pesquisa de dependências do Vault

1. Defina o requisito e os critérios de aceitação. Procure primeiro APIs do navegador e implementações existentes. Compare opções gratuitas e locais com as necessidades reais de distribuição, offline, privacidade e manutenção.
2. Inventarie dependências npm no manifesto e lockfile, código vendorizado em `vendor/`, imports remotos nos módulos e artefatos do tradutor em `modules/manga-translator/catalog.js`. Identifique a versão ou revisão de cada artefato.
3. Consulte documentação oficial da versão aplicável, notas de versão e licença no ponto de origem. Audite dependências transitivas relevantes, avisos de redistribuição, licenças de conjuntos de dados quando aplicáveis e os pesos que seriam distribuídos. Evidencie divergências entre upstream, conversão e arquivo real.
4. Verifique requisitos de navegador, ESM em fonte, empacotamento, workers e caminhos do GitHub Pages. Avalie custo de download por variante, cache, fallback, superfície de manutenção e política de atualização. Consulte a especialidade do domínio para medir qualidade e `vault-performance` para medir latência e memória.
5. Entregue comparação com evidência por opção, riscos e lacunas, data da consulta e recomendação condicionada aos critérios. Para incompatibilidade ou licença incerta, retenha a adoção até haver evidência.

## Entrega e limites

- Trate propostas, demos e dados do fabricante como fontes identificadas. Compare resultados medidos com a mesma carga, versão e ambiente. Indique quando um critério depende de teste ou autorização.
- Não instale dependências pesadas sem autorização. Pesquise metadados e licenças antes de rodar demos ou comandos de instalação. Evite rodar scripts externos; para uma avaliação aprovada, inspecione primeiro scripts de instalação, permissões, rede e acesso a arquivos.
- Preserve as dependências e configurações existentes durante uma pesquisa. Modifique manifesto, lockfile, distribuição ou catálogo somente quando a adoção estiver no escopo.

Conclua com justificativa rastreável para a decisão, licenças e versões verificadas ou lacunas explícitas, e um teste de adoção reproduzível. Abra [roteiro e fontes](references/evidencias.md) para inventário ou documentação comparativa.
