// Local-only service worker and restart probe. No service worker is shipped to Pages.
import { chromium } from "playwright";
import { createServer } from "node:http";
import { readFileSync, writeFileSync } from "node:fs";
import { execSync } from "node:child_process";
import { once } from "node:events";
import assert from "node:assert/strict";
const sw = `
self.addEventListener('install',e=>e.waitUntil(self.skipWaiting()))
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()))
self.addEventListener('fetch',e=>{
 e.respondWith((async()=>{
 const cache=await caches.open('shell')
 const hit=await cache.match(e.request)
 if(hit)return hit
 const response=await fetch(e.request)
 if(response.ok)await cache.put(e.request,response.clone())
 return response
 })())
})`;
let offline = false,
  requests = 0;
const server = createServer((req, res) => {
  if (offline) {
    requests++;
    res.writeHead(503);
    res.end();
    return;
  }
  const path = req.url.replace(/^\/file-storage\//, "") || "index.html";
  if (!/^(assets\/)?[\w.-]+\.(js|html|woff2|svg|css)$/.test(path)) {
    res.writeHead(404);
    res.end();
    return;
  }
  const mime = {
    woff2: "font/woff2",
    js: "application/javascript",
    css: "text/css",
    html: "text/html",
    svg: "image/svg+xml",
  };
  res.setHeader("content-type", mime[path.split(".").at(-1)]);
  res.end(path === "offline.js" ? sw : readFileSync("dist/" + path));
});
server.listen(0, "127.0.0.1");
await once(server, "listening");
const ctx = await chromium.launchPersistentContext("");
const results = {
  revision: execSync("git rev-parse HEAD").toString().trim(),
  browser: ctx.browser().version(),
  runs: [],
};
try {
  const page = await ctx.newPage();
  await page.addInitScript(() => {
    window.workerBalance = { started: 0, stopped: 0 };
    window.Worker = class extends Worker {
      constructor(...args) {
        super(...args);
        window.workerBalance.started++;
      }
      terminate() {
        super.terminate();
        window.workerBalance.stopped++;
      }
    };
  });
  await page.goto(
    "http://127.0.0.1:" + server.address().port + "/file-storage/",
  );
  await page.evaluate(async () => {
    await navigator.serviceWorker.register("./offline.js");
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller)
      await new Promise((r) =>
        navigator.serviceWorker.addEventListener("controllerchange", r, {
          once: true,
        }),
      );
  });
  for (const phase of ["online", "offline"]) {
    offline = phase === "offline";
    await ctx.setOffline(offline);
    await page.reload();
    await page.waitForSelector("#use-memory:checked");
    for (let i = 0; i < 6; i++) {
      await page.click("#start");
      if (i % 2 === 0) await page.click("#start");
      await page.waitForFunction(
        () => document.querySelector("progress").hidden,
      );
      const record = await page.evaluate(() => ({
        ...window.workerBalance,
        status: document.querySelector("#status").textContent,
      }));
      results.runs.push({ phase, ...record });
      assert.equal(record.started, record.stopped);
      assert.match(record.status, i % 2 === 0 ? /Geannuleerd/ : /Klaar/);
    }
    await page.click("#clean");
    await page.waitForFunction(() =>
      document.querySelector("#status").textContent.includes("gewist"),
    );
    assert.deepEqual(await page.evaluate(() => caches.keys()), ["shell"]);
  }
  results.offlineRequests = requests;
  assert.equal(requests, 0);
  results.status = "PASS";
} catch (e) {
  results.status = "FAIL";
  results.error = String(e);
  throw e;
} finally {
  writeFileSync("results/offline.json", JSON.stringify(results, null, 2));
  await ctx.close();
  server.close();
}
