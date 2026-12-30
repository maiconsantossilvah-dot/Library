import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { JSDOM } from "jsdom";
import { IDBFactory } from "fake-indexeddb";
test("biblioteca completa: inicializar offline, navegar e pesquisar sem exceções", async () => {
  const dom = new JSDOM(await fs.readFile("index.html", "utf8"), {
    url: "https://vault.test/",
    pretendToBeVisual: true,
  });
  const w = dom.window,
    errors = [];
  const waitFor = async (predicate) => {
    for (let attempt = 0; attempt < 100 && !predicate(); attempt++)
      await new Promise((resolve) => setTimeout(resolve, 20));
    assert.ok(predicate(), errors.join("\n"));
  };
  w.addEventListener("error", (e) => errors.push(e.message));
  Object.assign(globalThis, {
    window: w,
    document: w.document,
    localStorage: w.localStorage,
    MutationObserver: w.MutationObserver,
    getComputedStyle: w.getComputedStyle,
    requestAnimationFrame: w.requestAnimationFrame.bind(w),
    cancelAnimationFrame: w.cancelAnimationFrame.bind(w),
    indexedDB: new IDBFactory(),
    CSS: { escape: (v) => v },
  });
  Object.defineProperty(globalThis, "navigator", {
    value: w.navigator,
    configurable: true,
  });
  globalThis.matchMedia = () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  });
  w.matchMedia = globalThis.matchMedia;
  w.localStorage.setItem("vault_theme", "dark");
  await import("../app.js");
  await new Promise((r) => setTimeout(r, 150));
  const themeInput = (name) =>
    document.querySelector('[name="vault-theme"][value="' + name + '"]');
  assert.equal(
    document.body.dataset.theme,
    "dark",
    "restores saved dark theme",
  );
  assert.equal(themeInput("dark").checked, true);
  themeInput("light").click();
  assert.equal(document.body.dataset.theme, "light");
  assert.equal(w.localStorage.getItem("vault_theme"), "light");
  themeInput("classic").click();
  assert.equal(document.documentElement.dataset.palette, "classic");
  themeInput("dark").click();
  assert.equal(document.body.dataset.theme, "dark");
  assert.equal(w.localStorage.getItem("vault_theme"), "dark");
  const afterDarkToggle = document.getElementById("afterDarkToggle");
  afterDarkToggle.click();
  assert.equal(document.body.dataset.visualTheme, "after-dark");
  assert.equal(document.body.dataset.theme, "dark");
  assert.equal(w.localStorage.getItem("vault_theme"), "after-dark");
  assert.equal(afterDarkToggle.getAttribute("aria-pressed"), "true");
  assert.equal(
    document.querySelector('meta[name="theme-color"]').content,
    "#140d15",
  );
  afterDarkToggle.click();
  assert.equal(document.body.dataset.visualTheme, "default");
  assert.equal(w.localStorage.getItem("vault_theme"), "dark");
  const settings = document.getElementById("toolsPanel");
  const toggle = document.getElementById("toolsPanelToggle");
  toggle.click();
  for (const category of settings.querySelectorAll("[data-category]")) {
    category.click();
    const visible = settings.querySelectorAll(
      ".settings-content > section:not([hidden])",
    );
    assert.equal(visible.length, 1);
    assert.equal(visible[0].id, category.getAttribute("aria-controls"));
    assert.equal(category.getAttribute("aria-current"), "true");
  }
  document.getElementById("closeToolsPanel").click();
  document.getElementById("syncSummaryBtn").click();
  assert.equal(document.getElementById("settings-sync").hidden, false);
  document.getElementById("closeToolsPanel").click();
  assert.equal(toggle.getAttribute("aria-expanded"), "false");
  assert.ok(document.querySelectorAll("svg.lucide").length > 20);
  document.getElementById("skipConfig").click();
  for (
    let attempt = 0;
    attempt < 40 && document.getElementById("homeSetup").hidden;
    attempt++
  )
    await new Promise((r) => setTimeout(r, 25));
  assert.equal(
    document.getElementById("homeSetup").hidden,
    false,
    errors.join("\n"),
  );
  assert.equal(document.getElementById("homeOverview").hidden, false);
  document.querySelector("[data-upload]").click();
  assert.equal(
    document.getElementById("accountsModal").classList.contains("active"),
    true,
  );
  document.getElementById("closeAccountsModal").click();
  assert.equal(document.getElementById("legacyMigrationNotice").hidden, true);
  document.getElementById("openConfigBtn").click();
  document.querySelector("#legacyFirebaseConfig summary").click();
  assert.equal(document.getElementById("legacyFirebaseConfig").open, true);
  document.getElementById("legacyImportBtn").click();
  assert.match(
    document.getElementById("configError").textContent,
    /Project ID e a API Key/,
  );
  document.getElementById("cancelConfig").click();
  document.getElementById("navMural").click();
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(document.body.dataset.section, "mural");
  document.getElementById("navFiles").click();
  assert.equal(document.body.dataset.section, "files", errors.join("\n"));
  assert.equal(document.querySelector('[data-filter="sissyHighlights"]'), null);
  assert.equal(document.getElementById("sissyHighlightsPanel"), null);
  document.querySelector('.library-scope-tab[data-filter="image"]').click();
  assert.equal(
    document.getElementById("emptyTitle").textContent,
    "Nenhuma foto ainda",
  );
  assert.equal(
    JSON.parse(w.localStorage.getItem("vault_navigation_v1")).contentScope,
    "image",
  );
  document.body.dispatchEvent(
    new w.KeyboardEvent("keydown", {
      key: "k",
      ctrlKey: true,
      bubbles: true,
    }),
  );
  assert.equal(document.activeElement, document.getElementById("searchInput"));
  document.body.dispatchEvent(
    new w.KeyboardEvent("keydown", {
      key: "N",
      code: "KeyN",
      ctrlKey: true,
      shiftKey: true,
      bubbles: true,
    }),
  );
  assert.equal(
    document.getElementById("folderModal").classList.contains("active"),
    true,
  );
  document.getElementById("cancelFolder").click();
  document.getElementById("searchInput").value = "sem resultado";
  document.getElementById("searchInput").dispatchEvent(new w.Event("input"));
  await new Promise((r) => setTimeout(r, 220));
  assert.match(
    document.getElementById("emptyTitle").textContent,
    /Nenhum resultado/,
  );
  document.getElementById("navHome").click();
  assert.equal(document.body.dataset.section, "home");
  const store = await import("../modules/local-store.js");
  const db = await store.openLocalStore();
  await store.setDoc(store.doc(db, "vault_files", "qa-image"), {
    name: "Imagem vertical de teste com nome completo",
    fileType: "image",
    size: 1,
    width: 720,
    height: 1280,
    eventDate: "2026-08-04",
    tags: [{ name: "Viagem", color: "#579dff" }],
    url: "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==",
    createdAt: new Date().toISOString(),
    folderId: null,
  });
  const initiallyStoredImage = (await store.allRecords(db)).find(
    (record) => record.id === "qa-image",
  ).data;
  assert.equal(initiallyStoredImage.tags[0].color, "#579dff");
  document.getElementById("clearSearchFilters").click();
  assert.equal(document.getElementById("legacyMigrationNotice").hidden, true);
  const mediaCard = document.querySelector(".file-card");
  assert.equal(mediaCard.classList.contains("media-vertical"), true);
  assert.equal(mediaCard.style.getPropertyValue("--card-width"), "");
  assert.equal(mediaCard.querySelector(".media-description"), null);
  assert.match(
    mediaCard.querySelector(".file-card-details").textContent,
    /Data 04\/08\/2026/,
  );
  assert.equal(mediaCard.querySelectorAll(".file-actions").length, 1);
  assert.equal(mediaCard.querySelector(".sissy-quick-btn"), null);
  const menuButton = mediaCard.querySelector(".action-menu-btn");
  const menu = mediaCard.querySelector(".file-action-menu");
  const actions = mediaCard.querySelector(".file-actions");
  const content = document.getElementById("content");
  assert.match(actions.querySelector(".download-btn").ariaLabel, /^Baixar /);
  content.getBoundingClientRect = () => new w.DOMRect(0, 60, 360, 580);
  actions.getBoundingClientRect = () => new w.DOMRect(80, 590, 70, 28);
  Object.defineProperty(menu, "scrollHeight", { value: 380 });
  Object.defineProperty(menu, "offsetWidth", { value: 170 });
  menuButton.click();
  assert.equal(menuButton.getAttribute("aria-expanded"), "true");
  assert.ok(menu.matches(".active.opens-above"));
  assert.ok(parseFloat(menu.style.right) < 0, "menu não corta a borda esquerda");
  assert.equal(document.querySelector(".lightbox.active"), null);
  actions.getBoundingClientRect = () => new w.DOMRect(240, 80, 70, 28);
  w.dispatchEvent(new w.Event("resize"));
  assert.equal(menu.classList.contains("opens-above"), false);
  assert.equal(menu.style.right, "0px");
  menuButton.click();
  assert.equal(menuButton.getAttribute("aria-expanded"), "false");
  assert.equal(menu.classList.contains("active"), false);
  delete content.getBoundingClientRect;
  assert.equal(mediaCard.querySelector(".sissy-highlight-btn"), null);
  document.getElementById("navHome").click();
  document.querySelector('.library-scope-tab[data-filter="all"]').click();
  const tagChip = document.querySelector(".tag-chip");
  assert.equal(tagChip.textContent, "Viagem");
  assert.match(tagChip.getAttribute("style"), /#579dff/);
  document.getElementById("searchTagsToggle").click();
  const searchTag = document.querySelector('[data-search-tag="viagem"]');
  assert.ok(searchTag);
  searchTag.click();
  assert.equal(document.getElementById("searchTagsCount").textContent, "1");
  assert.match(
    document.getElementById("currentFolderTitle").textContent,
    /Viagem/,
  );
  document.getElementById("clearSearchTags").click();
  document.querySelector(".action-menu-btn").click();
  document.querySelector(".tags-btn").click();
  assert.equal(
    document.getElementById("tagModal").classList.contains("active"),
    true,
  );
  assert.match(
    document.getElementById("tagSelectedList").textContent,
    /Viagem/,
  );
  const tagNameInput = document.getElementById("tagNameInput");
  tagNameInput.value = "Trabalho";
  tagNameInput.dispatchEvent(new w.Event("input", { bubbles: true }));
  const tagColorPicker = document.getElementById("tagColorPicker");
  const tagHexInput = document.getElementById("tagHexInput");
  tagColorPicker.value = "#123456";
  tagColorPicker.dispatchEvent(new w.Event("input", { bubbles: true }));
  assert.equal(tagHexInput.value, "#123456");
  tagHexInput.value = "#123";
  tagHexInput.dispatchEvent(new w.Event("input", { bubbles: true }));
  assert.equal(tagHexInput.getAttribute("aria-invalid"), "true");
  assert.equal(document.getElementById("createTagBtn").disabled, true);
  tagHexInput.value = "#12AB34";
  tagHexInput.dispatchEvent(new w.Event("input", { bubbles: true }));
  assert.equal(tagColorPicker.value, "#12ab34");
  assert.match(
    document.getElementById("tagColorPreview").getAttribute("style"),
    /#12ab34/,
  );
  document.getElementById("createTagBtn").click();
  document.getElementById("saveTags").click();
  await waitFor(() =>
    document.querySelector("#fileGrid .tag-row")?.textContent.includes("Trabalho"),
  );
  const savedImage = (await store.allRecords(db)).find(
    (record) => record.id === "qa-image",
  ).data;
  assert.deepEqual(
    savedImage.tags.map(({ name, color }) => ({ name, color })),
    [
      { name: "Viagem", color: "#579dff" },
      { name: "Trabalho", color: "#12ab34" },
    ],
  );
  document.getElementById("tagManagerBtn").click();
  assert.equal(
    document.getElementById("tagManagerModal").classList.contains("active"),
    true,
  );
  assert.match(
    document.getElementById("tagManagerStats").textContent,
    /2 etiquetas/,
  );
  document.querySelector('[data-manage-tag="trabalho"]').click();
  const managedName = document.getElementById("tagManagerNameInput");
  const managedColor = document.getElementById("tagManagerColorPicker");
  managedName.value = "Projetos";
  managedName.dispatchEvent(new w.Event("input", { bubbles: true }));
  managedColor.value = "#654321";
  managedColor.dispatchEvent(new w.Event("input", { bubbles: true }));
  document.getElementById("saveManagedTag").click();
  await waitFor(() =>
    /Etiqueta atualizada/.test(
      document.getElementById("tagManagerStatus").textContent,
    ),
  );
  const editedImage = (await store.allRecords(db)).find(
    (record) => record.id === "qa-image",
  ).data;
  assert.deepEqual(
    editedImage.tags.map(({ name, color }) => ({ name, color })),
    [
      { name: "Viagem", color: "#579dff" },
      { name: "Projetos", color: "#654321" },
    ],
  );
  document.getElementById("tagManagerMergeTarget").value = "viagem";
  document.getElementById("mergeManagedTag").click();
  assert.equal(
    document.getElementById("confirmModal").classList.contains("active"),
    true,
  );
  document.getElementById("confirmModalConfirm").click();
  await waitFor(() =>
    /foi mesclada/.test(
      document.getElementById("tagManagerStatus").textContent,
    ),
  );
  const mergedImage = (await store.allRecords(db)).find(
    (record) => record.id === "qa-image",
  ).data;
  assert.deepEqual(
    mergedImage.tags.map(({ name, color }) => ({ name, color })),
    [{ name: "Viagem", color: "#579dff" }],
  );
  document.getElementById("deleteManagedTag").click();
  assert.equal(
    document.getElementById("confirmModal").classList.contains("active"),
    true,
  );
  document.getElementById("confirmModalConfirm").click();
  await waitFor(() =>
    /Etiqueta .* removida/.test(
      document.getElementById("tagManagerStatus").textContent,
    ),
  );
  const untaggedImage = (await store.allRecords(db)).find(
    (record) => record.id === "qa-image",
  ).data;
  assert.deepEqual(untaggedImage.tags, []);
  assert.match(
    document.getElementById("tagManagerList").textContent,
    /Ainda não há etiquetas/,
  );
  document.getElementById("closeTagManagerFooter").click();
  await store.setDoc(store.doc(db, "vault_folders", "qa-folder"), {
    name: "Pasta fixada",
    parentId: null,
    createdAt: "2026-01-01T00:00:00.000Z",
  });
  await store.setDoc(store.doc(db, "vault_folders", "qa-other-folder"), {
    name: "Outro mangá",
    parentId: null,
    createdAt: "2026-01-02T00:00:00.000Z",
  });
  await store.setDoc(store.doc(db, "vault_files", "qa-document"), {
    name: "Documento de apoio.pdf",
    fileType: "document",
    size: 2048,
    url: "data:application/pdf;base64,",
    createdAt: "2020-01-01T00:00:00.000Z",
    folderId: null,
  });
  await new Promise((r) => setTimeout(r, 80));
  const folderCard = [
    ...document.querySelectorAll("#folderChildrenGrid .folder-card"),
  ].find(
    (item) =>
      item.querySelector(".folder-card-name")?.textContent === "Pasta fixada",
  );
  assert.ok(folderCard);
  folderCard.querySelector(".folder-card-menu-btn").click();
  document.getElementById("folderActionTags").click();
  assert.equal(
    document.getElementById("tagModalTitle").textContent,
    "Etiquetas da pasta",
  );
  const authorInput = document.getElementById("tagNameInput");
  authorInput.value = "Autor: Eiichiro Oda";
  authorInput.dispatchEvent(new w.Event("input", { bubbles: true }));
  document.getElementById("createTagBtn").click();
  document.getElementById("saveTags").click();
  for (let attempt = 0; attempt < 40; attempt++) {
    const folder = (await store.allRecords(db)).find(
      (record) => record.id === "qa-folder",
    );
    if (folder?.data.tags?.length) break;
    await new Promise((r) => setTimeout(r, 25));
  }
  const taggedFolder = (await store.allRecords(db)).find(
    (record) => record.id === "qa-folder",
  ).data;
  assert.equal(taggedFolder.tags[0].name, "Autor: Eiichiro Oda");
  assert.equal(
    document.querySelector(
      '[data-search-tag="autor: eiichiro oda"] .search-tag-usage',
    ).textContent,
    "1 pasta",
  );
  document
    .querySelector('#folderChildrenGrid [data-card-tag="autor: eiichiro oda"]')
    .click();
  assert.equal(
    document.querySelectorAll("#folderChildrenGrid .folder-card").length,
    1,
  );
  document.getElementById("clearSearchTags").click();
  document.getElementById("viewFolders").click();
  document.querySelector('[data-search-tag="autor: eiichiro oda"]').click();
  assert.equal(document.querySelectorAll("#fileGrid .folder-card").length, 1);
  document.getElementById("clearSearchTags").click();
  document.getElementById("viewGrid").click();
  document.getElementById("tagManagerBtn").click();
  assert.match(
    document.getElementById("tagManagerStats").textContent,
    /1 pasta/,
  );
  document.querySelector('[data-manage-tag="autor: eiichiro oda"]').click();
  const authorManagerName = document.getElementById("tagManagerNameInput");
  authorManagerName.value = "Autor: Oda";
  authorManagerName.dispatchEvent(new w.Event("input", { bubbles: true }));
  document.getElementById("saveManagedTag").click();
  for (let attempt = 0; attempt < 40; attempt++) {
    const folder = (await store.allRecords(db)).find(
      (record) => record.id === "qa-folder",
    );
    if (folder?.data.tags?.[0]?.name === "Autor: Oda") break;
    await new Promise((r) => setTimeout(r, 25));
  }
  assert.equal(
    (await store.allRecords(db)).find((record) => record.id === "qa-folder")
      .data.tags[0].name,
    "Autor: Oda",
  );
  document.getElementById("closeTagManagerFooter").click();
  document.querySelector('.folder-pin[aria-label*="Pasta fixada"]').click();
  assert.equal(document.getElementById("pinnedFoldersSection").hidden, false);
  assert.match(w.localStorage.getItem("vault_pinned_folders_v1"), /qa-folder/);
  const dropTarget = document.querySelector('[data-pinned-folder="qa-folder"]');
  const dropEvent = new w.Event("drop", { bubbles: true, cancelable: true });
  Object.defineProperty(dropEvent, "dataTransfer", {
    value: {
      types: ["application/x-vault-file-ids"],
      getData: (type) =>
        type === "application/x-vault-file-ids"
          ? JSON.stringify(["qa-image", "qa-document"])
          : "qa-image",
    },
  });
  dropTarget.dispatchEvent(dropEvent);
  await new Promise((r) => setTimeout(r, 100));
  const movedRecords = await store.allRecords(db);
  assert.equal(
    movedRecords.find((record) => record.id === "qa-image").data.folderId,
    "qa-folder",
  );
  assert.equal(
    movedRecords.find((record) => record.id === "qa-document").data.folderId,
    "qa-folder",
  );
  const card = [...document.querySelectorAll(".file-name")].find(
    (button) =>
      button.textContent === "Imagem vertical de teste com nome completo",
  );
  assert.ok(card);
  assert.equal(card.closest(".file-card").draggable, true);
  document.getElementById("lightboxInner").scrollTop = 80;
  document.getElementById("lightboxInner").scrollLeft = 40;
  document.getElementById("lightboxInfo").scrollTop = 120;
  card.click();
  assert.equal(document.getElementById("lightboxInner").scrollTop, 0);
  assert.equal(document.getElementById("lightboxInner").scrollLeft, 0);
  assert.equal(document.getElementById("lightboxInfo").scrollTop, 0);
  assert.equal(
    typeof document.getElementById("lbDownloadBtn").onclick,
    "function",
  );
  assert.equal(
    document.getElementById("lightboxTitle").textContent,
    "Imagem vertical de teste com nome completo",
  );
  assert.equal(document.getElementById("lightboxType").textContent, "Foto");
  assert.equal(
    document.getElementById("lightboxPosition").textContent,
    "1 de 2",
  );
  assert.equal(document.querySelectorAll(".lightbox-filmstrip-item").length, 2);
  assert.equal(
    document
      .querySelector(".lightbox-filmstrip-item")
      .getAttribute("aria-current"),
    "true",
  );
  assert.equal(document.getElementById("lbPrevBtn").disabled, true);
  assert.equal(document.getElementById("lbNextBtn").disabled, false);
  assert.match(document.getElementById("lightboxInfo").textContent, /Detalhes/);
  assert.match(
    document.getElementById("lightboxInfo").textContent,
    /720 × 1280/,
  );
  assert.ok(document.getElementById("lbFitBtn"));
  assert.ok(document.getElementById("lbOriginalBtn"));
  assert.ok(document.getElementById("lbFullscreenBtn"));
  const openingWidth = parseFloat(document.querySelector("#lightboxInner img").style.width);
  document.body.dispatchEvent(
    new w.KeyboardEvent("keydown", { key: "+", bubbles: true }),
  );
  assert.equal(
    parseFloat(document.querySelector("#lightboxInner img").style.width),
    openingWidth * 1.25,
  );
  document.body.dispatchEvent(
    new w.KeyboardEvent("keydown", { key: "a", bubbles: true }),
  );
  assert.equal(
    document.getElementById("lbImageFit").value,
    "screen",
  );
  document.body.dispatchEvent(
    new w.KeyboardEvent("keydown", { key: "o", bubbles: true }),
  );
  assert.equal(
    document
      .getElementById("lightboxInner")
      .classList.contains("original-size"),
    true,
  );
  document.body.dispatchEvent(
    new w.KeyboardEvent("keydown", { key: "a", bubbles: true }),
  );
  document.body.dispatchEvent(
    new w.KeyboardEvent("keydown", { key: " ", bubbles: true }),
  );
  assert.equal(
    document.getElementById("lightboxType").textContent,
    "Documento",
  );
  document.body.dispatchEvent(
    new w.KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }),
  );
  assert.equal(document.getElementById("lightboxType").textContent, "Foto");
  document.body.dispatchEvent(
    new w.KeyboardEvent("keydown", { key: "m", bubbles: true }),
  );
  assert.equal(
    document.getElementById("moveModal").classList.contains("active"),
    true,
  );
  document.getElementById("closeMoveModal").click();
  document.getElementById("lightboxInfoToggle").click();
  assert.equal(
    document.getElementById("lightbox").classList.contains("info-hidden"),
    true,
  );
  assert.equal(w.localStorage.getItem("vault_viewer_details"), "hidden");
  document.getElementById("lightboxInfoToggle").click();
  assert.equal(
    document.getElementById("lightboxInfoToggle").getAttribute("aria-expanded"),
    "true",
  );
  assert.equal(document.getElementById("lbSissyHighlightBtn"), null);
  document.getElementById("lightboxClose").click();
  document.getElementById("navHome").click();
  await new Promise((resolve) => setTimeout(resolve, 180));
  assert.equal(
    document.querySelector("#dashboard img,#dashboard video,#dashboard iframe"),
    null,
  );
  assert.equal(document.getElementById("dashboardContinueSection"), null);
  assert.equal(document.getElementById("dashMemories"), null);
  assert.equal(
    document
      .getElementById("dashboard")
      .textContent.includes("Imagem vertical de teste"),
    false,
  );
  assert.equal(document.getElementById("homeOverview").hidden, false);
  document.getElementById("navPrivate").click();
  await waitFor(() => document.getElementById("privatePasswordConfirm"));
  const submitPassword = (password) => {
    document.getElementById("privatePassword").value = password;
    const confirmation = document.getElementById("privatePasswordConfirm");
    if (confirmation) confirmation.value = password;
    document
      .getElementById("privateAccessForm")
      .dispatchEvent(
        new w.Event("submit", { bubbles: true, cancelable: true }),
      );
  };
  submitPassword("Senha de teste longa 2026!");
  await waitFor(() => document.getElementById("privateLockBtn"));
  document.getElementById("clearSearchFilters").click();
  await waitFor(() => document.getElementById("privatePassword"));
  assert.equal(
    document.body.dataset.vaultUnlocked,
    "false",
    "sair da área privada tranca o cofre",
  );
  const privateCard = [...document.querySelectorAll(".file-card")].find(
    (card) => card.textContent.includes("Imagem vertical de teste"),
  );
  privateCard.querySelector(".action-menu-btn").click();
  privateCard.querySelector(".private-vault-btn").click();
  await waitFor(() => document.getElementById("privateAccessForm"));
  submitPassword("senha incorreta");
  await waitFor(() =>
    /Senha incorreta/.test(
      document.getElementById("privateAccessError")?.textContent || "",
    ),
  );
  submitPassword("Senha de teste longa 2026!");
  await waitFor(() => document.querySelector(".private-item-open"));
  assert.ok(
    (await store.allRecords(db)).find((row) => row.id === "qa-image").data
      .privateVault,
  );
  assert.equal(
    document.querySelector("#privateWorkspace img,#privateWorkspace video"),
    null,
  );
  document.getElementById("privateLockBtn").click();
  assert.equal(
    document
      .getElementById("privateWorkspace")
      .textContent.includes("Imagem vertical de teste"),
    false,
  );
  await waitFor(() => document.getElementById("privatePassword"));
  submitPassword("Senha de teste longa 2026!");
  await waitFor(() => document.querySelector(".private-item-open"));
  document.querySelector(".private-item-open").click();
  await waitFor(() => document.querySelector("#privatePreviewContent img"));
  assert.equal(
    document.getElementById("privatePreview").classList.contains("active"),
    true,
  );
  Object.defineProperty(document, "visibilityState", {
    value: "hidden",
    configurable: true,
  });
  document.dispatchEvent(new w.Event("visibilitychange"));
  assert.equal(
    document.getElementById("privatePreview").classList.contains("active"),
    false,
  );
  assert.equal(document.querySelector("#privatePreviewContent img"), null);
  assert.equal(document.body.dataset.vaultUnlocked, "false");
  assert.equal(
    document
      .getElementById("privateWorkspace")
      .textContent.includes("Imagem vertical de teste"),
    false,
  );
  Object.defineProperty(document, "visibilityState", {
    value: "visible",
    configurable: true,
  });
  document.getElementById("clearSearchFilters").click();
  assert.equal(
    document
      .getElementById("fileGrid")
      .textContent.includes("Imagem vertical de teste"),
    false,
  );
  document.getElementById("navHome").click();
  document.body.dispatchEvent(
    new w.KeyboardEvent("keydown", { key: "a", bubbles: true }),
  );
  assert.deepEqual(errors, []);
  // Keep the DOM alive until existing toast/render timers finish naturally.
});
