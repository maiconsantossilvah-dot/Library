import { build } from "esbuild";
import fs from "node:fs/promises";

await build({
  stdin: {
    contents: 'export { sha256 } from "@noble/hashes/sha2.js";',
    resolveDir: process.cwd(),
  },
  outfile: "vendor/sha256.js",
  bundle: true,
  format: "esm",
  target: "es2022",
  minify: true,
  banner: { js: "// Generated from @noble/hashes. See sha256.LICENSE." },
});
await fs.copyFile(
  "node_modules/@noble/hashes/LICENSE",
  "vendor/sha256.LICENSE",
);
