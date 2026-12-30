import assert from "node:assert/strict";
import fs from "node:fs/promises";
import http from "node:http";
import path from "node:path";
import { chromium } from "playwright-core";

const useDist = process.argv.includes("--dist");
const root = path.resolve(useDist ? "dist" : ".");
const collectionSize = Math.max(600, Number(process.env.VAULT_ARTIST_TEST_COUNT) || 1200);
const dimensions = [[1120, 720], [720, 1000], [960, 960], [1280, 680], [800, 1050], [1060, 860]];
const swatches = ["#648a96", "#87644c", "#b0a071", "#475c7d", "#608275", "#a9806a"];
const requested = new Set();
const contactSheet = process.env.VAULT_ARTIST_TEST_IMAGE
  ? await fs.readFile(process.env.VAULT_ARTIST_TEST_IMAGE)
  : null;

const server = http.createServer(async (req, res) => {
  const { pathname } = new URL(req.url, "http://localhost");
  if (pathname === "/seed") return res.setHeader("Content-Type", "text/html").end("<!doctype html>");
  if (pathname === "/contact.png" && contactSheet)
    return res.setHeader("Content-Type", "image/png").end(contactSheet);
  const image = /^\/fixture\/(\d+)\.svg$/.exec(pathname);
  if (image) {
    const n = +image[1] % dimensions.length;
    const [w, h] = dimensions[n];
    requested.add(pathname);
    return res.setHeader("Content-Type", "image/svg+xml").end(
      '<svg xmlns="http://www.w3.org/2000/svg" width="' + w + '" height="' + h + '" viewBox="0 0 120 100" preserveAspectRatio="none"><rect width="120" height="100" fill="' + swatches[n] + '"/><circle cx="' + (28 + n * 12) + '" cy="25" r="10" fill="#efd19b"/><path d="M0 100V62L33 43L61 67L92 46L120 58V100Z" fill="#273c43"/><path d="M0 100V84L36 66L80 91L120 70V100Z" fill="#182b31"/></svg>',
    );
  }
  const name = pathname.replace(/^\/Library\//, "") || "index.html";
  const file = path.resolve(root, name);
  if (!file.startsWith(root + path.sep)) return res.writeHead(404).end();
  try {
    const mime = {
      ".html": "text/html", ".js": "text/javascript", ".css": "text/css",
      ".svg": "image/svg+xml", ".woff2": "font/woff2", ".png": "image/png",
      ".webmanifest": "application/manifest+json",
    };
    res.setHeader("Content-Type", mime[path.extname(file)] || "application/octet-stream");
    res.end(await fs.readFile(file));
  } catch {
    res.writeHead(404).end();
  }
});

await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const base = "http://127.0.0.1:" + server.address().port;
let browser;
try {
  browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || "chrome" });
  const context = await browser.newContext({
    viewport: { width: 1920, height: 1080 },
    serviceWorkers: "block",
    reducedMotion: "reduce",
  });
  await context.route(/^https?:\/\//, (route) =>
    route.request().url().startsWith(base + "/") ? route.continue() : route.abort());
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.setDefaultTimeout(8500);
  const click = (selector) => page.locator(selector).click();
  const activePane = () => page.locator(".library-pane.is-active:not([hidden])");
  const folder = (name) => activePane().locator(".folder-card-name").getByText(name, { exact: true });
  const expectRole = async (role) =>
    page.locator('.library-pane.is-active[data-artist-role="' + role + '"]').waitFor();
  const screenshot = async (name) => {
    if (process.env.VAULT_ARTIST_TEST_SHOTS) {
      const dir = process.env.VAULT_ARTIST_TEST_SHOTS;
      await fs.mkdir(dir, { recursive: true });
      await page.mouse.move(8, 8);
      await page.screenshot({ path: path.join(dir, name + ".png"), animations: "disabled" });
    }
  };

  await page.goto(base + "/seed");
  await page.evaluate(async ({ collectionSize, dimensions, showArt }) => {
    localStorage.setItem("vault_config_v2", "{}");
    const pieces = [];
    if (showArt) {
      const art = new Image();
      art.src = "/contact.png";
      await art.decode();
      for (let i = 0; i < dimensions.length; i++) {
        const canvas = document.createElement("canvas");
        canvas.width = dimensions[i][0];
        canvas.height = dimensions[i][1];
        const context = canvas.getContext("2d");
        const tile = art.width / 3;
        const [width, height] = dimensions[i];
        const sw = width / Math.max(width, height) * tile;
        const sh = height / Math.max(width, height) * tile;
        context.drawImage(art, (i % 3) * tile + (tile - sw) / 2,
          Math.floor(i / 3) * tile + (tile - sh) / 2, sw, sh, 0, 0,
          width, height);
        pieces.push(canvas.toDataURL("image/jpeg", 0.91));
      }
    }
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open("vault_library_v3", 1);
      request.onupgradeneeded = () => request.result.createObjectStore("records", { keyPath: "key" });
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const transaction = db.transaction("records", "readwrite");
    const put = (collection, id, data) => transaction.objectStore("records").put({
      key: collection + "/" + id, revision: "2026-01-01", dirty: false, collection, id, data,
    });
    const folders = [
      ["a", "Estúdio", null], ["a1", "Irene Luz", "a", null, "p00"],
      ["a2", "Davi Moreira", "a", null, "p14"], ["a3", "Lia Nunes", "a", null, "p22"],
      ["album", "Estudos de atmosfera", "a1"], ["deep", "Esboços", "album"],
      ["large", "Arquivo de estudos", "a1"], ["manga", "Leitura", "a", "manga"],
      ["chapter", "Capítulo 01", "manga"], ["normal", "Projetos", "a", "standard"],
      ["other", "Documentos", null],
    ];
    for (const [id, name, parentId, subfolderLayout, coverFileId] of folders)
      put("vault_folders", id, { name, parentId, subfolderLayout, coverFileId });
    const names = ["Observatório ao anoitecer", "Ponte do norte", "Telhados ao amanhecer",
      "A última torre", "Luz antes da chuva", "Arquivo no pântano"];
    for (const [folderId, count, start] of [["a", 7, 42], ["a1", 12, 0], ["a2", 5, 12], ["a3", 5, 22], ["deep", 3, 32], ["chapter", 3, 38]]) {
      for (let i = 0; i < count; i++) {
        const n = start + i;
        const [width, height] = dimensions[n % dimensions.length];
        put("vault_files", "p" + String(n).padStart(2, "0"), {
          fileType: "image", folderId, width, height, size: 45000,
          name: names[n % names.length] + (i >= names.length ? " · estudo " + (i + 1) : "") + ".jpg",
          url: pieces[n % pieces.length] || "/fixture/" + n + ".svg",
        });
      }
    }
    put("vault_files", "no-size", {
      name: "Estudo sem dimensões", folderId: "a2", fileType: "image",
      url: "/fixture/9876.svg",
    });
    put("vault_files", "notes", { name: "Anotações.txt", folderId: "a1", fileType: "document" });
    put("vault_files", "catalog-index", { name: "Índice.txt", folderId: "a", fileType: "document" });
    put("vault_files", "catalog-removed", { name: "Excluída do catálogo.png", folderId: "a", fileType: "image", deletedAt: Date.now() });
    put("vault_files", "removed", { name: "Excluída.png", folderId: "a1", fileType: "image", deletedAt: Date.now() });
    for (let n = 0; n < collectionSize; n++) {
      const [width, height] = dimensions[n % dimensions.length];
      put("vault_files", "large" + n, { fileType: "image", folderId: "large", width, height,
        name: "Estudo " + String(n + 1).padStart(5, "0"),
        url: "/fixture/" + (600 + n) + ".svg" });
    }
    await new Promise((resolve, reject) => {
      transaction.oncomplete = resolve;
      transaction.onerror = reject;
    });
    db.close();
  }, { collectionSize, dimensions, showArt: !!contactSheet });

  await page.goto(base + "/Library/");
  await click("#navFiles");
  await folder("Estúdio").click();
  const conventionalWidth = await activePane().locator(".catalog-grid").evaluate((e) => e.clientWidth);
  await click("#editCurrentFolderAppearance");
  await page.selectOption('[data-field="subfolderLayout"]', "artists");
  await click("#formModalConfirm");
  await expectRole("artist-catalog");
  assert.equal(await activePane().locator(".artist-catalog .folder-card").count(), 5);
  const noCover = activePane().locator(".folder-card").filter({ hasText: "Projetos" });
  assert.equal(await noCover.getByRole("button", { name: "Capa", exact: true }).count(), 1);
  const cover = activePane().locator(".folder-card-cover.has-cover").first();
  await cover.locator("img").evaluate(img => img.decode());
  assert.ok(await cover.evaluate(element =>
    Math.abs(element.clientWidth - element.querySelector("img").clientWidth) < 2));
  const artistWidth = await activePane().locator(".folder-children-grid").evaluate((e) => e.clientWidth);
  assert.ok(artistWidth > 1440 && artistWidth > conventionalWidth);
  const ownImages = activePane().locator(".artist-gallery");
  assert.equal(await ownImages.getAttribute("data-layout"), "justified");
  assert.equal(await ownImages.locator("[data-artwork-id]").count(), 7);
  assert.equal(await ownImages.locator('[data-artwork-id="p00"], [data-artwork-id="catalog-removed"]').count(), 0);
  assert.match(await page.locator("#currentFolderMeta").textContent(), /8 arquivos/);
  assert.equal(await activePane().getByRole("heading", { name: "Imagens nesta pasta · 7" }).isVisible(), true);
  assert.equal(await page.locator("#artistLayoutSelect").isVisible(), true);
  await ownImages.locator("img").first().evaluate(img => img.decode());
  await screenshot("catalogo-artistas");
  await ownImages.getByRole("button", { name: "Observatório ao anoitecer.jpg", exact: true }).click();
  await page.locator("#lightbox.active img").first().waitFor();
  await page.keyboard.press("Escape");
  await click("#artistToggleFiles");
  assert.equal(await activePane().getByRole("button", { name: "Índice.txt", exact: true }).isVisible(), true);
  await click("#artistToggleFiles");
  await expectRole("artist-catalog");
  await folder("Davi Moreira").click();
  await expectRole("artist-gallery");
  await page.waitForFunction(() => {
    const card = document.querySelector('[data-artwork-id="no-size"]');
    const image = card?.querySelector("img");
    if (!image?.naturalHeight) return false;
    const { width, height } = card.getBoundingClientRect();
    return Math.abs(width / height - image.naturalWidth / image.naturalHeight) < 0.015;
  });
  await click("#libraryBack");
  await folder("Irene Luz").click();
  await expectRole("artist-gallery");
  const grid = activePane().locator(".artist-gallery");
  await grid.locator("img").first().evaluate(img => img.decode());
  assert.equal(await grid.getAttribute("data-layout"), "justified");
  assert.equal(await grid.locator(".file-card").count(), 12);
  assert.equal(await activePane().getByRole("button", { name: "Anotações.txt" }).count(), 0);
  assert.equal(await activePane().getByRole("button", { name: "Excluída.png" }).count(), 0);
  const row = await grid.locator(".file-card").evaluateAll((cards) => {
    const first = cards[0].getBoundingClientRect();
    return cards.map(c => c.getBoundingClientRect()).filter(r => r.y === first.y)
      .map(r => [r.x, r.width, r.height]);
  });
  assert.ok(row.length > 2 && new Set(row.map((r) => r[2])).size === 1);
  assert.ok(new Set(row.map((r) => r[1])).size > 1);
  assert.ok(Math.abs(row.at(-1)[0] + row.at(-1)[1] - await grid.evaluate(e => e.getBoundingClientRect().right)) < 1.5);
  assert.equal(await grid.locator(".file-card-details:visible").count(), 0);
  assert.equal(await activePane().locator(".artist-banner").count(), 0);
  await screenshot("galeria-justificada");
  await page.setViewportSize({ width: 2560, height: 1440 });
  assert.ok(await grid.evaluate((e) => e.clientWidth) > 2100);
  await page.setViewportSize({ width: 1920, height: 1080 });

  const art = grid.getByRole("button", { name: "Observatório ao anoitecer.jpg", exact: true });
  await art.focus();
  await page.keyboard.press("Enter");
  await page.locator("#lightbox.active img").first().waitFor();
  await screenshot("visualizador-da-galeria");
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => document.activeElement?.textContent.trim() === "Observatório ao anoitecer.jpg");
  assert.equal(await grid.locator(".file-menu-item").count(), 0);
  await art.click({ button: "right" });
  const info = grid.getByRole("menuitem", { name: "Info completa", exact: true });
  assert.equal(await info.isVisible(), true);
  assert.equal(await grid.getByRole("menuitem", { name: "Abrir", exact: true }).evaluate(el => el === document.activeElement), true);
  await page.keyboard.press("ArrowDown");
  assert.equal(await grid.getByRole("menuitem", { name: "Ler pasta", exact: true }).evaluate(el => el === document.activeElement), true);
  await page.keyboard.press("Escape");
  assert.equal(await art.evaluate(el => el.closest(".file-card").querySelector(".action-menu-btn") === document.activeElement), true);
  assert.equal(await grid.locator(".file-menu-item").count(), 0);
  await page.selectOption("#artistLayoutSelect", "masonry");
  assert.equal(await grid.getAttribute("data-layout"), "masonry");
  await page.selectOption("#artistLayoutSelect", "grid");
  assert.equal(await grid.getAttribute("data-layout"), "grid");
  await click("#artistToggleFiles");
  assert.equal(await activePane().getByRole("button", { name: "Anotações.txt", exact: true }).isVisible(), true);
  await click("#artistToggleFiles");
  await expectRole("artist-gallery");
  await folder("Estudos de atmosfera").click();
  await expectRole("artist-collection");
  await folder("Esboços").click();
  await expectRole("artist-collection");
  await click("#libraryBack");
  await expectRole("artist-collection");
  await click("#libraryBack");

  await click("#editCurrentFolderAppearance");
  await page.check('[data-field="artBanner"]');
  await page.fill('[data-field="artDescription"]', "Estudos de cor e paisagem.");
  await click("#formModalConfirm");
  await activePane().locator(".artist-banner img").waitFor();
  assert.equal(await activePane().getByText("Estudos de cor e paisagem.").isVisible(), true);
  await screenshot("galeria-com-banner-opcional");
  await page.evaluate(() => { document.documentElement.dataset.discreet = "hide"; });
  assert.equal(await activePane().locator(".artist-banner").isVisible(), false);
  await page.evaluate(() => { document.documentElement.dataset.discreet = "off"; });

  await folder("Arquivo de estudos").click();
  await expectRole("artist-collection");
  const catalog = activePane().locator(".artist-gallery");
  await catalog.locator("img").first().evaluate(img => img.decode());
  assert.ok(await catalog.locator(".file-card").count() < 150);
  assert.ok(requested.size < collectionSize / 2, "preview requests remain bounded");
  const heap = async () => {
    await cdp.send("HeapProfiler.collectGarbage");
    return Math.round((await cdp.send("Runtime.getHeapUsage")).usedSize / 1024);
  };
  const initialHeap = await heap();
  const samples = [];
  for (const portion of [0.35, 0.82, 0.18, 0.64, 0]) {
    const snapshot = await page.evaluate(async (portion) => {
      const viewport = document.querySelector("#content");
      const start = performance.now();
      viewport.scrollTop = (viewport.scrollHeight - viewport.clientHeight) * portion;
      const before = viewport.scrollTop;
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      return { before, after: viewport.scrollTop,
        frameMs: Math.round(performance.now() - start),
        cards: document.querySelectorAll(".artist-gallery .file-card").length };
    }, portion);
    assert.ok(snapshot.cards > 0 && snapshot.cards < 150);
    assert.ok(Math.abs(snapshot.before - snapshot.after) < 2, "scroll offset must not move during virtualization");
    samples.push(snapshot);
  }
  const afterScrollHeap = await heap();
  await click("[data-library-split]");
  await page.locator(".library-pane-divider").focus();
  await page.keyboard.press("Home");
  await page.waitForFunction(() => {
    const grids = [...document.querySelectorAll('.is-split .artist-gallery')];
    return grids.length === 2 && grids.every(grid => {
      const cards = [...grid.querySelectorAll(".file-card")];
      return cards.length && cards.every(card => card.offsetLeft + card.offsetWidth <= grid.clientWidth + 2);
    });
  });
  const split = await page.locator(".is-split .artist-gallery").evaluateAll(grids => grids.map(grid => ({
    width: grid.clientWidth, cards: grid.querySelectorAll(".file-card").length,
  })));
  assert.ok(split[0].width < split[1].width);
  assert.ok(split.every(pane => pane.cards < 150));
  await screenshot("galeria-dividida");
  await click("[data-library-split]");
  await page.reload();
  await expectRole("artist-collection");
  await click("#libraryBack");
  await click("#libraryBack");
  await expectRole("artist-catalog");
  await folder("Leitura").click();
  assert.equal(await activePane().locator(".manga-shelf .folder-card").count(), 1);
  assert.equal(await activePane().getAttribute("data-artist-role"), null);
  await click("#libraryBack");
  await folder("Projetos").click();
  assert.equal(await activePane().getAttribute("data-artist-role"), null);
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ browser: browser.version(), source: !useDist, viewport: page.viewportSize(),
    collectionSize, conventionalWidth, artistWidth, samples, split,
    fixtureRequests: requested.size, heapKiB: { initial: initialHeap, afterScroll: afterScrollHeap } }));
} finally {
  await browser?.close();
  server.close();
}






