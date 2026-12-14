export async function runLimitedQueue(items, worker, limit = 3) {
  const pending = [...items];
  const workers = Array.from({ length: Math.max(1, limit) }, async () => {
    while (pending.length) {
      const item = pending.shift();
      await worker(item);
    }
  });

  await Promise.all(workers);
}

export function createByteLimiter(capacity) {
  let reserved = 0;
  const queue = [];
  const drain = () => {
    while (queue.length && reserved + queue[0].size <= capacity) {
      const entry = queue.shift();
      entry.signal?.removeEventListener("abort", entry.abort);
      reserved += entry.size;
      let released = false;
      entry.resolve(() => {
        if (released) return;
        released = true;
        reserved -= entry.size;
        drain();
      });
    }
  };
  return (bytes, signal) =>
    new Promise((resolve, reject) => {
      signal?.throwIfAborted();
      const size = Math.min(capacity, Math.max(1, Number(bytes) || capacity));
      const entry = {
        resolve,
        size,
        signal,
        abort() {
          const index = queue.indexOf(entry);
          if (index >= 0) queue.splice(index, 1);
          reject(signal.reason);
          drain();
        },
      };
      signal?.addEventListener("abort", entry.abort, { once: true });
      queue.push(entry);
      drain();
    });
}
