import { chromium } from "playwright";
import { createServer } from "vite";
import { readFileSync, writeFileSync } from "node:fs";
import { execSync } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { platform, release, cpus } from "node:os";
const server = await createServer({
  server: { port: 5210, strictPort: true, hmr: false, watch: null },
});
await server.listen();
const rounds = Number(process.argv[2] || 200);
const config = {
  backends: ["sync"],
  size: 4 * 2 ** 20,
  count: 1,
  chunk: 256 * 1024,
  pattern: "mixed",
  repeats: 4,
  cache: 0,
  concurrency: 1,
  memory: 64 * 2 ** 20,
  storage: 128 * 2 ** 20,
  seed: 42,
  compressible: false,
};
const report = {
  revision: execSync("git rev-parse HEAD").toString().trim(),
  os: [platform(), release()],
  cpu: cpus()[0].model,
  config,
  rounds,
  cases: [],
};
try {
  for (const mode of ["fresh", "reuse"]) {
    const ctx = await chromium.launchPersistentContext("");
    try {
      const page = await ctx.newPage(),
        host = await ctx.browser().newBrowserCDPSession(),
        cdp = await ctx.newCDPSession(page);
      const record = {
        mode,
        version: ctx.browser().version(),
        samples: [],
        times: [],
      };
      report.cases.push(record);
      await page.goto("http://localhost:5210/file-storage/");
      await page.waitForSelector("#use-sync:checked");
      await page.evaluate(
        async ({ mode, config }) => {
          const api = await import("/file-storage/src/core/index.ts");
          let w;
          if (mode === "reuse")
            w = new Worker("/file-storage/src/core/worker.ts", {
              type: "module",
            });
          window.trial = async () => {
            const rows =
              mode === "fresh"
                ? await api.run(config, new AbortController().signal, () => {})
                : await new Promise((resolve, reject) => {
                    const out = [];
                    w.onmessage = ({ data }) => {
                      if (data.kind === "progress" && data.progress.row)
                        out.push(data.progress.row);
                      if (data.kind === "error") reject(Error(data.message));
                      if (data.kind === "done") resolve(out);
                    };
                    w.onerror = () => reject(Error("worker failed"));
                    w.postMessage({ kind: "run", config });
                  });
            if (rows.length !== 2 || rows.some((x) => x.status !== "PASS"))
              throw Error(JSON.stringify(rows));
          };
          window.release = () => w?.terminate();
        },
        { mode, config },
      );
      async function snapshot(i, state) {
        const heap = await cdp.send("Runtime.getHeapUsage");
        const dom = await cdp.send("Memory.getDOMCounters");
        const info = (await host.send("SystemInfo.getProcessInfo")).processInfo;
        const rss = info.map(({ id, type }) => {
          try {
            return [
              type,
              Number(
                readFileSync("/proc/" + id + "/status", "utf8").match(
                  /VmRSS:\s+(\d+)/,
                )[1],
              ) * 1024,
            ];
          } catch {
            return [type, 0];
          }
        });
        record.samples.push({
          i,
          state,
          heap,
          dom,
          rss,
          workers: page.workers().length,
        });
      }
      for (let i = 0; i < rounds; i++) {
        const before = performance.now();
        await page.evaluate(() => window.trial());
        record.times.push(performance.now() - before);
        if (i === 0 || (i + 1) % 50 === 0) {
          await snapshot(i + 1, "running");
          console.log(mode, i + 1);
        }
      }
      await page.evaluate(() => window.release());
      await delay(1500);
      await snapshot(rounds, "idle");
      await cdp.send("HeapProfiler.collectGarbage");
      await delay(1000);
      await snapshot(rounds, "gc");
      await page.goto("about:blank");
      await delay(1000);
      await snapshot(rounds, "unloaded");
      record.status = "PASS";
    } finally {
      await ctx.close();
    }
  }
} finally {
  await server.close();
  writeFileSync(
    process.argv[3] || "results/retention.json",
    JSON.stringify(report, null, 2),
  );
}
