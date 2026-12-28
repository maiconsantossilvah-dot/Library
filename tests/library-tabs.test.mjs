import test from "node:test";
import assert from "node:assert/strict";
import { IDBFactory } from "fake-indexeddb";
import {
  createLibraryTabs,
  libraryTabShortcut,
  ROOT_ID,
} from "../modules/library-tabs.js";
import { moveLibraryCatalogItems } from "../modules/library-transfer.js";
import {
  allRecords,
  deleteDoc,
  doc,
  openLocalStore,
  reserveTransfer,
  setDoc,
} from "../modules/local-store.js";

test("abas mantêm histórico, posição, preferências e ordem independentes", () => {
  const tabs = createLibraryTabs(null, { folderId: "fotos", viewMode: "list" });
  const first = tabs.active;
  first.scrollTop = 1200;
  first.shelfPage = 3;
  first.sort = "name";
  tabs.navigate("praia");
  assert.equal(first.scrollTop, 0);
  assert.equal(first.shelfPage, 1);
  tabs.travel("back");
  assert.equal(first.folderId, "fotos");
  assert.equal(first.scrollTop, 1200);
  assert.equal(first.shelfPage, 3);
  const second = tabs.open("trabalho");
  tabs.navigate("projetos");
  second.shelfPage = 4;
  tabs.activate(first.id);
  tabs.travel("forward");
  assert.equal(first.folderId, "praia");
  const copy = tabs.duplicate();
  copy.back[0].scrollTop = 25;
  assert.equal(first.back[0].scrollTop, 1200);
  assert.equal(copy.sort, "name");
  assert.equal(copy.viewMode, "list");

  tabs.reorder(second.id, first.id);
  tabs.toggleSplit();
  assert.deepEqual(
    tabs.visible.map((tab) => tab.id),
    [copy.id, first.id],
  );
  tabs.activate(second.id);
  assert.deepEqual(
    tabs.visible.map((tab) => tab.id),
    [second.id, first.id],
  );

  const restored = createLibraryTabs(
    JSON.parse(JSON.stringify(tabs.snapshot(true))),
  );
  assert.deepEqual(
    restored.tabs.map((tab) => tab.id),
    [second.id, first.id, copy.id],
  );
  assert.deepEqual(
    restored.visible.map((tab) => tab.id),
    [second.id, first.id],
  );
  assert.equal(restored.active.back[0].folderId, "trabalho");
  assert.equal(restored.active.shelfPage, 4);
  assert.equal(restored.find(first.id).back[0].shelfPage, 3);

  restored.close(second.id);
  assert.equal(restored.active.id, first.id);
  assert.equal(restored.reopen().id, second.id);
  restored.close(second.id, "right");
  assert.equal(restored.tabs.length, 1);
  restored.close(second.id);
  assert.equal(restored.active.folderId, ROOT_ID);
  assert.ok(restored.reopen().back.length);
});

test("abrir uma pasta já visitada restaura a página e a rolagem", () => {
  const tabs = createLibraryTabs(null, { folderId: "estante" });
  Object.assign(tabs.active, { shelfPage: 3, scrollTop: 560 });
  tabs.navigate("manga");
  Object.assign(tabs.active, { shelfPage: 2, scrollTop: 215 });
  tabs.navigate("capitulo");
  tabs.navigate("estante");
  assert.equal(tabs.active.shelfPage, 3);
  assert.equal(tabs.active.scrollTop, 560);

  tabs.travel("back");
  assert.equal(tabs.active.folderId, "capitulo");
  tabs.navigate("manga");
  assert.equal(tabs.active.shelfPage, 2);
  assert.equal(tabs.active.scrollTop, 215);

  tabs.navigate("nova-pasta");
  Object.assign(tabs.active, { shelfPage: 4, scrollTop: 700 });
  tabs.travel("back");
  tabs.navigate("nova-pasta");
  assert.equal(tabs.active.shelfPage, 4);
  assert.equal(tabs.active.scrollTop, 700);
});

test("abas indisponíveis usam fallback e o histórico fechado tem limite", () => {
  const tabs = createLibraryTabs({
    tabs: [
      { id: "one", folderId: "removida", back: [{ folderId: "removida" }] },
      { id: "two", folderId: "renomeada" },
      { id: "two", folderId: "duplicada" },
    ],
    activeId: "two",
  });
  assert.equal(
    tabs.reconcile(
      (id) => id !== "removida",
      () => "pai",
    ),
    1,
  );
  assert.equal(tabs.tabs[0].folderId, "pai");
  assert.deepEqual(tabs.tabs[0].back, []);
  assert.equal(tabs.active.folderId, "renomeada");
  for (let i = 0; i < 150; i++) tabs.open("pasta-" + i);
  assert.equal(tabs.tabs.length, 152);
  tabs.close(tabs.active.id, "others");
  let reopened = 0;
  while (tabs.reopen()) reopened++;
  assert.equal(reopened, 20);
});

test("atalhos da biblioteca reconhecem modificadores e seletores", () => {
  const ctrl = (key, options) =>
    libraryTabShortcut({ key, ctrlKey: true, ...options });
  assert.equal(ctrl("t"), "new");
  assert.equal(ctrl("T", { shiftKey: true }), "reopen");
  assert.equal(ctrl("w"), "close");
  assert.equal(ctrl("Tab"), "next");
  assert.equal(ctrl("Tab", { shiftKey: true }), "previous");
  assert.equal(ctrl("1"), "1");
  assert.equal(ctrl("8"), "8");
  assert.equal(ctrl("9"), "9");
  assert.equal(libraryTabShortcut({ key: "ArrowLeft", altKey: true }), "back");
  assert.equal(
    libraryTabShortcut({ key: "ArrowRight", altKey: true }),
    "forward",
  );
  assert.equal(ctrl("k"), undefined);
  assert.equal(ctrl("w", { altKey: true }), undefined);
  assert.equal(ctrl("4", { shiftKey: true }), undefined);
});

test("transferência confirma alterações no catálogo e recusa colisões, ciclos e revogações", async () => {
  globalThis.indexedDB = new IDBFactory();
  const db = await openLocalStore();
  await reserveTransfer(db, "pending-upload", async () => "reserved-drive-id");
  const add = (collection, id, data) =>
    setDoc(doc(db, "vault_" + collection, id), data);
  const folder = (id, parentId = null) =>
    add("folders", id, { name: id, parentId });
  await folder("origem");
  await folder("destino");
  await folder("subpasta", "origem");
  await add("files", "a", { name: "Foto.PNG", folderId: "origem" });
  await add("files", "b", { name: "foto.png", folderId: "destino" });
  await add("files", "c", { name: "doc.pdf", folderId: "origem" });
  const moving = { move: async () => {}, validate: () => {} };
  const move = (kind, ids, target, implementation = moving) =>
    moveLibraryCatalogItems(db, { kind, ids }, target, implementation);

  assert.match(
    (await move("folder", ["origem"], "subpasta")).errors[0],
    /subpasta/,
  );
  assert.match(
    (await move("folder", ["origem"], "origem")).errors[0],
    /si mesma/,
  );
  const { movedIds, errors } = await move("file", ["a", "c"], "destino");
  assert.deepEqual(movedIds, ["c"]);
  assert.match(errors[0], /Foto.PNG/);
  assert.deepEqual((await move("folder", ["subpasta"], "destino")).movedIds, [
    "subpasta",
  ]);
  assert.match(
    (await move("file", ["a"], "inexistente")).errors[0],
    /não está disponível/,
  );

  await folder("revogada");
  const undo = [];
  const changedDuringTransfer = await move("file", ["c"], "revogada", {
    async move(_kind, source, _target, logUndo) {
      logUndo(async () => undo.push(source.id));
      await deleteDoc(doc(db, "vault_folders", "revogada"));
    },
    validate() {},
  });
  assert.match(changedDuringTransfer.errors[0], /não está disponível/);
  assert.deepEqual(changedDuringTransfer.movedIds, []);
  assert.deepEqual(undo, ["c"]);
  assert.equal(
    (await allRecords(db)).find((r) => r.id === "c").data.folderId,
    "destino",
  );
  const failure = await move("file", ["c"], "origem", {
    async move(_kind, source, _target, logUndo) {
      logUndo(async () => undo.push(source.id));
      throw new Error("Permissão negada");
    },
    validate() {},
  });
  assert.deepEqual(failure, { movedIds: [], errors: ["Permissão negada"] });
  assert.deepEqual(undo, ["c", "c"]);
});
