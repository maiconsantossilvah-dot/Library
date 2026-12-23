import { build } from "esbuild";
import fs from "node:fs/promises";
import { createHash } from "node:crypto";
import { Script } from "node:vm";
await fs.mkdir("dist/assets", { recursive: true });
const js = await build({
  entryPoints: ["app.js"],
  bundle: true,
  splitting: true,
  format: "esm",
  outdir: "dist/assets",
  entryNames: "[name]-[hash]",
  chunkNames: "chunk-[hash]",
  minify: true,
  metafile: true,
  target: ["es2022"],
  external: ["https://*"],
});
const css = await build({
  stdin: {
    contents: await fs.readFile("styles.css", "utf8"),
    loader: "css",
    resolveDir: process.cwd(),
  },
  bundle: true,
  outdir: "dist/assets",
  entryNames: "styles-[hash]",
  assetNames: "[name]-[hash]",
  loader: { ".webp": "file" },
  minify: true,
  metafile: true,
});
const script = Object.entries(js.metafile.outputs)
  .find(([, v]) => v.entryPoint === "app.js")[0]
  .replace("dist/", "");
const sheet = Object.entries(css.metafile.outputs)
  .find(
    ([output, metadata]) => output.endsWith(".css") && metadata.entryPoint,
  )[0]
  .replace("dist/", "");
const html = (await fs.readFile("index.html", "utf8"))
  .replace('src="app.js"', `src="./${script}"`)
  .replace('href="styles.css"', `href="./${sheet}"`);
await fs.writeFile("dist/index.html", html);
await fs.cp("icons", "dist/icons", { recursive: true });
await fs.copyFile("manifest.webmanifest", "dist/manifest.webmanifest");
const staticFiles = [
  "oauth-complete.html",
  "oauth-complete.js",
  "privacy-init.js",
  "legal.css",
  "styles/tokens.css",
  "privacy.html",
  "terms.html",
  "styles/wallpaper.css",
];
await Promise.all([
  fs.mkdir("dist/vendor", { recursive: true }),
  fs.mkdir("dist/modules/manga-translator", { recursive: true }),
  fs.mkdir("dist/styles", { recursive: true }),
]);
const copiedFiles = [
  ...[
    "worker",
    "assets",
    "catalog",
    "ocr-engine",
    "image-preprocessor",
    "text-detector",
    "translation-engine",
  ].map((name) => {
    const path = `modules/manga-translator/${name}.js`;
    return [path, "dist/" + path];
  }),
  ...staticFiles.map((file) => [file, `dist/${file}`]),
  ["modules/file-hash-worker.js", "dist/assets/file-hash-worker.js"],
  ["vendor/sha256.js", "dist/vendor/sha256.js"],
  ["vendor/sha256.LICENSE", "dist/vendor/sha256.LICENSE"],
];
await Promise.all(
  copiedFiles.map(([source, target]) => fs.copyFile(source, target)),
);
const relative = (file) => "./" + file.replace("dist/", "");
const optionalAssets = Object.keys(css.metafile.outputs)
  .filter((file) => file.endsWith(".webp"))
  .map(relative);
const assets = [
  ...copiedFiles.map(([, target]) => target),
  ...Object.keys(js.metafile.outputs),
  ...Object.keys(css.metafile.outputs),
]
  .map(relative)
  .filter(
    (file) => !optionalAssets.includes(file) && !file.endsWith(".LICENSE"),
  );
const workerSource = await fs.readFile("sw.js", "utf8");
const version = createHash("sha256")
  .update(
    html +
      JSON.stringify(assets) +
      workerSource +
      (
        await Promise.all(
          copiedFiles.map(([source]) => fs.readFile(source, "utf8")),
        )
      ).join("\n"),
  )
  .digest("hex")
  .slice(0, 12);
const worker = workerSource
  .replace(
    /const CACHE_NAME = "[^"]+";/,
    `const CACHE_NAME = "vault-shell-${version}";`,
  )
  .replace(
    /const SOURCE_ASSETS = \[[\s\S]*?\];/,
    `const SOURCE_ASSETS = ${JSON.stringify(assets)};`,
  )
  .replace(
    /const OPTIONAL_ASSETS = \[[\s\S]*?\];/,
    `const OPTIONAL_ASSETS = ${JSON.stringify(optionalAssets)};`,
  );
new Script(worker, { filename: "sw.js" });
await fs.writeFile("dist/sw.js", worker);
console.log(`VAULT ${version}: static site built in dist/`);
