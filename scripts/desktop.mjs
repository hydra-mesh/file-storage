// Exercise vendor browsers already installed on hosted runners, including native Safari if enabled.
import { chromium } from "playwright";
import { spawn } from "node:child_process";
import { preview } from "vite";
import { setTimeout as delay } from "node:timers/promises";
import { platform, release } from "node:os";
import { copyFileSync, writeFileSync } from "node:fs";
import assert from "node:assert/strict";
const port = 4161,
  base = "http://localhost:" + port + "/file-storage/";
copyFileSync("lib/index.js", "dist/lib.js");
copyFileSync("scripts/vendor-check.mjs", "dist/check.js");
writeFileSync(
  "dist/vendor.js",
  `import {check} from './check.js';
import {createFileStorage} from './lib.js';
try { document.documentElement.dataset.libResult=JSON.stringify(await check(createFileStorage)) }
catch(e) { document.documentElement.dataset.libResult=JSON.stringify({error:String(e),cause:String(e.cause),stack:e.stack}) }`,
);
const server = await preview({ preview: { port, strictPort: true } });
const results = [];
for (const channel of platform() === "darwin"
  ? ["chrome", "safari", "firefox"]
  : ["chrome", "msedge", "firefox"]) {
  const row = {
    channel,
    platform: platform(),
    release: release(),
    revision: process.env.GITHUB_SHA,
    status: "BLOCKED",
  };
  results.push(row);
  let driver,
    ctx,
    session = "";
  async function command(path, body, method = "POST") {
    const r = await fetch("http://127.0.0.1:4451" + path, {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(70000),
    });
    const { value } = await r.json();
    if (!r.ok) throw Error(value.message);
    return value;
  }
  try {
    let evaluate;
    if (channel === "safari" || channel === "firefox") {
      const gecko = channel === "firefox";
      driver = spawn(
        gecko ? "geckodriver" : "/usr/bin/safaridriver",
        ["-p", "4451"],
        {
          stdio: "inherit",
        },
      );
      driver.on("error", (e) => console.log(e.message));
      await delay(2400);
      const response = await command("/session", {
        capabilities: {
          alwaysMatch: {
            browserName: channel,
            ...(gecko ? { "moz:firefoxOptions": { args: ["-headless"] } } : {}),
          },
        },
      });
      session = "/session/" + response.sessionId;
      row.version = response.capabilities.browserVersion;
      await command(session + "/url", { url: base });
      evaluate = (fn) =>
        command(session + "/execute/sync", {
          script: "return (" + String(fn) + ")()",
          args: [],
        });
    } else {
      ctx = await chromium.launchPersistentContext("", { channel });
      row.version = ctx.browser().version();
      const page = await ctx.newPage();
      await page.goto(base);
      evaluate = (fn) => page.evaluate(fn);
    }
    row.status = "FAIL";
    const wait = async (fn) => {
      for (let n = 0; n < 200; n++) {
        if (await evaluate(fn)) return;
        await delay(200);
      }
      throw Error("timeout");
    };
    await wait(() => !!document.querySelector("#use-memory:checked"));
    row.ua = await evaluate(() => navigator.userAgent);
    row.selected = await evaluate(() =>
      Array.from(
        document.querySelectorAll("#choices input:checked"),
        (x) => x.id,
      ),
    );
    await evaluate(() => document.querySelector("#start").click());
    await wait(
      () =>
        !!document.querySelector("article tbody tr") &&
        document.querySelector("progress").hidden,
    );
    row.rows = await evaluate(() =>
      Array.from(document.querySelectorAll("article tbody tr"), (tr) =>
        Array.from(tr.cells, (c) => c.textContent),
      ),
    );
    assert.equal(row.rows.length, row.selected.length * 2);
    assert.ok(
      row.selected.length >= 4 && row.rows.every((c) => c[1] === "PASS"),
    );
    if (row.selected.includes("use-opfs")) {
      row.subview = await evaluate(async () => {
        const root = await navigator.storage.getDirectory();
        const key = "hm-test-" + crypto.randomUUID();
        const file = await root.getFileHandle(key, { create: true });
        const check = async (bytes) => {
          const sink = await file.createWritable();
          await sink.write(bytes);
          await sink.close();
          return [
            ...new Uint8Array(await (await file.getFile()).arrayBuffer()),
          ];
        };
        try {
          const bytes = Uint8Array.of(1, 2, 3, 4);
          return {
            raw: await check(bytes.subarray(1, 3)),
            compact: await check(bytes.slice(1, 3)),
          };
        } finally {
          await root.removeEntry(key);
        }
      });
      row.rawStatus = String(row.subview.raw) === "2,3" ? "PASS" : "FAIL";
      assert.deepEqual(row.subview.compact, [2, 3]);
    }
    // Execute as an application module. WebDriver's isolated realm has distinct constructors.
    await evaluate(() => {
      const script = document.createElement("script");
      script.type = "module";
      script.src = "/file-storage/vendor.js";
      document.head.append(script);
      return true;
    });
    await wait(() => !!document.documentElement.dataset.libResult);
    row.library = JSON.parse(
      await evaluate(() => document.documentElement.dataset.libResult),
    );
    assert.equal(row.library.roundTrips, 6);
    assert.equal(row.library.conflicts, 3);
    row.status = "PASS";
  } catch (e) {
    row.error = String(e).slice(0, 400);
    if (row.status === "FAIL") process.exitCode = 1;
  } finally {
    if (session) await command(session, undefined, "DELETE").catch(() => {});
    driver?.kill();
    await ctx?.close();
  }
  console.log(JSON.stringify(row));
}
writeFileSync("desktop.json", JSON.stringify(results, null, 2));
await server.close();
