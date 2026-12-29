// Tiny WASM module returning i8x16.splat. The bundled ONNX runtime requires SIMD.
// prettier-ignore
const simdProbe = Uint8Array.of(
  0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123,
  3, 2, 1, 0, 10, 8, 1, 6, 0, 65, 0, 253, 15, 11,
);

export function supported() {
  return !!(
    globalThis.isSecureContext &&
    globalThis.Worker &&
    globalThis.WebAssembly &&
    WebAssembly.validate(simdProbe) &&
    globalThis.HTMLDialogElement?.prototype?.showModal &&
    globalThis.OffscreenCanvas &&
    globalThis.createImageBitmap &&
    globalThis.DecompressionStream &&
    globalThis.caches &&
    globalThis.crypto?.subtle &&
    globalThis.indexedDB
  );
}

export function createEngine() {
  let worker;
  const dispose = () => {
    worker?.terminate();
    worker = null;
  };
  return {
    dispose,
    run(image, settings, signal, progress, confirm, hint) {
      signal.throwIfAborted();
      worker ??= new Worker(
        new URL("modules/manga-translator/worker.js", document.baseURI),
        { type: "module" },
      );
      return new Promise((resolve, reject) => {
        const stop = () => {
          dispose();
          reject(signal.reason);
        };
        signal.addEventListener("abort", stop, { once: true });
        const finish = (error, result) => {
          signal.removeEventListener("abort", stop);
          if (error) {
            dispose();
            reject(error);
          } else {
            worker.onmessage = worker.onerror = null;
            resolve(result);
          }
        };
        worker.onerror = () =>
          finish(
            Error(
              "Falha ao carregar o mecanismo local. Confira a conexão e a compatibilidade do navegador.",
            ),
          );
        worker.onmessage = async ({ data }) => {
          if (signal.aborted) return;
          if (data.type === "progress") progress(data.message);
          else if (data.type === "confirm") {
            const allow = await confirm(data.bytes, signal);
            if (!signal.aborted) worker?.postMessage({ type: "answer", allow });
          } else if (data.type === "done") finish(null, data.result);
          else if (data.type === "cancel")
            finish(new DOMException(data.message, "AbortError"));
          else finish(Error(data.message));
        };
        const { source, target, quality } = settings;
        const small =
          (navigator.deviceMemory || 8) <= 4 ||
          matchMedia("(max-width: 760px)").matches;
        worker.postMessage({ ...image, source, target, quality, small, hint });
      });
    },
  };
}
