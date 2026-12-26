import {
  expect,
  test as base,
  chromium,
  firefox,
  webkit,
} from "@playwright/test";
import { AxeBuilder } from "@axe-core/playwright";
import { readFile } from "node:fs/promises";
const test = base.extend({
  page: async ({ browserName, baseURL }, use) => {
    const context = await { chromium, firefox, webkit }[
      browserName
    ].launchPersistentContext("", { baseURL });
    try {
      await use(await context.newPage());
    } finally {
      await context.close();
    }
  },
});
base(
  "ephemeral context detects inaccessible OPFS without breaking other methods",
  async ({ page }) => {
    await page.goto("./");
    await expect(page.locator("#use-memory")).toBeChecked();
    const accessible = await page.evaluate(async () => {
      try {
        await navigator.storage.getDirectory();
        return true;
      } catch {
        return false;
      }
    });
    if (!accessible)
      expect(await page.locator("#use-opfs").isChecked()).toBe(false);
    await page.locator("#start").click();
    await expect(page.locator("#status")).toContainText("Klaar");
    await expect(page.locator("tbody tr")).toHaveCount(
      2 * (await page.locator("#choices input:checked").count()),
    );
    if (!accessible) {
      await page.locator("#suites button").nth(6).click();
      await page.locator("#start").click();
      await expect(page.locator("#status")).toContainText("BLOCKED");
    }
  },
);
test.beforeEach(async ({ page }) => {
  await page.goto("./");
  await expect(page.locator("#use-memory")).toBeChecked();
});
test("keyboard, integrity, local report, import, isolation and cleanup", async ({
  page,
  baseURL,
}) => {
  const requests: string[] = [];
  page.on("request", (req) => {
    if (new URL(req.url()).origin !== new URL(baseURL!).origin)
      requests.push(req.url());
  });
  await page.evaluate(async () => {
    const cache = await caches.open("outside-lab");
    await cache.put("/sentinel", new Response("safe"));
  });
  const start = page.locator("#start");
  await start.focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("#status")).toContainText("Klaar");
  const selected = await page.locator("#choices input:checked").count();
  const winKit =
    process.platform === "win32" && test.info().project.name === "webkit";
  expect(selected).toBeGreaterThanOrEqual(winKit ? 4 : 6);
  console.log(
    "Active methods",
    await page
      .locator("#choices input:checked")
      .evaluateAll((els) => els.map((e) => e.id)),
  );
  await expect(page.locator("article tbody tr")).toHaveCount(2 * selected);
  const wait = page.waitForEvent("download");
  await page.locator("#save").click();
  const file = await (await wait).path();
  const raw = JSON.parse(await readFile(file, "utf8"));
  expect(raw.rows.every((r: { status: string }) => r.status === "PASS")).toBe(
    true,
  );
  if (process.env.EXPECT_SHA) expect(raw.revision).toBe(process.env.EXPECT_SHA);
  await page.locator("#file").setInputFiles({
    name: "invalid.json",
    mimeType: "application/json",
    buffer: Buffer.from('{"version":1}'),
  });
  await expect(page.locator("#status")).toContainText(/Error/);
  await page.locator("#file").setInputFiles(file);
  await expect(page.locator("article")).toHaveCount(2);
  await page.getByLabel("Maatstaf in grafiek").selectOption("p95Ms");
  await expect(page.locator(".series")).toHaveCount(2 * selected);
  await page.getByLabel("Proef in grafiek").selectOption("read");
  await expect(page.locator(".series")).toHaveCount(2 * selected);
  await page.locator("#clean").click();
  await expect(page.locator("#status")).toContainText("gewist");
  expect(
    await page.evaluate(
      async () => await (await caches.match("/sentinel"))?.text(),
    ),
  ).toBe("safe");
  expect(requests).toEqual([]);
});
test("layout, accessibility and reduced motion", async ({
  page,
  browserName,
}, info) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const width of [1360, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    await page.evaluate(async () => {
      await document.fonts.ready;
    });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
    await page.screenshot({
      path: info.outputPath(width + ".png"),
      fullPage: true,
    });
  }
  await page.setViewportSize({ width: 1100, height: 800 });
  await page.locator("details summary").click();
  if (browserName === "chromium") {
    const results = await new AxeBuilder({ page }).analyze();
    expect(
      results.violations.map((v) => [v.id, v.nodes.map((n) => n.target)]),
    ).toEqual([]);
  }
  await page.addStyleTag({ content: "main{zoom:2;max-width:49vw}" });
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(1100);
});
test("large guard, cancellation, recovery and another successful run", async ({
  page,
}) => {
  await page.getByText("Grote bestanden", { exact: true }).first().click();
  const dialog = page.waitForEvent("dialog");
  const click = page.locator("#start").click();
  await (await dialog).dismiss();
  await click;
  await expect(page.locator("article")).toHaveCount(0);
  await page.locator("#suites button").nth(1).click();
  await page.locator("#start").click();
  await page.locator("#start").click();
  await expect(page.locator("#status")).toContainText("Geannuleerd");
  await page.locator("#suites button").nth(6).click();
  await page.locator("#start").click();
  if ((await page.locator("#use-opfs").getAttribute("disabled")) !== null) {
    await expect(page.locator("#status")).toContainText("BLOCKED");
    return;
  }
  await expect(page.locator("#status")).toContainText("Klaar", {
    timeout: process.platform === "win32" ? 60000 : 30000,
  });
  await expect(page.locator("article").first().locator("tbody tr")).toHaveCount(
    28,
  );
});

test("offline after load, concurrent tabs and reload", async ({
  page,
  baseURL,
}) => {
  // Hosted Windows Firefox can take over 30 s to complete all 28 real storage faults.
  const browserContext = page.context();
  const other = await browserContext.newPage();
  await other.goto(baseURL!);
  await expect(other.locator("#use-memory")).toBeChecked();
  const lock = "hydra-mesh-file-storage-phase1-fixtures-v1";
  await other.evaluate(
    (key) =>
      new Promise<void>((resolve) => {
        void navigator.locks.request(
          key,
          () =>
            new Promise<void>((release) => {
              window.addEventListener("done", () => release(), { once: true });
              resolve();
            }),
        );
      }),
    lock,
  );
  await page.locator("#start").click();
  await expect(page.locator("#status")).toContainText(
    "Another storage benchmark",
  );
  await other.close();
  await page.reload();
  await expect(page.locator("#use-memory")).toBeChecked();
  await page.locator("#start").click();
  await expect(page.locator("#status")).toContainText("Klaar");
  await browserContext.setOffline(true);
  try {
    await page.locator("#suites button").nth(6).click();
    await page.locator("#start").click();
    if ((await page.locator("#use-opfs").getAttribute("disabled")) !== null) {
      await expect(page.locator("#status")).toContainText("BLOCKED");
      return;
    }
    await expect(page.locator("#status")).toContainText("Klaar", {
      timeout: process.platform === "win32" ? 60000 : 30000,
    });
  } finally {
    await browserContext.setOffline(false);
  }
});
