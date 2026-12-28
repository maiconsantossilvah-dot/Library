import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { JSDOM } from "jsdom";
import { IDBFactory } from "fake-indexeddb";

test("atividades, exclusão de pastas e esvaziamento da lixeira pelo catálogo", async (t) => {
  const dom = new JSDOM(await fs.readFile("index.html", "utf8"), {
    url: "https://catalog.test/",
    pretendToBeVisual: true,
  });
  const w = dom.window;
  const observers = [];
  class TrackedObserver extends w.MutationObserver {
    constructor(callback) {
      super(callback);
      observers.push(this);
    }
  }
  t.after(() => {
    observers.forEach((observer) => observer.disconnect());
    w.close();
  });
  Object.assign(globalThis, {
    window: w,
    document: w.document,
    localStorage: w.localStorage,
    MutationObserver: TrackedObserver,
    getComputedStyle: w.getComputedStyle,
    requestAnimationFrame: w.requestAnimationFrame.bind(w),
    cancelAnimationFrame: w.cancelAnimationFrame.bind(w),
    indexedDB: new IDBFactory(),
    CSS: { escape: (value) => value },
    fetch: async () => {
      throw new TypeError("offline test");
    },
    matchMedia: () => ({
      matches: false,
      addEventListener() {},
      removeEventListener() {},
    }),
  });
  w.matchMedia = globalThis.matchMedia;
  Object.defineProperty(globalThis, "navigator", {
    value: w.navigator,
    configurable: true,
  });
  localStorage.setItem(
    "vault_config_v2",
    JSON.stringify({
      driveAccounts: [{ slot: "ac1", email: "test@example.test" }],
    }),
  );

  const { GoogleDriveManager } = await import("../modules/google-drive.js");
  const manager = GoogleDriveManager.prototype;
  const store = await import("../modules/local-store.js");
  const db = await store.openLocalStore();
  t.after(() => store.configureDriveSync(null));
  const { createPrivateVault } = await import("../modules/private-vault.js");
  const vault = createPrivateVault({ getDb: store.openLocalStore });
  const remote = new Map([
    ["private-folder", new Set(["private-file"])],
    ["public-folder", new Set(["public-file"])],
  ]);
  const actions = [];
  t.mock.method(manager, "restorePersistentConnections", async () => {});
  t.mock.method(manager, "isConnected", () => true);
  t.mock.method(manager, "ensureRootFolder", async () => "root");
  t.mock.method(manager, "listIndexFiles", async () => []);
  let finishVerification;
  t.mock.method(
    manager,
    "getMetadata",
    () =>
      new Promise((resolve) => {
        finishVerification = resolve;
      }),
  );
  t.mock.method(manager, "uploadIndex", async () => ({ id: "index" }));
  t.mock.method(manager, "listFolderChildren", async (_, id) =>
    [...remote.get(id)].map((childId) => ({ id: childId })),
  );
  t.mock.method(manager, "moveFile", async (_, id, destination) => {
    actions.push(["move", id, destination]);
    for (const children of remote.values()) children.delete(id);
  });
  t.mock.method(manager, "trashFile", async (_, id) =>
    actions.push(["trash", id]),
  );
  let partialDelete = true;
  t.mock.method(manager, "deleteFile", async (_, id) => {
    actions.push(["delete", id]);
    if (id === "trash-retry" && partialDelete)
      throw new Error("Drive desconectado");
  });

  for (const name of ["private", "public"]) {
    await store.setDoc(store.doc(db, "vault_folders", name), {
      name,
      accountSlot: "ac1",
      driveFolderId: name + "-folder",
    });
    await store.setDoc(store.doc(db, "vault_files", name), {
      name,
      accountSlot: "ac1",
      provider: "google-drive",
      fileType: "document",
      driveFileId: name + "-file",
      folderId: name,
    });
  }
  await vault.setup("senha de teste local");
  await vault.protect("vault_files", "private");
  await import("../app.js");
  document.getElementById("navFiles").click();

  const waitFor = async (predicate) => {
    for (let attempt = 0; attempt < 100; attempt++) {
      if (predicate()) return;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    assert.fail("A interface não atingiu o estado esperado.");
  };
  const removeFolder = async (name, message, beforeConfirm) => {
    const button = () =>
      [...document.querySelectorAll(".folder-item")]
        .find((row) => row.querySelector(".folder-name")?.textContent === name)
        ?.querySelector(".folder-delete");
    await waitFor(button);
    button().click();
    await beforeConfirm?.();
    document.getElementById("confirmModalConfirm").click();
    await waitFor(() =>
      message.test(document.getElementById("toast").textContent),
    );
  };

  const activityPanel = document.getElementById("uploadPanel");
  const activityButton = document.getElementById("activityCenterBtn");
  const latestActivity = () =>
    document.querySelector("#uploadList").lastElementChild;
  const startVerification = async () => {
    finishVerification = null;
    document.getElementById("btnCheckFiles").click();
    await waitFor(
      () => finishVerification && latestActivity()?.dataset.status === "active",
    );
  };

  await waitFor(() =>
    [...document.querySelectorAll(".file-name")].some(
      (button) => button.textContent === "public",
    ),
  );
  assert.equal(activityPanel.style.display, "none");
  await startVerification();
  assert.equal(activityPanel.style.display, "none");
  assert.equal(document.getElementById("activityCount").textContent, "1");
  finishVerification({ trashed: false });
  await waitFor(() => latestActivity().dataset.status === "complete");
  assert.equal(activityPanel.style.display, "none");

  await startVerification();
  finishVerification({ trashed: true });
  await waitFor(() => latestActivity().dataset.status === "error");
  assert.equal(activityPanel.style.display, "flex");
  assert.equal(activityButton.getAttribute("aria-expanded"), "true");
  document.getElementById("closePanel").click();
  assert.equal(activityButton.getAttribute("aria-expanded"), "false");

  await startVerification();
  assert.equal(activityPanel.style.display, "none");
  finishVerification({ trashed: false });
  await waitFor(() => latestActivity().dataset.status === "complete");
  assert.equal(activityPanel.style.display, "none");
  activityButton.click();
  assert.equal(activityPanel.style.display, "flex");
  activityButton.click();
  assert.equal(activityPanel.style.display, "none");

  await removeFolder("private", /itens no Drive/);
  assert.deepEqual(actions, []);
  assert.equal((await vault.list())[0].data.driveFileId, "private-file");

  const addedDuringConfirmation = store.doc(db, "vault_files", "just-moved");
  await removeFolder("public", /conteúdo da pasta mudou/, () =>
    store.setDoc(addedDuringConfirmation, {
      name: "just-moved",
      folderId: "public",
    }),
  );
  assert.deepEqual(actions, []);
  await store.deleteDoc(addedDuringConfirmation);

  await removeFolder("public", /Pasta excluida/);
  assert.deepEqual(actions, [
    ["move", "public-file", "root"],
    ["trash", "public-folder"],
  ]);
  const records = await store.allRecords(db);
  assert.equal(
    records.find((row) => row.key === "vault_files/public").data.folderId,
    null,
  );
  assert.equal(
    records.find((row) => row.key === "vault_folders/public").removed,
    true,
  );

  for (const id of ["trash-pass", "trash-retry"]) {
    await store.setDoc(store.doc(db, "vault_files", id), {
      name: id,
      accountSlot: "ac1",
      provider: "google-drive",
      fileType: "document",
      driveFileId: id,
      deletedAt: "2026-12-01",
    });
  }
  document.getElementById("btnEmptyTrash").click();
  document.getElementById("confirmModalConfirm").click();
  await waitFor(() =>
    /1 excluído\(s\) · 1 com erro/.test(
      document.getElementById("toast").textContent,
    ),
  );
  assert.equal(
    document.getElementById("toast").classList.contains("error"),
    true,
  );
  partialDelete = false;
  document.getElementById("confirmModalConfirm").click();
  await waitFor(() =>
    /2 excluído\(s\)/.test(document.getElementById("toast").textContent),
  );
  assert.deepEqual(actions.slice(2), [
    ["delete", "trash-pass"],
    ["delete", "trash-retry"],
    ["delete", "trash-retry"],
  ]);

  let online = true;
  let interrupt = true;
  let rejectUploads = false;
  const uploadAttempts = [];
  const uploadRows = (status) =>
    [...document.querySelectorAll(`[data-activity-type="upload"][data-status="${status}"]`)];
  const changeConnection = (value) => {
    online = value;
    w.dispatchEvent(new w.Event(value ? "online" : "offline"));
  };
  Object.defineProperty(w.navigator, "onLine", { get: () => online });
  t.mock.method(manager, "getAccounts", () => [
    { slot: "ac1", email: "test@example.test", connected: true },
  ]);
  let reservedIds = 0;
  t.mock.method(manager, "reserveFileId", async () => `upload-${++reservedIds}`);
  t.mock.method(manager, "findUploadedFile", async () => null);
  t.mock.method(manager, "uploadFile", async (_, file, parent, { fileId }) => {
    assert.equal(parent, "root");
    uploadAttempts.push([file.name, fileId]);
    if (interrupt) {
      changeConnection(false);
      throw new TypeError("Failed to fetch");
    }
    if (rejectUploads) throw Object.assign(new Error("Limite do Drive."), { status: 403 });
    return { id: fileId, size: file.size };
  });
  const uploadFiles = async (prefix, count) => {
    const input = document.getElementById("fileInput");
    Object.defineProperty(input, "files", {
      configurable: true,
      value: Array.from({ length: count }, (_, index) =>
        new File([`${prefix}-${index}`], `${prefix}-${index}.txt`),
      ),
    });
    input.dispatchEvent(new w.Event("change"));
    await waitFor(() =>
      document.getElementById("confirmModal").classList.contains("active"),
    );
    document.getElementById("confirmModalConfirm").click();
  };

  await uploadFiles("retomada", 7);
  await waitFor(() => uploadRows("paused").length === 5);
  assert.equal(activityPanel.style.display, "none");
  assert.equal(uploadRows("error").length, 0);
  assert.match(document.getElementById("activitySummary").textContent, /aguardando conexão/);
  const [interruptedName, interruptedId] = uploadAttempts[0];
  interrupt = false;
  changeConnection(true);
  await waitFor(() => uploadRows("complete").length === 7);
  assert.deepEqual(
    uploadAttempts.filter(([name]) => name === interruptedName),
    [[interruptedName, interruptedId], [interruptedName, interruptedId]],
  );
  assert.equal(reservedIds, 7);

  const beforeCancellation = uploadAttempts.length;
  changeConnection(false);
  await uploadFiles("cancelamento", 7);
  await waitFor(() => uploadRows("paused").length === 5);
  document.getElementById("cancelActivities").click();
  await waitFor(() => uploadRows("cancelled").length === 5);
  changeConnection(true);
  assert.equal(uploadAttempts.length, beforeCancellation);

  rejectUploads = true;
  await uploadFiles("falha", 2);
  await waitFor(() => uploadRows("error").length === 2);
  assert.equal(activityPanel.style.display, "flex");
  const retryButton = document.getElementById("retryUploads");
  assert.equal(retryButton.hidden, false);
  rejectUploads = false;
  retryButton.click();
  await waitFor(() => uploadRows("complete").length === 9);
  assert.equal(retryButton.hidden, true);
  assert.equal(reservedIds, 9);
  await new Promise((resolve) => setTimeout(resolve, 200));
});
