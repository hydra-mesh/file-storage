// Disposable Android emulator only. The device sees only synthetic test content on loopback.
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import assert from "node:assert/strict";
const adb = (...args) =>
  execFileSync("adb", args, { encoding: "utf8", timeout: 20000 }).trim();
assert.match(adb("get-serialno"), /^emulator-/);
const port = 4161,
  chrome = "com.android.chrome";
const url = "http://127.0.0.1:" + port + "/";
console.log(adb("shell", "getprop", "ro.build.fingerprint"));
console.log(adb("shell", "pm", "list", "packages", "chrome"));
const html = `<!doctype html><title>Hydra device test</title><script type=module>
// Chrome can replace its initial document during onboarding. No storage
// operation may start until this document has remained visible for 6 s.
let visibleSince=performance.now();
document.addEventListener("visibilitychange",()=>{visibleSince=performance.now()});
while(document.hidden || performance.now()-visibleSince<6000){
 await new Promise(resolve=>setTimeout(resolve,250));
}
const visit=await (await fetch('/visit',{method:'POST'})).text();
let info={ua:navigator.userAgent,visit,round:0};
try {
 const {createFileStorage}=await import('/lib.js');
 const {check}=await import('/check.js');
 for(let round=1;round<=3;round++){
   info.round=round;
   Object.assign(info,await check(createFileStorage,"vendor-"+visit));
 }
 info.status="PASS";
}catch(e){Object.assign(info,{status:"FAIL",code:e.code,error:String(e),cause:String(e.cause),stack:e.stack})}
await fetch('/result',{method:'POST',body:JSON.stringify(info)})
</script>`;
let result,
  visits = 0;
const completed = new Set();
const server = createServer((req, res) => {
  if (req.url === "/visit" && req.method === "POST") {
    console.log("Test document", ++visits);
    res.end(String(visits));
    return;
  }
  if (req.url === "/result" && req.method === "POST") {
    let body = "";
    req.on("data", (d) => (body += d));
    req.on("end", () => {
      const report = JSON.parse(body);
      completed.add(report.visit);
      if (!result || report.status !== "PASS") result = report;
      res.end("ok");
    });
    return;
  }
  if (!["/", "/lib.js", "/check.js"].includes(req.url)) {
    res.writeHead(204).end();
    return;
  }
  const file = {
    "/lib.js": "lib/index.js",
    "/check.js": "scripts/vendor-check.mjs",
  }[req.url];
  res.setHeader("content-type", file ? "text/javascript" : "text/html");
  res.end(file ? readFileSync(file) : html);
});
await new Promise((r) => server.listen(port, "127.0.0.1", r));
try {
  adb("reverse", "tcp:" + port, "tcp:" + port);
  adb("shell", "am", "set-debug-app", "--persistent", chrome);
  adb(
    "shell",
    "echo 'chrome --disable-fre --no-first-run --no-default-browser-check' > /data/local/tmp/chrome-command-line",
  );
  adb("shell", "am", "force-stop", chrome);
  function launch() {
    console.log(
      adb(
        "shell",
        "am",
        "start",
        "-a",
        "android.intent.action.VIEW",
        "-d",
        url,
        chrome,
      ),
    );
  }
  launch();
  for (let i = 0; i < 48 && (!result || completed.size < visits); i++) {
    await delay(2500);
    // First-run Chrome dialogs can consume the initial VIEW intent.
    // Once any document has registered, never retry or hide its result.
    if (visits > 0) continue;
    if (i === 7 || i === 19) {
      console.log("No test document yet. Retrying loopback navigation.");
      launch();
    }
    if (i % 4 === 2) {
      try {
        adb("shell", "uiautomator", "dump", "/sdcard/test.xml");
        const nodes = adb("shell", "cat", "/sdcard/test.xml").split("<node ");
        console.log(
          nodes
            .map((n) => n.match(/text="([^"]+)"/)?.[1])
            .filter(Boolean)
            .slice(-8),
        );
        const button = nodes.find((n) =>
          /text="(Use without an account|No thanks|Accept &amp; continue|Skip|Got it|Continue without an account)"/i.test(
            n,
          ),
        );
        const b = button?.match(/bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/);
        if (b)
          adb(
            "shell",
            "input",
            "tap",
            String((+b[1] + +b[3]) >> 1),
            String((+b[2] + +b[4]) >> 1),
          );
      } catch (e) {
        console.log(String(e));
      }
    }
  }
  console.log("HYDRA_ANDROID", JSON.stringify(result));
  assert.ok(visits, "Chrome never opened the local test document");
  assert.equal(result?.status, "PASS");
  assert.equal(completed.size, visits);
  assert.equal(result.round, 3);
  assert.match(result.ua, /Android/);
} finally {
  server.close();
}
