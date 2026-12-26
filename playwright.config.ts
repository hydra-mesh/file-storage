import { defineConfig } from "@playwright/test";
const url = process.env.LIVE_URL || "http://localhost:4198/file-storage/";
export default defineConfig({
  testDir: "tests",
  workers: 1,
  timeout: process.platform === "win32" ? 110000 : 65000,
  expect: { timeout: 12000 },
  retries: 0,
  webServer: process.env.LIVE_URL
    ? undefined
    : { command: "npx vite preview --port 4198 --strictPort", url },
  use: {
    baseURL: url,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: (
    [{ name: "chromium" }, { name: "firefox" }, { name: "webkit" }] as const
  ).map(({ name }) => ({ name, use: { browserName: name } })),
});
