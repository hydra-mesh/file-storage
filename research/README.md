# Research archive

Use the [current library](../src/library/README.md) for application development. The original findings and early test reports below are preserved in Dutch so that measurements, counterexamples and their context remain together. Relative paths in shell examples refer to their original checkout. The release API supersedes the proposed contract.

| Question | Historical evidence |
| --- | --- |
| What did the prototype compare? | [Phase 1 report](archive/REPORT.md), [proposed API](archive/API.md), [journal](archive/JOURNAL.md) |
| What browser and library options were considered? | [Browser behavior](browser.md), [libraries](libraries.md), [cache policy](cache.md) |
| Which runtimes own models? | [Integration](integration.md), [providers](providers.md) |
| What failed? | [Risks](risks.md), [library regressions](library-risks.md), [review](review.md) |
| How did the prototype work? | [Core](archive/src/core/README.md), [recovery](archive/src/recovery/README.md), [adapter examples](archive/examples/README.md) |
| How were results collected? | [Commands](archive/results/README.md), [test matrix](archive/tests/README.md), [0.1](archive/tests/library.md), [0.2](archive/tests/deep.md), [individual protocols](archive/scripts/) |

The current [test guide](../docs/testing.md) distinguishes package tests from historical measurements. See the [decision](../DECISIONS.md) for the placement rule that shipped.
