import { defineConfig } from "vite";
export default defineConfig({
  build: {
    target: "es2022",
    lib: {
      entry: "src/library/index.ts",
      formats: ["es"],
      fileName: () => "index.js",
    },
    outDir: "lib",
    copyPublicDir: false,
    minify: false,
  },
});
