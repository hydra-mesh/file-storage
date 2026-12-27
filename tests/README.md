# Browser tests

Run `npm run build` then `npm run e2e` with the Playwright browsers installed. The [lab spec](lab.spec.ts) covers ephemeral and persistent profiles, keyboard navigation, report import and export, cleanup, accessibility, reduced motion, offline operation, tab contention, cancellation and recovery. A controlled rejection in a restricted browser counts as a successful error-handling assertion.

For the installed library, use the [release test matrix](../docs/testing.md). [Archived test plans](../research/archive/tests/) retain the original qualifications and failures.
