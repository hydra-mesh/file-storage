import { createServer } from "vite";
import { chromium, firefox, webkit } from "playwright";
import { execSync } from "node:child_process";
import { cpus, platform, release } from "node:os";
import { appendFileSync } from "node:fs";
const mode = ["publish", "threshold"].includes(process.argv[4])
  ? process.argv[4]
  : "placement";
const server = await createServer({
  server: { port: 5198, strictPort: true, hmr: false, watch: null },
});
await server.listen();
try {
  for (const engine of (process.argv[2] || "chromium,firefox,webkit").split(
    ",",
  )) {
    const context = await { chromium, firefox, webkit }[
      engine
    ].launchPersistentContext("");
    try {
      const page = await context.newPage();
      await page.goto("http://localhost:5198/file-storage/");
      const record = await page.evaluate(
        (mode) =>
          new Promise((resolve, reject) => {
            const worker = new Worker("/file-storage/scripts/" + mode + ".ts", {
              type: "module",
            });
            worker.onmessage = (e) => resolve(e.data);
            worker.onerror = (e) => reject(Error(e.message));
            setTimeout(() => reject(Error("timeout")), 600000);
          }),
        mode,
      );
      console.log(engine, record.status, record.error);
      appendFileSync(
        process.argv[3] || "results/" + mode + ".jsonl",
        JSON.stringify({
          engine,
          version: context.browser().version(),
          platform: platform(),
          release: release(),
          cpu: cpus()[0].model,
          revision: execSync("git rev-parse HEAD").toString().trim(),
          ...record,
        }) + "\n",
      );
    } finally {
      await context.close();
    }
  }
} finally {
  await server.close();
}
