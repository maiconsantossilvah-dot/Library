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
  return row?.hash === identity.hash &&
    (row.version === identity.version || hasCorrections(row))
    ? row
    : null;
}
const hasCorrections = (record) =>
  record?.regions?.some(({ correction }) => !!correction);
async function writePage(record, update, signal) {
  let rejected = false;
  await transaction(
    "readwrite",
    (store) => {
      const request = store.get([
        record.account,
        record.image,
        record.language,
        record.target,
        record.quality,
      ]);
      request.onsuccess = () => {
        const next = update(request.result);
        if (next) store.put(next);
        else rejected = true;
      };
      return request;
    },
    signal,
  );
  if (rejected)
    throw Error(
      "A gravação foi interrompida para preservar as correções da página.",
    );
}

export function putPage(record, signal) {
  return writePage(
    record,
    (previous) => (hasCorrections(previous) ? null : record),
    signal,
  );
}

export function putCorrection(record, index, text, signal) {
  return writePage(
    record,
    (previous) => {
      const row = previous || record;
      if (row.hash !== record.hash || row.version !== record.version)
        return null;
      const region = row.regions[index];
      const expected = record.regions[index];
      if (
        !region ||
        !expected ||
        ["text", "x", "y", "w", "h"].some(
          (key) => region[key] !== expected[key],
        )
      )
        return null;
      region.correction = text;
      row.correctedAt = new Date().toISOString();
      return row;
    },
    signal,
  );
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
