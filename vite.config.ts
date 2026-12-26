import { defineConfig } from "vite";
import { execSync } from "node:child_process";
export default defineConfig({
  base: "/file-storage/",
  build: { assetsInlineLimit: 0, target: "es2022" },
  worker: { format: "es" },
  define: {
    "import.meta.env.REVISION": JSON.stringify(
      process.env.GITHUB_SHA ||
        execSync("git rev-parse HEAD").toString().trim(),
    ),
  },
  server: {
    headers: process.env.ISOLATE
      ? {
          "Cross-Origin-Opener-Policy": "same-origin",
          "Cross-Origin-Embedder-Policy": "require-corp",
        }
      : {},
  },
});
