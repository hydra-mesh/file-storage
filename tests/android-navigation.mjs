// Feed a dropped first launch and the emulator home screen into the real runner.
import cp from "node:child_process";
import timers from "node:timers/promises";
import { syncBuiltinESMExports } from "node:module";
import assert from "node:assert/strict";

// Advance the polling loop deterministically. Keep the document registered
// across both retry opportunities before returning a result.
let tick = 0,
  registration;
timers.setTimeout = async () => {
  tick++;
  if (!registration) return;
  const { visit, base } = await registration;
  if (tick === 24) {
    const report = {
      visit,
      round: 3,
      status: mode === "fail" ? "FAIL" : "PASS",
      ua: "Android simulation",
    };
    await fetch(base + "result", {
      method: "POST",
      body: JSON.stringify(report),
    });
  }
};
let launches = 0;
const mode = process.argv[2] ?? "lost";
assert.ok(["normal", "lost", "fail"].includes(mode));
cp.execFileSync = (bin, args) => {
  assert.equal(bin, "adb");
  if (args[0] === "get-serialno") return "emulator-1234";
  if (args[1] === "cat") return '<node text="Discover" />';
  if (args[2] === "start") {
    launches++;
    if (launches === (mode === "normal" ? 1 : 2)) {
      const base = args[args.indexOf("-d") + 1];
      registration = fetch(base + "visit", { method: "POST" }).then(
        async (response) => ({ base, visit: await response.text() }),
      );
    }
  }
  return "ok";
};
syncBuiltinESMExports();
const test = import("../scripts/android-library.mjs");
if (mode === "fail")
  await assert.rejects(test, { actual: "FAIL", expected: "PASS" });
else await test;
assert.equal(launches, mode === "normal" ? 1 : 2);
