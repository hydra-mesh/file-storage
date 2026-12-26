import { chromium } from "playwright";
import { createServer } from "vite";
import { readFileSync, appendFileSync, statfsSync } from "node:fs";
import { execSync } from "node:child_process";
import { cpus, platform, release, tmpdir } from "node:os";
const server = await createServer({
  server: { port: 5198, watch: null, hmr: false, strictPort: true },
});
await server.listen();
const ctx = await chromium.launchPersistentContext("");
try {
  const page = await ctx.newPage();
  await page.goto("http://localhost:5198/file-storage/");
  const cdp = await ctx.browser().newBrowserCDPSession();
  const snapshot = async () => {
    const processes = (await cdp.send("SystemInfo.getProcessInfo")).processInfo;
    const rss = processes.reduce((sum, { id }) => {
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
    return { rss, cpu: processes.reduce((sum, p) => sum + p.cpuTime, 0) };
  };
  for (const gib of [1, 2, 4, 8, 16]) {
    const fs = statfsSync(tmpdir());
    const free = fs.bavail * fs.bsize;
    if (free < 2 * (gib * 2 ** 30 + 2 ** 20)) {
      appendFileSync(
        process.argv[2] || "results/boundary.jsonl",
        JSON.stringify({
          gib,
          size: gib * 2 ** 30 + 4097,
          status: "BLOCKED",
          free,
          reason: "physical disk reserve",
          revision: execSync("git rev-parse HEAD").toString().trim(),
        }) + "\n",
      );
      continue;
    }
    const start = await snapshot();
    let peak = start.rss,
      n = 0,
      gcEvents = 0,
      gcUs = 0;
    const trace = ({ value }) => {
      for (const e of value)
        if (["MinorGC", "MajorGC"].includes(e.name) && e.ph === "X") {
          gcEvents++;
          gcUs += e.dur;
        }
    };
    cdp.on("Tracing.dataCollected", trace);
    await cdp.send("Tracing.start", {
      categories: "devtools.timeline",
      transferMode: "ReportEvents",
    });
    const timer = setInterval(async () => {
      peak = Math.max(peak, (await snapshot()).rss);
      n++;
    }, 100);
    const result = await page.evaluate(
      (gib) =>
        new Promise((resolve, reject) => {
          const worker = new Worker("/file-storage/scripts/boundary.ts", {
            type: "module",
          });
          worker.onmessage = (e) => {
            worker.terminate();
            resolve(e.data);
          };
          worker.onerror = (e) => reject(Error(e.message));
          worker.postMessage(gib);
        }),
      gib,
    );
    clearInterval(timer);
    const end = await snapshot();
    const complete = new Promise((resolve) =>
      cdp.once("Tracing.tracingComplete", resolve),
    );
    await cdp.send("Tracing.end");
    await complete;
    cdp.off("Tracing.dataCollected", trace);
    const record = {
      gib,
      free,
      revision: execSync("git rev-parse HEAD").toString().trim(),
      browser: ctx.browser().version(),
      cpu: cpus()[0].model,
      os: [platform(), release()],
      start,
      end,
      peak,
      n,
      gcEvents,
      gcUs,
      ...result,
    };
    console.log(gib, record.status, record.error, n);
    appendFileSync(
      process.argv[2] || "results/boundary.jsonl",
      JSON.stringify(record) + "\n",
    );
  }
} finally {
  await ctx.close();
  await server.close();
}
