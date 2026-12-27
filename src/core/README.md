# Benchmark adapters

The [runner](index.ts) starts a separate module worker for each experiment. It executes the selected adapters in order. Progress includes completed rows so callers can retain partial results on cancellation. A failed trial produces a status row. An aborted or broken worker rejects the run.

Use synthetic data and a fixed block size within each collection. The [contract](types.ts) supports range reads and borrowed buffers. Close each reader before closing the adapter. See [resource estimates](plan.ts), [byte verification](fixture.ts), [unit tests](core.test.ts) and the [research protocol](../../research/archive/src/core/README.md). Production consumers should import [File Storage](../library/README.md).
