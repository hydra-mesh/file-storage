# Storage benchmark

Open the [public lab](https://hydra-mesh.github.io/file-storage/) or run `npm run dev` and open `/file-storage/`. Choose **Quick check** and **Start benchmark**. Each suite uses synthetic data. OPFS probes write and read a temporary byte. A blocked method has no speed score. Free space, quotas and API policy depend on the browser.

[Presets](main.ts) specify binary units and export exact byte counts. Adapters run one at a time in a worker. Concurrent access varies the task count. Hydra mix uses three tasks. Recovery follows a fixed sequence. The cache suite uses one file and blocks up to 64 KiB.

[Reports](report.ts) render imported values as text. Export JSON before reloading. Up to ten reports stay on the page. Match file size, block size, repetitions and device conditions before comparing [charts](chart.ts). Cache hit rates and asset p95 are averaged across repetitions. Clear test data removes only lab storage. Close other runs before cleanup. No measurements are uploaded.
