# Test and release tools

Run commands from the repository root with Node 24. [Testing](../docs/testing.md) lists the supported checks, browser requirements and thresholds. [Release instructions](../docs/releases.md) cover packaging and publication.

- Scripts ending in `-library.mjs` exercise the public bundle or its installed tarball. The Android workflow uses disposable emulators only.
- [live.mjs](live.mjs) checks the public site. [offline.mjs](offline.mjs) uses a local service worker and writes an ignored result.
- [check-results.mjs](check-results.mjs), [analyse.mjs](analyse.mjs) and [threshold-report.mjs](threshold-report.mjs) verify historical data and regenerate the original tables.
- The other research runners concern adapters, model fixtures or integration experiments. See [historical protocols](../research/archive/scripts/) before running them. Use a disposable checkout, a fresh output path and synthetic data.
