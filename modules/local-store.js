// Device-local metadata. Drive synchronization uses immutable change sets so
// two devices cannot overwrite each other's index. Deletions travel as tombstones.
import {
  normalizeFile,
  normalizeFolder,
  SCHEMA_VERSION,
} from "./hall-model.js";
const normalize = (name, data) =>
  name === "vault_files"
    ? normalizeFile(data)
    : name === "vault_folders"
      ? normalizeFolder(data)
      : data;
const DATABASE = "vault_library_v3";
const TABLE = "records";
const listeners = new Map();
let databasePromise;
let manager;
let syncTimer;
let localUpdates;
const syncing = new Map();
const isAccountSlot = (value) => /^ac[1-9]\d{0,61}$/.test(String(value || ""));
const emit = (detail) =>
  globalThis.dispatchEvent?.(new CustomEvent("vault-sync", { detail }));
export const serverTimestamp = () => new Date().toISOString();
export const collection = (db, name) => ({ db, name });
export const doc = (db, name, id) => ({ db, name, id });
export const orderBy = (field, direction) => ({ field, direction });
export const query = (ref, sort) => ({ ...ref, sort });

export function openLocalStore() {
  if (!databasePromise)
    databasePromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(DATABASE, 1);
      request.onupgradeneeded = () =>
        request.result.createObjectStore(TABLE, { keyPath: "key" });
      request.onsuccess = () => {
        const db = request.result;
        if (typeof window !== "undefined") {
          const refresh = () => notify(db).catch(() => {});
          window.addEventListener("focus", refresh);
          if (window.BroadcastChannel) {
            try {
              localUpdates = new window.BroadcastChannel(
                "vault-library-changes-v1",
              );
              localUpdates.onmessage = () => {
                // Drop unlocked private views and stale media in other tabs.
                window.dispatchEvent(new Event("vault-records-external"));
                refresh();
              };
            } catch {
              // Browsers that block channels still refresh when focused.
            }
          }
        }
        resolve(db);
      };
      request.onerror = () => reject(request.error);
      request.onblocked = () =>
        reject(new Error("Feche outras abas do VAULT e tente novamente."));
    });
  return databasePromise;
}

function transaction(db, mode, work) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(TABLE, mode);
    const store = tx.objectStore(TABLE);
    let value;
    tx.oncomplete = () => resolve(value);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () =>
      reject(tx.error || new Error("Não foi possível salvar neste navegador."));
    work(store, (result) => {
      value = result;
    });
  });
}

export async function allRecords(db) {
  db ||= await openLocalStore();
  return transaction(db, "readonly", (store, done) => {
    const r = store.getAll();
    r.onsuccess = () => done(r.result);
  });
}

export async function getSyncSummary(scope = "all") {
  const records = await allRecords();
  const rows = records.filter(
    (r) =>
      r.collection !== "vault_sync" &&
      (scope === "all" || r.data?.accountSlot === scope),
  );
  const invalidBatches = records.filter(
    (r) => r.invalidIndex && (scope === "all" || r.slot === scope),
  ).length;
  return {
    pending: rows.filter((r) => r.dirty).length,
    total: rows.length,
    invalidBatches,
  };
}

export function newerRecord(a, b) {
  if (!a) return b;
  if (!b) return a;
  return String(a.revision) >= String(b.revision) ? a : b;
}

async function readCollections(db, names) {
  if (!globalThis.IDBKeyRange) {
    const rows = await allRecords(db);
    return new Map(
      names.map((name) => [
        name,
        rows.filter((row) => row.collection === name),
      ]),
    );
  }
  return transaction(db, "readonly", (store, done) => {
    const result = new Map();
    for (const name of names) {
      // The primary key is collection/id. "0" immediately follows "/" in key order.
      const range = IDBKeyRange.bound(`${name}/`, `${name}0`, false, true);
      const request = store.getAll(range);
      request.onsuccess = () => result.set(name, request.result);
    }
    done(result);
  });
}

async function notify(db, broadcast = false, affected = listeners.keys()) {
  if (broadcast) localUpdates?.postMessage({ type: "catalog-changed" });
  const names = [...new Set(affected)].filter(
    (name) => listeners.get(name)?.size,
  );
  if (!names.length) return;
  const collections = await readCollections(db, names);
  for (const name of names) {
    const active = collections.get(name).filter((row) => !row.removed);
    const version = JSON.stringify(active.map((row) => [row.id, row.revision]));
    const rows = active.filter((row) => !row.data?.privateVault);
    const protectedRecords = active
      .filter((row) => row.data?.privateVault)
      .map(({ collection, id, revision }) => ({ collection, id, revision }));
    for (const subscription of listeners.get(name)) {
      if (subscription.version === version) continue;
      const { next, sort, error } = subscription;
      try {
        const time = (value) =>
          value?.seconds ? value.seconds * 1000 : Date.parse(value) || 0;
        const sorted = sort
          ? [...rows].sort(
              (a, b) =>
                (time(a.data[sort.field]) - time(b.data[sort.field])) *
                (sort.direction === "desc" ? -1 : 1),
            )
          : rows;
        subscription.version = version;
        next({
          protectedRecords,
          docs: sorted.map((row) => ({
            id: row.id,
            data: () => normalize(name, structuredClone(row.data)),
          })),
        });
      } catch (e) {
        error?.(e);
      }
    }
  }
}

export function onSnapshot(ref, next, error) {
  const subscription = { next, error, sort: ref.sort };
  if (!listeners.has(ref.name)) listeners.set(ref.name, new Set());
  listeners.get(ref.name).add(subscription);
  notify(ref.db, false, [ref.name]).catch(error);
  return () => listeners.get(ref.name)?.delete(subscription);
}

async function write(
  ref,
  patch,
  { merge = true, removed = false, requireExisting = false } = {},
) {
  await transaction(ref.db, "readwrite", (store) => {
    const key = `${ref.name}/${ref.id}`;
    const get = store.get(key);
    get.onsuccess = () => {
      const old = get.result;
      if (old?.data?.privateVault && !patch.privateVault) {
        store.transaction.abort();
        return;
      }
      if (requireExisting && (!old || old.removed)) {
        store.transaction.abort();
        return;
      }
      // Monotonic within this record, even if the device clock moved backwards.
      const tick = Math.max(
        Date.now(),
        Number(old?.revision?.split(":")[0] || 0) + 1,
      );
      store.put({
        key,
        id: ref.id,
        collection: ref.name,
        data: normalize(ref.name, {
          ...(merge ? old?.data : {}),
          ...structuredClone(patch),
          ...(merge && patch.driveFolderIds
            ? {
                driveFolderIds: {
                  ...old?.data?.driveFolderIds,
                  ...patch.driveFolderIds,
                },
              }
            : {}),
        }),
        revision: `${String(tick).padStart(16, "0")}:${crypto.randomUUID()}`,
        removed,
        dirty: true,
      });
    };
  });
  await notify(ref.db, true, [ref.name]);
  scheduleSync();
}
export async function addDoc(ref, data) {
  const id = crypto.randomUUID();
  await write({ ...ref, id }, data);
  return { id };
}
export const updateDoc = (ref, patch) =>
  write(ref, patch, { requireExisting: true });
export const setDoc = (ref, data, options = {}) =>
  write(ref, data, { merge: !!options.merge });
export const deleteDoc = (ref) => write(ref, {}, { removed: true });

// Restore one catalog transaction, then publish one snapshot per collection.
// This avoids rebuilding a large library after every individual restored row.
export async function restoreCatalogRecords(db, records) {
  await transaction(db, "readwrite", (store) => {
    for (const row of records) {
      const key = `${row.collection}/${row.id}`;
      const request = store.get(key);
      request.onsuccess = () => {
        const old = request.result;
        if (old?.data?.privateVault && !row.data.privateVault) {
          store.transaction.abort();
          return;
        }
        const tick = Math.max(
          Date.now(),
          Number(old?.revision?.split(":")[0] || 0) + 1,
        );
        store.put({
          key,
          id: row.id,
          collection: row.collection,
          data: normalize(row.collection, structuredClone(row.data)),
          removed: !!row.removed,
          dirty: true,
          revision: `${String(tick).padStart(16, "0")}:${crypto.randomUUID()}`,
        });
      };
    }
  });
  await notify(
    db,
    true,
    records.map((row) => row.collection),
  );
  scheduleSync();
}

export async function reserveTransfer(db, fingerprint, reserveFileId) {
  const key = `vault_sync/transfer:${fingerprint}`;
  const existing = await transaction(db, "readonly", (store, done) => {
    const request = store.get(key);
    request.onsuccess = () => done(request.result);
  });
  if (existing) return { ...existing, resumed: true };

  const driveId = await reserveFileId();
  return transaction(db, "readwrite", (store, done) => {
    const request = store.get(key);
    request.onsuccess = () => {
      if (request.result) {
        done({ ...request.result, resumed: true });
        return;
      }
      const record = {
        key,
        collection: "vault_sync",
        driveId,
        catalogId: crypto.randomUUID(),
      };
      store.put(record);
      done(record);
    };
  });
}

export function clearTransfer(db, transfer) {
  return transaction(db, "readwrite", (store) => {
    const request = store.get(transfer.key);
    request.onsuccess = () => {
      if (request.result?.driveId === transfer.driveId)
        store.delete(transfer.key);
    };
  });
}

// Catalog-only compound edits commit together, including unlink and reorder.
export async function updateCatalogBatch(db, changes, { validate, onCommit } = {}) {
  let validationError;
  try {
    await transaction(db, "readwrite", (store) => {
      if (validate) {
        const all = store.getAll();
        all.onsuccess = () => {
          try {
            validate(all.result);
          } catch (error) {
            validationError = error;
            store.transaction.abort();
          }
        };
      }
      for (const change of changes) {
        const request = store.get(`${change.collection}/${change.id}`);
        request.onsuccess = () => {
          const old = request.result;
          if (
            !old ||
            old.removed ||
            old.data?.privateVault ||
            (change.revision && old.revision !== change.revision)
          ) {
            store.transaction.abort();
            return;
          }
          const tick = Math.max(
            Date.now(),
            Number(old.revision?.split(":")[0] || 0) + 1,
          );
          store.put({
            ...old,
            data: normalize(change.collection, { ...old.data, ...change.data }),
            removed: !!change.removed,
            dirty: true,
            revision: `${String(tick).padStart(16, "0")}:${crypto.randomUUID()}`,
          });
        };
      }
    });
  } catch (error) {
    throw validationError || error;
  }
  onCommit?.();
  try {
    await notify(db, true, changes.map((row) => row.collection));
  } finally {
    scheduleSync();
  }
}

export async function completeAccountMove(db, sourceId, targetId) {
  const rows = await allRecords(db);
  const source = rows.find((row) => row.key === `vault_files/${sourceId}`);
  const target = rows.find((row) => row.key === `vault_files/${targetId}`);
  if (
    !target ||
    target.removed ||
    target.data.privateVault ||
    target.data.deletedAt
  )
    throw new Error("A cópia de destino não está disponível no catálogo.");
  if (source?.removed) return;
  if (!source || source.data.privateVault || source.data.deletedAt)
    throw new Error("O registro de origem mudou. Confira os dois arquivos.");

  const changes = [{ ...source, data: {}, removed: true }];
  for (const row of rows) {
    if (row.removed || row.data?.privateVault) continue;
    if (row.collection === "vault_board_items" && row.data.fileId === sourceId)
      changes.push({ ...row, data: { fileId: targetId } });
    if (row.collection === "vault_folders" && row.data.coverFileId === sourceId)
      changes.push({ ...row, data: { coverFileId: targetId } });
  }
  await updateCatalogBatch(db, changes);
}

// Encrypt/restore a complete subtree in one transaction. Check revisions after
// the asynchronous crypto work so a concurrent edit can never be overwritten.
export async function replaceRecordsAtomically(
  db,
  changes,
  expectedPublicRows,
) {
  await transaction(db, "readwrite", (store) => {
    if (expectedPublicRows) {
      const expected = new Map(
        expectedPublicRows.map((row) => [row.key, row.revision]),
      );
      const all = store.getAll();
      all.onsuccess = () => {
        const publicRows = all.result.filter(
          (row) =>
            !row.removed &&
            row.collection !== "vault_sync" &&
            !row.data?.privateVault,
        );
        if (
          publicRows.length !== expected.size ||
          publicRows.some((row) => expected.get(row.key) !== row.revision)
        )
          store.transaction.abort();
      };
    }
    for (const change of changes) {
      const request = store.get(`${change.collection}/${change.id}`);
      request.onsuccess = () => {
        const old = request.result;
        if (!old || old.removed || old.revision !== change.revision) {
          store.transaction.abort();
          return;
        }
        const tick = Math.max(
          Date.now(),
          Number(old.revision.split(":")[0]) + 1,
        );
        store.put({
          ...old,
          data: structuredClone(change.data),
          revision: `${String(tick).padStart(16, "0")}:${crypto.randomUUID()}`,
          dirty: true,
        });
      };
    }
  });
  await notify(
    db,
    true,
    changes.map((row) => row.collection),
  );
  scheduleSync();
}

// Import atomically without replacing newer edits or tombstones. Legacy
// revisions precede every edit made by the current application.
export async function importMissingRecords(db, rows) {
  let imported = 0;
  const changed = new Set();
  await transaction(db, "readwrite", (store) => {
    for (const row of rows) {
      const key = `${row.collection}/${row.id}`;
      const get = store.get(key);
      get.onsuccess = () => {
        if (get.result) return;
        store.put({
          ...row,
          key,
          data: structuredClone(row.data),
          revision: "0000000000000001:firebase",
          removed: false,
          dirty: true,
        });
        imported++;
        changed.add(row.collection);
      };
    }
  });
  if (imported) {
    await notify(db, true, changed);
    scheduleSync();
  }
  return imported;
}

export async function getLegacyImportState(db, projectId) {
  return transaction(db, "readonly", (store, done) => {
    const request = store.get(`vault_sync/firebase:${projectId}`);
    request.onsuccess = () => done(request.result?.data);
  });
}

export async function markLegacyImportRead(db, projectId, data) {
  await transaction(db, "readwrite", (store) =>
    store.put({
      key: `vault_sync/firebase:${projectId}`,
      collection: "vault_sync",
      data,
    }),
  );
}

export function configureDriveSync(driveManager) {
  manager = driveManager;
}
function syncConnected() {
  for (const account of manager?.getAccounts() || []) {
    if (account.connected) syncAccount(account.slot).catch(() => {});
  }
}
globalThis.addEventListener?.("online", syncConnected);
globalThis.document?.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") syncConnected();
});
const refreshTimer = setInterval(() => {
  if (!globalThis.document || document.visibilityState === "visible")
    syncConnected();
}, 60_000);
refreshTimer.unref?.();
function scheduleSync() {
  clearTimeout(syncTimer);
  emit({ state: "pending", message: "Alterações salvas neste navegador" });
  syncTimer = setTimeout(() => {
    for (const account of manager?.getAccounts() || []) {
      if (account.connected) syncAccount(account.slot).catch(() => {});
    }
  }, 1500);
  syncTimer.unref?.();
}

const indexedCollections = new Set([
  "vault_files",
  "vault_folders",
  "vault_boards",
  "vault_board_items",
  "vault_board_edges",
  "vault_scope_settings",
  "vault_account_identity",
]);

function isIndexRecord(row) {
  return (
    row &&
    indexedCollections.has(row.collection) &&
    typeof row.id === "string" &&
    row.id &&
    typeof row.revision === "string" &&
    row.data &&
    typeof row.data === "object"
  );
}

export async function mergeRecords(db, incoming, slot) {
  // Coalesce before scheduling IDB reads: duplicate IDs in one batch must not
  // allow a later, older record to overwrite the newer one.
  const unique = new Map();
  const changed = new Set();
  for (const row of incoming) {
    if (isIndexRecord(row)) {
      const key = `${row.collection}/${row.id}`;
      unique.set(key, newerRecord(unique.get(key), row));
    }
  }
  await transaction(db, "readwrite", (store) => {
    for (const row of unique.values()) {
      const key = `${row.collection}/${row.id}`;
      const remote = {
        ...row,
        key,
        dirty: false,
        data: {
          ...row.data,
          ...(isAccountSlot(row.data.accountSlot) ? { accountSlot: slot } : {}),
        },
      };
      const get = store.get(key);
      get.onsuccess = () => {
        const old = get.result;
        if (newerRecord(old, remote) === remote) {
          store.put(remote);
          changed.add(remote.collection);
        }
      };
    }
  });
  if (changed.size) await notify(db, true, changed);
}

export function syncAccount(slot) {
  if (syncing.has(slot)) return syncing.get(slot);
  const task = synchronize(slot).finally(() => {
    if (syncing.get(slot) === task) syncing.delete(slot);
  });
  syncing.set(slot, task);
  return task;
}

export async function flushAccount(slot) {
  // A scheduled sync may have captured its upload before the import finished.
  if (syncing.has(slot)) await syncing.get(slot);
  return syncAccount(slot);
}

function readRecord(db, key) {
  return transaction(db, "readonly", (store, done) => {
    const request = store.get(key);
    request.onsuccess = () => done(request.result);
  });
}

async function readIndex(slot, id) {
  const text = await (await manager.getBlob(slot, id)).text();
  try {
    const payload = JSON.parse(text);
    return payload?.version === 3 && Array.isArray(payload.records)
      ? payload
      : null;
  } catch (error) {
    if (error instanceof SyntaxError) return null;
    throw error;
  }
}

export function compactDriveIndexes(slot) {
  const pending = syncing.get(slot);
  const task = (async () => {
    if (pending) await pending;
    if (!manager?.isConnected(slot))
      throw new Error("Conecte a conta para consolidar.");
    const batches = await manager.listIndexFiles(slot);
    if (batches.length < 2) return { archived: 0 };

    const records = new Map();
    for (const batch of batches) {
      const payload = await readIndex(slot, batch.id);
      if (
        !payload ||
        payload.schemaVersion > SCHEMA_VERSION ||
        !payload.records.every(isIndexRecord)
      )
        throw new Error(
          "Há lotes inválidos ou incompatíveis. Resolva a sincronização parcial antes de consolidar.",
        );
      for (const row of payload.records) {
        const key = `${row.collection}/${row.id}`;
        records.set(key, newerRecord(records.get(key), row));
      }
    }
    const encoder = new TextEncoder();
    const prefix = `{"version":3,"schemaVersion":${SCHEMA_VERSION},"records":[`;
    const newBatch = () => ({ parts: [], bytes: prefix.length + 2 });
    const consolidated = [newBatch()];
    for (const row of records.values()) {
      const part = JSON.stringify(row);
      const bytes = encoder.encode(part).length + 1;
      let batch = consolidated.at(-1);
      if (bytes + prefix.length + 2 > 4_000_000)
        throw new Error("Um registro é grande demais para consolidar.");
      if (batch.bytes + bytes > 4_000_000) {
        batch = newBatch();
        consolidated.push(batch);
      }
      batch.parts.push(part);
      batch.bytes += bytes;
    }
    if (consolidated.length >= batches.length) return { archived: 0 };
    const root = await manager.ensureRootFolder(slot);
    for (const batch of consolidated) {
      const content = prefix + batch.parts.join(",") + "]}";
      const uploaded = await manager.uploadIndex(slot, root, content);
      if ((await (await manager.getBlob(slot, uploaded.id)).text()) !== content)
        throw new Error("O Drive não confirmou o índice consolidado.");
    }

    let archived = 0;
    for (const batch of batches) {
      const current = await manager.getMetadata(
        slot,
        batch.id,
        "version,trashed",
      );
      if (
        current.trashed ||
        !batch.version ||
        current.version !== batch.version
      )
        continue;
      await manager.trashFile(slot, batch.id);
      archived++;
    }
    return { archived };
  })().finally(() => {
    if (syncing.get(slot) === task) syncing.delete(slot);
  });
  syncing.set(slot, task);
  return task;
}

async function receiveDriveIndexes(db, slot) {
  const keyPrefix = `vault_sync/${slot}:`;
  const cursorKey = `vault_sync/cursor:${slot}`;
  const account = manager.getAccounts().find((item) => item.slot === slot);
  const identity = account?.persistentId || account?.email || slot;
  const previous = await readRecord(db, cursorKey);
  const supportsChanges =
    manager.getIndexChangeToken && manager.listIndexChanges;
  let updates;
  if (supportsChanges && previous?.identity === identity) {
    try {
      updates = await manager.listIndexChanges(slot, previous.pageToken);
    } catch (error) {
      if (![400, 410].includes(error.status)) throw error;
    }
  }
  const fullScan = !updates;
  if (fullScan) {
    // Capture the cursor before listing, so files created during the listing are replayed.
    const pageToken = supportsChanges
      ? await manager.getIndexChangeToken(slot)
      : "";
    updates = { pageToken, files: await manager.listIndexFiles(slot) };
  }

  const known = new Map();
  if (updates.files.length)
    await transaction(db, "readonly", (store) => {
      for (const update of updates.files) {
        const request = store.get(keyPrefix + update.id);
        request.onsuccess = () => known.set(update.id, request.result);
      }
    });
  const present = new Set();
  const markers = [];
  for (const remote of updates.files) {
    const key = keyPrefix + remote.id;
    const marker = known.get(remote.id);
    if (remote.removed) {
      if (marker) markers.push({ key, remove: true });
      continue;
    }
    present.add(key);
    if (
      marker &&
      !marker.invalidIndex &&
      (!marker.version || !remote.version || marker.version === remote.version)
    ) {
      if (remote.version && !marker.version)
        markers.push({
          ...marker,
          version: remote.version,
        });
      continue;
    }

    let payload;
    try {
      payload = await readIndex(slot, remote.id);
    } catch (error) {
      if (error.status !== 404) throw error;
      if (marker) markers.push({ key, remove: true });
      continue;
    }
    if (payload) await mergeRecords(db, payload.records, slot);
    markers.push({
      key,
      collection: "vault_sync",
      slot,
      version: remote.version,
      invalidIndex: !payload,
    });
  }

  if (fullScan) {
    const indexes = (await readCollections(db, ["vault_sync"])).get(
      "vault_sync",
    );
    for (const marker of indexes) {
      if (marker.key.startsWith(keyPrefix) && !present.has(marker.key))
        markers.push({ key: marker.key, remove: true });
    }
  }
  await transaction(db, "readwrite", (store) => {
    for (const marker of markers) {
      if (marker.remove) store.delete(marker.key);
      else store.put(marker);
    }
    if (updates.pageToken) {
      const request = store.get(cursorKey);
      request.onsuccess = () => {
        if (request.result?.pageToken !== previous?.pageToken) return;
        store.put({
          key: cursorKey,
          collection: "vault_sync",
          identity,
          pageToken: updates.pageToken,
        });
      };
    }
  });
}

async function synchronize(slot) {
  const db = await openLocalStore();
  try {
    if (!manager?.isConnected(slot))
      throw new Error("Conecte a conta para sincronizar.");
    emit({ state: "syncing", message: "Sincronizando metadados…" });
    await receiveDriveIndexes(db, slot);
    const defaultSlot =
      manager.getAccounts().find((a) => a.email || a.connected)?.slot || slot;
    const pending = (await allRecords(db)).filter(
      (r) =>
        r.dirty &&
        (isAccountSlot(r.data?.accountSlot)
          ? r.data.accountSlot === slot
          : defaultSlot === slot),
    );
    if (pending.length) {
      const payload = JSON.stringify({
        version: 3,
        schemaVersion: SCHEMA_VERSION,
        records: pending.map(({ dirty, ...r }) => r),
      });
      const root = await manager.ensureRootFolder(slot);
      const uploaded = await manager.uploadIndex(slot, root, payload);
      await transaction(db, "readwrite", (s) => {
        s.put({
          key: `vault_sync/${slot}:${uploaded.id}`,
          collection: "vault_sync",
        });
        for (const row of pending) {
          const get = s.get(row.key);
          get.onsuccess = () => {
            if (get.result?.revision === row.revision)
              s.put({ ...get.result, dirty: false });
          };
        }
      });
    }
    const {
      pending: remaining,
      total,
      invalidBatches,
    } = await getSyncSummary();
    emit({
      state: invalidBatches
        ? "partial"
        : remaining
          ? "pending"
          : total
            ? "synced"
            : "empty",
      message: invalidBatches
        ? `Sincronização parcial · ${invalidBatches} lote(s) inválido(s) no Drive`
        : remaining
          ? "Há alterações locais sem cópia no Drive"
          : total
            ? "Metadados sincronizados no Drive"
            : "Drive conectado · catálogo vazio. Importe os metadados antigos.",
    });
  } catch (error) {
    emit({
      state: "error",
      message: `Metadados salvos localmente. ${error.message}`,
    });
    throw error;
  }
}
