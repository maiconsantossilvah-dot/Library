import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import os from "node:os";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { chromium } from "playwright-core";
import playwrightPackage from "playwright-core/package.json" with { type: "json" };

const { values } = parseArgs({
  options: {
    runs: { type: "string", default: "3" },
    dist: { type: "boolean", default: false },
  },
});
const repetitions = Number(values.runs);
if (!/^\d+$/.test(values.runs) || repetitions < 1 || repetitions > 20) {
  throw new Error("--runs exige um inteiro de 1 a 20.");
}

const root = fileURLToPath(new URL("../../../../", import.meta.url));
if (values.dist && !existsSync(new URL("../../../../dist/index.html", import.meta.url))) {
  throw new Error("Gere dist com npm run build antes de usar --dist.");
}

const channel = process.env.CHROME_CHANNEL || "chrome";
const browser = await chromium.launch({ channel });
let browserVersion;
try {
  browserVersion = browser.version();
} finally {
  await browser.close();
}

const phases = ["one", "many", "after"];
const fields = ["heap", "cards", "panes"];
const samples = [];
const scenario = ["tests/library-tabs-browser.mjs"];
if (values.dist) scenario.push("--dist");

for (let run = 1; run <= repetitions; run++) {
  const result = spawnSync(process.execPath, scenario, {
    cwd: root,
    encoding: "utf8",
    timeout: 120_000,
    windowsHide: true,
  });
  if (result.error || result.status !== 0) {
    throw new Error(
      `Cenário ${run} falhou (${result.error?.message || result.status || result.signal}).\n` +
        (result.stderr || result.stdout || ""),
    );
  }

  const output = result.stdout.split(/\r?\n/).find((line) => line.startsWith("{"));
  if (!output) throw new Error(`Cenário ${run} não retornou métricas.`);

  const sample = JSON.parse(output);
  const measurements = phases.flatMap((phase) =>
    fields.map((field) => sample[phase]?.[field]),
  );
  if (![sample.milliseconds, ...measurements].every(Number.isFinite)) {
    throw new Error(`Cenário ${run} retornou métricas inválidas.`);
  }
  samples.push(sample);
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

const git = spawnSync("git", ["rev-parse", "HEAD"], {
  cwd: root,
  encoding: "utf8",
  timeout: 5_000,
  windowsHide: true,
});

const medians = { milliseconds: median(samples.map(({ milliseconds }) => milliseconds)) };
for (const phase of phases) {
  medians[phase] = Object.fromEntries(
    fields.map((field) => [field, median(samples.map((sample) => sample[phase][field]))]),
  );
}

console.log(
  JSON.stringify(
    {
      scenario: "tests/library-tabs-browser.mjs",
      mode: values.dist ? "dist" : "source",
      revision: git.status === 0 ? git.stdout.trim() : null,
      environment: {
        node: process.version,
        playwright: playwrightPackage.version,
        browserChannel: channel,
        browserVersion,
        platform: process.platform,
        release: os.release(),
        architecture: process.arch,
        cpu: os.cpus()[0]?.model ?? null,
        logicalCpus: os.cpus().length,
      },
      samples,
      medians,
    },
    null,
    2,
  ),
);
