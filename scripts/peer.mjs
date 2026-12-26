// Local experiment only. Two independent profiles and an ephemeral loopback relay.
import { createServer } from "node:http";
import { once } from "node:events";
import { chromium } from "playwright";
import { build } from "vite";
import { randomBytes, randomUUID, createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { cpus, platform, release } from "node:os";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";

const [checkout, fixture, output = "results/peer.local.json"] =
  process.argv.slice(2);
if (!checkout || !fixture)
  throw Error(
    "Usage: node scripts/peer.mjs PEER_CHECKOUT FRAME_BIN [OUTPUT_JSON]",
  );
const peerRoot = resolve(checkout);
const sha = (data) => createHash("sha256").update(data).digest("hex");
const frame = readFileSync(fixture);
const revision = (cwd) =>
  execFileSync("git", ["rev-parse", "HEAD"], { cwd, encoding: "utf8" }).trim();
assert.equal(
  sha(frame),
  "1a605e0ccf27523a3072821ebc63f11b1f2096ea39a176b995525bcdd92e0607",
);
assert.equal(revision(peerRoot), "417eb567d9d34809d522dd0add0045004a953e23");
const { startRelay } = await import(
  pathToFileURL(resolve(peerRoot, "tests/relay.mjs"))
);
async function bundle(entry) {
  const compiled = await build({
    configFile: false,
    logLevel: "error",
    build: {
      write: false,
      target: "es2022",
      lib: { entry, formats: ["es"], fileName: "peer" },
    },
  });
  const chunks = (Array.isArray(compiled) ? compiled[0] : compiled).output;
  assert.equal(chunks.length, 1);
  return chunks[0].code;
}
const network = await bundle(resolve(peerRoot, "dist/index.js"));
const consumer = await bundle("scripts/peer.ts");
const report = {
  revision: revision(process.cwd()),
  peer: revision(peerRoot),
  frameSha256: sha(frame),
  networkSha256: sha(network),
  consumerSha256: sha(consumer),
  harnessSha256: sha(readFileSync("scripts/peer.mjs")),
  platform: platform(),
  release: release(),
  cpu: cpus()[0].model,
  logical: cpus().length,
  browser: "",
  ice: "host only, loopback HTTP and WebSocket servers",
  status: "PARTIAL",
  runs: [],
  errors: [],
};
const browsers = [];
const memory = [];
const pages = [];
const { relay, url } = await startRelay();
const credentials = {
  roomId: randomUUID(),
  secret: randomBytes(24).toString("base64url"),
  signallingUrls: [url],
  iceServers: [],
};
const persist = () =>
  writeFileSync(output, JSON.stringify(report, null, 2) + "\n");
const server = createServer((req, res) => {
  if (req.url === "/network.js" || req.url === "/sink.js") {
    res.setHeader("content-type", "text/javascript");
    res.end(req.url === "/network.js" ? network : consumer);
  } else if (req.url === "/") {
    res.setHeader("content-type", "text/html");
    res.end("<!doctype html><title>Local peer</title>");
  } else {
    res.writeHead(404);
    res.end();
  }
});
server.listen(0, "127.0.0.1");
await once(server, "listening");
const origin = "http://127.0.0.1:" + server.address().port + "/";
async function launch() {
  const browser = await chromium.launch();
  browsers.push(browser);
  report.browser = browser.version();
  memory.push(await browser.newBrowserCDPSession());
  const page = await browser.newPage();
  pages.push(page);
  page.on("pageerror", (e) => report.errors.push(e.name));
  await page.goto(origin);
}
async function rss() {
  if (platform() !== "linux") return null;
  const { processInfo } = await memory[1].send("SystemInfo.getProcessInfo");
  let bytes = 0;
  for (const { id } of processInfo) {
    try {
      bytes +=
        Number(
          readFileSync("/proc/" + id + "/status", "utf8").match(
            /VmRSS:\s+(\d+)/,
          )[1],
        ) * 1024;
    } catch {
      /* process already exited */
    }
  }
  return bytes || null;
}
async function trial(mode, round, size) {
  const row = {
    mode,
    round,
    size,
    waitMs: 12,
    status: "PARTIAL",
    rssSamples: 0,
    rssBase: await rss(),
  };
  row.rssPeak = row.rssBase;
  report.runs.push(row);
  const [sender, receiver] = pages;
  const cfg = { mode, size, waitMs: row.waitMs, name: "frame.bin" };
  await receiver.evaluate((c) => {
    window.incoming = window.lab.receive({
      ...c,
      target: window.room.peers[0].peerId,
    });
  }, cfg);
  let sample;
  const sampleRss = async () => {
    const value = await rss();
    if (value) {
      row.rssPeak = Math.max(value, row.rssPeak ?? 0);
      row.rssSamples++;
    }
  };
  const timer = setInterval(() => {
    if (!sample)
      sample = sampleRss().finally(() => {
        sample = undefined;
      });
  }, 100);
  try {
    row.sender = await sender.evaluate(
      (c) => window.lab.send({ ...c, target: window.room.peers[0].peerId }),
      cfg,
    );
    await receiver.waitForFunction(() => window.incoming.done(), null, {
      timeout: 35000,
    });
    row.receiver = await receiver.evaluate(() => window.incoming.result());
    await sampleRss();
  } finally {
    clearInterval(timer);
    await sample;
  }
  const s = row.sender,
    r = row.receiver;
  const interrupted = mode === "cancel" || mode === "interrupted";
  const prefix = mode === "resume" ? 2 ** 20 : 0;
  const expected = interrupted ? 2 ** 20 : size;
  assert.equal(s.code, interrupted ? "transfer-interrupted" : "");
  assert.equal(s.induced, interrupted);
  assert.equal(s.firstAck, prefix);
  assert.equal(s.lastAck, expected);
  assert.equal(s.bytesRead, expected);
  assert.equal(r.incomingBytes, expected - prefix);
  assert.equal(r.prefixBytes, prefix);
  assert.equal(r.aborted, interrupted);
  assert.equal(r.published, !interrupted);
  assert.equal(r.peakWrites, 1);
  assert.ok(r.peakWriteBytes <= 262144);
  assert.deepEqual(report.errors, []);
  row.status = "PASS";
  console.log(
    mode,
    round,
    Math.round(s.totalMs),
    "ms",
    r.incomingBytes,
    "accepted bytes",
  );
  persist();
}
try {
  await launch();
  await launch();
  await Promise.all(
    pages.map((page) =>
      page.evaluate(
        async ({ credentials, frame }) => {
          const { joinRoom } = await import("/network.js");
          const { connect } = await import("/sink.js");
          window.room = await joinRoom(credentials);
          window.lab = await connect(window.room, frame);
        },
        { credentials, frame: [...frame] },
      ),
    ),
  );
  await Promise.all(
    pages.map((p) =>
      p.waitForFunction(() => window.room.peers.length === 1, null, {
        timeout: 30000,
      }),
    ),
  );
  await trial("normal", 0, 2 ** 20);
  for (let round = 1; round <= 3; round++) {
    const order = ["normal", "slow-reader", "slow-writer"];
    for (let i = 0; i < 3; i++)
      await trial(order[(i + round - 1) % 3], round, 4 * 2 ** 20 + 653);
  }
  for (const failure of ["cancel", "interrupted"]) {
    await trial(failure, 1, 4 * 2 ** 20 + 653);
    await trial("resume", failure === "cancel" ? 1 : 2, 4 * 2 ** 20 + 653);
  }
  await Promise.all(
    pages.map((p) =>
      p.evaluate(async () => {
        await window.lab.cleanup();
        await window.room.leave();
      }),
    ),
  );
  assert.deepEqual(report.errors, []);
  report.status = "PASS";
} catch (error) {
  report.status = "FAIL";
  const last = report.runs.at(-1);
  if (last?.status === "PARTIAL") last.status = "FAIL";
  report.failure = error.message
    .split("\n")[0]
    .replaceAll(credentials.secret, "[redacted]")
    .replaceAll(credentials.roomId, "[room]");
  throw error;
} finally {
  persist();
  await Promise.allSettled(browsers.map((b) => b.close()));
  server.close();
  await relay.close();
}
