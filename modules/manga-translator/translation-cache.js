import { version } from "./catalog.js";
const database = "vault_manga_translations_v1";
let connection;

function open() {
  return (connection ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(database, 1);
    req.onupgradeneeded = () => {
      const store = req.result.createObjectStore("pages", {
        keyPath: ["account", "image", "language", "target", "quality"],
      });
      store.createIndex("image", "image");
      store.createIndex("account", "account");
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  }));
}
async function transaction(mode, run, signal) {
  const db = await open();
  signal?.throwIfAborted();
  return new Promise((resolve, reject) => {
    const tx = db.transaction("pages", mode);
    const abort = () => tx.abort();
    signal?.addEventListener("abort", abort, { once: true });
    const request = run(tx.objectStore("pages"));
    tx.oncomplete = () => {
      signal?.removeEventListener("abort", abort);
      resolve(request?.result);
    };
    tx.onabort = () => {
      signal?.removeEventListener("abort", abort);
      reject(tx.error || signal?.reason);
    };
  });
}
export function cacheIdentity(
  account,
  image,
  hash,
  { source, target, quality },
) {
  return { account, image, hash, language: source, target, quality, version };
}
export async function getPage(identity, signal) {
  const { account, image, language, target, quality } = identity;
  const row = await transaction(
    "readonly",
    (s) => s.get([account, image, language, target, quality]),
    signal,
  );
  return row?.hash === identity.hash && row.version === identity.version
    ? row
    : null;
}
export function putPage(record, signal) {
  return transaction("readwrite", (s) => s.put(record), signal);
}
// With no account filter this also erases traces of a newly protected item,
// even if the associated Drive identity has since been removed.
export function clearPages(accounts, images) {
  const ids = images && new Set(images);
  const owners = accounts && new Set(accounts);
  return transaction("readwrite", (store) => {
    const index = store.index(ids ? "image" : "account");
    for (const key of ids || owners) {
      const request = index.openKeyCursor(key);
      request.onsuccess = () => {
        const cursor = request.result;
        if (!cursor) return;
        if (!owners || owners.has(cursor.primaryKey[0]))
          store.delete(cursor.primaryKey);
        cursor.continue();
      };
    }
  });
}
