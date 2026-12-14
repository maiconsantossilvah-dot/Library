import test from "node:test";
import assert from "node:assert/strict";
import { IDBFactory, IDBKeyRange } from "fake-indexeddb";
globalThis.IDBKeyRange = IDBKeyRange;
let sequence = 0;
test("outras abas recebem alterações sem circular mensagens ou expor os dados no canal", async () => {
  const previousWindow = globalThis.window;
  const peers = [];
  const messages = [];
  class Channel {
    constructor() {
      peers.push(this);
    }
    postMessage(message) {
      messages.push(message);
      for (const peer of peers)
        if (peer !== this)
          queueMicrotask(() => peer.onmessage?.({ data: message }));
    }
  }
  const events = new EventTarget();
  globalThis.window = {
    BroadcastChannel: Channel,
    addEventListener: events.addEventListener.bind(events),
    dispatchEvent: events.dispatchEvent.bind(events),
  };
  try {
    globalThis.indexedDB = new IDBFactory();
    const first = await import(`../modules/local-store.js?tabs=${++sequence}`);
    const second = await import(`../modules/local-store.js?tabs=${++sequence}`);
    const db1 = await first.openLocalStore();
    const db2 = await second.openLocalStore();
    let visible = [];
    let external = 0;
    events.addEventListener("vault-records-external", () => external++);
    const stop = second.onSnapshot(
      second.collection(db2, "vault_files"),
      (snapshot) => {
        visible = snapshot.docs.map((row) => row.id);
      },
    );
    await first.setDoc(first.doc(db1, "vault_files", "shared"), {
      name: "Privado",
    });
    for (let attempt = 0; attempt < 30 && !visible.length; attempt++)
      await new Promise((resolve) => setTimeout(resolve, 5));
    assert.deepEqual(visible, ["shared"]);
    await first.setDoc(first.doc(db1, "vault_files", "shared"), {
      privateVault: { ciphertext: "encrypted" },
    });
    for (let attempt = 0; attempt < 30 && visible.length; attempt++)
      await new Promise((resolve) => setTimeout(resolve, 5));
    assert.deepEqual(visible, []);
    assert.equal(external, 2);
    assert.deepEqual(messages, [
      { type: "catalog-changed" },
      { type: "catalog-changed" },
    ]);
    stop();
    db1.close();
    db2.close();
  } finally {
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
  }
});
async function device() {
  globalThis.indexedDB = new IDBFactory();
  const s = await import(`../modules/local-store.js?test=${++sequence}`);
  const db = await s.openLocalStore();
  return { s, db };
}
function remote() {
  const batches = new Map();
  let fail = false,
    hook;
  return {
    batches,
    setFail: (v) => (fail = v),
    setHook: (v) => (hook = v),
    isConnected: () => true,
    getAccounts: () => [
      { slot: "ac1", email: "test@example.test", connected: true },
    ],
    ensureRootFolder: async () => "root",
    listIndexFiles: async () => [...batches.keys()].map((id) => ({ id })),
    getBlob: async (_, id) => new Blob([batches.get(id)]),
    uploadIndex: async (_, root, payload) => {
      if (fail) throw Error("offline");
      const id = crypto.randomUUID();
      batches.set(id, payload);
      if (hook) await hook();
      return { id };
    },
  };
}
test("CRUD local, patch parcial e exclusão com tombstone", async () => {
  const { s, db } = await device();
  await s.setDoc(s.doc(db, "vault_files", "a"), {
    name: "A",
    favorite: false,
    accountSlot: "ac1",
  });
  await s.updateDoc(s.doc(db, "vault_files", "a"), { favorite: true });
  assert.equal((await s.allRecords(db))[0].data.name, "A");
  await s.deleteDoc(s.doc(db, "vault_files", "a"));
  assert.equal((await s.allRecords(db))[0].removed, true);
  await assert.rejects(
    s.updateDoc(s.doc(db, "vault_files", "missing"), { name: "no" }),
  );
});
test("uma edição notifica somente a coleção alterada e preserva a remoção privada", async () => {
  const { s, db } = await device();
  const updates = { folders: [], files: [] };
  s.onSnapshot(s.collection(db, "vault_folders"), (snap) =>
    updates.folders.push(snap),
  );
  s.onSnapshot(s.collection(db, "vault_files"), (snap) =>
    updates.files.push(snap),
  );
  await s.setDoc(s.doc(db, "vault_files", "a"), { name: "A" });
  await s.setDoc(s.doc(db, "vault_files", "a"), {
    privateVault: { ciphertext: "demo" },
  });
  assert.equal(updates.folders.length, 1);
  assert.deepEqual(
    updates.files.map((snap) => snap.docs.length),
    [0, 1, 0],
  );
  assert.deepEqual(
    updates.files.at(-1).protectedRecords.map((row) => row.id),
    ["a"],
  );
  assert.equal(updates.files.at(-1).protectedRecords[0].ciphertext, undefined);
});

test("transferência reserva um ID reutilizável e atualiza referências ao concluir", async () => {
  const { s, db } = await device();
  let reservations = 0;
  const generate = async () => "destino-" + ++reservations;
  const bookmark = await s.reserveTransfer(db, "move", generate);
  const resumed = await s.reserveTransfer(db, "move", generate);
  assert.equal(resumed.driveId, "destino-1");
  assert.equal(resumed.catalogId, bookmark.catalogId);
  assert.equal(resumed.resumed, true);

  await s.setDoc(s.doc(db, "vault_files", "a"), { accountSlot: "ac1" });
  await s.setDoc(s.doc(db, "vault_files", bookmark.catalogId), {
    accountSlot: "ac2",
  });
  await s.setDoc(s.doc(db, "vault_board_items", "m"), {
    fileId: "a",
    title: "Minha foto",
  });
  await s.setDoc(s.doc(db, "vault_folders", "f"), { coverFileId: "a" });
  await s.completeAccountMove(db, "a", bookmark.catalogId);
  const byKey = new Map((await s.allRecords(db)).map((row) => [row.key, row]));
  assert.equal(byKey.get("vault_files/a").removed, true);
  assert.equal(
    byKey.get("vault_board_items/m").data.fileId,
    bookmark.catalogId,
  );
  assert.equal(byKey.get("vault_board_items/m").data.title, "Minha foto");
  assert.equal(
    byKey.get("vault_folders/f").data.coverFileId,
    bookmark.catalogId,
  );
  await s.clearTransfer(db, bookmark);
  assert.equal(
    (await s.reserveTransfer(db, "move", generate)).driveId,
    "destino-2",
  );
});

test("merge é determinístico, inclusive duplicados no mesmo lote e tombstones", async () => {
  const { s, db } = await device();
  const row = {
    collection: "vault_board_items",
    id: "n",
    data: { title: "A", accountSlot: "ac1" },
  };
  await s.mergeRecords(
    db,
    [
      { ...row, revision: "0000000000000020:a", removed: true },
      { ...row, revision: "0000000000000010:b", removed: false },
    ],
    "ac2",
  );
  const saved = (await s.allRecords(db))[0];
  assert.equal(saved.removed, true);
  assert.equal(saved.data.accountSlot, "ac2");
  await s.mergeRecords(
    db,
    [{ collection: "unauthorized", id: "bad", data: {}, revision: "x" }],
    "ac2",
  );
  assert.equal((await s.allRecords(db)).length, 1);
});
test("um navegador novo recupera mural, itens e conexões do Drive", async () => {
  const drive = remote(),
    a = await device();
  a.s.configureDriveSync(drive);
  for (const [name, id, data] of [
    ["vault_boards", "b", { name: "Mural" }],
    ["vault_board_items", "n", { boardId: "b", text: "Uma ideia", x: 100 }],
    ["vault_board_edges", "e", { boardId: "b", from: "n", to: "other" }],
  ])
    await a.s.setDoc(a.s.doc(a.db, name, id), { accountSlot: "ac1", ...data });
  await a.s.syncAccount("ac1");
  assert.equal((await a.s.getSyncSummary()).pending, 0);
  const b = await device();
  b.s.configureDriveSync(drive);
  await b.s.syncAccount("ac1");
  const records = (await b.s.allRecords()).filter(
    (r) => r.collection !== "vault_sync",
  );
  assert.equal(records.length, 3);
  assert.equal(records.find((r) => r.id === "n").data.text, "Uma ideia");
  await a.s.deleteDoc(a.s.doc(a.db, "vault_board_items", "n"));
  await a.s.syncAccount("ac1");
  await b.s.syncAccount("ac1");
  assert.equal(
    (await b.s.allRecords()).find((r) => r.id === "n").removed,
    true,
  );
});
test("falha de upload não descarta alterações locais; retry sincroniza", async () => {
  const { s, db } = await device(),
    drive = remote();
  s.configureDriveSync(drive);
  drive.setFail(true);
  await s.setDoc(s.doc(db, "vault_files", "a"), {
    name: "Importante",
    accountSlot: "ac1",
  });
  await assert.rejects(s.syncAccount("ac1"), /offline/);
  assert.equal((await s.getSyncSummary()).pending, 1);
  drive.setFail(false);
  await s.syncAccount("ac1");
  assert.equal((await s.getSyncSummary()).pending, 0);
});
test("lote inválido não bloqueia os demais e pode ser corrigido no Drive", async (t) => {
  const { s, db } = await device();
  const drive = remote();
  const events = [];
  const previousDispatch = globalThis.dispatchEvent;
  globalThis.dispatchEvent = (event) => events.push(event.detail);
  t.after(() => {
    globalThis.dispatchEvent = previousDispatch;
    s.configureDriveSync(null);
  });
  s.configureDriveSync(drive);
  const payload = (id) =>
    JSON.stringify({
      version: 3,
      records: [
        {
          collection: "vault_files",
          id,
          revision: "0000000000000001:remote",
          data: { name: id, accountSlot: "ac1" },
        },
      ],
    });
  drive.batches.set("corrompido", "{");
  drive.batches.set("posterior", payload("remoto"));
  await s.setDoc(s.doc(db, "vault_files", "local"), {
    name: "Local",
    accountSlot: "ac1",
  });

  await s.syncAccount("ac1");
  assert.deepEqual(await s.getSyncSummary("ac1"), {
    pending: 0,
    total: 2,
    invalidBatches: 1,
  });
  assert.equal(events.at(-1).state, "partial");
  assert.equal(drive.batches.size, 3);

  drive.batches.set("corrompido", payload("recuperado"));
  await s.syncAccount("ac1");
  assert.deepEqual(await s.getSyncSummary("ac1"), {
    pending: 0,
    total: 3,
    invalidBatches: 0,
  });
  assert.equal(events.at(-1).state, "synced");
  s.configureDriveSync(null);
});

test("sincronização incremental retoma o cursor e reaplica um lote corrigido", async () => {
  const { s } = await device();
  const drive = remote();
  const calls = [];
  const payload = JSON.stringify({
    version: 3,
    records: [
      {
        id: "remote",
        collection: "vault_files",
        revision: "0000000000000001:remote",
        data: { name: "Recuperado", accountSlot: "ac1" },
      },
    ],
  });
  drive.batches.set("bad", "{");
  drive.getIndexChangeToken = async () => {
    calls.push("start");
    return "cursor-1";
  };
  drive.listIndexFiles = async () => {
    calls.push("list");
    return [{ id: "bad", version: "1" }];
  };
  drive.listIndexChanges = async (_, token) => {
    calls.push(token);
    return token === "cursor-1"
      ? { pageToken: "cursor-2", files: [{ id: "bad", version: "2" }] }
      : { pageToken: "cursor-3", files: [] };
  };
  s.configureDriveSync(drive);
  await s.syncAccount("ac1");
  assert.equal((await s.getSyncSummary()).invalidBatches, 1);
  drive.batches.set("bad", payload);
  await s.syncAccount("ac1");
  await s.syncAccount("ac1");
  assert.deepEqual(calls, ["start", "list", "cursor-1", "cursor-2"]);
  assert.deepEqual(await s.getSyncSummary(), {
    pending: 0,
    total: 1,
    invalidBatches: 0,
  });
  s.configureDriveSync(null);
});

test("consolidação verifica o novo índice e conserva tombstones para um navegador novo", async () => {
  const { s } = await device();
  const drive = remote();
  const payload = (revision, removed) =>
    JSON.stringify({
      version: 3,
      records: [
        {
          id: "a",
          collection: "vault_files",
          revision,
          removed,
          data: { name: "Arquivo", accountSlot: "ac1" },
        },
      ],
    });
  drive.batches.set("one", payload("0000000000000001:remote", false));
  drive.batches.set("two", payload("0000000000000002:remote", true));
  drive.listIndexFiles = async () =>
    [...drive.batches.keys()].map((id) => ({ id, version: "1" }));
  drive.getMetadata = async () => ({ version: "1", trashed: false });
  const archived = [];
  drive.trashFile = async (_, id) => {
    archived.push(id);
    drive.batches.delete(id);
  };
  s.configureDriveSync(drive);
  const rawGetBlob = drive.getBlob;
  drive.getBlob = async (slot, id) =>
    ["one", "two"].includes(id)
      ? rawGetBlob(slot, id)
      : new Blob(["índice não confirmado"]);
  await assert.rejects(s.compactDriveIndexes("ac1"), /não confirmou/);
  assert.deepEqual(archived, []);
  for (const id of drive.batches.keys())
    if (!["one", "two"].includes(id)) drive.batches.delete(id);
  drive.getBlob = rawGetBlob;
  assert.deepEqual(await s.compactDriveIndexes("ac1"), { archived: 2 });
  assert.deepEqual(archived, ["one", "two"]);
  const next = await device();
  next.s.configureDriveSync(drive);
  await next.s.syncAccount("ac1");
  const record = (await next.s.allRecords(next.db)).find(
    (row) => row.id === "a",
  );
  assert.equal(record.removed, true);
});

test("edição feita durante upload fica pendente até próximo envio", async () => {
  const { s, db } = await device(),
    drive = remote();
  s.configureDriveSync(drive);
  await s.setDoc(s.doc(db, "vault_board_items", "a"), {
    text: "antes",
    accountSlot: "ac1",
  });
  drive.setHook(async () => {
    drive.setHook(null);
    await s.updateDoc(s.doc(db, "vault_board_items", "a"), { text: "depois" });
  });
  await s.syncAccount("ac1");
  assert.equal((await s.getSyncSummary()).pending, 1);
  await s.syncAccount("ac1");
  assert.equal((await s.getSyncSummary()).pending, 0);
});
test("metadados legados sem slot também ganham cópia externa", async () => {
  const { s, db } = await device(),
    drive = remote();
  s.configureDriveSync(drive);
  await s.setDoc(s.doc(db, "vault_files", "legacy"), {
    name: "Antigo",
    provider: "cloudinary",
  });
  await s.syncAccount("ac1");
  assert.equal((await s.getSyncSummary()).pending, 0);
});

test("sincronização vazia não anuncia metadados sincronizados", async () => {
  const { s } = await device(),
    drive = remote(),
    events = [];
  const originalDispatch = globalThis.dispatchEvent;
  globalThis.dispatchEvent = (event) => events.push(event.detail);
  try {
    s.configureDriveSync(drive);
    await s.syncAccount("ac1");
    assert.equal(events.at(-1).state, "empty");
    assert.match(events.at(-1).message, /catálogo vazio/);
  } finally {
    globalThis.dispatchEvent = originalDispatch;
    s.configureDriveSync(null);
  }
});
