import { compileGlossary, translated } from "./overlay-renderer.js";

const $ = (id) => document.getElementById(id);
const preferenceKey = "vault_manga_translation_v1";
const languageNames = new Intl.DisplayNames("pt-BR", { type: "language" });
const issueLabels = {
  numbers: "Revise os números",
  unchanged: "Confira se a fala foi traduzida",
  empty: "Tradução vazia",
  repetition: "Repetição detectada",
};
const defaults = {
  source: "auto",
  target: "pt-BR",
  mode: "overlay",
  auto: false,
  ahead: 2,
  quality: "balanced",
  font: 100,
  opacity: 100,
};

export function createUI(actions, resize, signal) {
  const reader = $("mangaReader"),
    panel = $("translatorPanel"),
    launcher = $("mangaTranslate");
  const list = $("mtDialogues"),
    modal = $("mtConfirm");
  const comparison = $("mangaTranslationView");
  const glossary = $("mtGlossary");
  glossary.value = "";
  $("mtGlossaryDetails").open = false;
  $("mtGlossaryStatus").textContent = "";
  const settings = { visible: true };
  panel.scrollTop = 0;
  $("mtSettings").open = true;
  const on = (element, event, callback) =>
    element.addEventListener(event, callback, { signal });
  const status = (message) => {
    $("mtStatus").textContent = message;
    launcher.title = "Traduzir mangá · " + message;
  };
  function open(state) {
    if (panel.hidden === !state) return;
    panel.hidden = !state;
    reader.classList.toggle("mt-open", state);
    launcher.setAttribute("aria-expanded", String(state));
    resize();
  }
  function closePanel() {
    if (panel.hidden) return false;
    open(false);
    launcher.focus();
    return true;
  }

  let saved;
  try {
    saved = JSON.parse(localStorage.getItem(preferenceKey));
  } catch {}
  for (const [key, fallback] of Object.entries(defaults)) {
    const field = $("mt" + key[0].toUpperCase() + key.slice(1));
    const value =
      typeof saved?.[key] === typeof fallback ? saved[key] : fallback;
    if (field.type === "checkbox") field.checked = value;
    else {
      field.value = String(value);
      if (!field.value) field.value = String(fallback);
    }
    function read() {
      settings[key] =
        field.type === "checkbox"
          ? field.checked
          : typeof fallback === "number"
            ? Number(field.value)
            : field.value;
      if (field.type === "range")
        $(field.id + "Label").textContent = settings[key] + "%";
    }
    read();
    on(field, field.type === "range" ? "input" : "change", () => {
      read();
      if (key === "target") {
        glossary.value = "";
        settings.glossary = undefined;
        $("mtGlossaryStatus").textContent = "";
      }
      try {
        localStorage.setItem(preferenceKey, JSON.stringify(settings));
      } catch {}
      actions.change(key);
    });
  }
  on(launcher, "click", () => open(panel.hidden));
  on($("mtClose"), "click", closePanel);
  on($("mtPage"), "click", () => actions.translate(false));
  on($("mtChapter"), "click", () => actions.translate(true));
  on($("mtPause"), "click", actions.pause);
  const toggle = () => {
    settings.visible = !settings.visible;
    actions.change("visible");
  };
  on($("mtToggle"), "click", toggle);
  on(comparison, "click", toggle);
  on($("mtApplyGlossary"), "click", () => {
    try {
      settings.glossary = compileGlossary(glossary.value);
      actions.change("glossary");
      $("mtGlossaryStatus").textContent = settings.glossary
        ? "Glossário aplicado à tradução exibida neste capítulo."
        : "Glossário removido desta sessão.";
    } catch (error) {
      $("mtGlossaryStatus").textContent = error.message;
    }
  });
  panel
    .querySelectorAll("[data-clear]")
    .forEach((button) =>
      on(button, "click", () => actions.clear(button.dataset.clear)),
    );
  on(panel, "keydown", (e) => {
    if (e.key === "Escape") {
      e.preventDefault();
      closePanel();
    }
  });
  function controls(queue) {
    $("mtToggle").textContent = settings.visible
      ? "Ver original"
      : "Ver tradução";
    comparison.textContent = $("mtToggle").textContent;
    $("mtPause").textContent = queue.paused ? "Retomar" : "Pausar";
    $("mtPause").disabled = !queue.busy && !queue.paused;
    launcher.classList.toggle("mt-busy", queue.busy && !queue.paused);
  }
  function ask(title, info, accept, cancelSignal) {
    if (modal.open || signal.aborted || cancelSignal.aborted)
      return Promise.resolve(false);
    $("mtQuestion").textContent = title;
    $("mtInfo").textContent = info;
    $("mtAccept").textContent = accept;
    modal.returnValue = "no";
    modal.showModal();
    return new Promise((resolve) => {
      const close = () => modal.close("no");
      cancelSignal.addEventListener("abort", close, { once: true });
      modal.addEventListener(
        "close",
        () => {
          cancelSignal.removeEventListener("abort", close);
          resolve(modal.returnValue === "yes");
        },
        { once: true },
      );
    });
  }

  function dialogues(index, record, selected) {
    comparison.hidden = !record;
    list.replaceChildren();
    list.hidden =
      !record ||
      !settings.visible ||
      (selected === undefined && settings.mode !== "side");
    if (list.hidden) return;
    const heading = document.createElement("h3");
    heading.textContent = "Página " + (index + 1);
    list.append(heading);
    record.regions.forEach((region, i) => {
      if (selected !== undefined && i !== selected) return;
      const card = document.createElement("article");
      const label = document.createElement("small");
      const language = region.source || record.source;
      const review =
        !region.correction &&
        [
          region.uncertain && "Confira o original",
          ...(region.issues || []).map((issue) => issueLabels[issue]),
        ].filter(Boolean);
      label.textContent = [
        `Fala ${i + 1}`,
        languageNames.of(language),
        `OCR ${Math.round(region.confidence)}/100`,
        ...(review || []),
      ].join(" · ");
      const source = document.createElement("p");
      source.lang = language;
      source.textContent = region.text;
      const value = document.createElement("p");
      value.className = "mt-value";
      value.lang = record.target;
      value.textContent =
        translated(region, settings.glossary) ||
        "Insira a tradução manualmente.";
      const edit = document.createElement("textarea");
      edit.setAttribute("aria-label", "Corrigir tradução da fala " + (i + 1));
      edit.rows = 3;
      edit.maxLength = 3000;
      edit.hidden = true;
      const copy = document.createElement("button"),
        correct = document.createElement("button");
      copy.textContent = "Copiar";
      copy.onclick = async () => {
        try {
          await navigator.clipboard.writeText(
            [region.text, translated(region, settings.glossary)]
              .filter(Boolean)
              .join("\n"),
          );
          copy.textContent = "Copiado";
        } catch {
          status("Não foi possível copiar. Selecione o texto da fala.");
        }
      };
      correct.textContent = "Corrigir";
      correct.onclick = async () => {
        if (edit.hidden) {
          edit.value = translated(region, settings.glossary);
          edit.hidden = false;
          edit.focus();
          correct.textContent = "Salvar";
          return;
        }
        correct.disabled = true;
        await actions.correct(index, record, region, edit.value.trim());
        value.textContent =
          translated(region, settings.glossary) || "Sem tradução confirmada.";
        edit.hidden = true;
        correct.disabled = false;
        correct.textContent = "Corrigir";
      };
      card.append(label, source, value, edit, copy, correct);
      list.append(card);
    });
    if (selected !== undefined) {
      open(true);
      panel.scrollTop = list.offsetTop - 10;
    }
  }
  signal.addEventListener(
    "abort",
    () => {
      if (modal.open) modal.close("no");
      list.replaceChildren();
      list.hidden = true;
      glossary.value = "";
      settings.glossary = undefined;
      panel.hidden = true;
      comparison.hidden = true;
      reader.classList.remove("mt-open");
      launcher.classList.remove("mt-busy");
      launcher.setAttribute("aria-expanded", "false");
      launcher.title = "Traduzir mangá";
    },
    { once: true },
  );
  return { settings, status, controls, dialogues, open, closePanel, ask };
}
