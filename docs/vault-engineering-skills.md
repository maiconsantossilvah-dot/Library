# Vault Engineering Skills

As dez skills ficam em `.agents/skills/` e acompanham o repositório do Vault. Abra o repositório como diretório de trabalho no Codex. Use `$nome-da-skill` no pedido para invocar uma skill explicitamente. As descrições também permitem que o Codex selecione uma skill quando a tarefa corresponder ao seu escopo. Cada `SKILL.md` contém o procedimento principal e aponta para uma referência de aprofundamento. [Formato Agent Skills](https://agentskills.io/specification) · [Skills no Codex](https://developers.openai.com/codex/skills/).

## Catálogo e exemplos de ativação

| Skill | Quando usar e o que entrega | Exemplo |
| --- | --- | --- |
| [`vault-architecture`](../.agents/skills/vault-architecture/SKILL.md) | Mudanças que cruzam módulos, persistência, sincronização, publicação ou autenticação. Mapeia pontos de entrada, contratos e compatibilidade. | Use `$vault-architecture` para mapear como uma mudança no catálogo afeta IndexedDB, Drive e restauração de backups. |
| [`vault-ocr-specialist`](../.agents/skills/vault-ocr-specialist/SKILL.md) | Detecção de regiões, ordem de leitura e reconhecimento Tesseract. Define evidência para texto, caixas e emendas em páginas longas. | Use `$vault-ocr-specialist` para investigar falas japonesas duplicadas nas emendas de uma página longa. |
| [`vault-translation-specialist`](../.agents/skills/vault-translation-specialist/SKILL.md) | Tradução depois do OCR, segmentação, idioma por pivô, revisões manuais e qualidade linguística. | Use `$vault-translation-specialist` para explicar a perda de nomes em ja → en → pt-BR com a mesma transcrição. |
| [`vault-local-ai`](../.agents/skills/vault-local-ai/SKILL.md) | Worker, distribuição de modelos, consentimento, verificação de artefatos, cache, WASM e WebGPU. | Use `$vault-local-ai` para investigar por que o backend WebGPU não inicia e verificar a recuperação via WASM. |
| [`vault-performance`](../.agents/skills/vault-performance/SKILL.md) | Latência, memória, concorrência, requests e renderização. Define cenários pareados e inclui runner para o benchmark de abas. | Use `$vault-performance` para medir a abertura de 49 abas em duas revisões com o mesmo Chromium. |
| [`vault-code-auditor`](../.agents/skills/vault-code-auditor/SKILL.md) | Revisão de alterações e contratos. Entrega achados priorizados e verificáveis de correção, segurança defensiva e regressão. | Use `$vault-code-auditor` para revisar a troca de conta durante transferências pendentes. |
| [`vault-dependency-research`](../.agents/skills/vault-dependency-research/SKILL.md) | Pesquisa de APIs, versões, alternativas, licenças de código e pesos, custos e mantenibilidade. | Use `$vault-dependency-research` para comparar o escalonamento nativo do canvas com bibliotecas de resize. |
| [`vault-testing`](../.agents/skills/vault-testing/SKILL.md) | Seleção de fixtures, comandos, ambientes e cobertura. Separa testes de unidade, simulação e integração de navegador. | Use `$vault-testing` para verificar a restauração de paginação e scroll depois de abrir uma subpasta. |
| [`vault-ui-ux`](../.agents/skills/vault-ui-ux/SKILL.md) | Navegação, acessibilidade, foco, feedback, viewport e estado do leitor. | Use `$vault-ui-ux` para validar a troca de tela cheia com teclado e a volta ao mesmo ponto da leitura. |
| [`vault-image-processing`](../.agents/skills/vault-image-processing/SKILL.md) | Seleção e decodificação, EXIF, recorte, previews, transparência e geometria dos overlays. | Use `$vault-image-processing` para explicar uma capa em paisagem exibida na orientação errada. |

Escolha a skill que responde à pergunta central e abra outra quando houver uma segunda questão independente. Por exemplo, se o japonês reconhecido e as caixas já estiverem corretos, siga com tradução para verificar a saída em português. Se o texto estiver correto e a caixa tiver deslocamento, siga com processamento de imagem. Quando aparecer uma dependência candidata, faça a pesquisa de licença e compatibilidade antes de executar uma comparação autorizada.

## Base do repositório

A análise cobriu o [README](../README.md), o [guia de autenticação persistente](AUTENTICACAO-PERSISTENTE.md), o [guia do tradutor](manga-translator.md), o manifesto, o lockfile, os módulos e os testes. A aplicação é web estática em HTML, CSS e JavaScript ESM. A Biblioteca mantém o catálogo em IndexedDB e sincroniza arquivos e lotes de metadados com o Google Drive. O Worker Cloudflare com D1 é opcional e trata a autenticação persistente. O Service Worker publica o shell em fonte ou a partir do build esbuild. O tradutor executa Tesseract e Marian ONNX em worker no navegador, com aquisição explícita dos assets públicos. Consulte o [mapa de arquitetura](../.agents/skills/vault-architecture/references/mapa.md) para os pontos de entrada.

Nas próximas mudanças, valide APIs na versão usada e mantenha a alteração próxima ao código que possui o contrato. Prefira o código existente, APIs nativas e opções locais e gratuitas quando cumprirem os critérios. Registre consentimento antes de instalar dependências pesadas ou baixar pesos. As skills pedem evidência de fonte, fixtures autorizadas, comandos executados, amostras brutas ou lacunas explícitas, conforme a tarefa.

## Auditoria de skills públicas

Em 2026-12-28, o `$skill-installer` foi usado para listar a coleção curada da OpenAI. Foram auditados em revisões fixadas os arquivos de instruções, configuração, recursos, licenças e scripts distribuídos dos candidatos abaixo. A inspeção foi estática. A decisão para este pacote foi manter as dez skills locais.

| Candidato e fonte | Conteúdo, licença e permissões | Decisão |
| --- | --- | --- |
| OpenAI `playwright-interactive`. [Revisão auditada](https://github.com/openai/skills/tree/49f948faa9258a0c61caceaf225e179651397431/skills/.curated/playwright-interactive) | Instruções com snippets para QA web e Electron, configuração de interface e ícones com aviso de atribuição. Apache-2.0 no diretório. Solicita `js_repl`, sandbox desabilitada e instalação de Playwright. Pode pedir Chromium ou Electron. | Usar o Playwright Core e o navegador já disponíveis no Vault. |
| Anthropic `webapp-testing`. [Revisão auditada](https://github.com/anthropics/skills/tree/719bc4d770751e89b8937629f83a2f87bcdef070/skills/webapp-testing) | Instruções e exemplos Python para Chromium, captura de tela e gravação de logs. Apache-2.0. `with_server.py` abre portas locais, inicia comandos de servidor com `shell=True` e executa o comando de teste informado. | A suíte Node do Vault já provê servidor, fixtures e automação equivalente. |
| Hugging Face `transformers-js`. [Revisão auditada](https://github.com/huggingface/transformers.js/tree/b29f6cbda02d484c65d5bd4c9603f8c5bbc16867/.ai/skills/transformers-js) | Instruções e referências, sem scripts executáveis distribuídos. Apache-2.0 na skill e no upstream. Exemplos instalam o pacote npm e podem permitir downloads de modelos do Hub. | Consultar o manual da versão 3.8.1. O Vault usa catálogo fixo e uma política própria de rede, integridade e consentimento. |

### Licenças de código e pesos no tradutor

- Os metadados dos artefatos npm declaram Apache-2.0 para Tesseract.js Core 6.0.0 e Transformers.js 3.8.1. O upstream do ONNX Runtime usa MIT. Para o OCR, separe a licença das embalagens npm da licença dos dados upstream. Nos pacotes de idioma `eng` e `jpn_vert` 1.0.0, o registro declara MIT, enquanto `tessdata_best` declara Apache-2.0. [Tesseract.js Core](https://www.npmjs.com/package/tesseract.js-core/v/6.0.0) · [Transformers.js](https://www.npmjs.com/package/@huggingface/transformers/v/3.8.1) · [ONNX Runtime](https://github.com/microsoft/onnxruntime/blob/main/LICENSE) · [Pacote eng](https://www.npmjs.com/package/@tesseract.js-data/eng) · [Pacote jpn_vert](https://www.npmjs.com/package/@tesseract.js-data/jpn_vert) · [tessdata_best](https://github.com/tesseract-ocr/tessdata_best/blob/main/LICENSE).
- As fichas originais en-ROMANCE, ja-en e ko-en indicam Apache-2.0. A ficha atual de zh-en declara `Apache-2.0 OR CC-BY-4.0`. O guia do Vault registra a opção CC BY 4.0 para zh-en. A API do Hub confirmou as quatro revisões Xenova do catálogo e omitiu o campo de licença e um arquivo próprio de licença nessas revisões. Use os avisos do upstream como evidência e verifique atribuição e termos do artefato antes de redistribuir uma conversão. [en-ROMANCE](https://huggingface.co/Helsinki-NLP/opus-mt-en-ROMANCE) · [ja-en](https://huggingface.co/Helsinki-NLP/opus-mt-ja-en) · [ko-en](https://huggingface.co/Helsinki-NLP/opus-mt-ko-en) · [zh-en](https://huggingface.co/Helsinki-NLP/opus-mt-zh-en#license) · [Revisões usadas pelo Vault](../modules/manga-translator/catalog.js).

## Validação inicial

- O validador de `$skill-creator` aprovou os dez `SKILL.md`. A chamada `skills/list` do Codex App Server, com `forceReload: true` na raiz da Library, retornou as dez skills habilitadas com escopo `repo` e zero erros nesse caminho. CLI `0.180.0-alpha.5.1`. [Codex App Server](https://developers.openai.com/codex/app-server/).
- `npm test` passou 109 casos e `npm run check` passou. O cenário independente de leitura das skills partiu de fala duplicada perto de emendas e conseguiu separar evidência de OCR, tradução e overlay. Explicitou a lacuna de cobertura de páginas longas no smoke atual e motivou instruções específicas de fixture e cache.
- O [runner](../.agents/skills/vault-performance/scripts/bench-library.mjs) reaproveita o teste de Chromium com fixtures sintéticas. Use `node .agents/skills/vault-performance/scripts/bench-library.mjs --runs 3`. Na revisão de produção `0453d43`, em modo fonte, Node `24.14.1`, Playwright Core `1.57.0`, Chrome `159.0.8154.113` e Windows x64 em Ryzen 5 5600GT, o lote de 49 abas levou 897, 923 e 1.033 ms, com mediana de **923 ms**. O heap JavaScript depois de GC teve medianas de 3.970, 4.097 e 4.081 KiB com 1 aba, 50 abas e após fechar 49. Cada fase manteve 60 cartões e um painel no DOM. Essas medições descrevem o cenário sintético, sem medir RSS, GPU, latência do Drive ou inferência.
- O smoke real `npm run test:manga` ficou pendente. O teste pode autorizar downloads de cerca de 515 MB. Nenhuma dependência pesada, skill externa ou peso de modelo foi instalado. A entrega se limita às skills e a este catálogo.

## Extensão para tradução e leitura de mangás

Quatro skills analisam problemas específicos do fluxo de mangás. Use o nome com `$` no Codex aberto na raiz do Vault.

| Skill | Projeto de referência | Quando acionar |
| --- | --- | --- |
| [`vault-manga-ocr-benchmark`](../.agents/skills/vault-manga-ocr-benchmark/SKILL.md) | Manga OCR | Comparar, nos mesmos recortes japoneses, o Tesseract e um reconhecedor voltado a mangás. |
| [`vault-manga-region-detection`](../.agents/skills/vault-manga-region-detection/SKILL.md) | Comic Text Detector e integração em Manga/Image Translator | Medir balões perdidos, unidos ou duplicados, em especial nas emendas de páginas longas. |
| [`vault-manga-dialogue-consistency`](../.agents/skills/vault-manga-dialogue-consistency/SKILL.md) | Manga/Image Translator | Projetar e validar glossário local, nomes consistentes e contexto entre páginas. |
| [`vault-manga-reader-typesetting`](../.agents/skills/vault-manga-reader-typesetting/SKILL.md) | Manga/Image Translator | Melhorar distribuição das linhas, tamanho do texto e acesso aos diálogos no zoom e em tela cheia. |

A ordem sugerida para experimentar é ajustar a tipografia com traduções fixas, medir o glossário com transcrições fixas e só então comparar motores externos com recortes e páginas anotados. As duas primeiras propostas cabem no runtime atual. As skills registram as revisões dos ZIPs, a evidência de licença disponível e o que medir antes de adotar modelos ou dependências. São protocolos para uso futuro e a análise atual foi estática.

## Manutenção

Atualize a referência responsável quando o Vault mudar um contrato, caminho, versão de modelo, dependência, licença ou comando. Confira se as outras descrições continuam precisas e valide novamente a descoberta. Registre novas cargas de benchmark com dados sintéticos, número de repetições, revisão e ambiente, mantendo a evidência comparável. Abra uma revisão separada para adicionar uma skill externa quando houver uma lacuna concreta e os arquivos da revisão escolhida tiverem sido auditados.
