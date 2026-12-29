---
name: vault-manga-reader-typesetting
description: Melhora a legibilidade de traduções sobrepostas no leitor de mangá do Vault. Use para letras pequenas em balões, quebras de linha ruins, excesso de texto, contraste, ajuste ao zoom ou tela cheia e fallback legível ao tocar ou no painel de falas.
---

# Tipografia de balões do leitor

1. Use uma página com registro sintético de regiões e traduções fixas. Inspecione `overlay-renderer.js` e `translator.css` no navegador. Diferencie caixa pequena, quebra de linha ruim, texto excessivo e desalinhamento entre imagem e camada.
2. Meça primeiro o efeito do `text-wrap: balance` já aplicado pelo Vault. Compare com quebras explícitas pela largura medida na fonte real quando o CSS produzir linhas ruins. Preserve quebras intencionais, acentos e pontuação. Fixe um limite de legibilidade e, quando a fala não couber nele, mantenha acesso ao texto completo por toque ou painel.
3. Preserve a imagem e as correções manuais. Alinhe a camada ao tamanho exibido da página, mantenha teclado e suporte ao toque e confirme a alternância para o original. OCR e tradução podem permanecer em cache durante mudanças de apresentação.
4. Verifique a mesma fala em leitor paginado e vertical, com zoom, fullscreen e viewport estreito. Registre o que mudou na fonte, no número de linhas, no overflow, no contraste e no acesso ao texto. Se o ajuste for executado a cada resize, verifique custo e descarte dos observadores.

Abra [layout e validação visual](references/layout.md) para investigar o algoritmo de quebra ou os modos do leitor. Esta skill ajusta a apresentação de falas existentes. Quando o texto ou a caixa estiver incorreto na origem, meça a etapa responsável antes de alterar o layout.
