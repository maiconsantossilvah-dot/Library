import assert from "node:assert/strict";
import fs from "node:fs/promises";
import http from "node:http";
import path from "node:path";
import { chromium } from "playwright-core";

const baseline = process.argv.includes("--baseline");
const source = process.cwd();
const root = process.argv.includes("--dist")
  ? path.join(source, "dist")
  : source;
const dimensions = [
  [500, 500],
  [800, 400],
  [520, 860],
  [500, 2500],
  [500, 5000],
  [500, 12500],
  [600, 30000],
  [480, 32000],
];
const fixtures = dimensions.map(([width, height], i) => ({
  width,
  height,
  name: "Imagem " + (i + 1) + ".png",
  id: "reader-case-" + i,
}));
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost");
  if (url.pathname === "/seed")
    return res.setHeader("Content-Type", "text/html").end("<!doctype html>");
  const fixture = /^\/picture\/(\d+)$/.exec(url.pathname);
  if (fixture) {
    const { width, height } = fixtures[Number(fixture[1])];
    return res
      .setHeader("Content-Type", "image/svg+xml")
      .end(
        '<svg xmlns="http://www.w3.org/2000/svg" width="' +
          width +
          '" height="' +
          height +
          '">' +
          '<defs><pattern id="lines" width="480" height="360" patternUnits="userSpaceOnUse">' +
          '<rect width="480" height="360" fill="#e4dfca"/><circle cx="230" cy="160" r="116" fill="#779e89"/>' +
          '<path d="M0 350H480" stroke="#293528" stroke-width="8"/></pattern></defs>' +
          '<rect width="100%" height="100%" fill="url(#lines)"/></svg>',
      );
  }
  const base = url.pathname.startsWith("/fixture/") ? source : root;
  const relative =
    base === source && url.pathname.startsWith("/fixture/")
      ? url.pathname.slice("/fixture/".length)
      : url.pathname.slice(1);
  const file = path.resolve(base, relative || "index.html");
  if (!file.startsWith(base + path.sep)) return res.writeHead(403).end();
  try {
    const types = {
      ".html": "text/html",
      ".js": "text/javascript",
      ".css": "text/css",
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
const base = "http://127.0.0.1:" + server.address().port;
let browser;
try {
  browser = await chromium.launch({
    channel: process.env.CHROME_CHANNEL || "chrome",
  });
  const context = await browser.newContext({
    viewport: { width: 1366, height: 900 },
    serviceWorkers: "block",
  });
  await context.route(/^https?:\/\//u, (route) =>
    route
      .request()
      .url()
      .startsWith(base + "/")
      ? route.continue()
      : route.abort(),
  );
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(base + "/seed");
  await page.evaluate(async (fixtures) => {
    localStorage.setItem("vault_config_v2", "{}");
    const store = await import("/fixture/modules/local-store.js");
    const db = await store.openLocalStore();
    await store.setDoc(store.doc(db, "vault_folders", "vertical-gallery"), {
      name: "Tiras",
    });
    for (const [i, fixture] of fixtures.entries()) {
      let url = location.origin + "/picture/" + i;
      if (i === 7) {
        const canvas = document.createElement("canvas");
        canvas.width = fixture.width;
        canvas.height = fixture.height;
        const ctx = canvas.getContext("2d");
        ctx.fillStyle = "#e4dfca";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.fillStyle = "#293528";
        for (let y = 0; y < canvas.height; y += 530)
          ctx.fillRect(0, y, canvas.width, 25);
        url = canvas.toDataURL();
        assertCanvas();
        function assertCanvas() {
          if (url === "data:,")
            throw Error("O navegador recusou o PNG de teste.");
        }
      }
      await store.setDoc(store.doc(db, "vault_files", fixture.id), {
        name: fixture.name,
        folderId: "vertical-gallery",
        fileType: "image",
        width: i === 6 ? 800 : fixture.width,
        height: i === 6 ? 800 : fixture.height,
        url,
      });
    }
  }, fixtures);
  await page.goto(base);
  await page.locator("#navFiles").click();
  const pane = page.locator(".library-pane:not([hidden])");
  await pane.getByRole("button", { name: "Tiras", exact: true }).click();
  const imageAt = (i) =>
    pane.getByRole("button", { name: fixtures[i].name, exact: true });
  const lightbox = page.locator("#lightboxInner");
  const loaded = async (selector, width, height) =>
    page.waitForFunction(
      ({ selector, width, height }) => {
        const element = document.querySelector(selector);
        return (
          element?.naturalWidth === width && element?.naturalHeight === height
        );
      },
      { selector, width, height },
    );
  const position = (locator) =>
    locator.evaluate((stage) => {
      const image =
        stage.querySelector('img[data-page-index="6"]') ||
        stage.querySelector("img");
      const bounds = image.getBoundingClientRect();
      return {
        y: (stage.getBoundingClientRect().top - bounds.top) / bounds.height,
        width: bounds.width,
        height: bounds.height,
        top: stage.scrollTop,
        viewport: stage.clientHeight,
        scrollHeight: stage.scrollHeight,
      };
    });
  const metrics = [];
  for (const [i, fixture] of fixtures.entries()) {
    await imageAt(i).click();
    await loaded("#lightboxInner img", fixture.width, fixture.height);
    const result = await position(lightbox);
    metrics.push({
      ratio: fixture.height / fixture.width,
      width: result.width,
      height: result.height,
      viewport: result.viewport,
    });
    if (!baseline) {
      assert.ok(
        Math.abs(
          result.height / result.width - fixture.height / fixture.width,
        ) < 0.2,
        fixture.name,
      );
      if (i >= 3) {
        assert.ok(
          result.width >= Math.min(420, fixture.width),
          JSON.stringify(result),
        );
        assert.ok(
          result.scrollHeight > result.viewport * 2,
          JSON.stringify(result),
        );
      } else {
        assert.ok(result.height <= result.viewport, JSON.stringify(result));
      }
      if (i === 7) {
        await lightbox.hover({ position: { x: 100, y: 100 } });
        await page.mouse.wheel(0, 2000);
        await page.waitForFunction(
          () => document.getElementById("lightboxInner").scrollTop >= 1900,
        );
        await page.keyboard.press("End");
        await page.waitForFunction(() => {
          const stage = document.getElementById("lightboxInner");
          return stage.scrollHeight - stage.clientHeight - stage.scrollTop < 2;
        });
        await page.keyboard.press("Home");
        await page.waitForFunction(
          () => document.getElementById("lightboxInner").scrollTop === 0,
        );
      }
    }
    await page.locator("#lightboxClose").click();
  }
  console.log(
    JSON.stringify({
      chrome: browser.version(),
      viewport: "1366×900",
      metrics,
    }),
  );
  if (!baseline) {
    await imageAt(6).click();
    await loaded("#lightboxInner img", 600, 30000);
    const fit = page.locator("#lbImageFit");
    for (const mode of [
      "screen",
      "height",
      "width",
      "original",
      "continuous",
      "auto",
    ]) {
      await fit.selectOption(mode);
      const p = await position(lightbox);
      if (mode === "screen" || mode === "height")
        assert.ok(p.height <= p.viewport, mode);
      else assert.ok(p.height > p.viewport * 3, mode);
    }
    await lightbox.evaluate((node) => {
      node.scrollTop = node.scrollHeight * 0.35;
    });
    const initial = await position(lightbox);
    const at = initial.y;
    await lightbox.focus();
    await page.keyboard.press("+");
    const zoomed = await position(lightbox);
    assert.ok(zoomed.width > initial.width * 1.2);
    assert.ok(Math.abs(zoomed.y - at) < 0.02);
    await page.setViewportSize({ width: 390, height: 800 });
    await page.waitForFunction(
      () => document.querySelector("#lightboxInner img").clientWidth < 480,
    );
    assert.ok(Math.abs((await position(lightbox)).y - at) < 0.02);
    await page.locator("#lightboxClose").click();
    await imageAt(6).click();
    await loaded("#lightboxInner img", 600, 30000);
    assert.ok(
      Math.abs((await position(lightbox)).y - at) < 0.02,
      "reabertura do visualizador",
    );
    await page.locator("#lightboxClose").click();
    await page.setViewportSize({ width: 1366, height: 900 });
    const card = page
      .locator(".file-card")
      .filter({ hasText: fixtures[6].name });
    await card.locator(".action-menu-btn").click();
    await page.locator(".manga-btn-card:visible").click();
    const stage = page.locator("#mangaStage");
    const strip = "#mangaStage.vertical img[data-page-index='6']";
    await loaded(strip, 600, 30000);
    const mangaInitial = await position(stage);
    const prior = mangaInitial.y;
    assert.ok(
      Math.abs(prior - at) < 0.03,
      JSON.stringify(await position(stage)),
    );
    await page.locator("#mangaZoomIn").click();
    const mangaZoomed = await position(stage);
    assert.ok(mangaZoomed.width > mangaInitial.width);
    assert.ok(Math.abs(mangaZoomed.y - prior) < 0.02);
    await page.locator("#mangaFullscreen").click();
    await page.waitForFunction(
      () => document.fullscreenElement?.id === "mangaReader",
    );
    assert.ok(Math.abs((await position(stage)).y - prior) < 0.025);
    await page.locator("#mangaClose").click();
    await card.locator(".action-menu-btn").click();
    await page.locator(".manga-btn-card:visible").click();
    await loaded(strip, 600, 30000);
    assert.ok(Math.abs((await position(stage)).y - prior) < 0.025);
    await page.locator("#mangaReadingOptions summary").click();
    const controls = page.locator("#mangaReadingOptions");
    await controls.locator("[data-reading-width]").fill("360");
    await controls.getByRole("button", { name: "Salvar preferência" }).click();
    assert.equal(
      await controls.locator("[data-reading-status]").textContent(),
      "Preferência salva.",
    );
    assert.equal(
      await page
        .locator(strip)
        .evaluate((node) =>
          parseFloat(node.style.getPropertyValue("--manga-page-width")),
        ),
      360,
    );
    await page.locator("#mangaClose").click();
    await card.locator(".action-menu-btn").click();
    await page.locator(".manga-btn-card:visible").click();
    await loaded(strip, 600, 30000);
    assert.equal(
      await page
        .locator(strip)
        .evaluate((node) =>
          parseFloat(node.style.getPropertyValue("--manga-page-width")),
        ),
      360,
    );
    await page.locator("#mangaReadingOptions summary").click();
    await controls.getByRole("button", { name: "Herdar preferência" }).click();
    assert.equal(
      await page
        .locator(strip)
        .evaluate((node) =>
          parseFloat(node.style.getPropertyValue("--manga-page-width")),
        ),
      600,
    );
    console.log(
      "Modos, proporções, zoom, tela cheia, restauração e largura memorizada passaram.",
    );
  }
  assert.deepEqual(errors, []);
} finally {
  await browser?.close();
  await new Promise((resolve) => server.close(resolve));
}
