import { chromium, firefox, webkit } from "playwright";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { cpus, platform, release } from "node:os";
import assert from "node:assert/strict";

const cycles = Number(process.argv[2] ?? 5);
assert(
  Number.isInteger(cycles) && cycles >= 1 && cycles <= 30,
  "Use 1–30 cycles",
);
const bundle = readFileSync("lib/index.js");
const report = {
  revision: execFileSync("git", ["rev-parse", "HEAD"], {
    encoding: "utf8",
  }).trim(),
  bundleSha256: createHash("sha256").update(bundle).digest("hex"),
  os: [platform(), release()],
  cpu: cpus()[0].model,
  cycles,
  runs: [],
};

// Runs in a fresh browser origin. Only the test sink's write completion is delayed.
async function install() {
  // Count page-owned callbacks only. Native browser timers are not visible here.
  const timers = new Set();
  for (const name of ["setTimeout", "setInterval"]) {
    const schedule = window[name].bind(window);
    window[name] = (call, ...args) => {
      const id = schedule(
        (...values) => {
          if (name === "setTimeout") timers.delete(id);
          call(...values);
        },
        ...args,
      );
      timers.add(id);
      return id;
    };
  }
  for (const name of ["clearTimeout", "clearInterval"]) {
    const clear = window[name].bind(window);
    window[name] = (id) => {
      timers.delete(id);
      clear(id);
    };
  }
  const { createFileStorage } = await import("/lib.js");
  const namespace = "hydra-shock";
  const now = () => performance.now();
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const ok = (value, message) => {
    if (!value) throw Error(message);
  };
  const gate = () => {
    let release;
    const wait = new Promise((resolve) => {
      release = resolve;
    });
    return { wait, release };
  };
  const check = async (blob, n, marker) => {
    const data = new Uint8Array(await blob.arrayBuffer());
    ok(
      data.length === n && data.every((b) => b === marker),
      "Wrong payload " + marker,
    );
  };
  const rejectAbort = (p) =>
    p.then(
      () => {
        throw Error("Cancellation published");
      },
      (e) => ok(e.code === "ABORTED", "Wrong error " + e),
    );
  const pending = async (n) => {
    for (let i = 0; i < 500; i++) {
      const locks = await navigator.locks.query();
      if (locks.pending.length >= n) return locks.pending.length;
      await sleep(10);
    }
    throw Error("Did not observe " + n + " queued operations");
  };
  const failures = [];
  window.addEventListener("unhandledrejection", (e) =>
    failures.push(String(e.reason)),
  );
  async function burst(s, width) {
    const start = now();
    const latency = await Promise.all(
      Array.from({ length: width }, async (_, i) => {
        const key = "job-" + i;
        const n = i % 2 ? 262145 : 4096;
        const t = now();
        const entry = await s.save(key, new Uint8Array(n).fill(i + 1), {
          expectedVersion: null,
        });
        await check(await s.get(entry), n, i + 1);
        ok(
          await s.remove(key, { expectedVersion: entry.version }),
          "Missing " + key,
        );
        return now() - t;
      }),
    );
    latency.sort((a, b) => a - b);
    return {
      width,
      ms: now() - start,
      p95: latency[Math.ceil(width * 0.95) - 1],
      max: latency.at(-1),
    };
  }

  window.runShock = async (width) => {
    const s = await createFileStorage({ namespace });
    const metrics = {};
    metrics.baseline = await burst(s, 8);
    const old = await s.save("hot", new Uint8Array(262145).fill(17));
    const proto = FileSystemWritableFileStream.prototype;
    const original = proto.write;
    const blocked = gate(),
      resume = gate(),
      starved = gate();
    let requests = 0,
      acks = 0,
      lead = 0,
      cancels = 0,
      ticks = 0,
      lag = 0;
    let previous = now();
    const heartbeat = setInterval(() => {
      const t = now();
      lag = Math.max(lag, t - previous);
      previous = t;
      ticks++;
    }, 20);
    try {
      // A withholds its next chunk indefinitely, including during queue cancellation.
      const controller = new AbortController();
      const stalled = new ReadableStream(
        {
          start(c) {
            c.enqueue(Uint8Array.of(71));
          },
          pull() {
            starved.release();
            return new Promise(() => {});
          },
          cancel() {
            cancels++;
          },
        },
        { highWaterMark: 0 },
      );
      const writing = rejectAbort(
        s.save("hot", stalled, { signal: controller.signal }),
      );
      await Promise.race([starved.wait, writing]);
      const cancelQueue = new AbortController();
      const queue = Array.from({ length: width }, () =>
        rejectAbort(
          s.save("hot", Uint8Array.of(33), { signal: cancelQueue.signal }),
        ),
      );
      metrics.queued = await pending(width);

      // B provides one chunk only on explicit demand. Gate the third write.
      let pauseStart;
      proto.write = async function (chunk) {
        if (chunk.byteLength !== 65536) return original.call(this, chunk);
        if (acks === 2) {
          pauseStart = now();
          blocked.release();
          await resume.wait;
        } else await sleep(4);
        await original.call(this, chunk);
        acks++;
      };
      const source = new ReadableStream(
        {
          async pull(c) {
            if (requests % 4 === 0) await sleep(12);
            lead = Math.max(lead, ++requests - acks);
            c.enqueue(new Uint8Array(65536).fill(requests));
            if (requests === 16) c.close();
          },
        },
        { highWaterMark: 0 },
      );
      const delayed = s.save("slow", source, { size: 16 * 65536 });
      await Promise.race([blocked.wait, delayed]);
      // Hold B at least one second, and until all independent writes finish.
      const minimum = sleep(1000);
      const t = now();
      cancelQueue.abort();
      await Promise.all(queue);
      metrics.abortQueueMs = now() - t;
      await check(await s.get(old), 262145, 17);
      metrics.duringPause = await burst(s, width);
      await minimum;
      ok(requests === 3 && acks === 2, "Unbounded source");
      metrics.pauseMs = now() - pauseStart;
      resume.release();
      const cancelStart = now();
      controller.abort();
      await writing;
      metrics.abortProducerMs = now() - cancelStart;
      ok(cancels === 1 && !stalled.locked, "Producer not released");
      await check(await s.get(old), 262145, 17);
      const slow = await delayed;
      ok(!source.locked && acks === 16 && lead === 1, "Stream imbalance");
      const bytes = new Uint8Array(await (await s.get(slow)).arrayBuffer());
      ok(
        bytes.length === 16 * 65536 &&
          bytes.every((b, i) => b === 1 + Math.floor(i / 65536)),
        "Out of order",
      );
      metrics.stream = { requests, acks, lead, cancels };

      // An open read blocks replacement. Cancel a waiting publisher, then commit a retry.
      const reading = gate(),
        releaseRead = gate();
      const held = s.withFile(old, async (blob) => {
        reading.release();
        await releaseRead.wait;
        await check(blob, 262145, 17);
      });
      await reading.wait;
      const abortPublish = new AbortController();
      const first = rejectAbort(
        s.save("hot", new Uint8Array(262145).fill(99), {
          signal: abortPublish.signal,
        }),
      );
      await pending(1);
      abortPublish.abort();
      await first;
      const retry = s.save("hot", Uint8Array.of(7), {
        expectedVersion: old.version,
      });
      await pending(1);
      releaseRead.release();
      await held;
      await check(await s.get(await retry), 1, 7);
      ok((await s.remove("hot")) && (await s.remove("slow")), "Cleanup failed");
      metrics.recovered = await burst(s, 8);
      ok((await s.list()).length === 0, "Catalog residue");
    } finally {
      proto.write = original;
      clearInterval(heartbeat);
      resume.release();
    }
    metrics.heartbeat = { ticks, maxGapMs: lag };
    ok(ticks > 0, "No heartbeat");
    await s.close();
    const { held, pending: queued } = await navigator.locks.query();
    const dir = await (
      await navigator.storage.getDirectory()
    ).getDirectoryHandle("hydra-files-v1-" + namespace);
    const remaining = [];
    for await (const k of dir.keys()) remaining.push(k);
    ok(
      !remaining.length && !held.length && !queued.length,
      "Leaks " + JSON.stringify({ remaining, held, queued }),
    );
    await sleep(25);
    ok(!failures.length, "Unhandled " + failures.join(" "));
    metrics.idle = {
      timers: timers.size,
      held: held.length,
      queued: queued.length,
      opfsItems: remaining.length,
    };
    ok(!timers.size, "Leaked page timer");
    return metrics;
  };
}

for (const [name, engine] of Object.entries({ chromium, firefox, webkit })) {
  const run = { name, status: "FAIL", samples: [], errors: [] };
  report.runs.push(run);
  let ctx;
  try {
    ctx = await engine.launchPersistentContext("");
    run.browser = ctx.browser().version();
    const page = await ctx.newPage();
    page.on("pageerror", (e) => run.errors.push(String(e)));
    await page.route("http://localhost/**", (r) =>
      r.fulfill(
        r.request().url().endsWith("/lib.js")
          ? { body: bundle, contentType: "text/javascript" }
          : { body: "<!doctype html>", contentType: "text/html" },
      ),
    );
    await page.goto("http://localhost/");
    await page.evaluate(install);
    for (let i = 0; i < cycles; i++) {
      const width = [64, 16, 32][i % 3];
      let timer;
      try {
        const sample = await Promise.race([
          page.evaluate((w) => window.runShock(w), width),
          new Promise((_, reject) => {
            timer = setTimeout(() => reject(Error("60s watchdog")), 60000);
          }),
        ]);
        sample.workers = page.workers().length;
        run.samples.push(sample);
        assert.equal(sample.workers, 0);
        assert.deepEqual(run.errors, []);
        console.log(
          name,
          i + 1,
          "peak",
          width,
          "paused",
          Math.round(sample.pauseMs),
          "ms",
        );
      } finally {
        clearTimeout(timer);
      }
    }
    run.status = "PASS";
  } catch (e) {
    run.errors.push(String(e));
    console.error(name, e);
    process.exitCode = 1;
  } finally {
    await ctx?.close();
    writeFileSync(
      process.argv[3] ?? "results/shock.local",
      JSON.stringify(report, null, 2) + "\n",
    );
  }
}
