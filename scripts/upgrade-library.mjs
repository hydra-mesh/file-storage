// Dual-client compatibility with the last shipped tarball on the same origin.
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { chromium, firefox, webkit } from "playwright";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
const old = readFileSync(process.argv[2]);
const current = readFileSync("lib/index.js");
const hash = (x) => createHash("sha256").update(x).digest("hex");
assert.equal(
  hash(old),
  "26f24ac279d35ea6427ff64d3e8e3591650ce1adef97238d10027154061057dc",
);
const report = {
  revision: execFileSync("git", ["rev-parse", "HEAD"], {
    encoding: "utf8",
  }).trim(),
  current: hash(current),
  old: hash(old),
  runs: [],
};
for (const [engine, b] of Object.entries({ chromium, firefox, webkit })) {
  const ctx = await b.launchPersistentContext("");
  try {
    const errors = [];
    await ctx.route("**/*", (route) => {
      const file = new URL(route.request().url()).pathname;
      return route.fulfill(
        file.endsWith(".js")
          ? {
              body: file === "/old.js" ? old : current,
              contentType: "text/javascript",
            }
          : { body: "<!doctype html>", contentType: "text/html" },
      );
    });
    async function tab(version) {
      const page = await ctx.newPage();
      page.on("pageerror", (e) => errors.push(String(e)));
      await page.goto("http://localhost:4217/");
      await page.evaluate(async (version) => {
        const { createFileStorage } = await import("/" + version + ".js");
        window.s = await createFileStorage({ namespace: "upgrade" });
        window.write = (key, text, expectedVersion, requiresRandomAccess) =>
          s.save(key, new Blob([text]), {
            expectedVersion,
            requiresRandomAccess,
          });
        window.read = async (key) => (await s.get(key)).text();
      }, version);
      return page;
    }
    const a = await tab("old");
    const original = await a.evaluate(() =>
      Promise.all([
        write("model", "old", null, true),
        write("notes", "a", null, false),
      ]),
    );
    const c = await tab("new");
    for (const e of original) {
      assert.equal(
        await c.evaluate((e) => read(e), e),
        e.key === "model" ? "old" : "a",
      );
      assert.equal(
        await c.evaluate((e) => s.verify(e).catch((e) => e.code), e),
        "UNSUPPORTED",
      );
    }
    const updated = await c.evaluate(
      (v) => write("model", "new", v, true),
      original[0].version,
    );
    assert.equal(await a.evaluate((e) => read(e), updated), "new");
    const rollback = await tab("old");
    assert.equal(await rollback.evaluate((e) => read(e), updated), "new");
    const reverted = await rollback.evaluate(
      (e) => write("model", "rollback", e.version, false),
      updated,
    );
    assert.equal(await c.evaluate((e) => read(e), reverted), "rollback");
    assert.equal(
      await c.evaluate((e) => s.verify(e).catch((e) => e.code), reverted),
      "UNSUPPORTED",
    );
    const mixed = [];
    for (const n of [12, 1024]) {
      const key = "x".repeat(n);
      const prepared = await a.evaluate(async (key) => {
        try {
          const initial = await write(key, "initial", null, false);
          let resume, started;
          const gate = new Promise((r) => (resume = r));
          const paused = new Promise((r) => (started = r));
          window.resume = resume;
          window.save = s.save(
            key,
            new ReadableStream(
              {
                async pull(controller) {
                  started();
                  await gate;
                  controller.enqueue(new TextEncoder().encode("winner"));
                  controller.close();
                },
              },
              { highWaterMark: 0 },
            ),
            { expectedVersion: initial.version },
          );
          await paused;
          return initial.version;
        } catch (e) {
          if (e.cause?.name === "NotSupportedError") return null;
          throw e;
        }
      }, key);
      if (!prepared) {
        assert.equal(engine, "webkit");
        assert.equal(n, 1024);
        mixed.push("legacy key unsupported");
        continue;
      }
      await c.evaluate(
        ({ key, prepared }) => {
          window.pending = write(key, "loser", prepared, false).then(
            () => "second commit",
            (e) => e.code,
          );
        },
        { key, prepared },
      );
      await c.waitForFunction(
        async () =>
          (await navigator.locks.query()).pending.length > 0 ||
          (await Promise.race([window.pending, Promise.resolve(false)])),
        null,
        { timeout: 5000 },
      );
      await a.evaluate(async () => {
        window.resume();
        await window.save;
      });
      const result = await c.evaluate(() => window.pending);
      mixed.push(result);
      assert.equal(await c.evaluate((key) => read(key), key), "winner");
      await c.evaluate((key) => s.remove(key), key);
    }
    await c.evaluate(async () => {
      await s.remove("model");
      await s.remove("notes");
    });
    assert.equal(
      await rollback.evaluate(async () => (await s.list()).length),
      0,
    );
    for (const p of [a, c, rollback]) await p.evaluate(() => s.close());
    assert.deepEqual(errors, []);
    report.runs.push({
      engine,
      browser: ctx.browser().version(),
      mixed,
      errors,
    });
    console.error(engine, mixed);
    if (
      mixed.some((row) => !["CONFLICT", "legacy key unsupported"].includes(row))
    )
      process.exitCode = 1;
  } finally {
    await ctx.close();
  }
}
console.log(JSON.stringify(report, null, 2));
