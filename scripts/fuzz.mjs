import { build } from "vite";
import { createServer } from "node:http";
import { appendFileSync } from "node:fs";
import { resolve } from "node:path";
import { cpus, platform, release } from "node:os";
import { execFileSync } from "node:child_process";
import { chromium, firefox, webkit } from "playwright";

const [
  engines = "chromium,firefox,webkit",
  seedText = "1729",
  stepsText = "48",
  path = "results/fuzz.jsonl",
  chunkText = "257",
] = process.argv.slice(2);
const config = {
  seed: Number(seedText),
  steps: Number(stepsText),
  chunk: Number(chunkText),
};
for (const [key, min, max] of [
  ["seed", 0, 2 ** 32 - 1],
  ["steps", 1, 512],
  ["chunk", 2, 4096],
]) {
  if (
    !Number.isSafeInteger(config[key]) ||
    config[key] < min ||
    config[key] > max
  )
    throw Error("Invalid " + key);
}
const revision =
  process.env.GITHUB_SHA ||
  execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();

// Serve the compiled consumer alone, with hashed worker chunks. Never expose the checkout or a dev server.
const bundle = await build({
  configFile: false,
  logLevel: "error",
  worker: { format: "es" },
  build: {
    write: false,
    target: "es2022",
    assetsInlineLimit: 0,
    rollupOptions: {
      input: [resolve("examples/index.html"), resolve("scripts/fuzz.html")],
    },
  },
});
const files = new Map(
  [bundle]
    .flat()
    .flatMap((result) => result.output)
    .map((item) => ["/" + item.fileName, item]),
);
const server = createServer((req, res) => {
  const item = files.get(req.url);
  if (!item) {
    res.writeHead(404);
    res.end();
    return;
  }
  res.setHeader(
    "content-type",
    item.fileName.endsWith(".html")
      ? "text/html; charset=utf-8"
      : "text/javascript",
  );
  res.setHeader("cache-control", "no-store");
  res.end(item.type === "chunk" ? item.code : item.source);
});
await new Promise((ok, reject) =>
  server.once("error", reject).listen(0, "127.0.0.1", ok),
);
const url = "http://127.0.0.1:" + server.address().port;

async function runPhase(context, backend, phase) {
  const page = await context.newPage();
  try {
    await page.goto(url + "/scripts/fuzz.html");
    await page.waitForFunction(() => !!globalThis.checkPhase);
    return await page.evaluate((args) => globalThis.checkPhase(args), {
      ...config,
      backend,
      phase,
    });
  } catch (error) {
    return { status: "FAIL", error: String(error) };
  } finally {
    await page.close();
  }
}

async function probe(engine) {
  const context = await { chromium, firefox, webkit }[
    engine
  ].launchPersistentContext("");
  const record = {
    engine,
    revision,
    browser: context.browser().version(),
    platform: platform(),
    release: release(),
    cpu: cpus()[0]?.model,
    config,
    rows: [],
  };
  try {
    const page = await context.newPage();
    try {
      await page.goto(url + "/examples/index.html");
      const result = page.locator("#result[data-status]");
      record.consumer = {
        status: await result.getAttribute("data-status"),
        message: await result.textContent(),
      };
    } catch (error) {
      record.consumer = { status: "FAIL", error: String(error) };
    } finally {
      await page.close();
    }
    let reference;
    for (const backend of [
      "memory",
      "opfs",
      "sync",
      "indexeddb",
      "idb",
      "cache",
    ]) {
      const apply = await runPhase(context, backend, "apply");
      const row = { backend, apply, status: apply.status };
      if (apply.status === "PASS") {
        row.reopen = await runPhase(context, backend, "reopen");
        row.status = row.reopen.status;
        reference ??= apply.transcript;
        if (JSON.stringify(reference) !== JSON.stringify(apply.transcript)) {
          row.status = "FAIL";
          row.error = "Differential transcript mismatch";
        }
      }
      record.rows.push(row);
      console.log(
        engine,
        backend,
        row.status,
        row.error || apply.error || row.reopen?.error || "",
      );
    }
    const statuses = [record.consumer, ...record.rows].map((r) => r.status);
    record.status = statuses.includes("FAIL")
      ? "FAIL"
      : statuses.includes("UNSUPPORTED")
        ? "PARTIAL"
        : "PASS";
    appendFileSync(path, JSON.stringify(record) + "\n");
    if (record.status === "FAIL") process.exitCode = 1;
  } finally {
    await context.close();
  }
}

try {
  for (const name of engines.split(",")) {
    if (name === "build") {
      console.log("Built", [...files.keys()]);
      continue;
    }
    await probe(name);
  }
} finally {
  server.close();
}
