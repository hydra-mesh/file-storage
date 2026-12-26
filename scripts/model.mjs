// Isolated local benchmark for GGUF-like sharding. Each row owns a fresh worker.
import { createServer } from "node:http";
import { once } from "node:events";
import { cpus, totalmem, platform, release } from "node:os";
import { execFileSync } from "node:child_process";
import { readFileSync, appendFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { build } from "vite";
import { chromium, firefox, webkit } from "playwright";

const [engines = "chromium,firefox,webkit", file = "results/model.jsonl"] =
  process.argv.slice(2);
const browsers = { chromium, firefox, webkit };
const revision = execFileSync("git", ["rev-parse", "HEAD"]).toString().trim();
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
mkdirSync(dirname(file), { recursive: true });

const compiled = await build({
  configFile: false,
  logLevel: "error",
  build: {
    target: "es2022",
    write: false,
    lib: {
      entry: "scripts/model.worker.ts",
      formats: ["es"],
      fileName: "model",
    },
  },
});
const script = (Array.isArray(compiled) ? compiled[0] : compiled).output.find(
  (chunk) => chunk.isEntry,
).code;

// One floating-point dot-product task per tick, roughly 4 MiB read per task.
// The accumulator is observable so JITs cannot discard the arithmetic.
function arithmetic() {
  const x = Float32Array.from({ length: 524288 }, (_, i) => (i % 181) / 181);
  const y = Float32Array.from({ length: x.length }, (_, i) => (i % 197) / 197);
  let count = 0,
    sum = 0;
  function loop() {
    let v = 0;
    for (let i = 0; i < x.length; i++) v += x[i] * y[i];
    sum += v;
    if (++count === 1) postMessage("ready");
    setTimeout(loop, 0);
  }
  onmessage = () => postMessage(Number.isFinite(sum) && sum > 0 ? count : 0);
  loop();
}

const server = createServer(({ url }, res) => {
  if (url === "/model.js" || url === "/dot.js") {
    res.setHeader("content-type", "text/javascript");
    res.end(url === "/model.js" ? script : "(" + arithmetic.toString() + ")()");
  } else {
    res.setHeader("content-type", "text/html");
    res.end("<!doctype html><title>Hydra model lab</title>");
  }
});
server.listen(0, "127.0.0.1");
await once(server, "listening");
const origin = "http://127.0.0.1:" + server.address().port;

async function rss(session) {
  const { processInfo } = await session.send("SystemInfo.getProcessInfo");
  let bytes = 0;
  for (const { id } of processInfo) {
    try {
      const match = readFileSync("/proc/" + id + "/status", "utf8").match(
        /VmRSS:\s+(\d+)/,
      );
      if (match) bytes += 1024 * Number(match[1]);
    } catch {
      /* process ended during the sample */
    }
  }
  return bytes;
}

async function trial(page, session, config) {
  const samples = [];
  let pending;
  const capture = async () => {
    try {
      const n = await rss(session);
      if (n) samples.push(n);
    } finally {
      pending = undefined;
    }
  };
  if (session) await capture();
  const timer = session
    ? setInterval(() => {
        pending ??= capture().catch(() => undefined);
      }, 20)
    : null;
  let result;
  try {
    result = await page.evaluate(async (data) => {
      const started = performance.now();
      let last = started,
        maxLagMs = 0;
      const available = await navigator.storage.estimate();
      const timer = setInterval(() => {
        const t = performance.now();
        maxLagMs = Math.max(maxLagMs, t - last - 20);
        last = t;
      }, 20);
      const worker = new Worker("/model.js", { type: "module" });
      let timeout;
      try {
        const row = await new Promise((resolve, reject) => {
          timeout = setTimeout(
            () => reject(Error("Model worker timeout")),
            90000,
          );
          worker.onmessage = (e) => resolve(e.data);
          worker.onerror = (e) => reject(Error(e.message));
          worker.onmessageerror = () =>
            reject(Error("Worker response not readable"));
          worker.postMessage(data);
        });
        return {
          ...row,
          maxLagMs,
          available,
          wallMs: performance.now() - started,
        };
      } finally {
        clearInterval(timer);
        clearTimeout(timeout);
        worker.terminate();
      }
    }, config);
  } finally {
    clearInterval(timer);
    await pending;
  }
  if (session) await capture();
  return {
    ...result,
    rss: samples.length
      ? {
          base: samples[0],
          peak: Math.max(...samples),
          last: samples.at(-1),
          count: samples.length,
          intervalMs: 20,
        }
      : null,
  };
}

function save(row) {
  appendFileSync(file, JSON.stringify(row) + "\n");
  console.log(
    row.engine,
    row.round,
    row.backend,
    row.status,
    row.metrics?.ms,
    row.error ?? "",
  );
  if (row.status === "FAIL") process.exitCode = 1;
}

try {
  for (const engine of engines.split(",")) {
    if (!Object.hasOwn(browsers, engine)) throw Error("Unknown browser engine");
    let context;
    try {
      context = await browsers[engine].launchPersistentContext("", {
        headless: true,
      });
      const browser = context.browser();
      const page = context.pages()[0] ?? (await context.newPage());
      await page.goto(origin);
      const session =
        engine === "chromium" && platform() === "linux"
          ? await browser.newBrowserCDPSession()
          : null;
      const env = {
        ...host,
        engine,
        browser: browser.version(),
        ...(await page.evaluate(() => ({
          ua: navigator.userAgent,
          isolated: crossOriginIsolated,
          cores: navigator.hardwareConcurrency,
        }))),
      };
      for (let round = 0; round <= 4; round++) {
        const order = ["sync", "indexeddb", "opfs"];
        for (const backend of round % 2 ? order : order.reverse()) {
          const config = {
            round,
            backend,
            warmup: round === 0,
            seed: 4217,
            chunk: 262144,
          };
          try {
            save({
              ...env,
              ...config,
              ...(await trial(page, session, config)),
            });
          } catch (error) {
            save({
              ...env,
              ...config,
              status: "FAIL",
              error: String(error).replaceAll(origin, "<origin>"),
            });
          }
        }
      }
    } catch (error) {
      save({
        ...host,
        engine,
        status: "BLOCKED",
        error: String(error).split("\n")[0],
      });
    } finally {
      await context?.close();
    }
  }
} finally {
  server.close();
}
