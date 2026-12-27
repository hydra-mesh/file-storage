# Examples

Start with the [installed package example](../README.md#save-and-read-a-file) and [model provider example](../src/library/README.md#external-assets). The [consumer test](../scripts/consumer-library.mjs) compiles and executes the package README in disposable Chromium, Firefox and WebKit profiles.

The [JavaScript](consumer.js) and [TypeScript](consumer.ts) files here exercise the separate benchmark adapters in memory. Run `npm run dev` and open `/file-storage/examples/index.html`. The page verifies a split read and four worker measurements. See the [original experiment](../research/archive/examples/README.md) for the deterministic sequence and failure reduction.
