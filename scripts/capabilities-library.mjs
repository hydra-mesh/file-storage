// Inject only into this disposable test realm. Do not mask errors from the recovered origin.
import { chromium, firefox, webkit } from "playwright";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
const body = readFileSync("lib/index.js");
const report = {
  revision: execFileSync("git", ["rev-parse", "HEAD"], {
    encoding: "utf8",
  }).trim(),
  bundle: createHash("sha256").update(body).digest("hex"),
  runs: [],
};
async function check() {
  const { createFileStorage } = await import("/lib.js");
  const rows = [];
  const ns = { namespace: "capability" };
  const open = (signal) => createFileStorage({ ...ns, signal });
  const db = await open();
  await db.save("old", new Blob(["safe"]), { requiresRandomAccess: true });
  await db.close();
  const root = await navigator.storage.getDirectory();
  const locks = navigator.locks;
  const cryptoAPI = crypto;
  const fail = (name) => {
    throw new DOMException("synthetic", name);
  };
  async function expect(work, want) {
    let store;
    try {
      store = await work();
    } catch (e) {
      if (e.name === "StorageError" && want.includes(e.code)) return e.code;
      throw Error("Unexpected " + String(e) + " code " + e.code);
    }
    await store?.close?.();
    throw Error("unexpected success");
  }
  async function healthy() {
    const s = await open();
    try {
      if ((await (await s.get("old")).text()) !== "safe")
        throw Error("old lost");
      const e = await s.save("new", new Uint8Array([5]));
      if (new Uint8Array(await (await s.get(e)).arrayBuffer())[0] !== 5)
        throw Error("wrong byte");
      await s.remove("new");
    } finally {
      await s.close();
    }
  }
  async function scenario(name, fn) {
    const row = { name };
    try {
      row.observed = await fn();
      await healthy();
      row.status = "PASS";
    } catch (e) {
      row.error = String(e);
      row.status = "FAIL";
    }
    rows.push(row);
  }
  const unsupported = ["UNSUPPORTED"],
    io = ["IO", "UNSUPPORTED"];
  for (const [target, key] of [
    [navigator, "storage"],
    [navigator, "locks"],
    [locks, "request"],
    [navigator.storage, "getDirectory"],
    [globalThis, "indexedDB"],
    [indexedDB, "open"],
    [cryptoAPI, "randomUUID"],
    [cryptoAPI, "subtle"],
    [globalThis, "File"],
    [globalThis, "Blob"],
    [globalThis, "ReadableStream"],
    [globalThis, "AbortSignal"],
    [FileSystemFileHandle.prototype, "createWritable"],
  ]) {
    await scenario("absent " + key, async () => {
      const saved = Object.getOwnPropertyDescriptor(target, key);
      try {
        Object.defineProperty(target, key, {
          configurable: true,
          value: undefined,
        });
        return await expect(open, unsupported);
      } finally {
        if (saved) Object.defineProperty(target, key, saved);
        else delete target[key];
      }
    });
  }
  for (const [target, key, name] of [
    [navigator, "storage", "SecurityError"],
    [navigator, "locks", "SecurityError"],
    [window, "indexedDB", "SecurityError"],
    [navigator.storage, "getDirectory", "NotAllowedError"],
    [indexedDB, "open", "InvalidStateError"],
    [FileSystemFileHandle.prototype, "createWritable", "UnknownError"],
    [cryptoAPI.subtle, "digest", "NotSupportedError"],
  ]) {
    await scenario(key + " " + name, async () => {
      const saved = Object.getOwnPropertyDescriptor(target, key);
      let s;
      if (key === "digest") s = await open();
      try {
        Object.defineProperty(target, key, {
          configurable: true,
          get: () => fail(name),
        });
        return await expect(
          s ? () => s.save("old", new Blob(["invalid"])) : open,
          io,
        );
      } finally {
        if (saved) Object.defineProperty(target, key, saved);
        else delete target[key];
        await s?.close();
      }
    });
  }
  await scenario("probe lock cancellation", () =>
    locks.request("hydra-files-v1-capability:probe", async () => {
      const ac = new AbortController();
      const operation = open(ac.signal);
      const timer = setTimeout(() => ac.abort(), 20);
      try {
        return await expect(
          () =>
            Promise.race([
              operation,
              new Promise((_, reject) =>
                setTimeout(() => reject(Error("blocked")), 1200),
              ),
            ]),
          ["ABORTED"],
        );
      } finally {
        clearTimeout(timer);
        operation.then(
          (s) => s.close(),
          () => {},
        );
      }
    }),
  );
  await scenario("deleted directory while open", async () => {
    const s = await open();
    try {
      await root.removeEntry("hydra-files-v1-capability", { recursive: true });
      const code = await expect(() => s.get("old"), ["CORRUPT"]);
      const old = (await s.list()).find((item) => item.key === "old");
      let created;
      try {
        created = await s.save("old", new Blob(["opfs"]), {
          requiresRandomAccess: true,
        });
      } catch (e) {
        if (e.name !== "StorageError" || !["IO", "CORRUPT"].includes(e.code))
          throw e;
        if (
          (await s.list()).find((item) => item.key === "old")?.version !==
          old.version
        )
          throw Error("old version changed");
      }
      if (created) {
        const reopened = await open();
        try {
          if ((await (await reopened.get(created)).text()) !== "opfs")
            throw Error("Lost acknowledged replacement");
        } finally {
          await reopened.close();
        }
      }
      await s.save("old", new Blob(["safe"]));
      return code;
    } finally {
      await s.close();
    }
  });
  await scenario("deleted database while open", async () => {
    const s = await open();
    try {
      const req = indexedDB.deleteDatabase("hydra-files-v1-capability");
      await new Promise((ok, no) => {
        req.onsuccess = ok;
        req.onerror = no;
        req.onblocked = no;
      });
      const code = await expect(() => s.list(), ["CLOSED", "IO"]);
      const fresh = await open();
      await expect(() => fresh.get("old"), ["NOT_FOUND"]);
      await fresh.save("old", new Blob(["safe"]));
      await fresh.close();
      return code;
    } finally {
      await s.close();
    }
  });
  return rows;
}
for (const [engine, b] of Object.entries({ chromium, firefox, webkit })) {
  const ctx = await b.launchPersistentContext("");
  try {
    const page = await ctx.newPage();
    const errors = [];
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
    const rows = await Promise.race([
      page.evaluate(check),
      new Promise(
        (_, no) =>
          (timer = setTimeout(() => no(Error("capability timeout")), 60000)),
      ),
    ]).finally(() => clearTimeout(timer));
    const failed = rows.filter((x) => x.status !== "PASS");
    console.error(engine, rows.length, failed, errors);
    if (failed.length || errors.length) process.exitCode = 1;
    report.runs.push({
      engine,
      browser: ctx.browser().version(),
      rows,
      errors,
    });
  } finally {
    await ctx.close();
  }
}
console.log(JSON.stringify(report, null, 2));
