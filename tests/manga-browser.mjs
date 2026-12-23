// Opt-in integration test. Uses real public weights, actual OCR and ONNX
// inference in an isolated browser profile, under the GitHub Pages subpath.
import { chromium } from "playwright-core";
import { files } from "../modules/manga-translator/catalog.js";
import http from "node:http";
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import assert from "node:assert/strict";

const root = path.resolve(process.argv.includes("--dist") ? "dist" : ".");
const server = http.createServer(async (req, res) => {
  if (req.url === "/seed")
    return res.setHeader("Content-Type", "text/html").end("<!DOCTYPE html>");
  const url = new URL(req.url, "http://localhost");
  if (process.env.MANGA_ASSETS && url.pathname === "/asset") {
    const key = url.searchParams.get("key");
    if (!Object.hasOwn(files, key)) return res.writeHead(404).end();
    const bytes = await fs.readFile(
      path.join(process.env.MANGA_ASSETS, key.replaceAll("/", "-")),
    );
    assert.equal(
      createHash("sha256").update(bytes).digest("base64"),
      files[key][2],
    );
    return res.end(bytes);
  }
  const name = url.pathname.replace(/^\/Library\//, "") || "index.html";
  const file = path.resolve(root, name);
  if (!file.startsWith(root + path.sep)) return res.writeHead(403).end();
  try {
    const bytes = await fs.readFile(file);
    const type = {
      ".js": "text/javascript",
      ".css": "text/css",
      ".html": "text/html",
      ".svg": "image/svg+xml",
      ".webmanifest": "application/manifest+json",
    }[path.extname(file)];
    res
      .setHeader("Content-Type", type || "application/octet-stream")
      .end(bytes);
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const base = "http://127.0.0.1:" + server.address().port;
const langs = ["en", "ja", "zh-Hans", "zh-Hant", "ko"];
const browser = await chromium.launch({
  channel: process.env.CHROME_CHANNEL || "chrome",
  args: process.argv.includes("--gpu") ? [] : ["--disable-gpu"],
});
const context = await browser.newContext({
  viewport: { width: 1340, height: 900 },
});
const page = await context.newPage();
const errors = [];
page.on("pageerror", (e) => {
  errors.push(e.message);
  console.error(e.message);
});
page.setDefaultTimeout(12000);
const click = (id) => page.locator("#" + id).click();
const select = (id, value) => page.selectOption("#" + id, value);
const status = () => page.textContent("#mtStatus");
const waitStatus = (pattern, timeout = 120000) =>
  page.waitForFunction(
    (source) =>
      new RegExp(source, "i").test(
        document.querySelector("#mtStatus").textContent,
      ),
    pattern,
    { timeout },
  );
async function reader() {
  await page.locator("#navFiles").evaluate((button) => button.click());
  if (!(await page.locator('#fileGrid [title="1.png"]').count()))
    await page
      .locator("#folderChildrenGrid .folder-card")
      .filter({ hasText: "Capítulo 1" })
      .first()
      .click();
  await page
    .locator('.file-card:has([title="1.png"]) .action-menu-btn')
    .click();
  await page.locator(".manga-btn-card:visible").click();
  await page.waitForFunction(
    () => document.querySelector("#mangaStage img")?.naturalWidth > 0,
  );
  await click("mangaTranslate");
}
async function translate() {
  await click("mtPage");
  await page.waitForFunction(
    () =>
      document.querySelector("#mtConfirm").open ||
      /concluída|falha|incompatível|nenhum texto/i.test(
        document.querySelector("#mtStatus").textContent,
      ),
    null,
    { timeout: 45000 },
  );
  if (await page.isVisible("#mtConfirm")) {
    console.log(await page.textContent("#mtInfo"));
    await click("mtAccept");
  }
  await waitStatus("concluída|falha|nenhum texto|indisponível");
  assert.match(await status(), /concluída/);
}
async function alignment() {
  const coords = await page.evaluate(() => {
    const img = document
      .querySelector("#mangaStage img")
      .getBoundingClientRect();
    const button = document.querySelector(".mt-cover").getBoundingClientRect();
    return [
      (button.left - img.left) / img.width,
      (button.top - img.top) / img.height,
      button.width / img.width,
      button.height / img.height,
    ];
  });
  assert(
    Math.abs(coords[0] - 0.28) < 0.04 && Math.abs(coords[1] - 0.26) < 0.04,
    "first balloon",
  );
  return coords;
}
try {
  await page.goto(base + "/seed");
  await page.evaluate(async (langs) => {
    function fixture(lang) {
      const canvas = document.createElement("canvas");
      canvas.width = 800;
      canvas.height = 930;
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "#d0d4df";
      ctx.fillRect(0, 0, 800, 930);
      ctx.strokeStyle = "#858595";
      ctx.lineWidth = 2;
      for (let i = -800; i < 930; i += 23) {
        ctx.beginPath();
        ctx.moveTo(0, i);
        ctx.lineTo(800, i + 800);
        ctx.stroke();
      }
      ctx.lineWidth = 5;
      ctx.strokeStyle = "black";
      const vertical = lang === "ja" || lang.startsWith("zh");
      ctx.fillStyle = "white";
      ctx.beginPath();
      ctx.ellipse(
        400,
        310,
        vertical ? 150 : 327,
        vertical ? 273 : 165,
        0,
        0,
        Math.PI * 2,
      );
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "black";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      if (vertical) {
        const phrases = {
          ja: ["こんにちは", "元気ですか"],
          "zh-Hans": ["你好吗", "谢谢你"],
          "zh-Hant": ["你好嗎", "謝謝你"],
        };
        ctx.font =
          "44px " +
          (lang === "ja"
            ? '"Yu Gothic"'
            : lang.endsWith("Hans")
              ? '"Microsoft YaHei"'
              : '"Microsoft JhengHei"');
        phrases[lang].forEach((line, j) =>
          [...line].forEach((c, i) =>
            ctx.fillText(c, 433 - j * 66, 185 + i * 54),
          ),
        );
      } else {
        ctx.font =
          lang === "ko" ? 'bold 43px "Malgun Gothic"' : "bold 45px Arial";
        const phrases =
          lang === "ko"
            ? ["안녕하세요", "감사합니다!"]
            : ["Hello, my friend!", "How are you?"];
        phrases.forEach((line, i) => ctx.fillText(line, 400, 266 + i * 63));
        if (lang === "en") {
          ctx.fillStyle = "#171622";
          ctx.fillRect(90, 640, 620, 150);
          ctx.strokeStyle = "#534469";
          ctx.lineWidth = 6;
          for (let x = 95; x < 550; x += 31) {
            ctx.beginPath();
            ctx.moveTo(x, 640);
            ctx.lineTo(x + 140, 790);
            ctx.stroke();
          }
          ctx.fillStyle = "white";
          ctx.font = "bold 43px Arial";
          ctx.fillText("Thank you very much!", 400, 716);
        }
      }
      return canvas.toDataURL();
    }
    localStorage.setItem(
      "vault_config_v2",
      JSON.stringify({ driveAccounts: [] }),
    );
    const db = await new Promise((resolve, reject) => {
      const r = indexedDB.open("vault_library_v3", 1);
      r.onupgradeneeded = () =>
        r.result.createObjectStore("records", { keyPath: "key" });
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
    const tx = db.transaction("records", "readwrite");
    function add(collection, id, data) {
      tx.objectStore("records").put({
        collection,
        id,
        data,
        key: collection + "/" + id,
        revision: "2026-01-01",
        dirty: false,
      });
    }
    add("vault_folders", "test", { name: "Capítulo 1" });
    add("vault_folders", "second", { name: "Capítulo 2" });
    const english = fixture("en");
    for (let i = 1; i <= 4; i++)
      add("vault_files", "extra" + i, {
        name: "extra" + i + ".png",
        fileType: "image",
        folderId: "second",
        url: english,
        width: 800,
        height: 930,
      });
    const blank = document.createElement("canvas");
    langs.forEach((lang, index) =>
      add("vault_files", "page" + index, {
        name: index + 1 + ".png",
        fileType: "image",
        folderId: "test",
        url: fixture(lang),
        width: 800,
        height: 930,
      }),
    );
    add("vault_files", "blank", {
      name: "6.png",
      fileType: "image",
      folderId: "test",
      url: blank.toDataURL(),
    });
    await new Promise((r) => (tx.oncomplete = r));
    db.close();
  }, langs);
  await page.goto(base + "/Library/");

  await reader();
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await click("mtPage");
  await page.waitForSelector("#mtConfirm[open]");
  assert.match(await page.textContent("#mtInfo"), /149 MB/);
  await page.locator("#mtConfirm [value=no]").click();
  await waitStatus("cancelado");
  await context.setOffline(true);
  await click("mtPause");
  await page.waitForSelector("#mtConfirm[open]");
  await click("mtAccept");
  await waitStatus("falha");
  await context.setOffline(false);
  // Reuse verified weights across browser runs without transferring them through Playwright.
  if (process.env.MANGA_ASSETS)
    await page.evaluate(async (files) => {
      const cache = await caches.open("vault-manga-models-v1");
      for (const [key, [url]] of Object.entries(files)) {
        const res = await fetch("/asset?key=" + encodeURIComponent(key));
        if (!res.ok) throw Error("Modelo local ausente");
        await cache.put(url, res);
      }
    }, files);
  await translate();
  const original = await page.locator(".mt-cover").first().textContent();
  console.log("en", original);
  assert.match(original, /amigo/i);
  assert.match(original, /como/i);
  if (process.env.MANGA_SCREENSHOT)
    await page.screenshot({
      path: process.env.MANGA_SCREENSHOT + ".desktop.png",
    });
  const coords = await alignment();
  await click("mangaZoomIn");
  await page.setViewportSize({ width: 1150, height: 750 });
  const resized = await alignment();
  assert(coords.every((v, i) => Math.abs(resized[i] - v) < 0.002));
  await click("mangaZoomReset");
  await click("mtToggle");
  assert.equal(await page.locator(".mt-region").count(), 0);
  await click("mtToggle");
  await select("mtMode", "touch");
  await page.locator(".mt-region").first().click();
  assert.match(
    await page.textContent("#mtDialogues"),
    /Hello, my friend! How are you\?/i,
  );
  await page.getByRole("button", { name: "Corrigir", exact: true }).click();
  await page
    .locator("#mtDialogues textarea")
    .fill("Olá, amigo! <b>Tudo bem?</b>");
  await page.getByRole("button", { name: "Salvar", exact: true }).click();
  await waitStatus("salva");
  assert.equal(await page.locator("#mtDialogues b").count(), 0);
  await select("mtMode", "side");
  assert.equal(await page.locator("#mtDialogues article").count(), 2);
  assert.match(await page.textContent("#mtDialogues"), /obrigad/i);
  await select("mtMode", "overlay");
  await page.reload();
  await reader();
  await translate();
  assert.match(
    await page.locator(".mt-cover").first().textContent(),
    /<b>Tudo bem/,
  );
  console.log("Cache, correções, modos, zoom e redimensionamento OK.");
  const expected = [
    /olá|amigo/i,
    /olá|como|oi\b/i,
    /como|obrigad|olá/i,
    /como|obrigad|olá/i,
    /olá|obrigad/i,
  ];
  for (const [index, lang] of langs.entries()) {
    if (index) {
      await click("mangaNext");
      await select("mtSource", lang);
      await translate();
    }
    const texts = await page.locator(".mt-cover").allTextContents();
    console.log(lang, texts);
    assert.match(texts.join(" "), expected[index]);
  }
  await click("mangaNext");
  await click("mtPage");
  await waitStatus("nenhum texto");
  await click("mangaClose");
  assert.equal(await page.locator(".mt-region").count(), 0);
  await page
    .locator('.file-card:has([title="1.png"]) .action-menu-btn')
    .click();
  await page.locator(".manga-btn-card:visible").click();
  await click("mangaTranslate");
  await select("mtSource", "en");
  await page.setViewportSize({ width: 390, height: 844 });
  await context.setOffline(true);
  await page
    .locator("#translatorPanel details")
    .last()
    .locator("summary")
    .click();
  await page.locator("[data-clear=chapter]").click();
  await click("mtAccept");
  await waitStatus("removidas");
  await click("mtChapter");
  await click("mtPause");
  await waitStatus("pausado");
  await click("mtPause");
  await waitStatus("renderizando|traduzindo|concluída|reconhecendo");
  await page.waitForSelector(".mt-cover", { timeout: 45000 });
  await alignment();
  if (process.env.MANGA_SCREENSHOT)
    await page.screenshot({
      path: process.env.MANGA_SCREENSHOT + ".mobile.png",
    });
  const screen = await page.locator("#translatorPanel").boundingBox();
  assert(screen.y > 350 && screen.width <= 390);
  await click("mangaModeVertical");
  await page.waitForSelector(".manga-page-stack .mt-cover");
  await page
    .locator(".manga-page-stack")
    .nth(1)
    .evaluate((el) => el.scrollIntoView({ behavior: "instant" }));
  await page.waitForFunction(() =>
    document.querySelector("#mangaCounter").textContent.startsWith("2 /"),
  );
  await click("mangaClose");
  assert.equal(await page.locator(".mt-layer").count(), 0);
  await page.setViewportSize({ width: 1200, height: 820 });
  await page
    .locator("#sidebar")
    .locator('.folder-name[title="Capítulo 2"]')
    .evaluate((button) => button.click());
  await page
    .locator('.file-card:has([title="extra1.png"]) .action-menu-btn')
    .click();
  await page.locator(".manga-btn-card:visible").click();
  await click("mangaTranslate");
  assert.equal(await page.locator(".mt-region").count(), 0);
  await page.check("#mtAuto");
  await page.waitForFunction(
    () => document.querySelectorAll(".mt-layer").length === 3,
    null,
    { timeout: 60000 },
  );
  await click("mtChapter");
  await page.waitForFunction(
    () => document.querySelectorAll(".mt-layer").length === 4,
  );
  await waitStatus("4/4 páginas");
  await click("mangaClose");
  console.log(
    "Troca de capítulo, antecipação de duas páginas e capítulo inteiro OK.",
  );
  assert.deepEqual(errors, []);
  console.log(
    "OCR sem texto, celular, cache de modelos offline, pausa, rolagem e fechamento OK.",
  );
} catch (e) {
  console.error(await status().catch(() => ""));
  if (process.env.MANGA_SCREENSHOT)
    await page.screenshot({ path: process.env.MANGA_SCREENSHOT });
  throw e;
} finally {
  await browser.close();
  server.close();
}
