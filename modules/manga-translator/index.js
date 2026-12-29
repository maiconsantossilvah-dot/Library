import { hashBrowserFile } from "../file-hash.js";
import {
  cacheIdentity,
  getPage,
  putPage,
  putCorrection,
  clearPages,
} from "./translation-cache.js";
import { createQueue } from "./translation-queue.js";
import { createEngine, supported } from "./engine-client.js";
import { createRenderer } from "./overlay-renderer.js";
import { createUI } from "./translator-ui.js";

async function original(page, preloader, index, signal) {
  const { blob, url, width, height } = await preloader.request(index, false);
  signal.throwIfAborted();
  if (blob) return { blob, width, height };
  if (page.driveFileId)
    throw Error("Imagem do Drive indisponível. Reconecte a conta.");
  try {
    // Legacy URLs must explicitly allow CORS. No proxy or Vault credentials.
    const response = await fetch(url, {
      signal,
      credentials: "omit",
      referrerPolicy: "no-referrer",
    });
    if (!response.ok) throw Error();
    return { blob: await response.blob(), width, height };
  } catch {
    throw Error(
      "A origem da imagem não permite leitura local. Importe a página pelo Drive.",
    );
  }
}

export function createMangaTranslator({
  pages,
  preloader,
  accountFor,
  resize,
}) {
  const life = new AbortController();
  const { signal } = life;
  const accounts = pages.map(accountFor);
  const records = new Map(),
    failures = new Map();
  const engine = createEngine();
  const renderer = createRenderer((index, i) =>
    ui.dialogues(index, records.get(index), i),
  );
  let current = 0,
    queue,
    chapter = false,
    cacheWarning = false;
  const ui = createUI(
    { change, translate, pause, clear, correct },
    resize,
    signal,
  );
  const { settings } = ui;
  const compatible = supported();
  const unsupported =
    "Dispositivo incompatível. Use um navegador atualizado com WebAssembly, Canvas e armazenamento local em HTTPS.";
  const lookahead = () => (compatible && settings.auto ? settings.ahead : -1);
  function details() {
    ui.dialogues(current, records.get(current));
  }
  function render() {
    renderer.clear();
    for (const image of document.querySelectorAll(
      "#mangaStage img[data-page-index]",
    )) {
      const i = Number(image.dataset.pageIndex);
      const row = records.get(i);
      if (row) renderer.draw(i, row, settings);
    }
    details();
    ui.controls(queue);
  }
  function summary() {
    const row = records.get(current);
    if (!compatible) return ui.status(unsupported);
    if (failures.has(current)) return ui.status(failures.get(current));
    if (queue.paused) return ui.status("Processamento pausado.");
    if (!row) return ui.status("Traduza a página ou ajuste a origem.");
    const uncertain = row.regions.filter(
      (r) => (r.uncertain || r.issues?.length) && !r.correction,
    ).length;
    const detected =
      settings.source === "auto"
        ? new Intl.DisplayNames("pt-BR", { type: "language" }).of(row.source) +
          (row.inherited ? " (página anterior) · " : " · ")
        : "";
    const count = chapter ? `${records.size}/${pages.length} páginas · ` : "";
    ui.status(
      count +
        detected +
        `Página ${current + 1} concluída · ${row.regions.length} regiões` +
        (uncertain ? " · " + uncertain + " para revisar" : "") +
        (failures.size ? " · " + failures.size + " falhas" : "") +
        (cacheWarning ? " · Sem cache persistente" : ""),
    );
  }
  function reset() {
    queue?.close();
    engine.dispose();
    chapter = false;
    failures.clear();
    queue = createQueue(
      pages.length,
      processPage,
      (index, error) => {
        const message =
          error.name === "AbortError"
            ? "Download cancelado."
            : `Página ${index + 1} · ${error.message}`;
        failures.set(index, message);
        if (
          error.name === "AbortError" ||
          /download|mecanismo|tradução local|armazenamento/i.test(error.message)
        )
          queue.pause();
        ui.status(message);
        ui.controls(queue);
      },
      () => {
        ui.controls(queue);
        summary();
      },
    );
  }
  reset();
  function navigate(index, rebuild = false) {
    current = index;
    if (rebuild) render();
    else details();
    queue.navigate(current, lookahead());
    ui.controls(queue);
    if (!queue.busy) summary();
  }
  async function processPage(index, task) {
    if (records.has(index)) return;
    const progress = (message) => {
      if (task.aborted) return;
      ui.controls(queue);
      ui.status(`Pág. ${index + 1}/${pages.length} · ${message}`);
    };
    progress("Obtendo imagem");
    failures.delete(index);
    const page = pages[index];
    const image = await original(page, preloader, index, task);
    task.throwIfAborted();
    const hash = await hashBrowserFile(image.blob, task);
    const identity = cacheIdentity(accounts[index], page.id, hash, settings);
    let record = await getPage(identity, task).catch(() => {
      cacheWarning = true;
    });
    task.throwIfAborted();
    if (!record) {
      const previous = records.get(index - 1);
      const hint =
        settings.source === "auto" &&
        accounts[index - 1] === accounts[index] &&
        previous &&
        !previous.inherited
          ? previous.source
          : undefined;
      const result = await engine.run(
        image,
        settings,
        task,
        progress,
        (bytes, cancel) =>
          ui.ask(
            "Baixar modelos locais?",
            `Download estimado de ${Math.ceil(bytes / 1e6)} MB do jsDelivr e Hugging Face. Os modelos ficam neste navegador. Imagens e textos não são enviados.` +
              (settings.source === "auto"
                ? " A tradução pode pedir outro download após detectar a origem."
                : ""),
            "Baixar",
            cancel,
          ),
        hint,
      );
      task.throwIfAborted();
      record = {
        ...identity,
        ...result,
        processedAt: new Date().toISOString(),
      };
      await putPage(record, task).catch(async () => {
        cacheWarning = true;
        const saved = await getPage(identity, task).catch(() => null);
        if (saved) record = saved;
      });
    }
    task.throwIfAborted();
    progress("Renderizando tradução");
    records.set(index, record);
    renderer.draw(index, record, settings);
    if (index === current) details();
  }
  function translate(all) {
    if (!compatible) {
      ui.status(unsupported);
      return;
    }
    if (!settings.visible) {
      settings.visible = true;
      render();
    }
    chapter = all;
    if (all) queue.request();
    else queue.request(current);
    ui.controls(queue);
  }
  function pause() {
    if (queue.paused) queue.resume();
    else {
      queue.pause();
      ui.status("Processamento pausado.");
    }
    ui.controls(queue);
  }
  function change(key) {
    if (["source", "target", "quality"].includes(key)) {
      reset();
      records.clear();
      render();
    }
    if (["mode", "visible", "opacity", "font", "glossary"].includes(key)) {
      render();
      return;
    }
    navigate(current);
  }
  async function correct(index, row, region, text) {
    if (records.get(index) !== row) return;
    region.correction = text;
    row.correctedAt = new Date().toISOString();
    renderer.draw(index, row, settings);
    try {
      await putCorrection(row, row.regions.indexOf(region), text, signal);
      if (!signal.aborted) ui.status("Correção salva neste dispositivo.");
    } catch {
      if (!signal.aborted) ui.status("Correção aplicada somente nesta sessão.");
    }
  }
  async function clear(scope) {
    const index = current;
    const labels = {
      page: "desta página",
      chapter: "deste capítulo",
      all: "de todas as páginas das contas deste capítulo",
    };
    if (
      !(await ui.ask(
        "Limpar traduções?",
        "As traduções e correções " +
          labels[scope] +
          " serão apagadas deste dispositivo. Os modelos serão mantidos.",
        "Limpar",
        signal,
      )) ||
      signal.aborted
    )
      return;
    reset();
    if (scope === "page") records.delete(index);
    else records.clear();
    render();
    const ids =
      scope === "page"
        ? [pages[index].id]
        : scope === "chapter"
          ? pages.map((p) => p.id)
          : null;
    try {
      await clearPages(scope === "page" ? [accounts[index]] : accounts, ids);
      if (!signal.aborted) ui.status("Traduções removidas.");
    } catch {
      if (!signal.aborted) ui.status("Não foi possível limpar as traduções.");
    }
  }
  return {
    navigate,
    closePanel: ui.closePanel,
    dispose() {
      life.abort();
      queue.close();
      engine.dispose();
      renderer.clear();
      records.clear();
    },
  };
}
