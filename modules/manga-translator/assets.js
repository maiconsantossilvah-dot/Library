import { files } from "./catalog.js";

// This cache contains public binaries only. The worker never receives account
// credentials, Drive URLs, or a caller-provided download address.
export async function createAssets(confirm, progress) {
  const cache = await caches.open("vault-manga-models-v1");
  const approved = new Set();

  async function authorize(keys) {
    const cached = new Set((await cache.keys()).map((r) => r.url));
    const pending = keys.filter(
      (k) => !approved.has(k) && !cached.has(files[k][0]),
    );
    if (!pending.length) return;
    const bytes = pending.reduce((sum, k) => sum + files[k][1], 0);
    if (!(await confirm(bytes)))
      throw new DOMException("Download cancelado.", "AbortError");
    pending.forEach((k) => approved.add(k));
  }

  async function prepare(keys) {
    await authorize(keys);
    for (const key of keys) {
      const [url, size, sha] = files[key];
      if (await cache.match(url)) continue;
      if (!approved.has(key)) await authorize([key]);
      if (!approved.has(key)) continue;
      const controller = new AbortController();
      let timeout;
      function watchdog() {
        clearTimeout(timeout);
        timeout = setTimeout(() => controller.abort(), 75000);
      }
      try {
        watchdog();
        const label = key.split("/")[0];
        progress("Download · " + label);
        const response = await fetch(url, {
          signal: controller.signal,
          credentials: "omit",
          referrerPolicy: "no-referrer",
        });
        if (!response.ok) throw Error();
        const reader = response.body.getReader();
        const data = new Uint8Array(size);
        let offset = 0,
          last = 0;
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          watchdog();
          data.set(value, offset);
          offset += value.length;
          if (
            size >= 100000 &&
            (performance.now() - last > 180 || offset === size)
          ) {
            progress(
              `Download · ${label} · ${(offset / 1e6).toFixed(1)} / ${(size / 1e6).toFixed(1)} MB`,
            );
            last = performance.now();
          }
        }
        if (
          offset !== size ||
          btoa(
            String.fromCharCode(
              ...new Uint8Array(await crypto.subtle.digest("SHA-256", data)),
            ),
          ) !== sha
        )
          throw Error();
        await cache.put(
          url,
          new Response(data, { headers: { "Content-Length": String(size) } }),
        );
      } catch (error) {
        if (error.name === "QuotaExceededError")
          throw Error(
            "Sem espaço para os modelos. Libere armazenamento e tente novamente.",
          );
        throw Error(
          "Falha no download ou na verificação de " +
            key +
            ". Verifique a conexão e tente novamente.",
        );
      } finally {
        clearTimeout(timeout);
      }
    }
  }

  async function read(key) {
    const asset = files[key] && (await cache.match(files[key][0]));
    if (!asset) throw Error("Modelo ausente. Tente baixar novamente.");
    return asset;
  }
  async function loadScript(key, extra = "") {
    const url = URL.createObjectURL(
      new Blob([await (await read(key)).blob(), extra], {
        type: "text/javascript",
      }),
    );
    try {
      return await import(url);
    } finally {
      URL.revokeObjectURL(url);
    }
  }
  return { authorize, prepare, read, loadScript };
}
