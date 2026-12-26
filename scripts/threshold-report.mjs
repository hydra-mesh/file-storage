import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
const sets = readFileSync(process.argv[2] ?? "results/threshold.jsonl", "utf8")
  .trim()
  .split("\n")
  .map((line) => JSON.parse(line));
const sizes = [1, 4, 16, 64, 256, 1024, 4096];
const kinds = ["json", "md", "bin"];
const median = (a) => {
  a.sort((x, y) => x - y);
  return (a[a.length / 2 - 1] + a[a.length / 2]) / 2;
};
const fmt = (x) => x.toFixed(2).replace(".", ",");
const out = console.log;
out("# Schrijven en direct heropenen in een worker\n");
out(
  "Medianen in ms over alle 16 meetrondes. Per cel eerst IndexedDB en dan synchrone OPFS. De laatste drie kolommen geven de hele cyclus per type. Totaal is de mediaan van gepaarde tijden.\n",
);
out("| Engine | KiB | Schrijven | Lezen | Totaal | JSON | Markdown | Binair |");
out("|---|---:|---:|---:|---:|---:|---:|---:|");
const cells = [];
for (const { engine, rows, status } of sets) {
  assert.equal(status, "PASS");
  assert.equal(rows.length, 672);
  for (const kib of sizes) {
    const sample = rows.filter((r) => r.kib === kib);
    const pair = (metric, kind) =>
      ["idb", "sync"]
        .map((b) =>
          fmt(
            median(
              sample
                .filter((r) => r.backend === b && (!kind || r.kind === kind))
                .map((r) => r[metric]),
            ),
          ),
        )
        .join(" / ");
    out(
      "|",
      engine,
      "|",
      kib,
      "|",
      ["write", "read", "total"]
        .map((m) => pair(m))
        .concat(kinds.map((k) => pair("total", k)))
        .join(" | "),
      "|",
    );
    for (const kind of kinds)
      for (const backend of ["sync", "idb"]) {
        const data = sample.filter(
          (r) => r.kind === kind && r.backend === backend,
        );
        assert.deepEqual(
          data.map((r) => r.round),
          Array.from({ length: 16 }, (_, i) => i + 1),
        );
        for (const metric of ["write", "total"]) {
          const values = data.map((r) => r[metric]);
          assert(values.every((v) => Number.isFinite(v) && v >= 0));
          cells.push({
            engine,
            kib,
            backend,
            metric,
            train: median(values.slice(0, 8)),
            test: median(values.slice(8)),
          });
        }
      }
  }
}
assert.deepEqual(
  sets.map((s) => s.engine),
  ["chromium", "firefox", "webkit"],
);
out("\n## Keuze op de eerste acht rondes en toets op de laatste acht\n");
out(
  "Elke reeks bevat één bestand per type en grootte. Som van 21 celmedianen per engine in ms. Een grens omvat de aangegeven grootte. Bij een gelijke score wint de lagere grens. De gezamenlijke regel minimaliseert de som over de drie engines.\n",
);
out(
  "| Doel | Engine | Gekozen grens in KiB | Toets gekozen | Alleen OPFS | Alleen IDB |",
);
out("|---|---|---:|---:|---:|---:|");
for (const metric of ["write", "total"]) {
  const score = (n, split, engine) =>
    cells
      .filter(
        (c) =>
          c.metric === metric &&
          (!engine || engine === c.engine) &&
          c.backend === (c.kib <= n ? "idb" : "sync"),
      )
      .reduce((a, c) => a + c[split], 0);
  const best = [0, ...sizes].sort(
    (a, b) => score(a, "train") - score(b, "train"),
  )[0];
  for (const { engine } of sets)
    out(
      "|",
      metric,
      "|",
      engine,
      "|",
      best,
      "|",
      [best, 0, 4096].map((n) => fmt(score(n, "test", engine))).join(" | "),
      "|",
    );
}
