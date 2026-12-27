# Decision 001 · File placement

Model files account for most bytes. A runtime knows which versions and parts form a complete model. An application registers that runtime through the provider contract so it can locate and share existing files without copying them into another store.

## Placement for new writes

1. Registered assets remain with their provider. Import and removal are explicit.
2. Local streams and random-access requests go to OPFS. An optional declared stream length checks completeness.
3. Other local files up to and including **262,144 bytes** use IndexedDB. Larger ones use OPFS.
4. The catalog records the result. Reopening or changing a threshold leaves existing versions in place. Explicit replacement applies the rule again and keeps the previous version visible until commit.

## Evidence and trade-offs

The [2,016 historical cycles](results/THRESHOLD.md) gave equal weight to each engine, content and size combination. Most benefit came from Firefox. WebKit took 9.5 ms longer for 21 files in the holdout compared with OPFS alone. That experiment used synchronous OPFS in a worker. The package uses asynchronous OPFS, a separate publication step and a verification pass. Benchmark results cannot establish a package speedup or a universal optimal cutoff.

Compare changes on the same machine, through the installed API, by engine and workload. Include p95, memory, failures and time to recover. Prefer eliminating work, copies, dependencies and exceptional paths. Record regressions and operational costs as well as improvements. Require a new decision before adding automatic migration, device training, RAM caching or extension rules. Preserve completeness, version checks and safe cleanup.
