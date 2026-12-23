export const translated = (r) => r.correction || r.translation || "";

function fit(button) {
  if (!button.clientWidth || !button.textContent) return;
  let lo = 4,
    hi = Math.min(96, button.clientHeight);
  while (hi - lo > 1) {
    const size = Math.floor((hi + lo) / 2);
    button.style.fontSize = size + "px";
    if (
      button.scrollHeight > button.clientHeight + 1 ||
      button.scrollWidth > button.clientWidth + 1
    )
      hi = size;
    else lo = size;
  }
  button.style.fontSize =
    Math.min(lo, ((lo * Number(button.dataset.font)) / 100) * 0.88) + "px";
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
      const value = translated(r);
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
      if (overlay) button.textContent = value;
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
