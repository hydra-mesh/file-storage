import { describe, it, expect } from "vitest";
import * as fc from "fast-check";
import { choose, DEFAULT_THRESHOLD, keyOf, StorageError } from "./contract.js";
import { createFileStorage } from "./index.js";
describe("stable routing policy", () => {
  it("keeps the approved boundary inclusive", () => {
    expect(DEFAULT_THRESHOLD).toBe(262144);
    expect(
      [262143, 262144, 262145, undefined].map((n) =>
        choose(n, false, DEFAULT_THRESHOLD),
      ),
    ).toEqual(["indexeddb", "indexeddb", "opfs", "opfs"]);
  });
  it("never sends ranges or oversize values to IndexedDB", () => {
    fc.assert(
      fc.property(
        fc.nat(),
        fc.nat(),
        fc.boolean(),
        (size, threshold, random) => {
          expect(choose(size, random, threshold)).toBe(
            random || size > threshold ? "opfs" : "indexeddb",
          );
        },
      ),
      { numRuns: 2000, seed: 1729 },
    );
  });
  it("rejects malformed unicode but allows paired surrogates", () => {
    for (const bad of ["", "\u0000", "x".repeat(1025), "\ud800", "\udc00"])
      expect(() => keyOf(bad)).toThrow(StorageError);
    expect(keyOf("🐲/../test")).toBe("🐲/../test");
  });
  it("rejects invalid config before opening browser storage", async () => {
    for (const opt of [
      { namespace: "../" },
      { namespace: "A" },
      { thresholdBytes: -1 },
      { thresholdBytes: NaN },
      { thresholdBytes: 1.2 },
      { thresholdBytes: Infinity },
      { thresholdBytes: 2 ** 25 },
    ])
      await expect(createFileStorage(opt)).rejects.toMatchObject({
        code: "INVALID",
      });
    await expect(createFileStorage()).rejects.toMatchObject({
      code: "UNSUPPORTED",
    });
  });
});
