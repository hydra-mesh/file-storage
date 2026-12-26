// Exercise the built ESM library in real localhost pages and dedicated workers.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { once } from "node:events";
import { platform, release } from "node:os";
import { chromium, firefox, webkit, devices } from "playwright";

const bundle = readFileSync("lib/index.js");
const report = {
  revision: execFileSync("git", ["rev-parse", "HEAD"], {
    encoding: "utf8",
  }).trim(),
  sha256: createHash("sha256").update(bundle).digest("hex"),
  os: [platform(), release()],
  profiles: [],
};

// Each row uses a fresh browser context with its own data. Keep a second reader
// alive while a worker disappears in the middle of a replacement.
const workerCode = `
 import {createFileStorage} from "./index.js";
 self.onmessage=async({data:version})=>{
 try{
  const storage=await createFileStorage({namespace:"matrix"});
  const bytes=new Uint8Array(await (await storage.get("shared")).arrayBuffer());
  if(bytes.length!==262145 || !bytes.every(n=>n===41))throw Error("worker received wrong generation");
  const source=Uint8Array.of(0,12,34,56,0);
  await storage.save("from-worker",new ReadableStream({
    start(c){c.enqueue(source.subarray(1,4));c.close();}
  }),{size:3});
  await storage.close();
  const writer=await createFileStorage({namespace:"matrix"});
  let sent=false;
  await writer.save("shared",new ReadableStream({
    pull(c){
      if(!sent){sent=true;c.enqueue(new Uint8Array(16384));return}
      postMessage("staged");return new Promise(()=>{});
    }
  },{highWaterMark:0}),{expectedVersion:version});
  throw Error("unexpected publication");
 }catch(e){postMessage(String(e))}
 };
 postMessage("ready");
`;
const html = `<!doctype html><meta name="viewport" content="width=device-width">
<script>
addEventListener("pageshow",e=>window.restored=e.persisted);
addEventListener("unhandledrejection",e=>{throw e.reason});
</script>
<script type="module">import {createFileStorage} from "./index.js";
window.openStore=()=>createFileStorage({namespace:"matrix"});
window.checkBytes=async(file,length,value)=>{
 const b=new Uint8Array(await file.arrayBuffer());
 if(b.length!==length||!b.every(n=>n===value))throw Error("byte mismatch");
};</script>`;
const paths = new Map([
  ["/storage/index.js", bundle],
  ["/storage/worker.js", workerCode],
  ["/storage/", html],
  ["/away", "<!doctype html>"],
]);
const server = createServer((req, res) => {
  if (!paths.has(req.url)) {
    res.writeHead(404).end();
    return;
  }
  res.setHeader(
    "Content-Type",
    req.url.endsWith(".js") ? "text/javascript" : "text/html",
  );
  res.end(paths.get(req.url));
});
server.listen(0, "127.0.0.1");
await once(server, "listening");
const url = "http://127.0.0.1:" + server.address().port + "/storage/";

async function exercise(context, row) {
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto(url);
  row.observed = await page.evaluate(() => ({
    mobileTouch: navigator.maxTouchPoints > 0,
    width: innerWidth,
    secure: isSecureContext,
    locks: !!navigator.locks,
    indexedDB: !!globalThis.indexedDB,
  }));
  const available = await page.evaluate(async () => {
    try {
      await navigator.storage.getDirectory();
      return true;
    } catch (e) {
      return e.name;
    }
  });
  if (available !== true) {
    row.opfs = available;
    row.rejection = await page.evaluate(async () => {
      try {
        const s = await openStore();
        await s.close();
        return "accepted";
      } catch (e) {
        return e.code;
      }
    });
    assert(["UNSUPPORTED", "IO"].includes(row.rejection));
    assert.deepEqual(errors, []);
    assert.equal(row.engine, "webkit");
    assert.equal(row.profile, "ephemeral");
    row.status = "BLOCKED";
    return;
  }
  row.initial = await page.evaluate(async () => {
    window.store = await openStore();
    const a = await store.save("notes", new Uint8Array(262144).fill(17));
    window.old = await store.save("shared", new Uint8Array(262145).fill(41));
    window.worker = new Worker("worker.js", { type: "module" });
    await new Promise((resolve, reject) => {
      worker.onmessage = (e) =>
        e.data === "ready" ? resolve() : reject(Error(e.data));
      worker.onerror = (e) => reject(Error(e.message));
    });
    return [a.backend, old.backend];
  });
  assert.deepEqual(row.initial, ["indexeddb", "opfs"]);
  await context.setOffline(true);
  row.offline = await page.evaluate(async () => {
    if (navigator.onLine) throw Error("offline signal missing");
    const staged = new Promise((resolve, reject) => {
      worker.onmessage = (e) =>
        e.data === "staged" ? resolve() : reject(Error(e.data));
      worker.onerror = (e) => reject(Error(e.message));
    });
    worker.postMessage(old.version);
    await staged;
    await checkBytes(await store.get(old), 262145, 41);
    const bytes = new Uint8Array(
      await (await store.get("from-worker")).arrayBuffer(),
    );
    if (bytes.join() !== "12,34,56") throw Error("worker subarray");
    worker.terminate();
    const next = await store.save("shared", new Uint8Array(262145).fill(42), {
      expectedVersion: old.version,
    });
    await checkBytes(await store.get(next), 262145, 42);
    // Deliberately leave this instance open across navigation.
    return {
      workerRead: true,
      workerWrite: true,
      oldVisibleDuringWrite: true,
      replacedAfterTermination: true,
    };
  });
  await context.setOffline(false);
  await page.goto(new URL("/away", url).href);
  await page.evaluate(async () => {
    const { createFileStorage } = await import("/storage/index.js");
    const writer = await createFileStorage({ namespace: "matrix" });
    await writer.save("shared", new Uint8Array(262145).fill(43));
    await writer.close();
  });
  await page.goBack({ waitUntil: "commit" });
  await page.waitForFunction(() => typeof window.restored === "boolean");
  row.bfcache = await page.evaluate(() => window.restored);
  for (const step of ["back", "reload"]) {
    if (step === "reload") await page.reload();
    row[step] = await page.evaluate(async (cleanup) => {
      const s = window.restored ? window.store : await openStore();
      await checkBytes(await s.get("notes"), 262144, 17);
      await checkBytes(await s.get("shared"), 262145, 43);
      const v = new Uint8Array(
        await (await s.get("from-worker")).arrayBuffer(),
      );
      if (v.join() !== "12,34,56") throw Error("reopened subarray");
      if ((await s.list()).length !== 3) throw Error("wrong inventory");
      if (cleanup) {
        for (const entry of await s.list()) await s.remove(entry.key);
        if ((await s.list()).length) throw Error("logical files left");
        const dir = await (
          await navigator.storage.getDirectory()
        ).getDirectoryHandle("hydra-files-v1-matrix");
        for await (const name of dir.keys())
          throw Error("physical entry left " + name);
      }
      await s.close();
      return true;
    }, step === "reload");
  }
  assert.deepEqual(errors, []);
  row.status = "PASS";
}

async function run(engine, profile, device, options = {}) {
  const row = { engine: engine.name(), profile, device, status: "FAIL" };
  report.profiles.push(row);
  let browser, context, timer;
  try {
    const mobile = devices[device] ?? {};
    if (profile === "persistent") {
      context = await engine.launchPersistentContext("", {
        ...options,
        ...mobile,
      });
      browser = context.browser();
    } else {
      browser = await engine.launch(options);
      context = await browser.newContext(mobile);
    }
    row.version = browser.version();
    await Promise.race([
      exercise(context, row),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(Error("45 s timeout")), 45000);
      }),
    ]);
  } catch (e) {
    row.error = String(e);
    process.exitCode = 1;
  } finally {
    clearTimeout(timer);
    await context?.close();
    await browser?.close();
    console.log(
      device,
      row.engine,
      profile,
      row.status,
      row.error ?? row.opfs ?? "",
    );
  }
}

try {
  // Playwright's headless shell disables bfcache. Run the full browser too.
  await run(chromium, "persistent", "desktop-bfcache", {
    channel: "chromium",
    ignoreDefaultArgs: ["--disable-back-forward-cache"],
  });
  for (const profile of ["persistent", "ephemeral"]) {
    for (const engine of [chromium, firefox, webkit])
      await run(engine, profile, "desktop");
    await run(chromium, profile, "Pixel 8");
    await run(webkit, profile, "iPhone 16");
    for (const executablePath of [
      "/usr/bin/chromium",
      "/usr/bin/google-chrome",
      "/usr/bin/microsoft-edge",
    ])
      if (existsSync(executablePath))
        await run(chromium, profile, executablePath, { executablePath });
  }
} finally {
  server.close();
  writeFileSync(
    process.argv[2] ?? "results/matrix-library.local",
    JSON.stringify(report, null, 2) + "\n",
  );
}
