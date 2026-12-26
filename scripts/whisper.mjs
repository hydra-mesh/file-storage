// Run only with local, verified model files. No microphone, inference or remote assets.
import { chromium } from "playwright";
import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { execSync } from "node:child_process";
import { cpus, platform, release } from "node:os";
const root = process.argv[2];
const ort = root + "/node_modules/onnxruntime-web";
const files = [
  "encoder_model_quantized.onnx",
  "decoder_model_merged_quantized.onnx",
];
const hashes = [
  "fd9d995b9dcb0520f0dbf6cf68651af639fc385f594d9d876e69ca2802dc438e",
  "6c0c125986b007d2e3734bec84c18bda0152071b90b87fadac6d7764499927a0",
];
const sizes = files.map((f, i) => {
  const b = readFileSync(root + "/model/" + f);
  if (createHash("sha256").update(b).digest("hex") !== hashes[i])
    throw Error(f);
  return b.byteLength;
});
const ctx = await chromium.launchPersistentContext("", {
  args: ["--enable-precise-memory-info"],
});
const page = ctx.pages()[0];
const origin = "http://localhost:4191/";
await page.route("**/*", (route) => {
  const name = route.request().url().slice(origin.length);
  if (!name)
    return route.fulfill({
      contentType: "text/html",
      body: '<script src="/ort.wasm.min.js"></script>',
    });
  if (files.includes(name))
    return route.fulfill({ path: root + "/model/" + name });
  if (/^ort[.\w-]+\.(js|wasm|mjs)$/.test(name))
    return route.fulfill({ path: ort + "/dist/" + name });
  return route.abort();
});
const result = {
  revision: execSync("git rev-parse HEAD").toString().trim(),
  os: [platform(), release()],
  cpu: cpus()[0].model,
  browser: ctx.browser()?.version(),
  ort: JSON.parse(readFileSync(ort + "/package.json")).version,
  files,
  hashes,
  sizes,
  runs: [],
};
try {
  await page.goto(origin);
  const session = await ctx.browser().newBrowserCDPSession();
  const rss = async () =>
    (await session.send("SystemInfo.getProcessInfo")).processInfo.reduce(
      (sum, { id }) => {
        try {
          return (
            sum +
            Number(
              readFileSync("/proc/" + id + "/status", "utf8").match(
                /VmRSS:\s+(\d+)/,
              )[1],
            ) *
              1024
          );
        } catch {
          return sum;
        }
      },
      0,
    );
  for (let round = 0; round < 6; round++)
    for (const backend of round % 2 ? ["opfs", "cache"] : ["cache", "opfs"]) {
      let base = await rss(),
        peak = base;
      const timer = setInterval(async () => {
        peak = Math.max(peak, await rss());
      }, 20);
      try {
        const metrics = await page.evaluate(
          async ({ files, backend, round, hashes }) => {
            ort.env.wasm.numThreads = 1;
            const dir = await (
              await navigator.storage.getDirectory()
            ).getDirectoryHandle("hydra-whisper-lab", { create: true });
            const cache = await caches.open("hydra-whisper-lab");
            if (round === 3) {
              if (backend === "opfs") await dir.removeEntry(files[0]);
              else await cache.delete(files[0]);
            }
            const sessions = [],
              times = [];
            try {
              for (const [index, name] of files.entries()) {
                const start = performance.now();
                let blob,
                  hit = true;
                if (backend === "cache") {
                  let response = await cache.match(name);
                  if (!response) {
                    hit = false;
                    response = await fetch(name);
                    await cache.put(name, response.clone());
                  }
                  blob = response;
                } else {
                  let handle;
                  try {
                    handle = await dir.getFileHandle(name);
                  } catch (error) {
                    if (error.name !== "NotFoundError") throw error;
                    hit = false;
                    handle = await dir.getFileHandle(name, { create: true });
                    await (
                      await fetch(name)
                    ).body.pipeTo(await handle.createWritable());
                  }
                  blob = await handle.getFile();
                }
                const bytes = await blob.arrayBuffer(),
                  ready = performance.now();
                const model = await ort.InferenceSession.create(
                  new Uint8Array(bytes),
                  { executionProviders: ["wasm"] },
                );
                sessions.push(model);
                const end = performance.now();
                const digest = Array.from(
                  new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)),
                  (v) => v.toString(16).padStart(2, "0"),
                ).join("");
                if (digest !== hashes[index]) throw Error("Wrong model");
                times.push({
                  name,
                  hit,
                  loadMs: ready - start,
                  initMs: end - ready,
                  inputs: model.inputNames.length,
                  outputs: model.outputNames.length,
                });
              }
              return times;
            } finally {
              for (const s of sessions) await s.release();
            }
          },
          { files, round, backend, hashes },
        );
        result.runs.push({
          round,
          backend,
          metrics,
          base,
          peak,
          status: "PASS",
        });
      } catch (e) {
        result.runs.push({ round, backend, status: "FAIL", error: String(e) });
      } finally {
        clearInterval(timer);
      }
      console.log(result.runs.at(-1));
      writeFileSync("results/whisper.json", JSON.stringify(result, null, 2));
    }
} finally {
  await ctx.close();
}
