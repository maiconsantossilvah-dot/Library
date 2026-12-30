export const readingDefaults = { width: 1040, threshold: 5 };
const preferenceKey = "vault_image_reading_v1";
const positionKey = "vault_image_position_v1";
const fits = ["auto", "screen", "width", "height", "original", "continuous"];
const layouts = ["auto", "horizontal", "vertical"];

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
export function classifyImage(
  width,
  height,
  threshold = readingDefaults.threshold,
) {
  const ratio = height / width;
  if (ratio >= threshold) return "strip";
  if (ratio > 1.12) return "portrait";
  if (ratio < 1 / 1.12) return "landscape";
  return "square";
}

export function imageReadingWidth({
  width,
  height,
  spaceX,
  spaceY,
  fit,
  limit,
  threshold,
  manga = false,
  fullscreen = false,
}) {
  const category = classifyImage(width, height, threshold);
  const mode =
    fit === "auto" ? (category === "strip" || manga ? "width" : "screen") : fit;
  const fitX = Math.max(1, spaceX);
  const fitY = (Math.max(1, spaceY) * width) / height;
  const original = fullscreen ? Infinity : width;
  switch (mode) {
    case "original":
      return width;
    case "height":
      return Math.min(original, fitY);
    case "screen":
      return Math.min(original, fitX, fitY);
    default:
      return Math.min(original, fitX, limit);
  }
}

export function viewportSpace(element) {
  const style = getComputedStyle(element);
  const padding = (name) => parseFloat(style[name]) || 0;
  return {
    spaceX:
      element.clientWidth - padding("paddingLeft") - padding("paddingRight"),
    spaceY:
      element.clientHeight - padding("paddingTop") - padding("paddingBottom"),
  };
}

export function readingAnchor(scroller, image) {
  if (!image) return null;
  const bounds = image.getBoundingClientRect();
  if (!bounds.height || !bounds.width) return null;
  const view = scroller.getBoundingClientRect();
  return {
    y: scroller.scrollTop
      ? clamp((view.top - bounds.top) / bounds.height, 0, 1)
      : 0,
    x: scroller.scrollLeft
      ? clamp(
          (view.left + scroller.clientWidth / 2 - bounds.left) / bounds.width,
          0,
          1,
        )
      : null,
  };
}

export function restoreReadingAnchor(
  scroller,
  image,
  anchor,
  pageStart = false,
) {
  if (!image || !anchor) return;
  const bounds = image.getBoundingClientRect();
  const view = scroller.getBoundingClientRect();
  scroller.scrollTop =
    !anchor.y && !pageStart
      ? 0
      : scroller.scrollTop + bounds.top - view.top + bounds.height * anchor.y;
  scroller.scrollLeft =
    anchor.x == null
      ? 0
      : scroller.scrollLeft +
        bounds.left -
        view.left +
        bounds.width * anchor.x -
        scroller.clientWidth / 2;
}

function read(key) {
  try {
    const data = JSON.parse(localStorage.getItem(key));
    if (data && typeof data === "object" && !Array.isArray(data)) return data;
  } catch {}
  return {};
}

function write(key, values) {
  try {
    localStorage.setItem(key, JSON.stringify(values));
  } catch {}
}

function valid(values = {}) {
  values ||= {};
  const result = {};
  if (fits.includes(values.fit)) result.fit = values.fit;
  if (layouts.includes(values.layout)) result.layout = values.layout;
  if (Number.isFinite(values.width))
    result.width = clamp(values.width, 240, 2400);
  if (Number.isFinite(values.threshold))
    result.threshold = clamp(values.threshold, 2, 50);
  return result;
}

export function readingPreferences(
  file,
  dimensions,
  defaults,
  saved = read(preferenceKey),
) {
  const base = { ...readingDefaults, ...defaults, ...valid(saved.global) };
  const category = classifyImage(
    dimensions.width,
    dimensions.height,
    base.threshold,
  );
  return {
    ...base,
    ...valid(saved["category:" + category]),
    ...(file.folderId && valid(saved["folder:" + file.folderId])),
    ...valid(saved["file:" + file.id]),
  };
}

export function readingPreferenceResolver(defaults) {
  const saved = read(preferenceKey);
  return (file, dimensions) =>
    readingPreferences(file, dimensions, defaults, saved);
}

export function readingOptions() {
  return `<details class="image-reading-options">
    <summary>Preferências de leitura</summary>
    <div class="image-reading-fields">
      <label>Largura máxima (px) <input data-reading-width type="number" min="240" max="2400" required></label>
      <label>Detectar tira a partir de 1:<input data-reading-threshold type="number" min="2" max="50" required></label>
      <label>Memorizar para <select data-reading-scope>
        <option value="file">Este arquivo</option><option value="folder">Esta pasta</option>
        <option value="category">Esta proporção</option><option value="global">Todos os arquivos</option>
      </select></label>
      <button type="button" data-reading-save>Salvar preferência</button>
      <button type="button" data-reading-reset>Herdar preferência</button>
      <output data-reading-status></output>
    </div>
  </details>`;
}

export function bindReadingOptions(container, current, apply, defaults) {
  const width = container.querySelector("[data-reading-width]");
  const threshold = container.querySelector("[data-reading-threshold]");
  const scope = container.querySelector("[data-reading-scope]");
  const output = container.querySelector("[data-reading-status]");
  const refresh = () => {
    const { file, dimensions, preference } = current();
    if (!file) return;
    width.value = preference.width;
    threshold.value = preference.threshold;
    const category = classifyImage(
      dimensions.width,
      dimensions.height,
      valid(read(preferenceKey).global).threshold,
    );
    const label = {
      strip: "Tiras",
      portrait: "Retratos",
      landscape: "Paisagens",
      square: "Quadradas",
    };
    scope.querySelector('[value="category"]').textContent = label[category];
    scope.querySelector('[value="folder"]').disabled = !file.folderId;
    if (!file.folderId && scope.value === "folder") scope.value = "file";
    output.value = "";
  };
  container.querySelector("summary").addEventListener("click", () => {
    if (!container.open) refresh();
  });
  function change(save) {
    const { file, dimensions, preference } = current();
    if (!file) return;
    const values = read(preferenceKey);
    const category = classifyImage(
      dimensions.width,
      dimensions.height,
      valid(values.global).threshold,
    );
    const key = {
      global: "global",
      category: "category:" + category,
      folder: file.folderId && "folder:" + file.folderId,
      file: "file:" + file.id,
    }[scope.value];
    if (
      !key ||
      (save && (!width.validity.valid || !threshold.validity.valid))
    ) {
      output.value = "Confira os limites da largura e da proporção.";
      return;
    }
    if (save)
      values[key] = valid({
        ...preference,
        width: Number(width.value),
        threshold: Number(threshold.value),
      });
    else delete values[key];
    write(preferenceKey, values);
    apply(readingPreferences(file, dimensions, defaults(), values));
    refresh();
    output.value = save ? "Preferência salva." : "Preferência herdada.";
  }
  container.querySelector("[data-reading-save]").onclick = () => change(true);
  container.querySelector("[data-reading-reset]").onclick = () => change(false);
  return refresh;
}

export function imagePosition(file) {
  const anchor = read(positionKey)[file.id];
  return Number.isFinite(anchor?.y)
    ? {
        y: clamp(anchor.y, 0, 1),
        x: Number.isFinite(anchor.x) ? clamp(anchor.x, 0, 1) : null,
      }
    : null;
}

export function rememberImagePosition(file, anchor) {
  if (!file?.id || !anchor || file.privateVault) return;
  const positions = read(positionKey);
  delete positions[file.id];
  if (anchor.y > 0 || anchor.x != null) positions[file.id] = anchor;
  write(positionKey, Object.fromEntries(Object.entries(positions).slice(-200)));
}

export function forgetImageReading(files, folders) {
  const values = read(preferenceKey);
  const positions = read(positionKey);
  for (const id of files) {
    delete positions[id];
    delete values["file:" + id];
  }
  for (const id of folders) delete values["folder:" + id];
  write(positionKey, positions);
  write(preferenceKey, values);
}

export function scrollProgress(scroller) {
  const travel = scroller.scrollHeight - scroller.clientHeight;
  return travel > 1 ? clamp(scroller.scrollTop / travel, 0, 1) : 0;
}

export function lastImageRead(pages) {
  const index = new Map(pages.map(({ id }, i) => [id, i]));
  const id = Object.keys(read(positionKey))
    .reverse()
    .find((id) => index.has(id));
  return index.get(id) ?? -1;
}
