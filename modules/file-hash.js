export async function hashBrowserFile(file, signal) {
  if (!file) return "";
  signal?.throwIfAborted();
  if (file.size <= 1024 * 1024 && globalThis.crypto?.subtle) {
    const digest = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
    signal?.throwIfAborted();
    return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
  }

  if (typeof Worker === "function") {
    let worker;
    let abort;
    try {
      worker = new Worker(new URL("./file-hash-worker.js", import.meta.url), { type: "module" });
      return await new Promise((resolve, reject) => {
        abort = () => reject(signal.reason);
        signal?.addEventListener("abort", abort, { once: true });
        worker.onerror = () => reject(new Error("Worker de hash indisponível."));
        worker.onmessage = ({ data }) => {
          if (data.error) reject(new Error(data.error));
          else resolve(data.hash);
        };
        worker.postMessage(file);
      });
    } catch {
      signal?.throwIfAborted();
    } finally {
      if (abort) signal?.removeEventListener("abort", abort);
      worker?.terminate();
    }
  }

  const { hashFileInChunks } = await import("./file-hash-worker.js");
  return hashFileInChunks(file, signal);
}
