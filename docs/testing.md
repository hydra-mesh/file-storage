# Testing and evidence

Use Node 24, npm and a clean checkout. Install dependencies with `npm ci`, install browsers with `npx playwright install --with-deps chromium firefox webkit`, then run `npm run build`. Use disposable profiles. Keep performance runs sequential on each machine. Record the revision, operating system, browser, seed and first failure before retrying.

## Release checks

| Command | What must pass |
| --- | --- |
| `npm test` and `npm run lint` | Typed contracts, argument boundaries, fixture generation, retention, report parsing and formatting |
| `npm run test:docs` | Local documentation targets and relative links in package documents resolve |
| `npm run test:release` | On Linux with tar, zip and unzip, both archives contain exactly the expected files and match the build |
| `npm run test:consumer -- 1729 40` | Offline installation, TypeScript compilation, README example, generated operations, reopening and exact bytes on three engines |
| `npm run e2e` | [Lab checks](../tests/README.md) at 320, 390, 768 and 1360 CSS pixels with keyboard, zoom, reduced motion and Chromium accessibility checks |
| `npm run test:extended` | 500 generated consumer steps per engine including a 64 MiB stream, missing capabilities, corruption, 1,000 chaos steps and browser failures |
| `ALL_SUITES=1 npm run test:live -- "$(git rev-parse HEAD)"` | All nine deployed suites export passing reports for the requested commit and clean up their data |

On a push to main, [Browser lab](../.github/workflows/pages.yml) also runs short fuzz sequences, process interruption, offline replay, package checks and evidence validation. Find screenshots in browser-layout and verified archives in distribution. A controlled error against a missing capability proves the error path only.

## Extended workflows

Use GitHub Actions → Run workflow on the intended revision. No private data is needed.

- [Storage qualification](../.github/workflows/qualification.yml) saves fault, corruption, capability, chaos, profile, latency and five-minute load reports in storage-qualification. Consumer results are in the log.
- [Hosted desktop compatibility](../.github/workflows/platforms.yml) saves screenshots and vendor reports by OS. [Android storage](../.github/workflows/android.yml) logs HYDRA_ANDROID for disposable emulators. Each test document owns its namespace and repeats the checks three times.
- [Storage heap endurance](../.github/workflows/heap.yml) collects separate four-hour runs per OS. See [retained heap measurements](endurance.md).

## Reference results and limits

These runs predate the release and cover the same runtime code. They describe their own environments.

- [Fault injection](../results/fault-deep.json) recovered the previous or newly published version across process termination. [Corruption checks](../results/corrupt-library.json) passed 34 cases per engine, up from [8 per engine](../results/corrupt-before.json). [Missing capabilities](../results/capabilities-library.json) passed 28 cases per engine.
- [Fuzzing](../results/chaos-library.json) used seed 47291 for 5,000 actions and 25,000 invalid calls per engine. Repeat with `node scripts/chaos-library.mjs 47291 5000`. Preserve the failing prefix and reduce the step count to isolate the first mismatch.
- [Concurrency](../results/shock-library.json) covered a one-second pause, a stalled source, 1,008 cancelled writers and 1,008 successful independent tasks. [Large-file verification](../results/large-verified.json) covered 4 GiB plus 4,097 bytes in Chromium. Run `node scripts/large-library.mjs --4gib` with more than 8 GiB of free disk and browser quota.
- [Mixed versions](../results/upgrade-library.json) rejected the second conditional writer. WebKit 0.1 cannot handle maximum-length lock names. Build revision 6da1120 separately and pass its lib/index.js to `node scripts/upgrade-library.mjs`.
- [Desktop checks](https://github.com/hydra-mesh/file-storage/actions/runs/52018108007) passed on nine combinations, including Safari. Two [ephemeral WebKit profiles](../results/matrix-library.json) could not open OPFS and returned IO. One [Android 14 conflict](https://github.com/hydra-mesh/file-storage/actions/runs/52018090770) remains unexplained. [Isolated retries](https://github.com/hydra-mesh/file-storage/actions/runs/52018495634) passed on Android 14, 15 and 16.

Physical phones, iOS Safari, power loss and real provider integrations still need device or application validation. See [historical protocols](../research/README.md) for experiments and earlier failures.
