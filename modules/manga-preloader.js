export function createMangaPreloader(
  pages,
  loadPage,
  startIndex = 0,
  concurrency = 3,
) {
  const entries = new Map();
  const windowSize = 8;
  const byteBudget = 48 * 1024 * 1024;
  const pixelBudget = 32_000_000;
  let current = startIndex;
  let active = 0;
  let disposed = false;

  function createEntry(index) {
    let resolve, reject;
    const promise = new Promise((success, failure) => {
      resolve = success;
      reject = failure;
    });
    promise.catch(() => {});
    const entry = {
      promise,
      resolve,
      reject,
      state: "queued",
      requested: false,
      controller: new AbortController(),
    };
    entries.set(index, entry);
    return entry;
  }

  const distance = (index) =>
    Math.abs(index - current) * 2 + Number(index < current);
  const abort = () =>
    new DOMException("Carregamento da página interrompido", "AbortError");

  function remove(index, entry) {
    entries.delete(index);
    if (entry.state === "ready") entry.result.release?.();
    else {
      entry.controller.abort();
      entry.reject(abort());
    }
  }

  function trim(keep) {
    const ready = [...entries].filter(([, entry]) => entry.state === "ready");
    ready.sort(([a], [b]) => distance(a) - distance(b));
    let bytes = 0;
    let pixels = 0;
    let count = 0;
    for (const [index, entry] of ready) {
      bytes += entry.result.blob?.size || 0;
      const area = (entry.result.width || 0) * (entry.result.height || 0);
      pixels += area;
      count++;
      if (
        (count > windowSize || bytes > byteBudget || pixels > pixelBudget) &&
        index !== current &&
        index !== keep
      ) {
        bytes -= entry.result.blob?.size || 0;
        pixels -= area;
        count--;
        remove(index, entry);
      }
    }
  }

  function pump() {
    while (!disposed && active < concurrency) {
      const next = [...entries]
        .filter(([, entry]) => entry.state === "queued")
        .sort(
          ([a, ae], [b, be]) =>
            Number(be.requested) - Number(ae.requested) ||
            distance(a) - distance(b),
        )[0];
      if (!next) return;
      const [index, entry] = next;
      entry.state = "loading";
      active++;
      Promise.resolve()
        .then(() => loadPage(pages[index], entry.controller.signal))
        .then((result) => {
          if (entries.get(index) !== entry || disposed) {
            result.release?.();
            return;
          }
          entry.state = "ready";
          entry.result = result;
          entry.resolve(result);
          trim(index);
        })
        .catch((error) => {
          if (entries.get(index) === entry) entries.delete(index);
          entry.reject(error);
        })
        .finally(() => {
          active--;
          pump();
        });
    }
  }

  function focus(index) {
    if (
      disposed ||
      !Number.isInteger(index) ||
      index < 0 ||
      index >= pages.length
    )
      return;
    current = index;
    const start = Math.max(0, Math.min(index - 2, pages.length - windowSize));
    const end = Math.min(pages.length, start + windowSize);
    const nearby = Array.from({ length: end - start }, (_, i) => start + i);
    nearby.sort((a, b) => distance(a) - distance(b));
    const retained = new Set();
    let estimate = 0;
    for (const i of nearby) {
      const page = entries.get(i)?.result || pages[i];
      const area = (Number(page.width) || 0) * (Number(page.height) || 0);
      if (i !== current && estimate + area > pixelBudget) continue;
      estimate += area;
      retained.add(i);
    }
    for (const [i, entry] of entries)
      if (!retained.has(i) && (entry.state === "ready" || !entry.requested))
        remove(i, entry);
    for (const i of retained) if (!entries.has(i)) createEntry(i);
    pump();
  }

  function request(index, prioritize = true) {
    if (
      disposed ||
      !Number.isInteger(index) ||
      index < 0 ||
      index >= pages.length
    )
      return Promise.reject(abort());
    const entry = entries.get(index) || createEntry(index);
    entry.requested = true;
    if (prioritize) focus(index);
    else pump();
    return entry.promise;
  }

  function retry(index) {
    const entry = entries.get(index);
    if (entry?.state === "ready") remove(index, entry);
    return request(index, false);
  }

  function dispose() {
    disposed = true;
    for (const [index, entry] of [...entries].sort(([a], [b]) => a - b))
      remove(index, entry);
  }

  focus(startIndex);
  return { request, retry, focus, dispose };
}
