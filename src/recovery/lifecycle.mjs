// Run from the repository root with Node 22+ on a disposable machine.
import { build } from "vite";
import { chromium, firefox, webkit } from "@playwright/test";
import { createServer } from "node:http";
import { mkdtemp, rm, readFile, writeFile } from "node:fs/promises";
import { tmpdir, cpus, totalmem, platform, release } from "node:os";
import { join } from "node:path";
import { spawn, execFileSync } from "node:child_process";
import { once } from "node:events";
import { setTimeout as sleep } from "node:timers/promises";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";

const bundle = await build({
  configFile: false,
  logLevel: "error",
  build: {
    write: false,
    target: "es2022",
    lib: {
      entry: "src/recovery/lab.ts",
      formats: ["es"],
      fileName: "recovery",
    },
  },
});
const script = (Array.isArray(bundle) ? bundle[0] : bundle).output[0].code;
const server = createServer((req, res) => {
  const js = req.url.endsWith(".js");
  res.setHeader("content-type", js ? "text/javascript" : "text/html");
  res.end(
    js ? script : '<!doctype html><script type=module src="/lab.js"></script>',
  );
});
server.listen(0, "127.0.0.1");
await once(server, "listening");
const origin = "http://127.0.0.1:" + server.address().port;
const results = {
  revision:
    process.env.GITHUB_SHA ??
    execFileSync("git", ["rev-parse", "HEAD"]).toString().trim(),
  bundleSha256: createHash("sha256").update(script).digest("hex"),
  host: {
    platform: platform(),
    release: release(),
    cpu: cpus()[0]?.model,
    threads: cpus().length,
    ram: totalmem(),
  },
  runs: [],
};
const output = process.env.RECOVERY_OUTPUT ?? "src/recovery/results.json";
async function measure(browser, name, fn) {
  const start = performance.now();
  const run = { browser, name, status: "PASS" };
  let timeout;
  try {
    run.details = await Promise.race([
      fn(),
      new Promise((_, reject) => {
        timeout = setTimeout(() => reject(new Error("Timeout 35s")), 35000);
      }),
    ]);
    if (name === "faults") {
      if (run.details.some((row) => row.status !== "PASS"))
        run.status = run.details.find((row) => row.status !== "PASS").status;
      else assert.equal(run.details.length, 28);
    }
  } catch (error) {
    run.status = "FAIL";
    run.error = String(error)
      .split("\n")
      .slice(0, 3)
      .join("\n")
      .replaceAll(origin, "<origin>");
  } finally {
    clearTimeout(timeout);
  }
  run.ms = Math.round((performance.now() - start) * 100) / 100;
  results.runs.push(run);
  console.log(browser, name, run.status, run.error ?? "", run.ms);
  await writeFile(output, JSON.stringify(results, null, 2) + "\n");
  if (run.status === "FAIL") process.exitCode = 1;
}

async function newPage(context) {
  const page = await context.newPage();
  await page.goto(origin);
  await page.waitForFunction(() => window.lab !== undefined);
  return page;
}

async function pauseWriter(page, stage = "mid") {
  await page.evaluate(
    (s) =>
      new Promise((resolve, reject) =>
        window.lab.hold(() => resolve(), s).catch(reject),
      ),
    stage,
  );
}

async function tests(type, context, browser) {
  const page = await newPage(context);
  const check = (name, fn) =>
    measure(browser, name, async () => {
      await page.evaluate(() => window.lab.initialise());
      try {
        return await fn();
      } finally {
        await page.evaluate(() => window.lab.reset());
      }
    });
  await measure(browser, "faults", () => page.evaluate(() => window.lab.run()));
  await check("compact view", () =>
    page.evaluate(() => window.lab.partialView()),
  );
  await check("abort", () => page.evaluate(() => window.lab.cancelled()));
  await check("abort index transaction", () =>
    page.evaluate(() => window.lab.abortPublication()),
  );
  await check("permission denial (injected)", () =>
    page.evaluate(() => window.lab.denied()),
  );
  await check("unavailable API (injected)", async () => {
    const result = await page.evaluate(async () => {
      Object.defineProperty(navigator, "storage", {
        value: undefined,
        configurable: true,
      });
      try {
        return await window.lab.run();
      } finally {
        delete navigator.storage;
      }
    });
    assert.equal(result[0].status, "UNSUPPORTED");
    await page.evaluate(() => window.lab.expectOld());
  });
  await check("migration", () => page.evaluate(() => window.lab.migration()));
  await check("locked delete", () =>
    page.evaluate(() => window.lab.lockedDelete()),
  );
  await check("offline", async () => {
    await context.setOffline(true);
    try {
      await page.evaluate(() => window.lab.expectOld());
    } finally {
      await context.setOffline(false);
    }
  });
  for (const command of ["hold", "sync"]) {
    await check("terminate worker " + command, () =>
      page.evaluate((c) => window.lab.interruptWorker(c), command),
    );
  }
  for (const action of ["close", "reload"]) {
    await check("tab " + action, async () => {
      const writer = await newPage(context);
      try {
        await pauseWriter(writer);
        await page.bringToFront();
        const visibility = await writer.evaluate(
          () => document.visibilityState,
        );
        assert.equal(await page.evaluate(() => window.lab.tryLock()), false);
        await page.evaluate(() => window.lab.expectOld());
        if (action === "reload") await writer.reload();
        else await writer.close();
        await page.evaluate(() => window.lab.recover());
        return { visibility };
      } finally {
        await writer.close();
      }
    });
  }
  if (type !== chromium) return;
  await check("quota override", async () => {
    const cdp = await context.newCDPSession(page);
    try {
      await cdp.send("Storage.overrideQuotaForOrigin", {
        origin,
        quotaSize: 1024 ** 2,
      });
      return await page.evaluate(() => window.lab.quota());
    } finally {
      await cdp.send("Storage.overrideQuotaForOrigin", { origin });
      await cdp.detach();
    }
  });
  await check("freeze and resume", async () => {
    const writer = await newPage(context);
    const cdp = await context.newCDPSession(writer);
    try {
      await pauseWriter(writer);
      await cdp.send("Page.setWebLifecycleState", { state: "frozen" });
      assert.equal(await page.evaluate(() => window.lab.tryLock()), false);
      await page.evaluate(() => window.lab.expectOld());
      await cdp.send("Page.setWebLifecycleState", { state: "active" });
    } finally {
      await writer.close();
    }
    await page.evaluate(() => window.lab.recover());
  });
}

async function profile(type) {
  const dir = await mkdtemp(join(tmpdir(), "hm-recovery-"));
  let context;
  try {
    const open = () => type.launchPersistentContext(dir, { headless: true });
    context = await open();
    const label = type.name() + " " + context.browser().version();
    await tests(type, context, label);
    await measure(label, "clean restart", async () => {
      const writer = await newPage(context);
      await writer.evaluate(() => window.lab.initialise());
      await context.close();
      context = await open();
      const reader = await newPage(context);
      await reader.evaluate(() => window.lab.expectOld());
    });
  } finally {
    await context?.close();
    await rm(dir, { recursive: true, force: true, maxRetries: 5 });
  }
}

// Only the browser process we spawned is killed. Fresh profile per scenario.
async function killAndReopen(stage) {
  const dir = await mkdtemp(join(tmpdir(), "hm-crash-"));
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
  let context;
  try {
    const portFile = join(dir, "DevToolsActivePort");
    let port;
    for (let i = 0; i < 100 && !port; ++i) {
      await sleep(50);
      port = await readFile(portFile, "utf8")
        .then((text) => text.split("\n")[0])
        .catch(() => undefined);
    }
    assert.ok(port);
    const browser = await chromium.connectOverCDP("http://127.0.0.1:" + port);
    const page = await newPage(browser.contexts()[0]);
    await page.evaluate(() => window.lab.initialise());
    await pauseWriter(page, stage);
    child.kill("SIGKILL");
    const [, signal] = await exited;
    assert.equal(signal, "SIGKILL");
    context = await chromium.launchPersistentContext(dir);
    const reader = await newPage(context);
    const active = await reader.evaluate(() => window.lab.readActive());
    assert.equal(active, stage === "published" ? "new" : "old");
    if (active === "old") await reader.evaluate(() => window.lab.recover());
    return { version: browser.version(), signal, active };
  } finally {
    if (child.exitCode === null && !child.signalCode) child.kill();
    await exited;
    await context?.close();
    await rm(dir, { recursive: true, force: true, maxRetries: 5 });
  }
}

try {
  for (const type of [chromium, firefox, webkit]) {
    if (process.env.ENGINE && type.name() !== process.env.ENGINE) continue;
    try {
      await profile(type);
    } catch (error) {
      await measure(type.name(), "profile", async () => {
        throw error;
      });
    }
    if (type === chromium && platform() === "linux") {
      for (const stage of ["mid", "closed", "published"]) {
        await measure("chromium", "browser crash " + stage, () =>
          killAndReopen(stage),
        );
      }
    }
  }
} finally {
  server.close();
}
