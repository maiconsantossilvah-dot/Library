export function compileGlossary(input) {
  const rules = new Map();
  for (const [i, line] of input.split(/\r?\n/).entries()) {
    if (!line.trim()) continue;
    const [from, to, extra] = line.split("=").map((side) => side.trim());
    if (
      !from ||
      !to ||
      extra !== undefined ||
      rules.has(from) ||
      from.length > 80 ||
      to.length > 80 ||
      rules.size >= 40
    )
      throw Error(
        `Linha ${i + 1}: use um termo único e uma substituição, até 40 regras.`,
      );
    rules.set(from, to);
  }
  if (!rules.size) return undefined;
  const alternatives = [...rules.keys()]
    .sort((a, b) => b.length - a.length)
    .map((term) =>
      term.replace(
        /[^\p{L}\p{N} ]/gu,
        (c) => "\\u{" + c.codePointAt(0).toString(16) + "}",
      ),
    )
    .join("|");
  const pattern = new RegExp(
    `(?<![\\p{L}\\p{M}\\p{N}])(?:${alternatives})(?![\\p{L}\\p{M}\\p{N}])`,
    "gu",
  );
  return (text) => text.replace(pattern, (term) => rules.get(term));
}

export function translated(region, glossary) {
  if (region.correction) return region.correction;
  const value = region.translation || "";
  return glossary ? glossary(value) : value;
}

function fit(button) {
  if (!button.clientWidth || !button.textContent) return;
  button.classList.remove("mt-compact");
  const minimum = 12;
  const fits = (size) => {
    button.style.fontSize = size + "px";
    return (
      button.scrollHeight <= button.clientHeight + 1 &&
      button.scrollWidth <= button.clientWidth + 1
    );
  };
  if (!fits(minimum)) {
    button.classList.add("mt-compact");
    return;
  }
  let lo = minimum;
  let hi = Math.min(96, button.clientHeight);
  while (lo < hi) {
    const size = Math.ceil((hi + lo) / 2);
    if (fits(size)) lo = size;
    else hi = size - 1;
  }
  button.style.fontSize =
    Math.max(
      minimum,
      Math.min(lo, (lo * Number(button.dataset.font) * 0.88) / 100),
    ) + "px";
}

export function createRenderer(select) {
  const stage = document.getElementById("mangaStage");
  const observer =
    globalThis.ResizeObserver &&
    new ResizeObserver((entries) => {
      for (const { target } of entries)
        target.querySelectorAll(".mt-region").forEach(fit);
    });
  function clear() {
    observer?.disconnect();
    stage.querySelectorAll(".mt-layer").forEach((el) => el.remove());
  }
  function draw(index, record, settings) {
    const frame = stage.querySelector(
      `img[data-page-index="${index}"]`,
    )?.parentElement;
    if (!frame) return;
    frame.querySelector(".mt-layer")?.remove();
    observer?.unobserve(frame);
    if (!record || !settings.visible || settings.mode === "side") return;
    const layer = document.createElement("div");
    layer.className = "mt-layer";
    layer.style.setProperty("--mt-alpha", settings.opacity / 100);
    record.regions.forEach((r, i) => {
      const button = document.createElement("button");
      button.type = "button";
      const value = translated(r, settings.glossary);
      const overlay = settings.mode === "overlay" && value;
      button.className =
        "mt-region " +
        (overlay ? "mt-cover" : "mt-touch") +
        (r.dark ? " mt-dark" : "");
      button.dataset.font = settings.font;
      button.setAttribute(
        "aria-label",
        `Fala ${i + 1}. ${value || "Revisar reconhecimento"}`,
      );
      button.title = value || "Revisar reconhecimento";
      if (overlay) {
        const text = document.createElement("span");
        text.textContent = value;
        button.append(text);
      }
      Object.assign(button.style, {
        left: r.x * 100 + "%",
        top: r.y * 100 + "%",
        width: r.w * 100 + "%",
        height: r.h * 100 + "%",
      });
      button.onclick = () => select(index, i);
      layer.append(button);
    });
    frame.append(layer);
    if (observer) observer.observe(frame);
    else layer.querySelectorAll(".mt-region").forEach(fit);
  }
  return { draw, clear };
}
