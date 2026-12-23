import { createAssets } from "./assets.js";
import { createOCR } from "./ocr-engine.js";
import { createTranslator } from "./translation-engine.js";
import { ocrLanguages, resources, route } from "./catalog.js";

let assets, recognize, translate, answer;
const progress = (message) => self.postMessage({ type: "progress", message });
function confirm(bytes) {
  return new Promise((resolve) => {
    answer = resolve;
    self.postMessage({ type: "confirm", bytes });
  });
}
self.onmessage = async ({ data }) => {
  if (data.type === "answer") {
    answer?.(data.allow);
    answer = null;
    return;
  }
  const { blob, width, height, quality, small, source, target } = data;
  try {
    if (source === target)
      throw Error("A origem e o destino são iguais. Escolha outro idioma.");
    assets ??= await createAssets(confirm, progress);
    recognize ??= createOCR(assets, progress);
    translate ??= createTranslator(assets, progress);
    const steps = source === "auto" ? [] : route(source, target);
    await assets.authorize([
      "tess",
      ...ocrLanguages[source],
      ...resources(steps),
    ]);
    const result = await recognize(blob, source, quality, small, width, height);
    if (result.source === target)
      throw Error("A origem e o destino são iguais. Escolha outro idioma.");
    await translate(result.regions, result.source, target);
    self.postMessage({ type: "done", result });
  } catch (error) {
    self.postMessage({
      type: error.name === "AbortError" ? "cancel" : "error",
      message: error.message || "Erro no mecanismo local.",
    });
  }
};
