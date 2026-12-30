import assert from "node:assert/strict";
import fs from "node:fs/promises";
import http from "node:http";
import path from "node:path";
import { chromium } from "playwright-core";
import axe from "axe-core";

const source = path.resolve(".");
const root = process.argv.includes("--dist") ? path.resolve("dist") : source;
const fixtures = {
  folders: [
    ["alpha", "Projetos", null],
    ["bravo", "Leitura", null],
    ["nested", "Capítulo", "bravo"],
    ["dest", "Destino", "bravo"],
    ["movable", "Pasta móvel", "alpha"],
    ["restricted", "Conta secundária", "bravo", "ac2"],
  ],
  files: [
    ["move", "Mover arquivo.txt", "alpha"],
    ["conflict", "Duplicado.txt", "alpha"],
    ["existing", "duplicado.txt", "dest"],
    ["inside", "Dentro da pasta.txt", "movable"],
    ...Array.from({ length: 65 }, (_, index) => [
      "file-" + index,
      "Referência " + index + ".txt",
      "alpha",
    ]),
  ],
};
const server = http.createServer(async (req, res) => {
  const { pathname } = new URL(req.url, "http://localhost");
  if (pathname === "/seed")
    return res.setHeader("Content-Type", "text/html").end("<!DOCTYPE html>");
  const isFixture = pathname.startsWith("/fixture/");
  const base = isFixture ? source : root;
  const name = pathname.slice(isFixture ? 9 : 1) || "index.html";
  const file = path.resolve(base, name);
  if (!file.startsWith(base + path.sep)) return res.writeHead(403).end();
  try {
    const types = {
      ".js": "text/javascript",
      ".css": "text/css",
      ".html": "text/html",
      ".svg": "image/svg+xml",
    };
    res.setHeader(
      "Content-Type",
      types[path.extname(file)] || "application/octet-stream",
    );
    res.end(await fs.readFile(file));
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const url = "http://127.0.0.1:" + server.address().port;
let browser;

try {
  browser = await chromium.launch({
    channel: process.env.CHROME_CHANNEL || "chrome",
  });
  const context = await browser.newContext({
    viewport: { width: 1380, height: 900 },
    serviceWorkers: "block",
  });
  await context.route(/^https?:\/\//, (route) =>
    route
      .request()
      .url()
      .startsWith(url + "/")
      ? route.continue()
      : route.abort(),
  );
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.setDefaultTimeout(7000);
  const tab = (name) => page.getByRole("tab", { name, exact: true });
  const tabs = () => page.locator("[data-library-tablist]").getByRole("tab");
  const current = () =>
    page.locator('.library-tab-label[aria-selected="true"]').innerText();
  const pane = (position = 0) =>
    page.locator(
      '.library-pane[data-position="' +
        position +
        '"]:not([hidden]):not(.is-parked)',
    );
  const folderIn = (name, position = 0) =>
    pane(position).getByRole("button", { name, exact: true });
  const fileIn = (name, position = 0) =>
    pane(position)
      .locator(".file-card")
      .filter({ has: page.getByRole("button", { name, exact: true }) });
  const menu = (name) => page.getByRole("menuitem", { name, exact: true });
  const split = page.getByRole("button", { name: "Visualização dividida" });
  const session = () =>
    page.evaluate(() =>
      JSON.parse(localStorage.getItem("vault_library_tabs_v1")),
    );
  const openFolderInTab = async (name) => {
    await folderIn(name).click({ button: "right" });
    await page
      .getByRole("button", { name: "Abrir em nova aba", exact: true })
      .click();
    assert.equal(await current(), name);
  };
  const shortcut = (key, options = {}, selector = "body") =>
    page.locator(selector).evaluate(
      (target, init) =>
        target.dispatchEvent(
          new KeyboardEvent("keydown", {
            bubbles: true,
            cancelable: true,
            ...init,
          }),
        ),
      { key, ...options },
    );
  const ctrl = (key, options) => shortcut(key, { ctrlKey: true, ...options });
  async function pickUp(locator) {
    await locator.scrollIntoViewIfNeeded();
    const box = await locator.boundingBox();
    assert.ok(box);
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(
      box.x + box.width / 2 + 16,
      box.y + box.height / 2 + 5,
      { steps: 5 },
    );
  }
  async function dragOver(locator) {
    const box = await locator.boundingBox();
    assert.ok(box);
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, {
      steps: 8,
    });
    await page.mouse.move(box.x + box.width / 2 + 2, box.y + box.height / 2);
  }

  await page.goto(url + "/seed");
  await page.evaluate(async ({ folders, files }) => {
    const model = await import("/fixture/modules/local-store.js");
    const db = await model.openLocalStore();
    localStorage.setItem("vault_config_v2", "{}");
    for (const [id, name, parentId, accountSlot] of folders)
      await model.setDoc(model.doc(db, "vault_folders", id), {
        name,
        parentId,
        accountSlot,
      });
    for (const [id, name, folderId] of files)
      await model.setDoc(model.doc(db, "vault_files", id), {
        name,
        folderId,
        fileType: "document",
      });
  }, fixtures);
  await page.goto(url);
  await page.locator("#navFiles").click();
  await folderIn("Projetos").waitFor();
  const sidebarToggle = page.locator("#sidebarToggle");
  await sidebarToggle.focus();
  await page.keyboard.press("Enter");
  assert.equal(await sidebarToggle.getAttribute("aria-expanded"), "false");
  assert.deepEqual(await page.locator("#sidebar").evaluate(sidebar => {
    const { x, y } = document.getElementById("main").getBoundingClientRect();
    return [sidebar.offsetWidth, x, y];
  }), [64, 64, 0]);
  assert.equal(await page.getByRole("button", { name: "Biblioteca", exact: true }).isVisible(), true);
  await page.keyboard.press("Enter");
  assert.equal(await sidebarToggle.getAttribute("aria-expanded"), "true");
  const discreet = page.locator("#quickDiscreet");
  await discreet.click();
  assert.equal(await page.locator("#privacyToggle").getAttribute("aria-pressed"), "true");
  await discreet.click();
  assert.equal(await page.locator("html").getAttribute("data-discreet"), "off");
  await openFolderInTab("Projetos");
  await page.locator("#viewList").click();
  await page.selectOption("#sortSelect", "name");
  await page.locator("#content").evaluate((node) => {
    node.scrollTop = 610;
  });
  assert.equal(
    await page.locator("#content").evaluate((node) => node.scrollTop),
    610,
  );
  await tab("Biblioteca").click();
  await openFolderInTab("Leitura");
  await page.evaluate(axe.source);
  const a11y = await page.evaluate(() =>
    window.axe.run("#libraryTabBar", {
      runOnly: { type: "tag", values: ["wcag2a", "wcag2aa"] },
    }),
  );
  assert.deepEqual(
    a11y.violations.map(({ id, nodes }) => [
      id,
      nodes.map(({ target }) => target),
    ]),
    [],
  );
  await page.locator("#toolsPanelToggle").click();
  await page.locator('[data-category="views"]').click();
  await page.locator("#viewDensity").click();
  assert.ok(!(await page.locator("#toolsPanel").isVisible()));
  assert.equal(
    await page.locator("#viewDensity").getAttribute("aria-pressed"),
    "true",
  );
  await folderIn("Capítulo").click();
  assert.equal(await current(), "Capítulo");
  await shortcut("ArrowLeft", { altKey: true });
  assert.equal(await current(), "Leitura");
  await tab("Projetos").click();
  assert.equal(await page.inputValue("#sortSelect"), "name");
  assert.equal(
    await page.locator("#viewList").getAttribute("aria-pressed"),
    "true",
  );
  assert.equal(
    await page.locator("#viewDensity").getAttribute("aria-pressed"),
    "false",
  );
  assert.equal(
    await page.locator("#content").evaluate((node) => node.scrollTop),
    610,
  );
  await ctrl("Tab");
  assert.equal(await current(), "Leitura");
  await shortcut("ArrowRight", { altKey: true });
  assert.equal(await current(), "Capítulo");
  await ctrl("Tab", { shiftKey: true });
  assert.equal(await current(), "Projetos");
  await ctrl("1");
  assert.equal(await current(), "Biblioteca");
  await ctrl("9");
  assert.equal(await current(), "Capítulo");
  await shortcut("t", { ctrlKey: true }, "#searchInput");
  assert.equal(await tabs().count(), 3);
  await ctrl("t");
  assert.equal(await tabs().count(), 4);
  await ctrl("w");
  assert.equal(await current(), "Capítulo");
  await ctrl("T", { shiftKey: true });
  assert.equal(await tabs().count(), 4);
  await ctrl("w");

  await tab("Projetos").click({ button: "right" });
  await menu("Duplicar aba").click();
  assert.equal(await tab("Projetos").count(), 2);
  await fileIn("Mover arquivo.txt").waitFor();
  await page
    .locator(".library-tab.is-active")
    .getByRole("tab")
    .press("Control+Shift+ArrowLeft");
  assert.deepEqual(
    (await tabs().allTextContents()).map((name) => name.trim()),
    ["Biblioteca", "Projetos", "Projetos", "Capítulo"],
  );
  const order = (await session()).tabs.map(({ id }) => id);
  const duplicate = page.locator(".library-tab.is-active");
  await pickUp(duplicate.getByRole("tab"));
  const target = await tab("Capítulo").boundingBox();
  assert.ok(target);
  await page.mouse.move(
    target.x + target.width * 0.85,
    target.y + target.height / 2,
    { steps: 12 },
  );
  await page.mouse.move(
    target.x + target.width * 0.9,
    target.y + target.height / 2,
  );
  await page.mouse.up();
  assert.deepEqual(
    (await session()).tabs.map(({ id }) => id),
    [order[0], order[2], order[3], order[1]],
  );
  await page
    .locator(".library-tab.is-active")
    .getByRole("button", { name: "Fechar aba Projetos" })
    .click();
  assert.equal(await current(), "Capítulo");

  const beforeReload = await session();
  await page.reload();
  await tab("Capítulo").waitFor();
  await page
    .locator("#currentFolderTitle")
    .filter({ hasText: "Capítulo" })
    .waitFor();
  assert.equal((await session()).activeId, beforeReload.activeId);
  assert.deepEqual(
    (await session()).tabs.map(({ id }) => id),
    beforeReload.tabs.map(({ id }) => id),
  );
  await page.locator("#libraryBack").click();
  assert.equal(await current(), "Leitura");
  await tab("Projetos").click();
  assert.equal(await page.inputValue("#sortSelect"), "name");
  assert.equal(
    await page.locator("#content").evaluate((node) => node.scrollTop),
    610,
  );

  await pickUp(fileIn("Mover arquivo.txt").locator(".file-thumb"));
  await dragOver(tab("Leitura"));
  await page
    .locator('.library-tab-label[aria-selected="true"]')
    .filter({ hasText: "Leitura" })
    .waitFor();
  await dragOver(
    page
      .locator(".library-pane:not([hidden]):not(.is-parked) .folder-card")
      .filter({ hasText: "Destino" }),
  );
  await page.mouse.up();
  await page
    .getByText("1 item movido para “Destino”.", { exact: true })
    .waitFor();
  await folderIn("Destino").click();
  await fileIn("Mover arquivo.txt").waitFor();
  await tab("Projetos").click();
  assert.equal(await fileIn("Mover arquivo.txt").count(), 0);

  await split.click();
  assert.equal(await page.locator(".library-pane:visible").count(), 2);
  await fileIn("Mover arquivo.txt", 1).waitFor();
  await page.reload();
  await fileIn("Mover arquivo.txt", 1).waitFor();
  assert.equal(await split.getAttribute("aria-pressed"), "true");
  const divider = page.getByRole("separator", {
    name: "Redimensionar painéis",
  });
  await divider.press("ArrowRight");
  assert.equal(await divider.getAttribute("aria-valuenow"), "55");
  const handle = await divider.boundingBox();
  assert.ok(handle);
  await page.mouse.move(
    handle.x + handle.width / 2,
    handle.y + handle.height / 2,
  );
  await page.mouse.down();
  await page.mouse.move(handle.x + 40, handle.y + handle.height / 2, {
    steps: 6,
  });
  await page.mouse.up();
  assert.ok(Number(await divider.getAttribute("aria-valuenow")) > 55);
  assert.deepEqual(
    await page.evaluate(() => {
      const ids = [...document.querySelectorAll("[id]")].map((node) => node.id);
      return ids.filter((id, index) => ids.indexOf(id) !== index);
    }),
    [],
  );
  const from = pane(0)
    .locator(".folder-card")
    .filter({ hasText: "Pasta móvel" });
  await pickUp(from.locator(".folder-card-cover"));
  await dragOver(pane(1).locator(".library-pane-caption"));
  await page.mouse.up();
  await page
    .getByText("1 item movido para “Destino”.", { exact: true })
    .waitFor();
  await folderIn("Pasta móvel", 1).waitFor();
  assert.equal(await from.count(), 0);
  await pickUp(fileIn("Duplicado.txt").locator(".file-thumb"));
  await dragOver(pane(1).locator(".library-pane-caption"));
  await page.mouse.up();
  await page.getByText(/Já existe um item chamado/).waitFor();
  await fileIn("Duplicado.txt").waitFor();
  await folderIn("Pasta móvel", 1).click();
  assert.equal(await current(), "Pasta móvel");
  await pane(1)
    .getByRole("button", { name: "Voltar no painel", exact: true })
    .click();
  assert.equal(await current(), "Destino");

  const renameAndDelete = () =>
    page.evaluate(async () => {
      const model = await import("/fixture/modules/local-store.js");
      const db = await model.openLocalStore();
      await model.updateDoc(model.doc(db, "vault_folders", "alpha"), {
        name: "Projetos revisados",
      });
      await model.deleteDoc(model.doc(db, "vault_folders", "dest"));
    });
  await renameAndDelete();
  await tab("Projetos revisados").waitFor();
  await tab("Leitura").waitFor();
  assert.match(
    await tab("Projetos revisados").locator("..").getAttribute("title"),
    /Biblioteca \/ Projetos revisados/,
  );
  assert.equal(await tab("Destino").count(), 0);
  await page
    .locator(".library-pane.is-active")
    .getByRole("button", { name: "Conta secundária", exact: true })
    .waitFor();
  await pickUp(fileIn("Duplicado.txt").locator(".file-thumb"));
  await dragOver(
    pane(1).locator(".folder-card").filter({ hasText: "Conta secundária" }),
  );
  await page.mouse.up();
  await page
    .getByText(/destino não está vinculado à conta de origem/)
    .waitFor();
  await split.click();
  assert.equal(await page.locator(".library-pane:visible").count(), 1);

  await tab("Projetos revisados").click({ button: "right" });
  await menu("Duplicar aba").click();
  await tab("Projetos revisados").first().click();
  await split.click();
  await fileIn("Duplicado.txt", 1).waitFor();
  await page.evaluate(async () => {
    const model = await import("/fixture/modules/local-store.js");
    const db = await model.openLocalStore();
    await model.updateDoc(model.doc(db, "vault_files", "conflict"), {
      name: "Nome sincronizado.txt",
    });
  });
  await fileIn("Nome sincronizado.txt").waitFor();
  await fileIn("Nome sincronizado.txt", 1).waitFor();
  await split.click();

  await tab("Biblioteca").click({ button: "right" });
  await menu("Fechar abas à direita").click();
  assert.equal(await tabs().count(), 1);
  const cdp = await context.newCDPSession(page);
  const sample = async () => {
    await cdp.send("HeapProfiler.collectGarbage");
    const { usedSize } = await cdp.send("Runtime.getHeapUsage");
    return {
      heap: Math.round(usedSize / 1024),
      cards: await page.locator(".file-card").count(),
      panes: await page.locator(".library-pane").count(),
    };
  };
  const one = await sample();
  const milliseconds = await page.evaluate(async () => {
    const start = performance.now();
    const add = document.querySelector("[data-library-add]");
    for (let i = 0; i < 49; i++) add.click();
    await new Promise(requestAnimationFrame);
    return Math.round(performance.now() - start);
  });
  assert.equal(await tabs().count(), 50);
  const many = await sample();
  assert.equal(many.panes, 1);
  assert.ok(many.cards <= one.cards + 60);
  assert.ok(many.heap - one.heap < 16 * 1024);
  const overflow = page.locator("[data-library-overflow]");
  await overflow.waitFor();
  assert.match(await overflow.innerText(), /^\+\d+$/);
  await overflow.click();
  const hiddenTabs = page.getByRole("menu", { name: "Abas fora da faixa" });
  await hiddenTabs.getByRole("menuitem").first().waitFor();
  await page.keyboard.press("Escape");
  assert.equal(await overflow.evaluate(button => document.activeElement === button), true);
  const lastActive = await page.locator(".library-tab.is-active").getAttribute("data-tab-id");
  await overflow.click();
  await hiddenTabs.getByRole("menuitem").first().click();
  assert.notEqual(await page.locator(".library-tab.is-active").getAttribute("data-tab-id"), lastActive);
  await page
    .locator(".library-tab.is-active")
    .getByRole("tab")
    .click({ button: "right" });
  await menu("Fechar outras abas").click();
  assert.equal(await tabs().count(), 1);
  const after = await sample();
  assert.equal(after.panes, 1);
  assert.ok(after.heap - one.heap < 8 * 1024);
  await page.setViewportSize({ width: 390, height: 800 });
  assert.ok(await page.locator("#libraryTabBar").isVisible());
  await split.click();
  assert.equal(await divider.getAttribute("aria-orientation"), "horizontal");
  await split.click();
  await ctrl("w");
  assert.equal(await tabs().count(), 1);
  assert.equal(await current(), "Biblioteca");
  // Enable a shelf in the folder menu, then check both the layout and inheritance.
  await page.setViewportSize({ width: 1380, height: 900 });
  await page.evaluate(async () => {
    const store = await import("/fixture/modules/local-store.js");
    const db = await store.openLocalStore();
    const addFolder = (id, name, parentId) =>
      store.setDoc(store.doc(db, "vault_folders", id), { name, parentId });
    await addFolder("manga-shelf", "Mangás", null);
    for (let number = 1; number <= 56; number++)
      await addFolder(
        "shelf-volume-" + number,
        "Volume " + String(number).padStart(2, "0"),
        "manga-shelf",
      );
    await addFolder("shelf-chapter", "Capítulo 1", "shelf-volume-1");
    await addFolder("shelf-extras", "Extras", "shelf-chapter");
    const coverImage = (width, height) => {
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext("2d");
      context.fillStyle = "#517ea1";
      context.fillRect(0, 0, width, height);
      return canvas.toDataURL("image/png");
    };
    await store.updateDoc(store.doc(db, "vault_folders", "shelf-volume-2"), {
      customCover: coverImage(160, 96),
    });
    for (let number = 1; number <= 3; number++) {
      const name = "Página " + number + ".png";
      await store.setDoc(
        store.doc(db, "vault_files", "test-reader-" + number),
        {
          name,
          folderId: "shelf-volume-38",
          fileType: "image",
          width: 600,
          height: 1000,
          url: coverImage(600, 1000),
        },
      );
    }
    const coverFixture = {
      name: "01.png",
      fileType: "image",
      provider: "google-drive",
      accountSlot: "ac1",
      driveFileId: "test-shelf-cover",
      driveThumbnailLink: coverImage(96, 160),
    };
    await store.setDoc(store.doc(db, "vault_files", "shelf-cover"), {
      ...coverFixture,
      folderId: "shelf-chapter",
    });
    await store.setDoc(store.doc(db, "vault_files", "shelf-cover-next"), {
      ...coverFixture,
      driveFileId: "test-shelf-cover-next",
      folderId: "shelf-volume-26",
    });
  });
  const setSubfolderLayout = async (folder, value) => {
    await folderIn(folder).click({ button: "right" });
    await page.locator("#folderActionLayout").click();
    await page.locator('[data-field="subfolderLayout"]').selectOption(value);
    await page.locator("#formModalConfirm").click();
  };
  const shelfGrid = pane().locator(
    '[data-pane-part="folder-grid"].manga-shelf',
  );
  const columns = () =>
    shelfGrid.evaluate(
      (grid) => getComputedStyle(grid).gridTemplateColumns.split(" ").length,
    );
  await folderIn("Mangás").waitFor();
  await setSubfolderLayout("Mangás", "manga");
  assert.equal(await shelfGrid.count(), 0);
  await folderIn("Mangás").click();
  await shelfGrid.waitFor();
  assert.equal(await columns(), 5);
  const volume = shelfGrid
    .locator(".folder-card")
    .filter({ hasText: "Volume 01" });
  const coverFit = async (card) =>
    card.locator(".folder-card-cover img").evaluate(async (image) => {
      await image.decode();
      return {
        width: image.naturalWidth,
        height: image.naturalHeight,
        fit: getComputedStyle(image).objectFit,
      };
    });
  await volume.locator('[data-shelf-cover-id="shelf-cover"] img').waitFor();
  assert.deepEqual(await coverFit(volume), {
    width: 96,
    height: 160,
    fit: "contain",
  });
  const horizontalCover = shelfGrid
    .locator(".folder-card")
    .filter({ hasText: "Volume 02" });
  assert.deepEqual(await coverFit(horizontalCover), {
    width: 160,
    height: 96,
    fit: "contain",
  });
  const cover = await volume.locator(".folder-card-cover").boundingBox();
  assert.ok(cover && Math.abs(cover.width / cover.height - 5 / 7) < 0.02);
  assert.equal(
    await volume
      .locator(".folder-card-name")
      .evaluate((title) => getComputedStyle(title).textAlign),
    "center",
  );
  await page.setViewportSize({ width: 390, height: 800 });
  assert.equal(await columns(), 2);
  await page.setViewportSize({ width: 1380, height: 900 });

  const shelfPager = pane().getByRole("navigation", {
    name: "Paginação da Estante de mangás",
  });
  const firstPage = shelfPager.getByRole("button", { name: "Primeira página" });
  const previousPage = shelfPager.getByRole("button", { name: "Anterior" });
  const nextPage = shelfPager.getByRole("button", { name: "Próxima" });
  const lastPage = shelfPager.getByRole("button", { name: "Última página" });
  const shelfNames = () =>
    shelfGrid.locator(".folder-card-name").allTextContents();
  const titles = (first, count) =>
    Array.from(
      { length: count },
      (_, i) => "Volume " + String(first + i).padStart(2, "0"),
    );
  await shelfPager.getByText("Página 1 de 3").waitFor();
  assert.ok(await firstPage.isDisabled());
  assert.ok(await previousPage.isDisabled());
  assert.deepEqual(await shelfNames(), titles(1, 25));
  assert.equal(
    await shelfGrid.locator('[data-shelf-cover-id="shelf-cover-next"]').count(),
    0,
  );
  await page.setViewportSize({ width: 390, height: 800 });
  await lastPage.click();
  await shelfPager.getByText("Página 3 de 3").waitFor();
  assert.deepEqual(await shelfNames(), titles(51, 6));
  assert.ok(await lastPage.isDisabled());
  await firstPage.press("Enter");
  await shelfPager.getByText("Página 1 de 3").waitFor();
  assert.deepEqual(await shelfNames(), titles(1, 25));
  await page.setViewportSize({ width: 1380, height: 900 });

  await nextPage.click();
  await shelfPager.getByText("Página 2 de 3").waitFor();
  assert.deepEqual(await shelfNames(), titles(26, 25));
  assert.equal(
    await shelfGrid.locator('[data-shelf-cover-id="shelf-cover"]').count(),
    0,
  );
  assert.equal(
    await shelfGrid.locator('[data-shelf-cover-id="shelf-cover-next"]').count(),
    1,
  );
  assert.equal(
    await page.locator("#content").evaluate((node) => node.scrollTop),
    0,
  );
  const manga = folderIn("Volume 38");
  const libraryContent = page.locator("#content");
  await manga.scrollIntoViewIfNeeded();
  const shelfOffset = await libraryContent.evaluate((node) => node.scrollTop);
  assert.ok(shelfOffset > 0);
  await manga.click();
  assert.equal(await current(), "Volume 38");
  await page
    .locator("#breadcrumb")
    .getByRole("button", { name: "Mangás", exact: true })
    .click();
  await shelfPager.getByText("Página 2 de 3").waitFor();
  assert.equal(
    await libraryContent.evaluate((node) => node.scrollTop),
    shelfOffset,
  );

  await manga.click();
  await page.locator("#libraryBack").click();
  await shelfPager.getByText("Página 2 de 3").waitFor();
  assert.equal(
    await libraryContent.evaluate((node) => node.scrollTop),
    shelfOffset,
  );

  await lastPage.click();
  await shelfPager.getByText("Página 3 de 3").waitFor();
  assert.deepEqual(await shelfNames(), titles(51, 6));
  assert.ok(await nextPage.isDisabled());
  await page.reload();
  await shelfPager.getByText("Página 3 de 3").waitFor();
  assert.deepEqual(await shelfNames(), titles(51, 6));

  await page.locator("#toolsPanelToggle").click();
  await page.locator('[data-category="views"]').click();
  await page.locator("#viewFolders").click();
  const shelfFoldersOnly = pane().locator(
    '[data-pane-part="grid"].manga-shelf',
  );
  await shelfFoldersOnly.waitFor();
  await previousPage.click();
  await shelfPager.getByText("Página 2 de 3").waitFor();
  assert.deepEqual(
    await shelfFoldersOnly.locator(".folder-card-name").allTextContents(),
    titles(26, 25),
  );
  assert.equal(
    await pane().locator('[data-pane-part="more"]').isVisible(),
    false,
  );
  await page.locator("#viewGrid").click();
  await previousPage.click();
  await folderIn("Volume 01").click();
  assert.equal(await shelfPager.isVisible(), false);
  await page.reload();
  await shelfGrid
    .getByRole("button", { name: "Capítulo 1", exact: true })
    .waitFor();
  await setSubfolderLayout("Capítulo 1", "standard");
  await folderIn("Capítulo 1").click();
  await folderIn("Extras").waitFor();
  assert.equal(await shelfGrid.count(), 0);
  await page.locator("#libraryBack").click();
  await setSubfolderLayout("Capítulo 1", "");
  await folderIn("Capítulo 1").click();
  await shelfGrid
    .getByRole("button", { name: "Extras", exact: true })
    .waitFor();

  await page
    .locator("#breadcrumb")
    .getByRole("button", { name: "Mangás", exact: true })
    .click();
  await nextPage.click();
  await manga.click();
  await fileIn("Página 1.png").locator(".action-menu-btn").click();
  await page.locator(".manga-btn-card:visible").click();
  const reader = page.locator("#mangaReader");
  const fullscreen = reader.getByRole("button", {
    name: "Tela cheia",
    exact: true,
  });
  const waitFullscreen = (active) =>
    page.waitForFunction((expected) => {
      const button = document.getElementById("mangaFullscreen");
      return (
        (document.fullscreenElement?.id === "mangaReader") === expected &&
        button.getAttribute("aria-pressed") === String(expected)
      );
    }, active);
  await page.locator("#mangaNext").click();
  await reader.getByText("2 / 3", { exact: true }).waitFor();
  const direction = reader.getByRole("button", {
    name: "Leitura da direita para a esquerda",
  });
  await direction.click();
  await page.keyboard.press("ArrowLeft");
  await reader.getByText("3 / 3", { exact: true }).waitFor();
  await page.keyboard.press("ArrowRight");
  await reader.getByText("2 / 3", { exact: true }).waitFor();
  await direction.click();
  const readerImage = reader.locator(".manga-page-single img");
  await page.waitForFunction(
    () => document.querySelector(".manga-page-single img")?.naturalWidth > 0,
  );
  const width = await readerImage.evaluate((image) => image.clientWidth);
  await fullscreen.click();
  await waitFullscreen(true);
  assert.ok((await readerImage.evaluate((image) => image.clientWidth)) > width);
  assert.equal(await reader.locator("#mangaCounter").textContent(), "2 / 3");
  await fullscreen.click();
  await waitFullscreen(false);

  await reader.getByRole("button", { name: "Vertical", exact: true }).click();
  const stage = reader.locator("#mangaStage");
  await page.waitForFunction(
    () =>
      document.querySelector('.manga-page-stack img[data-page-index="1"]')
        ?.naturalWidth > 0,
  );
  await stage.evaluate((node) => {
    const image = node.querySelector('[data-page-index="1"]');
    const imageRect = image.getBoundingClientRect();
    const viewport = node.getBoundingClientRect();
    node.scrollTo({
      top: node.scrollTop + imageRect.top - viewport.top + imageRect.height / 4,
      behavior: "instant",
    });
  });
  await reader.getByText("2 / 3", { exact: true }).waitFor();
  await page.keyboard.press("f");
  await waitFullscreen(true);
  const offset = await stage.evaluate((node) => {
    const rect = node
      .querySelector('[data-page-index="1"]')
      .getBoundingClientRect();
    return (node.getBoundingClientRect().top - rect.top) / rect.height;
  });
  assert.ok(
    Math.abs(offset - 0.25) < 0.05,
    "Preserva o ponto de leitura em modo vertical",
  );
  await page.keyboard.press("Escape");
  await waitFullscreen(false);
  assert.ok(await reader.isVisible());
  assert.equal(await reader.locator("#mangaCounter").textContent(), "2 / 3");
  await page.keyboard.press("f");
  await waitFullscreen(true);
  await reader.getByRole("button", { name: "Fechar", exact: true }).click();
  await waitFullscreen(false);
  await reader.waitFor({ state: "hidden" });

  const previewPage = await context.newPage();
  await previewPage.goto(url + "/seed");
  const upgraded = await previewPage.evaluate(async () => {
    const { createShelfCoverPreviews } =
      await import("/fixture/modules/shelf-cover-previews.js");
    const canvas = document.createElement("canvas");
    canvas.width = 1200;
    canvas.height = 1800;
    const context = canvas.getContext("2d");
    context.fillStyle = "#517ea1";
    context.fillRect(0, 0, 1200, 1800);
    const jpeg = await new Promise((resolve) =>
      canvas.toBlob(resolve, "image/jpeg"),
    );
    // JPEG APP1 segment with EXIF orientation 6 (90 degrees clockwise).
    const orientation = new Uint8Array([
      0xff, 0xe1, 0x00, 0x22, 0x45, 0x78, 0x69, 0x66, 0, 0, 0x4d, 0x4d, 0, 0x2a,
      0, 0, 0, 8, 0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, 6, 0, 0, 0, 0, 0, 0,
    ]);
    const original = new Blob([jpeg.slice(0, 2), orientation, jpeg.slice(2)], {
      type: "image/jpeg",
    });
    const gallery = document.createElement("div");
    document.body.append(gallery);
    let downloads = 0;
    const previews = createShelfCoverPreviews({
      getSource: (id) => ({ id, key: id }),
      async getBlob() {
        downloads++;
        return original;
      },
    });
    const addCover = () => {
      const cover = document.createElement("div");
      cover.style.height = "80px";
      cover.dataset.shelfCoverId = "shared-cover";
      const image = document.createElement("img");
      image.width = 60;
      image.dataset.driveFileId = "shared-cover";
      image.src = "about:blank";
      cover.append(image);
      gallery.append(cover);
      return image;
    };
    const waitForCover = (image) =>
      new Promise((resolve, reject) => {
        const timer = setTimeout(
          () => reject(new Error("Capa nítida não carregou")),
          7000,
        );
        image.addEventListener(
          "load",
          () => {
            clearTimeout(timer);
            resolve({
              width: image.naturalWidth,
              height: image.naturalHeight,
              upgraded:
                image.src.startsWith("data:image/webp") &&
                !image.dataset.driveFileId,
            });
          },
          { once: true },
        );
      });
    const first = waitForCover(addCover());
    const second = waitForCover(addCover());
    const stop = previews.observe(gallery);
    const visible = await Promise.all([first, second]);
    stop();
    gallery.replaceChildren();
    const newer = waitForCover(addCover());
    const stopAgain = previews.observe(gallery);
    const reopened = await newer;
    stopAgain();
    return { downloads, dimensions: [...visible, reopened] };
  });
  await previewPage.close();
  assert.equal(upgraded.downloads, 1);
  assert.deepEqual(
    upgraded.dimensions,
    Array.from({ length: 3 }, () => ({
      width: 1440,
      height: 960,
      upgraded: true,
    })),
  );

  // A long network error and a filled history must fit in the activity panel.
  const activityPanel = page.locator("#uploadPanel");
  await page.locator("#activityCenterBtn").evaluate((button) => button.click());
  await activityPanel.evaluate((panel) => {
    const list = panel.querySelector("#uploadList");
    panel.querySelector("#retryUploads").hidden = false;
    for (let index = 0; index < 12; index++) {
      const row = document.createElement("div");
      row.className = "upload-item upload-error";
      row.innerHTML = `
        <div class="upload-item-top"><div class="upload-item-name">Página de mangá ${index + 1}.png</div></div>
        <div class="upload-item-destination">Destino: Ac3 / VAULT / Mangás / ${"Destino".repeat(12)}</div>
        <div class="upload-item-bar-wrap"><div class="upload-item-bar"></div></div>
        <div class="upload-item-status"><span>Não foi possível enviar o arquivo porque a internet ou o Google está indisponível.</span>
        <button class="upload-retry" type="button">Tentar novamente</button></div>`;
      list.append(row);
    }
  });
  for (const width of [900, 320]) {
    await page.setViewportSize({ width, height: 600 });
    await page.waitForFunction(() => {
      const panel = document.querySelector("#uploadPanel");
      return panel.getAnimations().every((animation) => animation.playState === "finished");
    });
    assert.deepEqual(
      await activityPanel.evaluate((panel) => {
        const list = panel.querySelector("#uploadList");
        const bounds = panel.getBoundingClientRect();
        const retry = list.querySelector(".upload-retry").getBoundingClientRect();
        return {
          scrollsVertically: list.scrollHeight > list.clientHeight,
          fitsHorizontally: list.scrollWidth === list.clientWidth,
          retryIsInside: retry.left >= bounds.left && retry.right <= bounds.right,
          listIsInside: list.getBoundingClientRect().bottom <= bounds.bottom,
        };
      }),
      { scrollsVertically: true, fitsHorizontally: true, retryIsInside: true, listIsInside: true },
    );
  }

  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ one, many, after, milliseconds }));
  console.log(
    "Chrome: abas, histórico, sessão, reordenação, transferências, visualização dividida e estante de mangás aprovados.",
  );
} finally {
  await browser?.close();
  await new Promise((resolve) => server.close(resolve));
}
