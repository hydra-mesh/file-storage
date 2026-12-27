# Retained heap under sustained use

[Workflow 52020185519](https://github.com/hydra-mesh/file-storage/actions/runs/52020185519) measured [079df72](https://github.com/hydra-mesh/file-storage/commit/079df72) on 26–27 December 2026 UTC. The [raw observations](../results/heap/) identify Chromium 161.0.8219.4 and the same runtime bundle shipped in 1.0.0. The release build changes packaging and the benchmark site. The measured bundle SHA-256 is `89e2669085daf1cbd1d1830ae64fa598a65670a34a79b220cca5a16985f1e7c3`.

**All six hosted processes passed** with 394,428 complete cycles. Each OS ran two separate four-hour processes. After early growth, the median retained heap differed by at most 16 bytes between the last two hours of each hosted process. The results show no sustained JavaScript heap growth under this workload.

| Job | Cycles | First MiB | Last MiB | MiB/hour | Median window p95, first → last (ms) |
| --- | ---: | ---: | ---: | ---: | ---: |
| [Linux 1](../results/heap/160842493388.jsonl) | 71,614 | 0.98761 | 0.99611 | 0.000733 | 18.4 → 17.5 |
| [Linux 2](../results/heap/160927845445.jsonl) | 71,612 | 0.98764 | 0.99613 | 0.000733 | 20.4 → 20.2 |
| [Windows 1](../results/heap/160842493622.jsonl) | 69,898 | 0.98948 | 0.99785 | 0.000794 | 119.0 → 122.0 |
| [Windows 2](../results/heap/160927845413.jsonl) | 70,216 | 0.99004 | 0.99840 | 0.000795 | 59.0 → 56.8 |
| [macOS 1](../results/heap/160842493668.jsonl) | 55,618 | 0.98610 | 0.99746 | 0.001289 | 63.7 → 57.9 |
| [macOS 2](../results/heap/160927845364.jsonl) | 55,470 | 0.98609 | 0.99742 | 0.001279 | 80.5 → 60.2 |
| [Local Linux, incomplete](../results/heap/local.jsonl) | 129,941 | 0.98761 | 0.99730 | 0.000415 | 35.3 → 30.1 |

The separate local process stopped after 7 h 15 min 32 s without an error or completion record. Its cause is unknown. The final 44 min 28 s are missing. The hosted runs have 243 samples each with restart gaps of 3 min 36 s on Linux, 4 min 24 s on Windows and 3 min 46 s on macOS. No interval within a process exceeded 60 seconds.

## Interpretation

The [runner](../scripts/heap-library.mjs) reused one collection, wrote synthetic files of 4–512 KiB, compared every byte and deleted each version. Every eleventh cycle included explicit verification. It checked the catalog and locks between batches. After a half-second pause it requested garbage collection twice. The table compares medians for minutes 15–30 and the final 15 minutes by elapsed time. The slope uses all post-warmup samples. The runner's own summary uses a fixed 15 samples per endpoint.

macOS had five temporary peaks above 1,050,000 bytes. Windows latencies varied most between runs. Across processes, backing storage stayed within 30,017–30,053 bytes after warmup. One document, five DOM nodes and two listeners remained. Reported origin usage fluctuated below 4.7 MiB.

Forced collection, native memory, other engines and workloads with long-lived model files limit generalization. A longer unbroken test could still reveal slower growth. To repeat, use the manual Storage heap endurance workflow and preserve each job's separate JSONL artifact.
