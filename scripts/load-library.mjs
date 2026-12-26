import { chromium } from "playwright";
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { platform, release, cpus } from "node:os";
import assert from "node:assert/strict";

const duration = Number(process.argv[2] ?? 300);
if (!Number.isInteger(duration) || duration < 6 || duration > 3600)
  throw new Error("Specify 6–3600 soak seconds");
const output = process.argv[3] ?? "results/local-library-load.local";
const report = {
  status: "FAIL",
  revision: execFileSync("git", ["rev-parse", "HEAD"], {
    encoding: "utf8",
  }).trim(),
  os: [platform(), release()],
  cpu: cpus()[0].model,
  soakSeconds: duration,
  phases: [],
  pageErrors: [],
};
const ctx = await chromium.launchPersistentContext("");
const page = await ctx.newPage();
const cdp = await ctx.newCDPSession(page);
report.browser = ctx.browser().version();
page.on("pageerror", (e) => report.pageErrors.push(String(e)));

// The test page has no other code or persistent data on this origin.
async function install() {
  await page.goto("http://localhost/");
  await page.evaluate(async () => {
    const { createFileStorage } = await import("/lib.js");
    const storage = await createFileStorage({ namespace: "hydra-load" });
    let sequence = 0;
    async function cycle() {
      const id = ++sequence;
      const key = "file-" + id;
      const bytes = new Uint8Array(id % 2 ? 32768 : 262145);
      bytes.fill(id % 251);
      new DataView(bytes.buffer).setUint32(0, id);
      const start = performance.now();
      await storage.save(key, bytes);
      const read = new Uint8Array(await (await storage.get(key)).arrayBuffer());
      if (read.length !== bytes.length) throw Error(key + " length");
      for (let i = 0; i < read.length; i++)
        if (read[i] !== bytes[i]) throw Error(key + " byte " + i);
      await storage.remove(key);
      return performance.now() - start;
    }
    window.runBatch = async ({ width, ms }) => {
      const durations = [];
      const start = performance.now();
      let waves = 0;
      do {
        durations.push(
          ...(await Promise.all(Array.from({ length: width }, cycle))),
        );
        waves++;
      } while (performance.now() - start < ms);
      const elapsedMs = performance.now() - start;
      if ((await storage.list()).length) throw Error("nonempty catalog");
      const { pending, held } = await navigator.locks.query();
      durations.sort((a, b) => a - b);
      return {
        elapsedMs,
        waves,
        cycles: durations.length,
        perSecond: (1000 * durations.length) / elapsedMs,
        p50: durations[Math.ceil(durations.length * 0.5) - 1],
        p95: durations[Math.ceil(durations.length * 0.95) - 1],
        maxMs: durations.at(-1),
        pending: pending.length,
        held: held.length,
      };
    };
    window.closeLibrary = async () => {
      const controller = new AbortController();
      controller.abort();
      let rejected = false;
      try {
        await storage.save("aborted", new Uint8Array(262145), {
          signal: controller.signal,
        });
      } catch (error) {
        if (error?.code !== "ABORTED") throw error;
        rejected = true;
      }
      if (!rejected || (await storage.list()).length)
        throw Error("abort failed");
      await cycle();
      await storage.close();
      const { pending, held } = await navigator.locks.query();
      async function countFiles(dir) {
        let n = 0;
        for await (const entry of dir.values())
          n += entry.kind === "file" ? 1 : await countFiles(entry);
        return n;
      }
      const opfsFiles = await countFiles(
        await navigator.storage.getDirectory(),
      );
      return { pending: pending.length, held: held.length, opfsFiles };
    };
    if ((await storage.list()).length) throw Error("unexpected files on open");
  });
}

// Only sample between windows. Forced collection is diagnostic, outside the timer.
async function snapshot() {
  await cdp.send("HeapProfiler.collectGarbage");
  const { usedSize, backingStorageSize } = await cdp.send(
    "Runtime.getHeapUsage",
  );
  const { jsEventListeners } = await cdp.send("Memory.getDOMCounters");
  return {
    usedSize,
    backingStorageSize,
    jsEventListeners,
    workers: page.workers().length,
  };
}

async function phase(name, width, ms = 0) {
  report.active = { name, width, ms };
  let timer;
  try {
    const sample = await Promise.race([
      page.evaluate((input) => window.runBatch(input), { width, ms }),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(Error("timeout " + name)), ms + 30000);
      }),
    ]);
    const result = { name, width, ...sample, ...(await snapshot()) };
    report.phases.push(result);
    console.log(
      name,
      width,
      sample.cycles,
      "cycles",
      Math.round(sample.p95),
      "ms p95",
    );
    assert.equal(sample.cycles, width * sample.waves);
    assert.equal(sample.pending, 0);
    assert.equal(sample.held, 0);
    assert.deepEqual(report.pageErrors, []);
    delete report.active;
    return result;
  } finally {
    clearTimeout(timer);
  }
}

async function closeLibrary() {
  const locks = await page.evaluate(() => window.closeLibrary());
  const stats = { ...locks, ...(await snapshot()) };
  assert.equal(locks.pending + locks.held + stats.workers + stats.opfsFiles, 0);
  return stats;
}

try {
  await page.route("http://localhost/", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: "<!doctype html><title>Hydra load</title>",
    }),
  );
  await page.route("http://localhost/lib.js", (route) =>
    route.fulfill({ contentType: "text/javascript", path: "lib/index.js" }),
  );
  await install();
  await phase("warmup", 2, 1000);
  const load = await phase("load", 2, 3000);
  await phase("spike", 20);
  let elapsed = 0;
  report.recoveryMs = null;
  for (let i = 0; i < 5; i++) {
    const p = await phase("recovery", 2, 1000);
    elapsed += p.elapsedMs;
    if (p.p95 <= load.p95 * 2 && p.perSecond >= load.perSecond / 2) {
      report.recoveryMs = elapsed;
      break;
    }
  }
  for (const width of [4, 8, 16, 32, 64]) {
    const p = await phase("stress", width, 1000);
    if (p.p95 >= 1000) break;
  }
  for (let i = 1; i <= 6; i++)
    await phase("soak-" + i, 2, (duration * 1000) / 6);
  report.closed = await closeLibrary();
  await install();
  await phase("restart", 2, 1000);
  report.restarted = await closeLibrary();
  assert.deepEqual(report.pageErrors, []);
  assert.notEqual(report.recoveryMs, null, "no recovery within five windows");
  report.status = "PASS";
} catch (error) {
  report.error = String(error);
  throw error;
} finally {
  await ctx.close();
  writeFileSync(output, JSON.stringify(report, null, 2) + "\n");
}
