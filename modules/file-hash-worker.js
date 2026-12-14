import { sha256 } from "../vendor/sha256.js";

const CHUNK_SIZE = 1024 * 1024;

export async function hashFileInChunks(file, signal) {
  const state = sha256.create();
  for (let start = 0; start < file.size; start += CHUNK_SIZE) {
    signal?.throwIfAborted();
    const chunk = await file.slice(start, start + CHUNK_SIZE).arrayBuffer();
    state.update(new Uint8Array(chunk));
  }
  signal?.throwIfAborted();
  return Array.from(state.digest(), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}

if (
  typeof WorkerGlobalScope === "function" &&
  self instanceof WorkerGlobalScope
) {
  self.addEventListener("message", async ({ data: file }) => {
    try {
      self.postMessage({ hash: await hashFileInChunks(file) });
    } catch (error) {
      self.postMessage({ error: error.message });
    }
  });
}
