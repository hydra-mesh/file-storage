# Browser tests

Run `npm run build` then `npm run e2e` with the Playwright browsers installed. The [lab spec](lab.spec.ts) covers ephemeral and persistent profiles, keyboard navigation, report import and export, cleanup, accessibility, reduced motion, offline operation, tab contention, cancellation and recovery. A controlled rejection in a restricted browser counts as a successful error-handling assertion.

For the installed library, use the [release test matrix](../docs/testing.md). [Archived test plans](../research/archive/tests/) retain the original qualifications and failures.

## Android launch regression

In [the first Android 16 attempt](https://github.com/hydra-mesh/file-storage/actions/runs/52114906946/attempts/1), Chrome showed a notification prompt and returned to its home page. No test document registered. The runner now retries the local URL at most twice and only before the first registration. An operation that fails or stalls after registration must still fail the job.

Run `node tests/android-navigation.mjs lost` to simulate a missed initial navigation without an emulator. Repeat with `normal` to verify one launch and `fail` to check that a failed report is rejected. Each simulation runs in a separate Node process with stubbed adb and a real loopback server. Use the Android storage workflow for actual browser behavior.

Chrome can also replace a document seconds after starting. [Android 15](https://github.com/hydra-mesh/file-storage/actions/runs/52115649369/attempts/1) registered two documents and returned one report. The runner now waits for six seconds of continuous visibility before registration or any storage operation. Each registered document must still report all three rounds. Run `node tests/android-reload.mjs` after building to exercise a startup reload with desktop Chromium, a simulated user agent and stubbed adb. This is separate from the emulator matrix.
