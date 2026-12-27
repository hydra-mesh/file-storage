import { chromium } from "playwright";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const root = "https://hydra-mesh.github.io/file-storage/";
const ctx = await chromium.launchPersistentContext("");
try {
  const page = await ctx.newPage();
  const errors = [],
    external = [];
  page.on("pageerror", (err) => errors.push(String(err)));
  page.on("request", (req) => {
    if (
      req.url().startsWith("http") &&
      (!req.url().startsWith(root) || req.method() !== "GET")
    )
      external.push(req.url());
  });
  page.on("response", (response) => {
    if (!response.ok() && response.status() !== 304)
      errors.push([response.status(), response.url()]);
  });
  const response = await page.goto(root, {
    waitUntil: "domcontentloaded",
    timeout: 60000,
  });
  assert.equal(response.status(), 200);
  await page.locator("#use-memory:checked").waitFor({ timeout: 20000 });
  const suites = process.env.ALL_SUITES ? [0, 1, 2, 3, 4, 5, 6, 7, 8] : [0, 6];
  page.on("dialog", (dialog) => dialog.accept());
  for (const i of suites) {
    await page.locator("#suites button").nth(i).click();
    await page.locator("#start").click();
    await page.waitForFunction(
      () =>
        document.querySelector("progress").hidden &&
        document.querySelector("#status").textContent.length > 0,
      null,
      { timeout: 240000 },
    );
    console.log(i, await page.locator("#status").innerText());
    const download = page.waitForEvent("download");
    await page.locator("#save").click();
    const report = JSON.parse(
      readFileSync(await (await download).path(), "utf8"),
    );
    console.log(report.revision, report.rows.length, report.status);
    if (process.argv[2]) assert.equal(report.revision, process.argv[2]);
    assert.equal(report.status, "PASS");
    if (i === 0) assert.equal(report.rows.length, 12);
    if (i === 6) assert.equal(report.rows.length, 28);
  }
  await page.locator("#clean").click();
  await page.waitForFunction(() =>
    document.querySelector("#status").textContent.includes("cleared"),
  );
  assert.deepEqual(errors, []);
  assert.deepEqual(external, []);
  console.log("PASS", ctx.browser().version(), root);
} finally {
  await ctx.close();
}
