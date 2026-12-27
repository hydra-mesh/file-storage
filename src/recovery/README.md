# Recovery experiments

These experiments test interruption around publication, reopening and retention using disposable fixtures. A single IndexedDB transaction can publish a pointer while OPFS content lives outside that transaction. The [application protocol](../library/README.md#recovery) has its own tests.

Run `npx vitest run src/recovery` and use the benchmark's Recovery suite for browser checks. Inspect the [recorded outcomes](results.json), [fault injection](experiment.ts), [lifecycle script](lifecycle.mjs) and [historical procedure](../../research/archive/src/recovery/README.md). Run destructive experiments only in disposable profiles.
