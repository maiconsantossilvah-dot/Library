import assert from "node:assert/strict";
import fs from "node:fs/promises";
import http from "node:http";
import path from "node:path";
import { chromium } from "playwright-core";

const root = path.resolve(process.argv.includes("--dist") ? "dist" : ".");
const mime = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml" };
const server = http.createServer(async (req, res) => {
  const { pathname } = new URL(req.url, "http://localhost");
  if (pathname === "/seed") return res.setHeader("Content-Type", "text/html").end("<!doctype html>");
  const fixture = /^\/fixture\/(\d+)\.svg$/u.exec(pathname);
  if (fixture) {
    const index = Number(fixture[1]);
    const height = 1050 + (index % 3) * 130;
    await new Promise((resolve) => setTimeout(resolve, 14 + (index % 5) * 19));
    return res.setHeader("Content-Type", mime[".svg"]).end(
      '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="' + height +
      '"><rect width="100%" height="100%" fill="#ebe5d4"/><text x="48" y="90" font-size="42">' +
      (index + 1) + "</text></svg>",
    );
  }
  const name = pathname.replace(/^\/Library\//u, "") || "index.html";
  const file = path.resolve(root, name);
  if (!file.startsWith(root + path.sep)) return res.writeHead(403).end();
  try {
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
  const context = await browser.newContext({ viewport: { width: 1920, height: 1080 }, serviceWorkers: "block" });
  await context.route(/^https?:/u, (route) =>
    route.request().url().startsWith(base + "/") ? route.continue() : route.abort(),
  );
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(base + "/seed");
  await page.evaluate(async () => {
    localStorage.setItem("vault_config_v2", "{}");
    localStorage.setItem("vault_manga_mode", "vertical");
    const store = await import("/modules/local-store.js");
    const db = await store.openLocalStore();
    await store.setDoc(store.doc(db, "vault_folders", "long"), { name: "Capítulo longo" });
    for (let index = 0; index < 100; index++) {
      await store.setDoc(store.doc(db, "vault_files", "long-" + index), {
        name: String(index + 1).padStart(3, "0") + ".svg",
        fileType: "image",
        folderId: "long",
        width: 640,
        height: 1130,
        url: location.origin + "/fixture/" + index + ".svg",
      });
    }
  });
  await page.goto(base + "/Library/");
  await page.locator("#navFiles").click();
  await page.locator(".library-pane:not([hidden])").getByRole("button", { name: "Capítulo longo", exact: true }).click();
  await page.locator('.file-card:has([title="001.svg"]) .action-menu-btn').click();
  await page.locator(".manga-btn-card:visible").click();

  const stage = page.locator("#mangaStage.vertical");
  const expectVisible = async (index) => {
    await page.waitForFunction(({ index }) => {
      const target = document.querySelector('#mangaStage img[data-page-index="' + index + '"]');
      const neighbour = document.querySelector('#mangaStage img[data-page-index="' + (index > 0 ? index - 1 : 1) + '"]');
      return target?.naturalWidth > 0 && neighbour?.naturalWidth > 0;
    }, { index }, { timeout: 5000 });
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    assert.equal((await page.locator("#mangaCounter").innerText()).trim(), (index + 1) + " / 100");
  };
  await expectVisible(0);
  const jumps = [];
  for (const index of [9, 24, 49, 74, 24, 92, 55]) {
    await stage.evaluate((element, i) => {
      const img = element.querySelector('img[data-page-index="' + i + '"]');
      const box = img.getBoundingClientRect();
      element.scrollTop += box.top - element.getBoundingClientRect().top + (box.height - element.clientHeight) / 2;
    }, index);
    await expectVisible(index);
    jumps.push(index + 1);
  }
  await stage.focus();
  await page.keyboard.press("End");
  await expectVisible(99);
  await page.keyboard.press("Home");
  await expectVisible(0);
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ chrome: browser.version(), viewport: "1920 × 1080", pages: 100, verified: [...jumps, 100, 1] }));
} finally {
  await browser?.close();
  await new Promise((resolve) => server.close(resolve));
}
