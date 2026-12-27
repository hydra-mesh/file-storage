// Test the installed tarball from an otherwise empty application.
import { execFileSync } from "node:child_process";
import {
  mkdtempSync,
  copyFileSync,
  writeFileSync,
  rmSync,
  readFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { chromium, firefox, webkit } from "playwright";
import assert from "node:assert/strict";
const seed = Number(process.argv[2] ?? 1729),
  steps = Number(process.argv[3] ?? 40);
assert(
  Number.isSafeInteger(seed) &&
    Number.isSafeInteger(steps) &&
    steps > 0 &&
    steps <= 10000,
);
const dir = mkdtempSync(join(tmpdir(), "hm-consumer-"));
const npm = (...args) =>
  execFileSync("npm", args, { cwd: dir, encoding: "utf8" });
try {
  const artifact = process.env.HYDRA_TARBALL;
  const file = artifact
    ? "tested.tgz"
    : execFileSync(
        "npm",
        ["pack", "--silent", "--ignore-scripts", "--pack-destination", dir],
        { encoding: "utf8" },
      ).trim();
  if (artifact) copyFileSync(artifact, join(dir, file));
  writeFileSync(join(dir, "package.json"), '{"private":true,"type":"module"}');
  npm(
    "install",
    "--offline",
    "--ignore-scripts",
    "--no-audit",
    "--no-fund",
    "./" + file,
  );
  const example = readFileSync(
    join(dir, "node_modules/@hydra-mesh/file-storage/README.md"),
    "utf8",
  ).match(/```ts\n(import [\s\S]*?)\n```/)?.[1];
  assert(example, "missing README example");
  writeFileSync(
    join(dir, "consumer.ts"),
    example +
      '\nimport type {FileProvider,FileStorage} from "@hydra-mesh/file-storage";\nconst provider:FileProvider={id:"test",async *list(){},async open(){return new Blob()}};\nconst second:FileStorage=await createFileStorage({providers:[provider]});await second.close();',
  );
  execFileSync(
    process.execPath,
    [
      resolve("node_modules/typescript/bin/tsc"),
      "--noEmit",
      "--strict",
      "--target",
      "ES2022",
      "--module",
      "NodeNext",
      "consumer.ts",
    ],
    { cwd: dir, stdio: "inherit" },
  );
  const path = execFileSync(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      'console.log(new URL(import.meta.resolve("@hydra-mesh/file-storage")).pathname)',
    ],
    { cwd: dir, encoding: "utf8" },
  ).trim();
  for (const [name, engine] of Object.entries({ chromium, firefox, webkit })) {
    console.log(name, { seed, steps });
    const context = await engine.launchPersistentContext("");
    try {
      const errors = [];
      const page = await context.newPage();
      page.on("pageerror", (e) => errors.push(String(e)));
      await page.route("http://localhost/**", (route) => {
        const url = new URL(route.request().url());
        if (url.pathname === "/lib.js")
          return route.fulfill({ path, contentType: "text/javascript" });
        if (url.pathname === "/example.js")
          return route.fulfill({
            body: example + "\nwindow.ready=true;",
            contentType: "text/javascript",
          });
        return route.fulfill({
          contentType: "text/html",
          body: '<script type="importmap">{"imports":{"@hydra-mesh/file-storage":"/lib.js"}}</script><script type="module" src="/example.js"></script>',
        });
      });
      await page.goto("http://localhost/consumer/");
      assert.deepEqual(errors, []);
      await page.waitForFunction(() => window.ready, null, { timeout: 10000 });
      let timer;
      try {
        await Promise.race([
          page.evaluate(contract, { seed, steps }),
          new Promise((_, reject) => {
            timer = setTimeout(
              () => reject(Error("consumer timeout " + name)),
              120000 + steps * 150,
            );
          }),
        ]);
      } finally {
        clearTimeout(timer);
      }
      await page.reload();
      await page.waitForFunction(() => window.ready, null, { timeout: 10000 });
      await page.evaluate(async () => {
        const { createFileStorage } = await import("/lib.js");
        const s = await createFileStorage({ namespace: "suite" });
        if ((await (await s.get("restart")).text()) !== "persistent")
          throw Error("restart");
        await s.close();
      });
      assert.deepEqual(errors, []);
      console.log(name, context.browser().version(), "PASS");
    } finally {
      await context.close();
    }
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}

async function contract({ seed, steps }) {
  const { createFileStorage } = await import("/lib.js");
  const eq = (actual, want) => {
    if (actual !== want) throw Error("expected " + want + " got " + actual);
  };
  async function rejects(job, code) {
    try {
      await job;
    } catch (e) {
      eq(e.code, code);
      return;
    }
    throw Error("missing " + code);
  }
  const namespace = "suite";
  const s = await createFileStorage({ namespace });
  const bytes = async (key) =>
    new Uint8Array(await (await s.get(key)).arrayBuffer());
  const source = new Uint8Array([9, 1, 2, 3, 4, 8]);
  for (const n of [0, 262143, 262144, 262145]) {
    const a = new Uint8Array(n).fill(17);
    const promise = s.save("boundary", a);
    a.fill(8);
    const entry = await promise;
    eq(entry.backend, n <= 262144 ? "indexeddb" : "opfs");
    const data = await bytes(entry);
    eq(data.length, n);
    eq(
      data.every((b) => b === 17),
      true,
    );
  }
  for (const bad of [
    null,
    undefined,
    NaN,
    {},
    -1,
    [],
    "",
    "\u0000",
    "x".repeat(1025),
  ]) {
    await rejects(s.save(bad, new Blob()), "INVALID");
    await rejects(s.save("boundary", bad), "INVALID");
  }
  for (const requiresRandomAccess of [false, true]) {
    const e = await s.save("switch", source.subarray(1, 5), {
      requiresRandomAccess,
    });
    eq(e.backend, requiresRandomAccess ? "opfs" : "indexeddb");
    eq(String(await bytes(e)), "1,2,3,4");
  }
  const chunks = (...parts) =>
    new ReadableStream({
      start(c) {
        for (const p of parts) c.enqueue(p);
        c.close();
      },
    });
  for (const split of [1, 2, 3, 4, 5]) {
    const e = await s.save(
      "mix",
      chunks(source.subarray(1, split), source.subarray(split, 5)),
      { size: 4 },
    );
    eq(e.backend, "opfs");
    eq(String(await bytes(e)), "1,2,3,4");
  }
  await rejects(s.save("mix", chunks(source), { size: 7 }), "INVALID");
  await rejects(s.save("mix", chunks(source), { size: 2 }), "INVALID");
  await rejects(s.save("mix", chunks("text")), "INVALID");
  await rejects(
    s.save(
      "mix",
      new ReadableStream({
        pull(c) {
          c.error(Error("broken"));
        },
      }),
    ),
    "IO",
  );
  eq(String(await bytes("mix")), "1,2,3,4");
  let started,
    cancelled = 0;
  const pulling = new Promise((r) => (started = r));
  const ctrl = new AbortController();
  const slow = s.save(
    "mix",
    new ReadableStream(
      {
        pull() {
          started();
        },
        cancel() {
          cancelled++;
        },
      },
      { highWaterMark: 0 },
    ),
    { signal: ctrl.signal },
  );
  await pulling;
  await s.save("other", new Blob(["independent"]));
  ctrl.abort();
  await rejects(slow, "ABORTED");
  eq(cancelled, 1);
  eq(String(await bytes("mix")), "1,2,3,4");
  const old = await s.save("lease", new Blob(["old"]), {
    requiresRandomAccess: true,
  });
  let next;
  await s.withFile(old, async (data) => {
    next = s.save("lease", new Blob(["new"]));
    await s.save("parallel", source);
    eq(await data.text(), "old");
  });
  await next;
  await rejects(s.get(old), "CONFLICT");
  const a = await createFileStorage({ namespace: "another" });
  await rejects(a.get("lease"), "NOT_FOUND");
  await a.close();
  let offline = false,
    installed = true,
    wrong = false;
  const provider = {
    id: "models",
    async *list() {
      if (offline) throw Error("offline");
      if (installed)
        yield { id: "lease", version: "1", parts: [{ key: "p", bytes: 3 }] };
    },
    async open() {
      return new Blob([wrong ? "x" : "abc"]);
    },
    async remove() {
      installed = false;
    },
    async import(asset, open) {
      eq(await (await open("p")).text(), "abc");
      installed = true;
    },
  };
  await rejects(
    createFileStorage({ providers: [provider, provider] }),
    "INVALID",
  );
  const ext = await createFileStorage({
    namespace,
    providers: [
      provider,
      {
        id: "failed",
        async *list() {
          throw Error("offline");
        },
        async open() {
          throw Error();
        },
      },
    ],
  });
  eq(ext.unavailable.join(","), "failed");
  eq((await ext.find({ key: "lease" })).length, 2);
  await rejects(ext.removeAsset("failed", "lease", "1"), "UNSUPPORTED");
  await rejects(
    ext.importAsset("models", null, async () => new Blob()),
    "INVALID",
  );
  const [entry] = await ext.find({ provider: "models" });
  eq(await (await ext.get(entry)).text(), "abc");
  wrong = true;
  await rejects(ext.get(entry), "CORRUPT");
  wrong = false;
  offline = true;
  eq((await ext.refresh()).length, 2);
  eq((await ext.find({ provider: "models" })).length, 1);
  offline = false;
  await ext.removeAsset("models", "lease", "1");
  await rejects(ext.get(entry), "NOT_FOUND");
  await ext.importAsset(
    "models",
    { id: "lease", version: "1", parts: [{ key: "p", bytes: 3 }] },
    async () => new Blob(["abc"]),
  );
  eq(await (await ext.get(entry)).text(), "abc");
  eq(await (await ext.get("lease")).text(), "new");
  let release,
    entered,
    calls = 0;
  const waiting = new Promise((r) => (entered = r));
  const gate = new Promise((r) => (release = r));
  provider.list = async function* () {
    const n = ++calls;
    if (n === 1) {
      entered();
      await gate;
    }
    yield { id: "lease", version: String(n), parts: [{ key: "p", bytes: 3 }] };
  };
  const first = ext.refresh();
  await waiting;
  const last = ext.refresh();
  release();
  await Promise.all([first, last]);
  eq((await ext.find({ provider: "models" }))[0].version, "2");
  await rejects(ext.get(entry), "NOT_FOUND");
  await ext.close();

  // Check routing under another instance's threshold, without migrating an existing version.
  const alt = await createFileStorage({ namespace, thresholdBytes: 2 });
  const cross = await alt.save("custom", new Blob(["abc"]));
  eq(cross.backend, "opfs");
  eq(await (await s.get(cross)).text(), "abc");
  const moved = await s.save("custom", new Blob(["abc"]), {
    expectedVersion: cross.version,
  });
  eq(moved.backend, "indexeddb");
  eq(await (await alt.get(moved)).text(), "abc");
  await rejects(alt.get(cross), "CONFLICT");
  await alt.close();

  if (steps >= 500) {
    const block = 256 * 1024;
    let count = 0;
    const large = await s.save(
      "large",
      new ReadableStream({
        pull(c) {
          c.enqueue(new Uint8Array(block).fill(count++));
          if (count === 256) c.close();
        },
      }),
      { size: 256 * block },
    );
    await s.withFile(large, async (blob) => {
      for (let i = 0; i < 256; i++) {
        const n = (i * 127) % 256;
        const data = new Uint8Array(
          await blob.slice(n * block, (n + 1) * block).arrayBuffer(),
        );
        eq(data.length, block);
        for (let j = 0; j < data.length; j++)
          if (data[j] !== n)
            throw Error("wrong large-file byte " + (n * block + j));
      }
    });
    eq(await s.remove("large"), true);
  }
  let state = seed;
  const random = () => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0);
  const model = new Map();
  for (let i = 0; i < steps; i++) {
    const key = "🐲/../" + (random() % 11);
    try {
      const action = random() % 5;
      if (action === 0) eq(await s.remove(key), model.delete(key));
      else if (action === 1)
        await rejects(
          s.save(key, source, { expectedVersion: "stale" }),
          "CONFLICT",
        );
      else {
        const text = key + "-" + random();
        const e = await s.save(key, new Blob([text]), {
          requiresRandomAccess: action === 2,
        });
        model.set(key, { text, version: e.version });
      }
      const rows = (await s.list()).filter((e) => e.key.startsWith("🐲"));
      eq(rows.length, model.size);
      for (const e of rows) eq(e.version, model.get(e.key).version);
      if (model.has(key))
        eq(await (await s.get(key)).text(), model.get(key).text);
      else await rejects(s.get(key), "NOT_FOUND");
    } catch (e) {
      throw Error("seed " + seed + " step " + i + " " + key + " " + e);
    }
  }
  const writing = s.save("restart", new Blob(["persistent"]), {
    requiresRandomAccess: true,
  });
  const closing = s.close();
  await rejects(s.list(), "CLOSED");
  await Promise.all([writing, closing]);
  await s.close();
}
