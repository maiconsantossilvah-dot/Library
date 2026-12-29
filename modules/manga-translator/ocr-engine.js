import { ocrLanguages } from "./catalog.js";
import { tilePlan, grayscale, crop } from "./image-preprocessor.js";
import {
  detect,
  ordered,
  script,
  detectSource,
  languageEvidence,
  mergeDetectedLanguages,
  overlap,
  recognizedLines,
} from "./text-detector.js";

function clean(value) {
  return value
    .trim()
    .replace(/\s+/gu, " ")
    .replace(
      /(?<=[\p{Script=Han}ぁ-ヿ]) (?=[\p{Script=Han}ぁ-ヿ。！？、])/gu,
      "",
    );
}
function region(box, text, confidence, plan, offset, source) {
  text = clean(text);
  if (!/[\p{L}\p{N}]/u.test(text) || confidence < 12 || text.length > 1400)
    return null;
  const language = script(text);
  const mismatch =
    source !== "auto" &&
    language &&
    !source.startsWith(language.slice(0, 2)) &&
    !(language.startsWith("zh") && source === "ja");
  const uncertain = confidence < 62 || !!mismatch || text.length < 2;
  return {
    text,
    confidence,
    uncertain,
    vertical: box.vertical,
    dark: box.dark,
    edge:
      (offset > 0 && box.y < 4) ||
      (offset + plan.tile < plan.h && box.y + box.h > plan.tile - 4),
    x: box.x / plan.w,
    y: (box.y + offset) / plan.h,
    w: box.w / plan.w,
    h: box.h / plan.h,
  };
}

export function createOCR(assets, progress) {
  let core, api, current;
  const loaded = new Set();
  async function select(langs) {
    const name = langs.join("+");
    if (current === name) return;
    progress("Carregando OCR · " + name);
    core ??= await (
      await assets.loadScript("tess", "\nexport default TesseractCore;")
    ).default({ TesseractProgress: () => {} });
    if (api) {
      api.End();
      core.destroy(api);
      current = null;
    }
    for (const lang of langs) {
      const path = lang + ".traineddata";
      if (loaded.has(path)) continue;
      const stream = (await assets.read(lang)).body.pipeThrough(
        new DecompressionStream("gzip"),
      );
      core.FS.writeFile(
        path,
        new Uint8Array(await new Response(stream).arrayBuffer()),
      );
      loaded.add(path);
    }
    api = new core.TessBaseAPI();
    if (api.Init(null, name, 1) !== 0) throw Error("Falha ao iniciar o OCR.");
    current = name;
  }
  function recognize({ pixels, width, height }, mode) {
    const ptr = core._malloc(pixels.length);
    try {
      core.HEAPU8.set(pixels, ptr);
      api.SetPageSegMode(mode);
      api.SetImage(ptr, width, height, 1, width);
      api.SetSourceResolution(220);
      if (api.Recognize(null) !== 0)
        throw Error("Falha no reconhecimento de texto.");
      if (mode === 11) return JSON.parse(api.GetJSONText()).blocks || [];
      if (mode === 5) {
        const lines = recognizedLines(
          JSON.parse(api.GetJSONText()).blocks || [],
        );
        if (lines.length)
          return {
            text: lines.map((l) => l.text.trim()).join("\n"),
            confidence: Math.round(
              lines.reduce((n, l) => n + l.confidence, 0) / lines.length,
            ),
          };
      }
      return { text: api.GetUTF8Text(), confidence: api.MeanTextConf() };
    } finally {
      api.Clear();
      core._free(ptr);
    }
  }
  return async function ocr(blob, source, quality, small, width, height, hint) {
    const languages = ocrLanguages[source];
    await assets.prepare(["tess", ...languages]);
    // Ask the decoder for a bounded bitmap without touching the original.
    const scale = Math.min(
      1,
      Math.sqrt((small ? 6e6 : 14e6) / (width * height)),
      (small ? 1400 : 2400) / width,
    );
    const image =
      scale < 1
        ? await createImageBitmap(blob, {
            resizeWidth: Math.max(1, Math.round(width * scale)),
            resizeHeight: Math.max(1, Math.round(height * scale)),
            resizeQuality: "high",
          })
        : await createImageBitmap(blob);
    const regions = [];
    let remainingJapaneseProbes = quality === "fast" ? 0 : 2;
    try {
      const plan = tilePlan(image.width, image.height, quality, small);
      for (const [i, offset] of plan.offsets.entries()) {
        const part =
          plan.offsets.length > 1
            ? ` · faixa ${i + 1}/${plan.offsets.length}`
            : "";
        progress("Localizando balões e legendas" + part);
        const gray = grayscale(image, plan, offset, quality);
        const boxes = detect(gray, plan.w, plan.tile, source);
        const candidates = [];
        let done = 0;
        for (const vertical of [true, false]) {
          const subset = boxes.filter((b) => b.vertical === vertical);
          if (!subset.length && vertical) continue;
          if (!subset.length && candidates.some((r) => !r.uncertain)) continue;
          await select(
            languages.filter((lang) => lang.endsWith("_vert") === vertical),
          );
          const probes = [];
          for (const box of subset) {
            progress(`Reconhecendo texto${part} · ${++done}/${boxes.length}`);
            const mode = vertical ? 5 : 6;
            let result = recognize(crop(gray, plan.w, box, false), mode);
            if (quality !== "fast" && result.confidence < 65) {
              const retry = recognize(crop(gray, plan.w, box, true), mode);
              if (retry.confidence > result.confidence) result = retry;
            }
            const item = region(
              box,
              result.text,
              result.confidence,
              plan,
              offset,
              source,
            );
            if (item) candidates.push(item);
            if (
              source === "auto" && vertical &&
              (!item || item.uncertain || !languageEvidence(item.text)) &&
              probes.length < remainingJapaneseProbes
            )
              probes.push({ box, item });
          }
          if (probes.length) {
            remainingJapaneseProbes -= probes.length;
            await select(["jpn_vert"]);
            for (const { box, item } of probes) {
              const result = recognize(crop(gray, plan.w, box, false), 5);
              const evidence = languageEvidence(result.text);
              if (evidence?.language !== "ja" || evidence.score < 2 || result.confidence < 62)
                continue;
              const retry = region(box, result.text, result.confidence, plan, offset, source);
              if (!retry) continue;
              if (item) candidates[candidates.indexOf(item)] = retry;
              else candidates.push(retry);
            }
          }
          if (
            !vertical &&
            (quality === "fine" || !candidates.some((r) => !r.uncertain))
          ) {
            progress("Reconhecendo texto fora dos balões" + part);
            const blocks = recognize(
              { pixels: gray, width: plan.w, height: plan.tile },
              11,
            );
            for (const block of blocks) {
              const { x0, y0, x1, y1 } = block.bbox;
              const box = {
                x: x0,
                y: y0,
                w: x1 - x0,
                h: y1 - y0,
                dark: false,
                vertical: false,
              };
              const item = region(
                box,
                block.text,
                block.confidence,
                plan,
                offset,
                source,
              );
              if (
                item &&
                !candidates.some(
                  (c) => c.text.includes(item.text) && overlap(c, item) > 0.52,
                )
              )
                candidates.push(item);
            }
          }
        }
        regions.push(...candidates);
      }
    } finally {
      image.close();
    }
    if (!regions.length)
      throw Error(
        "Nenhum texto reconhecido. Confira o idioma ou use qualidade alta.",
      );
    if (source === "auto") {
      // The combined dictionary is useful for script identification but
      // can break words or confuse similar characters. Read again with
      // just the chosen dictionary and its layout rules.
      const candidates = ordered(regions, "auto");
      let detected,
        inherited = false;
      try {
        detected = detectSource(candidates, undefined, true);
      } catch (error) {
        if (!hint) throw error;
        detected = detectSource(candidates, hint);
        inherited = true;
      }
      progress("Idioma detectado · " + detected);
      const primary = await ocr(blob, detected, quality, small, width, height);
      return {
        ...primary,
        inherited,
        regions: mergeDetectedLanguages(primary.regions, candidates, detected),
      };
    }
    return { source, regions: ordered(regions, source) };
  };
}
