import { chromium } from "playwright";
import { execSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { cpus, platform, release } from "node:os";
import { createServer } from "vite";
const duration = Number(process.argv[2] || 300);
if (!Number.isFinite(duration) || duration < 10 || duration > 3600)
  throw Error("Use 10–3600 seconds");
const server = await createServer({
  server: { port: 5210, strictPort: true, hmr: false, watch: null },
});
await server.listen();
const ctx = await chromium.launchPersistentContext("");
const config = {
  backends: ["sync"],
  size: 4 * 2 ** 20,
  count: 1,
  chunk: 256 * 1024,
  pattern: "mixed",
  repeats: 4,
  cache: 0,
  concurrency: 1,
  storage: 128 * 2 ** 20,
  memory: 64 * 2 ** 20,
  seed: 42,
  compressible: false,
};
const result = {
  duration,
  config,
  revision: execSync("git rev-parse HEAD").toString().trim(),
  os: [platform(), release()],
  cpu: cpus()[0].model,
  browser: ctx.browser().version(),
  samples: [],
};
try {
  const page = await ctx.newPage();
  const session = await ctx.browser().newBrowserCDPSession();
  await page.goto("http://localhost:5210/file-storage/");
  await page.waitForSelector("#use-sync:checked");
  await page.evaluate(async () => {
    window.api = await import("/file-storage/src/core/index.ts");
    window.balance = 0;
    window.Worker = class extends Worker {
      constructor(...args) {
        super(...args);
        window.balance++;
      }
      terminate() {
        super.terminate();
        window.balance--;
      }
    };
  });
  const start = performance.now();
  do {
    const data = await page.evaluate(async (c) => {
      const results = await window.api.run(
        c,
        new AbortController().signal,
        () => {},
      );
      if (
        results.length !== 2 ||
        results.some((r) => r.status !== "PASS") ||
        window.balance !== 0
      )
        throw Error(JSON.stringify(results));
      const mixed = results[1];
      return {
        ms: mixed.samples.map((s) => s.ms),
        assets: mixed.samples.map((s) => s.uiP95Ms),
        mbps: mixed.mbps,
        balance: window.balance,
      };
    }, config);
    const info = (await session.send("SystemInfo.getProcessInfo")).processInfo;
    const rss = info.reduce((sum, { id }) => {
      try {
        return (
          sum +
          Number(
            readFileSync("/proc/" + id + "/status", "utf8").match(
              /VmRSS:\s+(\d+)/,
            )[1],
          ) *
            1024
        );
      } catch {
        return sum;
      }
    }, 0);
    const cpu = info.reduce((sum, p) => sum + p.cpuTime, 0);
    const seconds = (performance.now() - start) / 1000;
    result.samples.push({ ...data, seconds, cpu, rss });
    if (result.samples.length % 50 === 0)
      console.log(result.samples.length, seconds, rss);
  } while (performance.now() - start < duration * 1000);
  result.restart = await page.evaluate(async (c) => {
    await window.api.cleanup();
    const rows = await window.api.run(
      c,
      new AbortController().signal,
      () => {},
    );
    return (
      rows.length === 2 &&
      rows.every((r) => r.status === "PASS") &&
      window.balance === 0
    );
  }, config);
  result.status = result.restart ? "PASS" : "FAIL";
} catch (e) {
  result.status = "FAIL";
  result.error = String(e);
  throw e;
} finally {
  writeFileSync(
    process.argv[3] || "results/endurance.json",
    JSON.stringify(result),
  );
  await ctx.close();
  await server.close();
}
