import { createServer } from "vite";
import { chromium, firefox, webkit } from "playwright";
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { execSync } from "node:child_process";
import { cpus, platform, release, totalmem } from "node:os";
const Mi = 2 ** 20,
  Ki = 1024,
  Gi = 2 ** 30;
const all = ["opfs", "sync", "indexeddb", "idb", "cache", "memory"],
  disk = all.slice(0, 3);
const [
  suite = "basic",
  engines = "chromium,firefox,webkit",
  out = "results/" + suite + ".jsonl",
] = process.argv.slice(2);
const revision = execSync("git rev-parse HEAD").toString().trim();
const host = {
  revision,
  platform: platform(),
  release: release(),
  cpu: cpus()[0].model,
  logical: cpus().length,
  totalmem: totalmem(),
  playwright: JSON.parse(readFileSync("node_modules/playwright/package.json"))
    .version,
};
const previous = existsSync(out)
  ? readFileSync(out, "utf8").trim().split("\n").filter(Boolean).map(JSON.parse)
  : [];
function* cases() {
  switch (suite) {
    case "basic":
      for (const size of [
        100,
        Ki,
        4 * Ki,
        16 * Ki,
        64 * Ki,
        256 * Ki,
        Mi,
        4 * Mi,
        16 * Mi,
      ])
        yield { size, count: size < 64 * Ki ? 10 : 1, repeats: 5 };
      yield { size: 4353, chunk: 4096, count: 2 };
      yield { size: Mi, compressible: true };
      yield { size: 16 * Mi, pattern: "random", repeats: 7 };
      yield { size: Mi, pattern: "concurrent", count: 4 };
      yield { size: Mi, pattern: "update" };
      yield { size: Ki, count: 10, pattern: "management" };
      yield { size: 4 * Mi, pattern: "movement" };
      yield { size: Mi, pattern: "peer" };
      yield { size: Mi, pattern: "mixed" };
      yield { size: 8 * Mi, pattern: "cache", chunk: 64 * Ki, backends: disk };
      break;
    case "calibration":
      for (const seed of [1729, 8113]) {
        for (const size of seed === 1729
          ? [Ki, 64 * Ki, Mi, 16 * Mi]
          : [4 * Ki, 256 * Ki, 4 * Mi, 8 * Mi]) {
          for (const pattern of ["sequential", "random"])
            yield {
              seed,
              size,
              count: size <= 64 * Ki ? 10 : 1,
              pattern,
              repeats: 5,
              backends: disk,
            };
        }
        yield {
          seed,
          size: 8 * Mi,
          pattern: "cache",
          chunk: 64 * Ki,
          backends: disk,
          repeats: 5,
        };
      }
      break;
    case "chunk":
      for (const chunk of [
        4096,
        16 * Ki,
        64 * Ki,
        256 * Ki,
        Mi,
        4 * Mi,
        16 * Mi,
      ])
        yield { chunk, size: 16 * Mi, backends: disk };
      break;
    case "large":
      for (const size of [
        64 * Mi,
        128 * Mi,
        256 * Mi,
        512 * Mi,
        Gi,
        2 * Gi,
        4 * Gi,
        8 * Gi,
        16 * Gi,
      ]) {
        yield {
          size,
          chunk: 4 * Mi,
          repeats: size >= Gi ? 2 : 3,
          backends: size > Gi ? ["sync"] : disk,
        };
        if (size >= Gi)
          yield {
            size: size + 4097,
            chunk: 4 * Mi,
            repeats: 3,
            pattern: "random",
            backends: ["sync"],
          };
      }
      break;
    case "counts":
      for (const count of [10, 100, 1000, 10000])
        yield {
          size: 100,
          count,
          pattern: "management",
          backends: count >= 1000 ? disk : all,
          repeats: count >= 1000 ? 1 : 3,
        };
      break;
    case "load":
      for (const concurrency of [1, 10, 1, 2, 4, 8, 16, 32, 1])
        yield {
          size: 256 * Ki,
          count: 32,
          concurrency,
          pattern: "concurrent",
          backends: ["sync", "indexeddb"],
        };
      break;
    case "soak":
      for (let i = 0; i < 120; i++)
        yield {
          size: 4 * Mi,
          pattern: "mixed",
          backends: ["sync"],
          repeats: 4,
          seed: 42 + i,
        };
      break;
    default:
      throw Error("Unknown suite");
  }
}
const server = await createServer({
  server: { port: 5197, strictPort: true, hmr: false, watch: null },
});
await server.listen();
try {
  for (const engine of engines.split(",")) {
    const context = await { chromium, firefox, webkit }[
      engine
    ].launchPersistentContext("", { headless: true });
    try {
      const page = context.pages()[0] || (await context.newPage());
      page.on("pageerror", (e) => console.error(e.message));
      await page.goto("http://localhost:5197/file-storage/");
      await page.waitForSelector("#use-memory");
      const env = await page.evaluate(async () => ({
        ua: navigator.userAgent,
        quota: await navigator.storage.estimate(),
        isolated: crossOriginIsolated,
        cores: navigator.hardwareConcurrency,
      }));
      const browser = context.browser().version();
      let index = 0;
      for (const settings of cases()) {
        const id = engine + "-" + suite + "-" + index++;
        if (
          process.env.CASE_IDS &&
          !process.env.CASE_IDS.split(",").includes(id)
        )
          continue;
        if (previous.some((x) => x.id === id)) continue;
        const list = settings.backends || all;
        const config = {
          count: 1,
          chunk: 256 * Ki,
          concurrency: 4,
          repeats: 3,
          memory: 256 * Mi,
          storage: 64 * Gi,
          cache: 512 * Ki,
          seed: 4217,
          compressible: false,
          pattern: "sequential",
          ...settings,
          backends: index % 2 ? list : [...list].reverse(),
        };
        const record = { id, ...host, engine, browser, ...env, config };
        const started = Date.now();
        console.log(id, config.size, config.pattern);
        try {
          const measured = await page.evaluate(async (c) => {
            const { run, estimate } =
              await import("/file-storage/src/core/index.ts");
            const delays = [];
            const t = performance.now();
            let last = t;
            const timer = setInterval(() => {
              const now = performance.now();
              delays.push(Math.max(0, now - last - 20));
              last = now;
            }, 20);
            const rows = [];
            try {
              await run(c, AbortSignal.timeout(900000), (p) => {
                if (p.row) rows.push(p.row);
              });
            } catch (e) {
              rows.push({
                status: "FAIL",
                operation: "runner",
                error: String(e),
              });
            } finally {
              clearInterval(timer);
            }
            return {
              rows,
              plan: estimate(c),
              elapsed: performance.now() - t,
              ticks: delays.length,
              maxLagMs: delays.length ? Math.max(...delays) : null,
            };
          }, config);
          Object.assign(record, measured);
          for (const row of measured.rows)
            if (row.status !== "PASS")
              console.log(row.backend, row.status, row.error);
        } catch (error) {
          record.error = String(error);
        }
        record.wallMs = Date.now() - started;
        appendFileSync(out, JSON.stringify(record) + "\n");
      }
    } finally {
      await context.close();
    }
  }
} finally {
  await server.close();
}
