// Fault injection only in fresh synthetic profiles. The production library has no test hooks.
import { chromium, firefox, webkit } from "playwright";
import { readFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
const bundle = await readFile("lib/index.js");
const report = {
  revision: execFileSync("git", ["rev-parse", "HEAD"], {
    encoding: "utf8",
  }).trim(),
  hash: createHash("sha256").update(bundle).digest("hex"),
  runs: [],
};

async function scenarios() {
  const { createFileStorage } = await import("/lib.js");
  const results = [];
  const expect = (ok, message) => {
    if (!ok) throw Error(message);
  };
  async function call(work) {
    try {
      return await work();
    } catch (e) {
      if (!e.code || e.name !== "StorageError") throw e;
      return e.code;
    }
  }
  async function request(req) {
    return new Promise((resolve, reject) => {
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  async function run(name, body) {
    const namespace = "corrupt-" + name;
    const path = "hydra-files-v1-" + namespace;
    const open = () => createFileStorage({ namespace });
    const bytes = (n) => new Uint8Array(64).fill(n);
    let store, db;
    const row = { name };
    results.push(row);
    try {
      store = await open();
      const a = await store.save("a", bytes(11), {
        requiresRandomAccess: true,
      });
      const b = await store.save("b", bytes(22), {
        requiresRandomAccess: true,
      });
      await store.save("c", bytes(33));
      db = await request(indexedDB.open(path));
      const dir = await (
        await navigator.storage.getDirectory()
      ).getDirectoryHandle(path);
      const data = await dir.getDirectoryHandle(a.version);
      const read = async (key) =>
        call(async () => {
          const raw = new Uint8Array(
            await (await store.get(key)).arrayBuffer(),
          );
          expect(
            raw.length === 64 && raw.every((v) => v === raw[0]),
            "torn " + key,
          );
          return raw[0];
        });
      const change = async (table, key, value) => {
        const tx = db.transaction(table, "readwrite");
        const t = tx.objectStore(table);
        const done = new Promise((resolve, reject) => {
          tx.oncomplete = resolve;
          tx.onabort = () => reject(tx.error);
        });
        if (value === undefined) t.delete(key);
        else t.put(value, key);
        await done;
      };
      const restart = async () => {
        await store.close();
        store = await open();
      };
      const entry = (key) =>
        request(db.transaction("entries").objectStore("entries").get(key));
      const original = await entry("a");
      const actual = await body({
        store,
        read,
        change,
        restart,
        dir,
        data,
        b,
        bytes,
        original,
      });
      const survivor = await read("b");
      expect(
        survivor === 22,
        "B returned " + survivor + " after " + JSON.stringify(actual),
      );
      const next = await store.save("b", bytes(44), {
        expectedVersion: b.version,
        requiresRandomAccess: true,
      });
      expect(
        next.version !== b.version && (await read("b")) === 44,
        "B lost after replacement",
      );
      if (typeof store.verify === "function")
        expect((await store.verify("b")) === true, "B failed verification");
      row.detail = actual;
      row.status = "PASS";
    } catch (e) {
      row.status = "FAIL";
      row.reason = e.message;
    } finally {
      db?.close();
      await store?.close();
    }
  }
  for (const legacy of [false, true])
    for (const op of ["read", "replace", "remove"]) {
      await run(
        (legacy ? "legacy-" : "") + "alias-" + op,
        async ({ original, b, store, change, read, bytes }) => {
          try {
            const corrupted = { ...original, version: b.version };
            if (legacy) delete corrupted.integrity;
            await change("entries", "a", corrupted);
          } catch (e) {
            if (e.name === "ConstraintError") return "duplicate prevented";
            throw e;
          }
          const result = await call(() =>
            op === "read"
              ? read("a")
              : op === "replace"
                ? store.save("a", bytes(55))
                : store.remove("a"),
          );
          await change("entries", "a", original);
          expect((await read("b")) === 22, "B lost by " + op + " of A");
          expect(
            result === "CORRUPT",
            "aliased A returned " + JSON.stringify(result),
          );
          return result;
        },
      );
    }
  await run("legacy-readable", async ({ original, change, store, read }) => {
    const legacy = { ...original };
    delete legacy.integrity;
    await change("entries", "a", legacy);
    expect((await read("a")) === 11, "legacy bytes unavailable");
    expect(
      (await call(() => store.verify("a"))) === "UNSUPPORTED",
      "unverified legacy treated as verified",
    );
  });
  for (const [kind, value] of [
    ["null", null],
    ["hash", { hash: "bad" }],
    ["owner", { owner: "not-a" }],
  ]) {
    await run("integrity-" + kind, async ({ original, change, read }) => {
      const integrity =
        value === null ? null : { ...original.integrity, ...value };
      await change("entries", "a", { ...original, integrity });
      expect(
        (await read("a")) === "CORRUPT",
        "invalid integrity metadata accepted",
      );
    });
  }
  await run("journal-array", async ({ b, change, restart }) => {
    await change("pending", [b.version], "a");
    await restart();
  });
  await run("orphan-preserved", async ({ change, read, data, restart }) => {
    await change("entries", "a", undefined);
    await restart();
    expect(
      (await read("a")) === "NOT_FOUND",
      "missing catalog record still resolves",
    );
    expect(
      (await (await data.getFileHandle("data")).getFile()).size === 64,
      "untracked bytes lost",
    );
  });
  await run("valid-recovery", async ({ dir, change, restart }) => {
    const id = crypto.randomUUID();
    await dir.getDirectoryHandle(id, { create: true });
    await change("pending", id, "a");
    await restart();
    await restart();
    try {
      await dir.getDirectoryHandle(id);
    } catch (e) {
      if (e.name === "NotFoundError") return "clean";
      throw e;
    }
    throw Error("Abandoned version remained");
  });
  await run("journal-other", async ({ b, change, restart }) => {
    await change("pending", b.version, "a");
    await restart();
  });
  await run("journal-current", async ({ b, change, restart }) => {
    await change("pending", b.version, "b");
    await restart();
  });
  await run("journal-value", async ({ change, restart }) => {
    await change("pending", crypto.randomUUID(), { wrong: true });
    await restart();
  });
  await run("journal-name", async ({ dir, change, restart }) => {
    const name = "0".repeat(36);
    await dir.getDirectoryHandle(name, { create: true });
    await change("pending", name, "a");
    await restart();
    await dir.getDirectoryHandle(name);
  });
  for (const [field, value] of Object.entries({
    key: "b",
    version: "..",
    size: -1,
    backend: "foreign",
    type: 3,
  })) {
    await run("field-" + field, async ({ original, change, read, store }) => {
      await change("entries", "a", { ...original, [field]: value });
      const readResult = await read("a");
      const listResult = await call(() => store.list());
      expect(
        readResult === "CORRUPT" && listResult === "CORRUPT",
        "get " + readResult + " list " + JSON.stringify(listResult),
      );
    });
  }
  for (const [kind, bad] of [
    ["null", null],
    ["number", 42],
    ["partial", {}],
  ]) {
    await run("row-" + kind, async ({ change, read, store }) => {
      await change("entries", "a", bad);
      const result = await read("a");
      expect(result === "CORRUPT", "invalid entry returned " + result);
      expect(
        (await call(() => store.list())) === "CORRUPT",
        "invalid entry listed",
      );
    });
  }
  for (const backend of ["opfs", "idb"])
    for (const damage of ["missing", "short", "same", "wrong-type"]) {
      await run(
        backend + "-" + damage,
        async ({ change, data, bytes, read, store }) => {
          const value = bytes(99).slice(0, damage === "short" ? 63 : 64);
          if (backend === "idb")
            await change(
              "bytes",
              "c",
              damage === "missing"
                ? undefined
                : damage === "wrong-type"
                  ? value.buffer
                  : value,
            );
          else if (damage === "missing" || damage === "wrong-type") {
            await data.removeEntry("data");
            if (damage === "wrong-type")
              await data.getDirectoryHandle("data", { create: true });
          } else {
            const w = await (await data.getFileHandle("data")).createWritable();
            await w.write(value);
            await w.close();
          }
          const key = backend === "opfs" ? "a" : "c";
          const result = await read(key);
          if (damage === "same" && typeof store.verify === "function") {
            const verification = await call(() => store.verify(key));
            expect(
              verification === "CORRUPT",
              "unverified change " + verification,
            );
            if (backend === "opfs" && result === 99)
              return "detected by explicit verification";
          }
          expect(result === "CORRUPT", "unexpected " + result);
          return result;
        },
      );
    }
  await run("opfs-unchanged-clock", async ({ dir, store }) => {
    // Force the observable modification time to stay unchanged as with a coarse clock.
    const expected = new Uint8Array(4 * 1024 * 1024 + 17).fill(17);
    const saved = await store.save("delta", expected);
    const handle = await (
      await dir.getDirectoryHandle(saved.version)
    ).getFileHandle("data");
    const timestamp = (await handle.getFile()).lastModified;
    if (store.verify)
      expect((await store.verify("delta")) === true, "clean file rejected");
    const writer = await handle.createWritable();
    expected[expected.length - 1] = 41;
    await writer.write(expected);
    await writer.close();
    const actual = await handle.getFile();
    expect(
      new Uint8Array(await actual.slice(-1).arrayBuffer())[0] === 41,
      "fault injection failed",
    );
    const descriptor = Object.getOwnPropertyDescriptor(
      File.prototype,
      "lastModified",
    );
    try {
      Object.defineProperty(File.prototype, "lastModified", {
        configurable: true,
        get: () => timestamp,
      });
      expect(typeof store.verify === "function", "no explicit verifier");
      const check = await call(() => store.verify("delta"));
      expect(check === "CORRUPT", "modified tail accepted");
      return check;
    } finally {
      Object.defineProperty(File.prototype, "lastModified", descriptor);
    }
  });
  return results;
}

for (const engine of (process.argv[2] ?? "chromium,firefox,webkit").split(
  ",",
)) {
  const ctx = await { chromium, firefox, webkit }[
    engine
  ].launchPersistentContext("");
  try {
    const page = await ctx.newPage();
    const errors = [];
    page.on("pageerror", (error) => errors.push(String(error)));
    await page.route("**/*", (route) =>
      route.fulfill(
        route.request().url().endsWith("/lib.js")
          ? { body: bundle, contentType: "text/javascript" }
          : { body: "<!doctype html>", contentType: "text/html" },
      ),
    );
    await page.goto("http://localhost:4217/");
    const rows = await page.evaluate(scenarios);
    const failures = rows.filter((r) => r.status === "FAIL");
    if (failures.length || errors.length) process.exitCode = 1;
    report.runs.push({
      engine,
      browser: ctx.browser().version(),
      rows,
      errors,
    });
    console.error(engine, rows.length, "cases", failures.length, "failures");
  } finally {
    await ctx.close();
  }
}
console.log(JSON.stringify(report, null, 2));
