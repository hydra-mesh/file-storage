// Exercise the packaged public interface in isolated Chromium profiles only.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { chromium } from "playwright";

const bundle = await readFile("lib/index.js");
const origin = "http://localhost:4217";
const report = {
  revision: execFileSync("git", ["rev-parse", "HEAD"], {
    encoding: "utf8",
  }).trim(),
  bundleSha256: createHash("sha256").update(bundle).digest("hex"),
  platform: process.platform,
  status: "FAIL",
  tests: {},
};

// Fail blocked operations instead of leaving a profile stuck in CI.
async function bounded(operation) {
  let timer;
  try {
    return await Promise.race([
      operation,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(Error("Blocked for 30 s")), 30000);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

async function tab(context) {
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route("**/*", (route) => {
    const js = route.request().url() === origin + "/lib.js";
    return route.fulfill(
      js
        ? { contentType: "text/javascript", body: bundle }
        : { contentType: "text/html", body: "<!doctype html>" },
    );
  });
  await page.goto(origin);
  await page.evaluate(async () => {
    const { createFileStorage } = await import("/lib.js");
    window.unhandled = [];
    addEventListener("unhandledrejection", (e) =>
      window.unhandled.push(String(e.reason)),
    );
    window.storage = await createFileStorage({ namespace: "faults" });
    window.save = async (value, expectedVersion) => {
      try {
        const { version } = await storage.save(
          "model",
          new Uint8Array(524288).fill(value),
          { expectedVersion },
        );
        return { value, version };
      } catch (e) {
        return { code: e.code, message: e.message };
      }
    };
    window.physicalFile = async () => {
      const dir = await (
        await navigator.storage.getDirectory()
      ).getDirectoryHandle("hydra-files-v1-faults");
      const versions = [];
      for await (const version of dir.values()) versions.push(version);
      if (versions.length !== 1)
        throw Error(
          "Expected one OPFS version, found " +
            versions.map((v) => v.name).join(", "),
        );
      const [version] = versions;
      // The uncorrected revision used one file per version.
      if (version.kind === "file") return { dir, handle: version };
      const parts = [];
      for await (const name of version.keys()) parts.push(name);
      if (parts.length !== 1 || parts[0] !== "data")
        throw Error("Unexpected OPFS files " + JSON.stringify(parts));
      return { dir: version, handle: await version.getFileHandle("data") };
    };
    window.inspect = async () => {
      const file = await storage.get("model");
      const bytes = new Uint8Array(await file.arrayBuffer());
      const rows = await storage.list();
      if (
        bytes.length !== 524288 ||
        !bytes.every((v) => v === bytes[0]) ||
        rows.length !== 1
      )
        throw Error("Torn data, wrong length or duplicate keys");
      return { value: bytes[0], version: rows[0].version };
    };
  });
  return { page, errors };
}

async function commit(page, value, expectedVersion) {
  const entry = await page.evaluate(
    ([v, version]) => save(v, version),
    [value, expectedVersion],
  );
  assert.equal(typeof entry.version, "string", JSON.stringify(entry));
  assert.deepEqual(await page.evaluate(() => inspect()), entry);
  return entry;
}

async function faults(context) {
  const a = await tab(context),
    b = await tab(context);
  const old = await commit(a.page, 1, null);
  const race = await Promise.all(
    [a, b].map(({ page }, i) =>
      page.evaluate(([v, version]) => save(v, version), [i + 2, old.version]),
    ),
  );
  const winner = race.find((r) => r.version);
  assert.ok(winner);
  assert.equal(race.filter((r) => r.code === "CONFLICT").length, 1);
  for (const { page } of [a, b])
    assert.deepEqual(await page.evaluate(() => inspect()), winner);
  const retry = await b.page.evaluate((v) => save(4, v), old.version);
  assert.equal(retry.code, "CONFLICT");
  report.tests.twoTabs = { winners: 1, retry: retry.code };

  // Lose a writer before publication, leaving another connection open.
  const interruptedTab = await tab(context);
  await stopPoint(interruptedTab.page, "staged", winner.version);
  assert.deepEqual(await b.page.evaluate(() => inspect()), winner);
  const cancellation = await b.page.evaluate(async () => {
    const controller = new AbortController();
    const update = storage.save("model", new Uint8Array([0]), {
      signal: controller.signal,
    });
    controller.abort();
    try {
      await update;
      return "ACCEPTED";
    } catch (e) {
      return e.code;
    }
  });
  assert.equal(cancellation, "ABORTED");
  report.tests.cancelQueued = cancellation;
  await interruptedTab.page.close();
  assert.deepEqual(await b.page.evaluate(() => inspect()), winner);
  const reopened = await tab(context);
  assert.deepEqual(await reopened.page.evaluate(() => inspect()), winner);
  await reopened.page.evaluate(() => storage.close());
  await reopened.page.close();
  report.tests.tabLoss = "old";

  // A real transaction abort after a put request, before publication.
  const interrupted = await a.page.evaluate(async (version) => {
    const p = IDBObjectStore.prototype,
      original = p.put;
    let injected = false;
    p.put = function (...args) {
      const request = original.apply(this, args);
      if (this.name === "entries") {
        injected = true;
        this.transaction.abort();
      }
      return request;
    };
    try {
      return { result: await save(5, version), injected };
    } finally {
      p.put = original;
    }
  }, winner.version);
  assert.ok(interrupted.injected);
  assert.equal(interrupted.result.code, "IO", JSON.stringify(interrupted));
  assert.deepEqual(await b.page.evaluate(() => inspect()), winner);
  report.tests.abortTransaction = interrupted.result.code;
  const before = await commit(b.page, 6, winner.version);

  const cdp = await context.newCDPSession(a.page);
  try {
    await cdp.send("Storage.overrideQuotaForOrigin", {
      origin,
      quotaSize: 2 ** 21,
    });
    // Small chunks surface an actual QuotaExceededError instead of a broken data pipe.
    const rejected = await a.page.evaluate(async (expectedVersion) => {
      let left = 256;
      const stream = new ReadableStream({
        pull(controller) {
          if (left-- > 0) controller.enqueue(new Uint8Array(32768).fill(7));
          else controller.close();
        },
      });
      try {
        await storage.save("model", stream, { expectedVersion });
        return { code: "ACCEPTED" };
      } catch (e) {
        return { code: e.code, message: e.message, cause: e.cause?.name };
      }
    }, before.version);
    assert.equal(rejected.code, "QUOTA", JSON.stringify(rejected));
    assert.deepEqual(await b.page.evaluate(() => inspect()), before);
    report.tests.quota = rejected.code;
    await cdp.send("Storage.overrideQuotaForOrigin", {
      origin,
      quotaSize: 1024,
    });
    const full = await tab(context);
    assert.deepEqual(await full.page.evaluate(() => inspect()), before);
    await full.page.evaluate(() => storage.close());
    await full.page.close();
    report.tests.overQuotaRead = "old";
  } finally {
    await cdp.send("Storage.overrideQuotaForOrigin", { origin });
    await cdp.detach();
  }
  let current = await commit(a.page, 8, before.version);
  for (const defect of ["truncated", "missing"]) {
    const code = await a.page.evaluate(async (defect) => {
      const { dir, handle } = await physicalFile();
      if (defect === "missing") await dir.removeEntry(handle.name);
      else {
        const writer = await handle.createWritable();
        await writer.write(new Uint8Array([5]));
        await writer.close();
      }
      try {
        await storage.get("model");
        return "ACCEPTED";
      } catch (e) {
        return e.code;
      }
    }, defect);
    assert.equal(code, "CORRUPT");
    current = await commit(b.page, 12, current.version);
    report.tests[defect] = code;
  }
  for (const { page, errors } of [a, b]) {
    await page.evaluate(() => storage.close());
    assert.deepEqual(await page.evaluate(() => window.unhandled), []);
    assert.deepEqual(errors, []);
  }
}

async function stopPoint(page, stage, version) {
  if (stage === "published") {
    const confirmed = await page.evaluate((v) => save(9, v), version);
    assert.ok(confirmed.version, JSON.stringify(confirmed));
    return confirmed;
  }
  await page.evaluate(
    ({ stage, version }) => {
      const proto = FileSystemWritableFileStream.prototype;
      const method = stage === "staged" ? "close" : "write";
      const original = proto[method];
      proto[method] = async function (...args) {
        await original.apply(this, args);
        window.paused = true;
        return new Promise(() => {});
      };
      save(9, version).then(
        (result) => (window.unexpected = JSON.stringify(result)),
      );
    },
    { stage, version },
  );
  await page.waitForFunction(() => window.paused || window.unexpected, null, {
    timeout: 10000,
  });
  assert.equal(await page.evaluate(() => window.unexpected), undefined);
}

async function crash(stage) {
  // Spawn ourselves so SIGKILL can only target a child we own.
  const dir = await mkdtemp(join(tmpdir(), "hm-fault-"));
  const child = spawn(
    chromium.executablePath(),
    [
      "--headless",
      "--no-first-run",
      "--disable-background-networking",
      "--no-sandbox",
      "--user-data-dir=" + dir,
      "--remote-debugging-port=0",
      "about:blank",
    ],
    { stdio: "ignore" },
  );
  const exited = once(child, "exit");
  let restarted;
  try {
    let port;
    for (let i = 0; i < 100 && !port; i++) {
      await sleep(50);
      port = await readFile(join(dir, "DevToolsActivePort"), "utf8")
        .then((s) => s.split("\n")[0])
        .catch(() => null);
    }
    assert.ok(port, "No Chromium CDP port");
    const browser = await chromium.connectOverCDP("http://127.0.0.1:" + port);
    const { page } = await tab(browser.contexts()[0]);
    const old = await commit(page, 1, null);
    const expected =
      (await bounded(stopPoint(page, stage, old.version))) ?? old;
    child.kill("SIGKILL");
    assert.equal((await exited)[1], "SIGKILL");
    restarted = await chromium.launchPersistentContext(dir);
    const reader = await bounded(tab(restarted));
    assert.deepEqual(await reader.page.evaluate(() => inspect()), expected);
    await reader.page.evaluate(async () => {
      await physicalFile();
    });
    await bounded(commit(reader.page, 10, expected.version));
    await reader.page.evaluate(() => storage.close());
    assert.deepEqual(reader.errors, []);
    report.tests[stage] = {
      active: expected.value === 1 ? "old" : "new",
      rewrite: true,
    };
  } finally {
    if (child.exitCode === null && !child.signalCode) child.kill();
    await exited;
    await restarted?.close();
    await rm(dir, { recursive: true, force: true, maxRetries: 5 });
  }
}

const context = await chromium.launchPersistentContext("");
try {
  report.chromium = context.browser().version();
  try {
    if (process.argv[2] === "--crash-only")
      report.tests.faults = "SKIP (--crash-only)";
    else await bounded(faults(context));
  } finally {
    await context.close();
  }
  if (process.platform === "linux") {
    for (const stage of ["published", "staged", "write"]) await crash(stage);
  } else report.tests.sigkill = "SKIP (Linux only)";
  report.status = "PASS";
} finally {
  console.log(JSON.stringify(report, null, 2));
}
