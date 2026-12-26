import { test, expect } from "vitest";
import { parse } from "./report";
import * as fc from "fast-check";
const entry = { case: "reopen", status: "PASS", ms: 3 };
const report = {
  version: 1,
  title: "Example",
  device: "Tablet",
  date: "2026",
  config: null,
  status: "PASS",
  elapsedMs: 10,
  rows: [entry],
};
test("only accepts inert renderable records", async () => {
  expect(parse(JSON.stringify(report))).toEqual(report);
  for (const change of [
    { error: {} },
    { config: {} },
    { rows: [{ ...entry, operation: {} }] },
    { rows: [{ ...entry, mbps: {} }] },
  ])
    expect(() => parse(JSON.stringify({ ...report, ...change }))).toThrow();
  await fc.assert(
    fc.property(fc.jsonValue(), (value) => {
      expect(() =>
        parse(
          JSON.stringify({ ...report, rows: [{ ...entry, operation: value }] }),
        ),
      ).toThrow();
    }),
    { seed: 8211, numRuns: 200 },
  );
});
