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
let info={ua:navigator.userAgent};
try {
 const {createFileStorage}=await import('/lib.js');
 const {check}=await import('/check.js');
 Object.assign(info,await check(createFileStorage),{status:"PASS"});
}catch(e){Object.assign(info,{status:"FAIL",code:e.code,error:String(e),cause:String(e.cause)})}
await fetch('/result',{method:'POST',body:JSON.stringify(info)})
</script>`;
let result;
const server = createServer((req, res) => {
  if (req.url === "/result" && req.method === "POST") {
    let body = "";
    req.on("data", (d) => (body += d));
    req.on("end", () => {
      result = JSON.parse(body);
      res.end("ok");
    });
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
  for (let i = 0; i < 32 && !result; i++) {
    await delay(2500);
    if (!result && i % 4 === 2) {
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
  assert.equal(result?.status, "PASS");
  assert.match(result.ua, /Android/);
} finally {
  server.close();
}
