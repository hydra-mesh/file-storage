// Reproduce a document replacement during Chrome startup using a disposable browser.
import { chromium } from "playwright";
import { syncBuiltinESMExports } from "node:module";
import cp from "node:child_process";
import assert from "node:assert/strict";
const ctx = await chromium.launchPersistentContext("", {
  userAgent: "Chromium Android navigation simulation",
});
try {
  const page = await ctx.newPage();
  let launches = 0,
    visits = 0,
    navigation;
  page.on("request", (r) => {
    if (new URL(r.url()).pathname === "/visit") visits++;
  });
  cp.execFileSync = (bin, args) => {
    assert.equal(bin, "adb");
    if (args[0] === "get-serialno") return "emulator-1234";
    if (args[2] === "start") {
      launches++;
      const url = args[args.indexOf("-d") + 1];
      navigation = (async () => {
        await page.goto(url);
        await page.waitForTimeout(500);
        await page.reload();
      })();
    }
    return "ok";
  };
  syncBuiltinESMExports();
  await import("../scripts/android-library.mjs");
  await navigation;
  assert.equal(launches, 1);
  assert.equal(visits, 1);
} finally {
  await ctx.close();
}
