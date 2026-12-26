import { chromium } from "playwright";
import { readFileSync, appendFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";

const seconds = Number(process.argv[2]);
assert(Number.isInteger(seconds) && seconds >= 5 && seconds <= 28800);
const output = process.argv[3] || "heap.jsonl";
const bundle = readFileSync("lib/index.js");
function log(row) {
  const line = JSON.stringify({ utc: new Date().toISOString(), ...row });
  appendFileSync(output, line + "\n");
  console.log(line);
}
const ctx = await chromium.launchPersistentContext("");
const errors = [];
try {
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("crash", () => errors.push("crash"));
  await page.route("**/*", (r) =>
    r.fulfill(
      r.request().url().endsWith("lib.js")
        ? { body: bundle, contentType: "text/javascript" }
        : { body: "<!doctype html>", contentType: "text/html" },
    ),
  );
  await page.goto("http://localhost:4215/");
  const cdp = await ctx.newCDPSession(page);
  log({
    platform: process.platform,
    version: ctx.browser().version(),
    seconds,
    bundle: createHash("sha256").update(bundle).digest("hex"),
  });
  await page.evaluate(async () => {
    const { createFileStorage } = await import("/lib.js");
    const s = await createFileStorage({ namespace: "duration" });
    let seq = 0;
    window.finish = () => s.close();
    async function cycle() {
      const i = seq++,
        value = i % 251;
      const n = [32768, 262145, 4096, 524288][i % 4];
      const data = new Uint8Array(n).fill(value);
      const stream = i % 4 === 3;
      const input = stream
        ? new ReadableStream({
            start(c) {
              c.enqueue(data.subarray(0, n / 2));
              c.enqueue(data.subarray(n / 2));
              c.close();
            },
          })
        : data;
      const key = "asset-" + (i % 7);
      const e = await s.save(key, input, { size: n, expectedVersion: null });
      if (e.backend !== (n <= 262144 ? "indexeddb" : "opfs"))
        throw Error("routing");
      await s.withFile(e, async (blob) => {
        const bytes = new Uint8Array(await blob.arrayBuffer());
        if (bytes.length !== n || !bytes.every((x) => x === value))
          throw Error("content");
      });
      if (i % 11 === 0) await s.verify(e);
      if (!(await s.remove(key, { expectedVersion: e.version })))
        throw Error("delete");
    }
    window.batch = async (ms) => {
      const t = performance.now(),
        latencies = [];
      do {
        const tick = performance.now();
        await cycle();
        latencies.push(performance.now() - tick);
        const delay = Math.min(t + ms, tick + 200) - performance.now();
        if (delay > 0) await new Promise((r) => setTimeout(r, delay));
      } while (performance.now() - t < ms - 2);
      if ((await s.list()).length) throw Error("unreleased entry");
      const locks = await navigator.locks.query();
      if (locks.held.length || locks.pending.length) throw Error("lock");
      latencies.sort((a, b) => a - b);
      return {
        cycles: seq,
        p95ms: latencies[Math.ceil(latencies.length * 0.95) - 1],
        originBytes: (await navigator.storage.estimate()).usage,
      };
    };
  });
  const start = performance.now(),
    end = start + seconds * 1000;
  const elapsed = () => Math.round((performance.now() - start) / 1000);
  let count = 0;
  const samples = [];
  while (performance.now() < end) {
    const watchdog = setTimeout(() => {
      log({ failure: "stalled", elapsed: elapsed() });
      process.exit(1);
    }, 150000);
    const ms = Math.min(
      count ? 59000 : 3000,
      Math.max(1, end - performance.now()),
    );
    const stats = await page.evaluate((ms) => window.batch(ms), ms);
    const before = await cdp.send("Runtime.getHeapUsage");
    await sleep(500);
    await cdp.send("HeapProfiler.collectGarbage");
    await cdp.send("HeapProfiler.collectGarbage");
    const after = await cdp.send("Runtime.getHeapUsage");
    const counters = await cdp.send("Memory.getDOMCounters");
    assert.deepEqual(errors, []);
    const row = {
      elapsed: elapsed(),
      ...stats,
      beforeBytes: before.usedSize,
      heapBytes: after.usedSize,
      buffers: after.backingStorageSize,
      embedder: after.embedderHeapUsedSize,
      ...counters,
    };
    samples.push(row);
    log(row);
    count++;
    clearTimeout(watchdog);
  }
  await page.evaluate(() => window.finish());
  assert.deepEqual(errors, []);
  const steady = samples.filter((x) => x.elapsed >= 900);
  const median = (rows) =>
    rows.map((x) => x.heapBytes).sort((a, b) => a - b)[
      Math.floor(rows.length / 2)
    ];
  const summary = {
    elapsed: elapsed(),
    cycles: samples.at(-1).cycles,
    samples: count,
    integrity: "PASS",
  };
  if (steady.length >= 30) {
    summary.firstMedian = median(steady.slice(0, 15));
    summary.lastMedian = median(steady.slice(-15));
    const mean = steady.reduce((a, x) => a + x.elapsed, 0) / steady.length;
    summary.heapBytesPerHour = Math.round(
      (3600 *
        steady.reduce((a, x) => a + (x.elapsed - mean) * x.heapBytes, 0)) /
        steady.reduce((a, x) => a + (x.elapsed - mean) ** 2, 0),
    );
  }
  log(summary);
} catch (e) {
  log({ failure: String(e), errors });
  throw e;
} finally {
  await ctx.close();
}
