import { resources, route } from "./catalog.js";

const probes = {
  "opus-mt-en-ROMANCE": [">>pt_br<< Thank you very much!", /obrigad|agradeço/i],
  "opus-mt-ja-en": ["ありがとうございます。", /thank/i],
  "opus-mt-zh-en": ["非常感谢你！", /thank/i],
  "opus-mt-ko-en": ["감사합니다.", /thank/i],
};
const prefixes = { "pt-BR": ">>pt_br<< ", es: ">>es<< " };

// Marian can drop a second sentence. Segment after joining the lines of a
// balloon, then bound unusually long captions below the encoder limit.
export function chunks(text) {
  const parts = [];
  const sentences =
    typeof Intl.Segmenter === "function"
      ? new Intl.Segmenter("und", { granularity: "sentence" }).segment(text)
      : [{ segment: text }];
  for (const { segment } of sentences) {
    let rest = segment.trim();
    while (rest.length > 190) {
      const sample = rest.slice(0, 190);
      let end = Math.max(
        ...Array.from(
          sample.matchAll(/[。！？.!?]\s*/gu),
          (m) => m.index + m[0].length,
        ),
        0,
      );
      if (end < 60) end = sample.lastIndexOf(" ");
      if (end < 60) end = 190;
      parts.push(rest.slice(0, end).trim());
      rest = rest.slice(end).trim();
    }
    if (rest) parts.push(rest);
  }
  return parts;
}

export function splitSpeaker(text) {
  // Preserve short, explicit speaker labels on both legs of a pivot.
  const label =
    text.match(
      /^(?:[\p{Lu}][\p{L}'’-]{1,20}(?: [\p{Lu}][\p{L}'’-]{1,20})?|[\p{Script=Han}\p{Script=Hangul}ぁ-ヿ]{2,8})[：:]\s*(?=\S)/u,
    )?.[0] || "";
  return { label, speech: text.slice(label.length) };
}

export function createTranslator(assets, progress) {
  let runtime, active, gpu, wasmUrl;
  const memo = new Map();
  async function init() {
    const { env, pipeline } = await assets.loadScript("transformers");
    env.allowRemoteModels = false;
    env.allowLocalModels = true;
    env.localModelPath = "/vault-models/";
    env.useBrowserCache = false;
    env.useCustomCache = true;
    env.customCache = {
      match: (key) =>
        key.startsWith(env.localModelPath)
          ? assets.read(key.slice(env.localModelPath.length))
          : undefined,
      put: async () => {},
    };
    const wasm = env.backends.onnx.wasm;
    wasm.numThreads = 1;
    wasmUrl ??= URL.createObjectURL(
      new Blob([await (await assets.read("wasm")).blob()], {
        type: "application/wasm",
      }),
    );
    wasm.wasmPaths = { wasm: wasmUrl };
    return pipeline;
  }
  async function reset() {
    const previous = active;
    active = null;
    await previous?.pipe.dispose().catch(() => {});
  }
  async function load(model) {
    if (active?.model === model) return;
    await reset();
    if (gpu === undefined) {
      const adapter = await navigator.gpu?.requestAdapter().catch(() => null);
      gpu = !!adapter && !adapter.info?.isFallbackAdapter;
    }
    progress("Carregando tradução · " + (gpu ? "WebGPU" : "WebAssembly"));
    runtime ??= await init();
    const pipe = await runtime("translation", model, {
      dtype: "q8",
      device: gpu ? "webgpu" : "wasm",
    });
    active = { model, pipe };
    if (gpu) {
      // Some WebGPU adapters accept q8 but produce corrupt, repetitive tokens.
      const [sample, expected] = probes[model];
      const [result] = await pipe(sample, { num_beams: 1, max_new_tokens: 12 });
      if (!expected.test(result.translation_text))
        throw Error("WebGPU incompatível");
    }
  }
  async function infer(model, input) {
    try {
      await load(model);
      const [result] = await active.pipe(input, {
        num_beams: 1,
        max_new_tokens: 160,
        no_repeat_ngram_size: 4,
      });
      const text = result.translation_text.trim();
      if (!text || /(.{3,24})\1{3,}/iu.test(text))
        throw Error("Resultado de tradução inválido.");
      return text;
    } catch (error) {
      if (!gpu)
        throw Error(
          "Falha na tradução local. Tente novamente ou use uma qualidade menor.",
        );
      gpu = false;
      await reset();
      runtime = null;
      progress("WebGPU incompatível · usando WebAssembly");
      return infer(model, input);
    }
  }

  return async function translate(regions, source, target) {
    const steps = route(source, target);
    const texts = [
      ...new Set(regions.filter((r) => !r.uncertain).map((r) => r.text)),
    ];
    if (!texts.length) return;
    await assets.prepare(resources(steps));
    const dialogues = texts.map(splitSpeaker);
    let values = dialogues.map((d) => d.speech);
    for (const [step, model] of steps.entries()) {
      const prefix = model === "opus-mt-en-ROMANCE" ? prefixes[target] : "";
      const next = [];
      for (const [i, text] of values.entries()) {
        progress(
          `Traduzindo · etapa ${step + 1}/${steps.length} · fala ${i + 1}/${values.length}`,
        );
        const key = JSON.stringify([model, prefix, text]);
        if (!memo.has(key)) {
          const parts = [];
          for (const part of chunks(text))
            parts.push(await infer(model, prefix + part));
          if (memo.size >= 300) memo.delete(memo.keys().next().value);
          memo.set(key, parts.join(" "));
        }
        next.push(memo.get(key));
      }
      values = next;
    }
    const results = new Map(
      texts.map((text, i) => [text, dialogues[i].label + values[i]]),
    );
    for (const region of regions)
      if (!region.uncertain) region.translation = results.get(region.text);
  };
}
