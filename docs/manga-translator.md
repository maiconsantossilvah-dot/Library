# Tradução local no leitor de mangá

## Uso

Para webtoons e capítulos em um único arquivo, consulte os [modos e preferências de leitura vertical](vertical-reader.md).

Abra a pasta, escolha **Ler pasta** no menu de uma imagem e use o botão **Traduzir mangá** ao lado dos controles de zoom. Para uma instalação nova, a origem começa em **Detectar automaticamente**. Sua escolha manual fica salva no navegador. O destino padrão é português brasileiro. Espanhol e inglês também estão disponíveis. A detecção pode reconhecer balões independentes com idiomas diferentes e demora mais que a seleção manual. Páginas com poucos caracteres ou só ideogramas podem exigir a escolha da origem.

**Traduzir página** prioriza a imagem atual. **Traduzir ao navegar** antecipa duas páginas por padrão, com ajuste de zero a cinco. **Capítulo inteiro** inclui todas as imagens da pasta em ordem de leitura. Uma tarefa por vez usa o mecanismo local. **Pausar** interrompe o trabalho em andamento. **Retomar** reinicia a página interrompida e reaproveita arquivos completos. Fechar o painel mantém o processamento. Fechar o leitor termina o worker.

- **Sobreposta** ajusta o texto à região original. Se a fala não couber com 12 px, o leitor preserva a área original e indica que é possível tocar para abrir o texto completo. **Ver original**, também disponível na barra do leitor após traduzir a página atual, alterna a camada sem repetir a inferência. Opacidade e fonte ajustam a sobreposição.
- **Ao tocar** marca as regiões sem cobrir as letras. Um toque mostra o original e a tradução.
- **Painel de falas** organiza os diálogos da página em ordem de leitura. O painel fica na parte inferior em telas estreitas.
- **Glossário desta sessão** aplica regras literais do tipo `termo = substituição` à exibição do capítulo aberto. As correções manuais mantêm a prioridade. Fechar o leitor ou mudar o idioma de destino encerra o glossário da sessão.
- Em modo horizontal, **E → D / D → E** inverte os botões laterais e as setas do teclado sem mudar a ordem dos arquivos ou a posição atual.

Em **Limpar traduções e correções**, escolha uma página, o capítulo ou todas as traduções das contas presentes no capítulo. Isso apaga também as revisões manuais. Os modelos públicos continuam disponíveis. Os dados do site podem ser removidos pelo navegador, inclusive sob pressão de armazenamento. Limpar todos os dados do site também afeta outros dados locais do Vault.

## Downloads e licenças

O primeiro uso solicita autorização com o total estimado dos recursos ausentes. A estimativa soma os bytes dos arquivos verificados pelo aplicativo, já descontada a compressão HTTP. O tráfego real pode variar. As combinações abaixo partem do cache vazio e têm destino em português.

| Origem | Dados de OCR | Total inicial em MB decimais |
| --- | --- | ---: |
| Inglês | eng | 148,6 |
| Japonês | jpn e jpn_vert | 264,4 |
| Chinês simplificado | chi_sim e chi_sim_vert | 268,6 |
| Chinês tradicional | chi_tra e chi_tra_vert | 268,5 |
| Coreano | kor | 266,8 |

O reconhecimento automático pede cerca de 19,3 MB para todos os dicionários e o núcleo de OCR. Depois de identificar a escrita, solicita separadamente os modelos de tradução que faltarem. A soma de todos os recursos distintos é 514,8 MB. Nenhum peso é incluído no repositório ou no cache inicial do aplicativo.

| Recurso público | Uso e licença |
| --- | --- |
| [Tesseract.js Core 6.0.0](https://github.com/naptha/tesseract.js-core) | Núcleo LSTM WebAssembly de 4,0 MB, Apache-2.0. Usa diretamente o buffer em escala de cinza no worker. |
| [tessdata_best](https://github.com/tesseract-ocr/tessdata_best) | Pesos de OCR Apache-2.0, versão inteira `4.0.0_best_int` dos pacotes [@tesseract.js-data](https://www.npmjs.com/package/@tesseract.js-data/eng) 1.0.0, com empacotamento MIT. |
| [Transformers.js 3.8.1](https://github.com/huggingface/transformers.js) e [ONNX Runtime Web](https://github.com/microsoft/onnxruntime) | Apache-2.0 e MIT, respectivamente. JavaScript e WebAssembly somam 22,5 MB. |
| [Helsinki-NLP OPUS-MT en-ROMANCE](https://huggingface.co/Helsinki-NLP/opus-mt-en-ROMANCE) | Apache-2.0. [Conversão ONNX q8 de Xenova](https://huggingface.co/Xenova/opus-mt-en-ROMANCE), 119,2 MB. Usa o marcador `>>pt_br<<` ou `>>es<<`. |
| [Helsinki-NLP OPUS-MT ja-en](https://huggingface.co/Helsinki-NLP/opus-mt-ja-en) | Apache-2.0. [Conversão ONNX q8 de Xenova](https://huggingface.co/Xenova/opus-mt-ja-en), 114,7 MB. |
| [Helsinki-NLP OPUS-MT ko-en](https://huggingface.co/Helsinki-NLP/opus-mt-ko-en) | Apache-2.0. [Conversão ONNX q8 de Xenova](https://huggingface.co/Xenova/opus-mt-ko-en), 119,6 MB. |
| [Helsinki-NLP OPUS-MT zh-en](https://huggingface.co/Helsinki-NLP/opus-mt-zh-en) | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Modelo de Helsinki-NLP, convertido e quantizado para [ONNX por Xenova](https://huggingface.co/Xenova/opus-mt-zh-en), 119,5 MB. Mesmos pesos para as duas variantes chinesas. |

Os créditos e licenças dos modelos seguem as fichas originais de Helsinki-NLP. O Vault baixa as conversões sem alterar seus pesos. Os endereços fixados por revisão, tamanhos exatos e verificações SHA-256 estão em [catalog.js](../modules/manga-translator/catalog.js).

## Processamento e privacidade

- O leitor fornece o mesmo Blob já obtido pelo fluxo autenticado do Drive. O tradutor recebe os bytes e as dimensões. O worker não recebe credenciais, identificadores de conta ou URLs do Drive. Para uma imagem legada, a origem precisa permitir leitura pelo navegador via CORS.
- O navegador faz downloads públicos do jsDelivr e Hugging Face, incluindo seus servidores de distribuição. Esses serviços podem observar o endereço IP e os recursos escolhidos. As imagens e falas não são enviadas para tradução. A inferência não exige chave, assinatura, proxy ou servidor próprio.
- O IndexedDB `vault_manga_translations_v1` guarda diálogos, posições proporcionais, confiança, idioma, revisão do modelo, data e correções. A consulta separa contas, imagens, qualidade e combinação de idiomas e confere o SHA-256 da imagem. A proteção de um item no cofre remove os registros dele. Como os textos são armazenados localmente sem criptografia própria, use perfis de navegador separados em computadores compartilhados.
- Os recursos públicos verificados ficam no Cache Storage `vault-manga-models-v1`. Quando o aplicativo, os modelos e a imagem estão disponíveis localmente, o OCR e a tradução podem funcionar offline. Abrir novamente imagens remotas do Drive ainda pode exigir internet e autenticação. Não há cópia persistente adicional das páginas pelo tradutor.

## Recursos e limites

O navegador deve oferecer HTTPS ou localhost, Web Workers de módulo, OffscreenCanvas, createImageBitmap, WebAssembly SIMD, descompressão gzip, IndexedDB e Cache Storage. Uma frase de controle valida WebGPU antes do uso. Uma falha do teste ou da inferência ativa WebAssembly com uma thread. A leitura original permanece disponível quando a tradução está indisponível.

O orçamento estimado é de **400 MB a 1 GB de RAM adicional**, com possíveis picos maiores na inicialização, no fallback de GPU e em páginas muito grandes. É uma estimativa de engenharia baseada nos pesos q8, buffers de carregamento, sessões ONNX e memória de imagem. Só um tradutor Marian fica ativo por vez. Em telas até 760 px ou dispositivos que informam até 4 GB, a imagem pedida ao decodificador é limitada a 6 megapixels e cada faixa a 1,35 megapixel. Nos demais, os limites são 14 e 3,2 megapixels. A memória de decodificação interna, a GPU e o pré-carregamento do leitor variam conforme o navegador.

A detecção usa contraste, componentes conectados nas duas polaridades, espaçamento entre glifos e orientação. A opção **Alta** acrescenta suavização e busca de texto esparso. Textos verticais usam dicionários específicos em japonês e chinês. Regiões de confiança inferior a 62 ou com escrita incompatível ficam marcadas para revisão. O valor do OCR não mede a qualidade da tradução. A ordem de quadros irregulares, onomatopeias, letras pequenas, balões unidos, fundos desenhados e texto cortado entre faixas podem gerar omissões ou leituras incorretas. O filtro limita cada faixa a 72 candidatos.

A tradução reúne as linhas do balão e trabalha por frases. Para japonês, coreano e chinês, passa pelo inglês antes de chegar a português ou espanhol. Isso pode alterar nomes, pronomes, tom e sentido. O modelo não mantém contexto narrativo entre balões. Rótulos explícitos de interlocutor são preservados quando reconhecidos. Toque no resultado para conferir ou corrigir.

O painel sinaliza divergência de números, traduções suspeitas de cópia e resultados vazios ou repetitivos. A sinalização pede conferência e não comprova erro semântico. Em uma mudança de pipeline, as correções salvas continuam disponíveis enquanto a imagem corresponder ao mesmo conteúdo.

## Como verificar

Execute `npm test`, `npm run check` e `npm run build`. O teste opcional `npm run test:manga` usa Chrome instalado, Playwright Core e um perfil descartável. Ele autoriza os downloads de até 515 MB em um teste automatizado e usa inferência real. Para verificar o build, use `npm run test:manga -- --dist`. A opção `--gpu` permite testar o adaptador disponível.

As páginas de teste são geradas por Canvas com fontes japonesas, chinesas e coreanas disponíveis no Windows. O teste serve a aplicação em `/Library/`, cobre balões multilinha, colunas verticais, legendas claras sobre textura, zoom, redimensionamento, falhas, cancelamento, edição, cache e uma janela de 390 × 844. O teste não acessa uma conta Google real e não substitui medições em celulares físicos.

Veja [auditoria e baseline](manga/AUDITORIA-TRADUTOR-MANGA.md), [arquitetura](manga/ARQUITETURA-TRADUTOR-MANGA.md), [benchmark de OCR](manga/BENCHMARK-OCR.md), [benchmark linguístico](manga/BENCHMARK-TRADUCAO.md), [design do leitor](manga/DESIGN-LEITOR-MANGA.md), [limitações](manga/LIMITACOES-E-RISCOS.md), [changelog](manga/CHANGELOG-TRADUTOR-MANGA.md) e [roadmap](manga/ROADMAP-TRADUTOR-MANGA.md).
