import { chromium, firefox, webkit } from "playwright";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
const seed = Number(process.argv[2] ?? 47291),
  count = Number(process.argv[3] ?? 500);
assert(
  Number.isSafeInteger(seed) &&
    Number.isSafeInteger(count) &&
    count > 0 &&
    count <= 100000,
);
const body = readFileSync("lib/index.js");
const report = {
  revision: execFileSync("git", ["rev-parse", "HEAD"], {
    encoding: "utf8",
  }).trim(),
  hash: createHash("sha256").update(body).digest("hex"),
  seed,
  count,
  runs: [],
};
async function run({ seed, count }) {
  const { createFileStorage } = await import("/lib.js");
  let state = seed;
  const next = (n) => {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return Math.floor((state * n) / 2 ** 32);
  };
  const eq = (x, y) => {
    if (x !== y) throw Error("expected " + y + " got " + x);
  };
  const codes = {};
  async function reject(job, want) {
    try {
      await job;
    } catch (e) {
      eq(e.name, "StorageError");
      if (e.code !== want)
        throw Error(
          "expected " + want + " got " + e.code + ", " + String(e.cause),
        );
      codes[want] = (codes[want] || 0) + 1;
      return;
    }
    throw Error("missing " + want);
  }
  const config = { namespace: "chaos" };
  let s = await createFileStorage(config);
  const invalid = [
    null,
    undefined,
    NaN,
    {},
    -1,
    [],
    "",
    "\u0000",
    "x".repeat(1025),
    String.fromCharCode(0xd800),
    Symbol("key"),
    1n,
    Infinity,
    new Number(3),
    () => false,
  ];
  const keys = [
    "",
    "🐉",
    "𐐀",
    "constructor",
    "__proto__",
    "then",
    "a/b",
    "a:b",
    "a\\b",
    "..",
    "\u202e",
    "é",
    "e\u0301",
    " ".repeat(1024),
  ];
  const reference = new Map();
  let previous,
    checked = 0,
    opens = 1;
  const operations = Array(12).fill(0);
  async function read(key) {
    const item = reference.get(key);
    if (!item) return reject(s.get(key), "NOT_FOUND");
    const array = new Uint8Array(await (await s.get(item.e)).arrayBuffer());
    eq(array.length, item.bytes.length);
    for (let j = 0; j < array.length; j++) eq(array[j], item.bytes[j]);
    eq(await s.verify(key), true);
    checked += array.length;
  }
  for (let step = 0; step < count; step++) {
    const op = next(12),
      k = keys[1 + next(keys.length - 1)],
      bad = invalid[next(invalid.length)];
    const old = reference.get(k);
    operations[op]++;
    try {
      await Promise.all(
        [
          s.get(bad),
          s.remove(bad),
          s.save(bad, new Blob()),
          s.save(k, bad),
          s.verify(bad),
        ].map((job) => reject(job, "INVALID")),
      );
      if (op < 5) {
        const n = [0, 1, 7, 4096, 65537, 262143, 262144, 262145][next(8)];
        const raw = new Uint8Array(n + 3);
        raw.fill(next(255));
        raw[1] = step;
        raw[n] = step >>> 8;
        const bytes = raw.subarray(1, 1 + n);
        let input = bytes;
        if (op === 1) input = new Blob([bytes]);
        if (op === 2) input = new File([bytes], "../x");
        if (op === 3) {
          const split = next(n + 1);
          input = new ReadableStream({
            start(c) {
              c.enqueue(bytes.subarray(0, split));
              c.enqueue(bytes.subarray(split));
              c.close();
            },
          });
        }
        const e = await s.save(k, input, {
          size: n,
          requiresRandomAccess: op === 4,
          expectedVersion: old?.e.version ?? null,
        });
        eq(e.backend, op >= 3 || n > 262144 ? "opfs" : "indexeddb");
        if (old) previous = old.e;
        reference.set(k, { bytes, e });
      } else if (op === 5) {
        eq(await s.remove(k), reference.delete(k));
      } else if (op === 6) {
        await reject(
          s.save(k, new Blob([]), { expectedVersion: "wrong" }),
          "CONFLICT",
        );
      } else if (op === 7) {
        const ac = new AbortController();
        ac.abort(Symbol("cancel"));
        await reject(s.save(k, new Blob([]), { signal: ac.signal }), "ABORTED");
      } else if (op === 8) {
        await reject(
          s.save(
            k,
            new ReadableStream({
              start(c) {
                c.enqueue(new Uint8Array(13));
                c.error(Error("broken"));
              },
            }),
          ),
          "IO",
        );
      } else if (op === 9 && step % 4 === 0) {
        await s.close();
        await reject(s.list(), "CLOSED");
        s = await createFileStorage(config);
        opens++;
      } else if (op === 10 && previous) {
        await reject(
          s.get(previous),
          reference.has(previous.key) ? "CONFLICT" : "NOT_FOUND",
        );
      }
      const all = await s.list();
      eq(all.length, reference.size);
      for (const e of all) eq(e.version, reference.get(e.key)?.e.version);
      await read(k);
    } catch (e) {
      throw Error(
        JSON.stringify({
          step,
          op,
          seed,
          k: k.slice(0, 10),
          bad: typeof bad,
          error: String(e),
        }),
      );
    }
  }
  for (const k of reference.keys()) {
    await read(k);
    await s.remove(k);
  }
  eq((await s.list()).length, 0);
  await s.close();
  const locks = await navigator.locks.query();
  eq(locks.held.length + locks.pending.length, 0);
  const folder = await (
    await navigator.storage.getDirectory()
  ).getDirectoryHandle("hydra-files-v1-chaos");
  for await (const file of folder.keys()) throw Error("orphan " + file);
  return { operations, codes, checked, opens };
}
for (const [name, b] of Object.entries({ chromium, firefox, webkit })) {
  const ctx = await b.launchPersistentContext("");
  try {
    const errors = [];
    const page = await ctx.newPage();
    page.on("pageerror", (e) => errors.push(String(e)));
    await page.route("**/*", (r) =>
      r.fulfill(
        r.request().url().endsWith("lib.js")
          ? { body, contentType: "text/javascript" }
          : { body: "<!doctype html>", contentType: "text/html" },
      ),
    );
    await page.goto("http://localhost:4250/");
    let timer;
    const result = await Promise.race([
      page.evaluate(run, { seed, count }),
      new Promise(
        (_, no) =>
          (timer = setTimeout(() => no(Error("timeout")), 60000 + count * 250)),
      ),
    ]).finally(() => clearTimeout(timer));
    assert.deepEqual(errors, []);
    report.runs.push({
      name,
      version: ctx.browser().version(),
      ...result,
      errors,
    });
    console.error(name, result);
  } finally {
    await ctx.close();
  }
}
console.log(JSON.stringify(report, null, 2));
