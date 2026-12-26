import { chromium } from "playwright";
import { statfsSync } from "node:fs";
import { tmpdir } from "node:os";
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
assert.equal(process.argv[2], "--4gib", "Explicit --4gib required");
const size = 2 ** 32 + 4097;
const disk = statfsSync(tmpdir());
assert(disk.bavail * disk.bsize > 2 * size, "Insufficient disk reserve");
const ctx = await chromium.launchPersistentContext("");
try {
  const page = await ctx.newPage();
  await page.route("http://localhost/**", (r) =>
    r.fulfill(
      r.request().url().endsWith("lib.js")
        ? { path: "lib/index.js", contentType: "text/javascript" }
        : { body: "<!doctype html>", contentType: "text/html" },
    ),
  );
  await page.goto("http://localhost/");
  const result = await page.evaluate(async (size) => {
    const { quota, usage } = await navigator.storage.estimate();
    if (!quota || quota - (usage ?? 0) < 2 * size)
      throw Error("Insufficient quota reserve");
    const { createFileStorage } = await import("/lib.js");
    const config = { namespace: "large" };
    const first = await createFileStorage(config);
    const chunk = 4 * 1024 * 1024;
    let sent = 0;
    function fill(data, block) {
      let x = block + 1;
      const words = new Uint32Array(data.buffer, 0, data.length >>> 2);
      for (let j = 0; j < words.length; j++)
        words[j] = x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
      if (data.length % 4) data.fill(block % 251, words.byteLength);
    }
    const start = performance.now();
    const input = new ReadableStream(
      {
        pull(controller) {
          const data = new Uint8Array(Math.min(size - sent, chunk));
          fill(data, sent / chunk);
          controller.enqueue(data);
          sent += data.length;
          if (sent === size) controller.close();
        },
      },
      { highWaterMark: 0 },
    );
    const entry = await first.save("weights", input, { size });
    await first.close();
    const saved = performance.now();
    if (entry.backend !== "opfs" || entry.size !== size)
      throw Error("Incorrect publication");
    const second = await createFileStorage(config);
    let verified = 0;
    await second.withFile(entry, async (blob) => {
      for (let offset = 0; offset < size; offset += chunk) {
        const end = Math.min(offset + chunk, size);
        const bytes = new Uint8Array(
          await blob.slice(offset, end).arrayBuffer(),
        );
        if (bytes.length !== end - offset) throw Error("short read");
        const expected = new Uint8Array(bytes.length);
        fill(expected, offset / chunk);
        for (let i = 0; i < bytes.length; i++)
          if (bytes[i] !== expected[i]) throw Error("byte " + (offset + i));
        verified += bytes.length;
      }
    });
    const checked = performance.now();
    if (!(await second.verify(entry))) throw Error("verification");
    const scanned = performance.now();
    if (
      verified !== size ||
      !(await second.remove("weights")) ||
      (await second.list()).length
    )
      throw Error("cleanup");
    await second.close();
    return {
      size,
      chunk,
      verified,
      quota,
      saveWithGenerationMs: saved - start,
      reopenWithVerificationMs: checked - saved,
      checksumMs: scanned - checked,
    };
  }, size);
  console.log(
    JSON.stringify(
      {
        status: "PASS",
        revision: execFileSync("git", ["rev-parse", "HEAD"], {
          encoding: "utf8",
        }).trim(),
        browser: ctx.browser().version(),
        ...result,
      },
      null,
      2,
    ),
  );
} finally {
  await ctx.close();
}
