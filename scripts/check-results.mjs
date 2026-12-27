import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
const raw = (name) => readFileSync("results/" + name, "utf8").trim();
const json = (name) => JSON.parse(raw(name + ".json"));
const rows = (name) =>
  raw(name + ".jsonl")
    .split("\n")
    .map(JSON.parse);
const checks = {
  basic: 57,
  retest: 3,
  large: 14,
  chunk: 7,
  load: 9,
  counts: 4,
  soak: 120,
  calibration: 18,
};
for (const [name, n] of Object.entries(checks)) {
  const data = rows(name);
  assert.equal(new Set(data.map((x) => x.id)).size, n);
  assert.equal(data.length, n);
  for (const x of data) {
    assert.match(x.revision, /^[0-9a-f]{40}$/);
    assert.ok(!x.error && x.rows.length);
    for (const row of x.rows) {
      assert.ok(["PASS", "BLOCKED", "UNSUPPORTED"].includes(row.status));
      if (row.status !== "PASS") {
        assert.ok(row.error);
        continue;
      }
      assert.equal(row.samples.length, x.config.repeats);
      for (const s of row.samples) {
        assert.ok(Number.isFinite(s.ms) && s.ms >= 0 && s.wallMs >= s.ms);
        if (
          ["write", "read", "parallel reads", "independent writes"].includes(
            row.operation,
          )
        )
          assert.equal(s.bytes, x.config.size * x.config.count);
      }
    }
  }
}
for (const test of rows("basic"))
  for (const row of test.rows.filter((r) => r.status === "BLOCKED")) {
    const repeat = rows("retest").find((x) => x.id === test.id);
    assert.deepEqual(repeat.config, test.config);
    assert.ok(
      repeat.rows.some((r) => r.backend === row.backend && r.status === "PASS"),
    );
  }
for (const entry of rows("boundary").slice(0, 3)) {
  assert.equal(entry.status, "PASS");
  for (const edge of [2e9, 2 ** 31, 4e9, 2 ** 32])
    if (edge < entry.size)
      for (const d of [-1, 0, 1]) assert.ok(entry.positions.includes(edge + d));
}
for (const name of ["model", "publication", "placement"]) {
  const records = rows(name);
  assert.equal(records.length, name === "model" ? 45 : 3);
  assert.ok(records.every((r) => r.status === "PASS"));
}
for (const name of ["retention", "retention-repeat"])
  assert.ok(
    json(name).cases.every(
      (x) => x.status === "PASS" && x.times.length === 200,
    ),
  );
assert.equal(json("peer").runs.length, 14);
assert.equal(json("peer").status, "PASS");
assert.equal(json("endurance").status, "PASS");
assert.equal(json("offline").status, "PASS");
assert.ok(json("whisper-repeat").runs.every((r) => r.status === "PASS"));
console.log("PASS · recorded evidence and retry pairing");

// Keep incomplete observations separate from confirmed endurance runs.
let hostedCycles = 0;
for (const id of [
  "160842493388",
  "160927845445",
  "160842493622",
  "160927845413",
  "160842493668",
  "160927845364",
  "local",
]) {
  const series = rows("heap/" + id);
  const local = id === "local";
  const samples = series.filter((x) => Number.isSafeInteger(x.heapBytes));
  assert.equal(
    series[0].bundle,
    "89e2669085daf1cbd1d1830ae64fa598a65670a34a79b220cca5a16985f1e7c3",
  );
  assert.equal(samples.length, local ? 440 : 243);
  assert.ok(!series.some((x) => x.failure));
  for (const [i, sample] of samples.entries()) {
    if (!i) continue;
    const prev = samples[i - 1];
    const interval = Date.parse(sample.utc) - Date.parse(prev.utc);
    assert.ok(interval > 0 && interval <= 60000);
    assert.ok(sample.cycles > prev.cycles);
  }
  if (local) {
    assert.equal(series.at(-1).integrity, undefined);
    assert.equal(samples.at(-1).elapsed, 26132);
  } else {
    assert.equal(series.at(-1).integrity, "PASS");
    assert.equal(series.at(-1).cycles, samples.at(-1).cycles);
    assert.ok(samples.at(-1).elapsed >= 14400);
    hostedCycles += samples.at(-1).cycles;
  }
}
assert.equal(hostedCycles, 394428);
console.log("PASS · six completed heap runs and one partial trace");
