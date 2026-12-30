import test from "node:test";
import assert from "node:assert/strict";
import { createMangaPreloader } from "../modules/manga-preloader.js";

test("pré-carrega o capítulo em segundo plano e reutiliza páginas ao navegar", async () => {
  const started = [];
  const pending = new Map();
  const released = [];
  const pages = Array.from({ length: 5 }, (_, index) => index);
  const preloader = createMangaPreloader(
    pages,
    (index) =>
      new Promise((resolve) => {
        started.push(index);
        pending.set(index, () =>
          resolve({
            url: `page-${index}`,
            release: () => released.push(index),
          }),
        );
      }),
    0,
    2,
  );

  await Promise.resolve();
  assert.deepEqual(started, [0, 1]);
  const current = preloader.request(0);
  pending.get(0)();
  assert.equal((await current).url, "page-0");
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(started, [0, 1, 2]);

  for (const index of [1, 2, 3, 4]) {
    pending.get(index)();
    assert.equal((await preloader.request(index)).url, `page-${index}`);
    await new Promise((resolve) => setImmediate(resolve));
  }
  assert.deepEqual(started, [0, 1, 2, 3, 4]);
  assert.equal((await preloader.request(0)).url, "page-0");
  assert.equal(started.length, 5);
  preloader.dispose();
  assert.deepEqual(released, [0, 1, 2, 3, 4]);
});

test("prioriza a página escolhida durante o carregamento", async () => {
  const started = [];
  let finishFirst;
  const preloader = createMangaPreloader(
    [0, 1, 2, 3, 4],
    (index) => {
      started.push(index);
      if (index === 0)
        return new Promise((resolve) => {
          finishFirst = () => resolve({ url: "page-0" });
        });
      return Promise.resolve({ url: `page-${index}` });
    },
    0,
    1,
  );
  await Promise.resolve();
  const selected = preloader.request(4);
  finishFirst();
  assert.equal((await selected).url, "page-4");
  assert.deepEqual(started.slice(0, 2), [0, 4]);
  preloader.dispose();
});

test("limita a janela de um capítulo longo e libera páginas ao saltar ou fechar", async () => {
  const started = [];
  const released = [];
  const pages = Array.from({ length: 100 }, (_, index) => index);
  const preloader = createMangaPreloader(pages, async (index) => {
    started.push(index);
    return { url: `page-${index}`, release: () => released.push(index) };
  });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(started.length, 8);
  assert.equal((await preloader.request(70)).url, "page-70");
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(started.length, 16);
  assert.equal(released.length, 8);
  assert(started.slice(8).every((index) => index >= 68 && index <= 75));
  preloader.dispose();
  assert.equal(released.length, 16);
});

test("a janela cancela trabalho especulativo fora da nova área, preservando o pedido explícito", async () => {
  const pages = Array.from({ length: 30 }, (_, index) => index);
  const started = new Map();
  const preloader = createMangaPreloader(pages, (index, signal) => {
    started.set(index, signal);
    if (index > 10) return Promise.resolve({ url: `page-${index}` });
    return new Promise((_, reject) =>
      signal.addEventListener("abort", () => reject(signal.reason), {
        once: true,
      }),
    );
  });
  await Promise.resolve();
  const pinned = preloader.request(0, false);
  assert.equal((await preloader.request(20)).url, "page-20");
  assert.equal(started.get(0).aborted, false);
  assert.equal(started.get(1).aborted, true);
  assert.equal(started.get(2).aborted, true);
  preloader.dispose();
  await assert.rejects(pinned, { name: "AbortError" });
});
