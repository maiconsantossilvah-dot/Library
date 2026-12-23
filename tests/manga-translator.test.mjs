import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { IDBFactory } from "fake-indexeddb";
import { createQueue } from "../modules/manga-translator/translation-queue.js";
import {
  cacheIdentity,
  clearPages,
  getPage,
  putPage,
} from "../modules/manga-translator/translation-cache.js";
import {
  detectSource,
  recognizedLines,
  ordered,
} from "../modules/manga-translator/text-detector.js";
import { tilePlan } from "../modules/manga-translator/image-preprocessor.js";
import {
  chunks,
  splitSpeaker,
} from "../modules/manga-translator/translation-engine.js";
import {
  files,
  resources,
  route,
  ocrLanguages,
} from "../modules/manga-translator/catalog.js";

test("tradução: invalida conteúdo, modelo e opções, separa contas e apaga vestígios do cofre", async () => {
  globalThis.indexedDB = new IDBFactory();
  const settings = { source: "ja", target: "pt-BR", quality: "balanced" };
  const first = cacheIdentity("a", "1", "hash", settings);
  const second = { ...first, image: "2" };
  const other = { ...first, account: "b" };
  const region = {
    text: "元気ですか",
    translation: "Como vai?",
    correction: "Tudo bem?",
  };
  for (const row of [first, second, other])
    await putPage({ ...row, regions: [region] });
  assert.deepEqual((await getPage(first)).regions, [region]);
  for (const item of [
    { hash: "other" },
    { version: "future" },
    { target: "en" },
    { quality: "fine" },
    { language: "ko" },
  ])
    assert.equal(await getPage({ ...first, ...item }), null);
  await clearPages(["a"], ["1"]);
  assert.equal(await getPage(first), null);
  assert.ok(await getPage(second));
  assert.ok(await getPage(other));
  await clearPages(["a"]);
  assert.equal(await getPage(second), null);
  assert.ok(await getPage(other));
  await clearPages(null, new Set(["1"]));
  assert.equal(await getPage(other), null);
  await assert.rejects(putPage(first, AbortSignal.abort()), {
    name: "AbortError",
  });
  assert.equal(await getPage(first), null);
});

const tick = () => new Promise((resolve) => setImmediate(resolve));
test("fila: muda a prioridade, limita a janela, pausa, retoma e cancela o capítulo", async () => {
  const order = [],
    jobs = [];
  let active = 0,
    peak = 0;
  const q = createQueue(
    7,
    async (i, signal) => {
      order.push(i);
      peak = Math.max(peak, ++active);
      await new Promise((resolve) => {
        jobs.push({ signal, resolve });
        signal.addEventListener("abort", resolve, { once: true });
      });
      active--;
    },
    assert.fail,
    () => {},
  );
  q.navigate(0, 2);
  q.navigate(4, 2);
  jobs[0].resolve();
  await tick();
  assert.deepEqual(order, [0, 4]);
  q.pause();
  await tick();
  assert(jobs[1].signal.aborted);
  q.resume();
  for (const i of [2, 3, 4]) {
    jobs[i].resolve();
    await tick();
  }
  assert.deepEqual(order, [0, 4, 4, 5, 6]);
  q.navigate(4, 2);
  assert.equal(q.busy, false);
  q.request();
  q.close();
  await tick();
  assert(jobs.at(-1).signal.aborted);
  assert.equal(peak, 1);
  assert.equal(active, 0);
});
test("fila: capítulo começa na página atual e continua após falha isolada de OCR", async () => {
  const order = [],
    failures = [];
  const q = createQueue(
    4,
    async (i) => {
      order.push(i);
      if (i === 1) throw Error("OCR");
    },
    (i) => failures.push(i),
    () => {},
  );
  q.navigate(2, -1);
  q.request();
  await tick();
  assert.deepEqual(order, [2, 0, 1, 3]);
  assert.deepEqual(failures, [1]);
  assert.equal(q.busy, false);
});
test("regiões: ordem por linha, colunas da direita e faixas duplicadas", () => {
  const a = { text: "右", x: 0.62, y: 0.09, w: 0.2, h: 0.25, confidence: 96 };
  const b = { ...a, text: "左", x: 0.02 };
  const c = { ...a, text: "下", x: 0.3, y: 0.65 };
  const duplicate = { ...a, confidence: 44, y: 0.11 };
  assert.deepEqual(ordered([c, b, duplicate, a], "ja"), [a, b, c]);
  assert.deepEqual(ordered([a, c, b], "zh-Hant"), [a, b, c]);
  assert.deepEqual(ordered([a, c, b], "ko"), [b, a, c]);
  assert.equal(detectSource([{ text: "元気ですか" }]), "ja");
  assert.equal(detectSource([{ text: "你好嗎謝謝你" }]), "zh-Hant");
  assert.equal(detectSource([{ text: "안녕하세요" }]), "ko");
  assert.throws(
    () => detectSource([{ text: "Hello", uncertain: true }]),
    /incerto/,
  );
});
test("faixas cobrem tiras longas com sobreposição e limite de pixels", () => {
  for (const small of [true, false]) {
    const { w, h, tile, offsets } = tilePlan(900, 30000, "fine", small);
    assert(w * tile <= (small ? 1350000 : 3200000));
    assert.equal(offsets.at(-1) + tile, h);
    assert(
      offsets.slice(1).every((y, i) => y > offsets[i] && y < offsets[i] + tile),
    );
  }
});
test("tradução: preserva frases, limita legendas e seleciona só as etapas necessárias", () => {
  assert.deepEqual(chunks("Hello, my friend! How are you?"), [
    "Hello, my friend!",
    "How are you?",
  ]);
  assert(chunks("字".repeat(900)).every((s) => s.length <= 190));
  assert.deepEqual(route("en", "pt-BR"), ["opus-mt-en-ROMANCE"]);
  assert.deepEqual(route("zh-Hant", "pt-BR"), [
    "opus-mt-zh-en",
    "opus-mt-en-ROMANCE",
  ]);
  assert.deepEqual(route("ko", "en"), ["opus-mt-ko-en"]);
  for (const lang of Object.keys(ocrLanguages).filter((l) => l !== "auto")) {
    const keys = [
      "tess",
      ...ocrLanguages[lang],
      ...resources(route(lang, "pt-BR")),
    ];
    for (const key of keys) {
      const [url, size, hash] = files[key];
      assert.match(url, /^https:\/\/(huggingface\.co|cdn\.jsdelivr\.net)\//);
      assert(size > 0);
      assert.equal(Buffer.from(hash, "base64").length, 32);
      if (url.startsWith("https://huggingface.co/"))
        assert.match(url, /resolve\/[a-f0-9]{40}\//);
    }
  }
});
test("publicação: todos os módulos e estilos do tradutor estão disponíveis offline", async () => {
  const sw = await fs.readFile("sw.js", "utf8");
  for (const name of await fs.readdir("modules/manga-translator"))
    assert(sw.includes("./modules/manga-translator/" + name), name);
});
test("OCR vertical: elimina apenas a linha fraca sobreposta e preserva falas distintas", () => {
  const lines = [
    {
      text: "你好嗎",
      confidence: 96,
      bbox: { x0: 100, y0: 0, x1: 170, y1: 250 },
    },
    { text: "謝謝你", confidence: 95, bbox: { x0: 0, y0: 0, x1: 70, y1: 250 } },
    { text: "erro", confidence: 21, bbox: { x0: 0, y0: 80, x1: 49, y1: 210 } },
    {
      text: "incerto",
      confidence: 35,
      bbox: { x0: 190, y0: 90, x1: 215, y1: 190 },
    },
  ];
  assert.deepEqual(
    recognizedLines([{ paragraphs: [{ lines }] }]).map((l) => l.text),
    ["你好嗎", "謝謝你", "incerto"],
  );
});
test("tradução: preserva o nome explícito do interlocutor", () => {
  assert.deepEqual(splitSpeaker("Akira: Hello!"), {
    label: "Akira: ",
    speech: "Hello!",
  });
  assert.equal(splitSpeaker("明美：こんにちは").speech, "こんにちは");
  assert.equal(splitSpeaker("Hello, my friend!").label, "");
});
