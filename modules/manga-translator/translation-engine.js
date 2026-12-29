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

function reviewTranslation(original, value, target) {
  const normalize = (text) => text.normalize("NFKC").toLowerCase().trim();
  const numbers = (text) =>
    (normalize(text).match(/\p{Nd}+/gu) || []).sort().join(" ");
  const issues = [];
  if (numbers(original) !== numbers(value)) issues.push("numbers");
  if (
    target !== "en" &&
    /\p{L}{3}.*\s+\p{L}{2}|[\p{Script=Han}ぁ-ヿ\p{Script=Hangul}]{4}/u.test(
      original,
    ) &&
    normalize(original) === normalize(value)
  )
    issues.push("unchanged");
  return issues;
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
      const text = result?.translation_text?.trim() || "";
      const issue = !text
        ? "empty"
        : /(.{3,24})\1{3,}/iu.test(text)
          ? "repetition"
          : null;
      if (issue && gpu) throw Error("Resultado de tradução inválido.");
      return { text, issue };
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

  async function translateSpeech(model, prefix, speech) {
    const key = JSON.stringify([model, prefix, speech]);
    if (memo.has(key)) return { text: memo.get(key) };
    const parts = [];
    for (const part of chunks(speech)) {
      const result = await infer(model, prefix + part);
      if (result.issue) return result;
      parts.push(result.text);
    }
    const text = parts.join(" ");
    if (!text) return { issue: "empty" };
    if (memo.size >= 300) memo.delete(memo.keys().next().value);
    memo.set(key, text);
    return { text };
  }

  return async function translate(regions, source, target) {
    const jobs = regions
      .filter((r) => !r.uncertain)
      .map((region) => {
        const language = region.source || source;
        const { label, speech } = splitSpeaker(region.text);
        return {
          region,
          label,
          speech,
          value: speech,
          steps: language === target ? [] : route(language, target),
        };
      });
    if (!jobs.length) return;
    const models = [...new Set(jobs.flatMap((job) => job.steps))];
    await assets.prepare(resources(models));
    for (
      let step = 0;
      step < Math.max(...jobs.map((job) => job.steps.length));
      step++
    ) {
      for (const model of models) {
        const prefix = model === "opus-mt-en-ROMANCE" ? prefixes[target] : "";
        for (const [i, job] of jobs.entries()) {
          if (job.issue || job.steps[step] !== model) continue;
          progress(
            `Traduzindo · etapa ${step + 1} · fala ${i + 1}/${jobs.length}`,
          );
          const { text, issue } = await translateSpeech(
            model,
            prefix,
            job.value,
          );
          job.issue = issue;
          job.value = text;
        }
      }
    }
    for (const job of jobs) {
      if (job.issue) job.region.issues = [job.issue];
      else {
        job.region.translation = job.label + job.value;
        if (job.steps.length)
          job.region.issues = reviewTranslation(job.speech, job.value, target);
      }
    }
  };
}
