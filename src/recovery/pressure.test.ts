import { test, expect } from "vitest";
import * as fc from "fast-check";
import { recommend, type Reference } from "./pressure";

const base: Reference = {
  id: "one",
  content: "shared",
  bytes: 42,
  retention: "temporary",
  pinned: false,
  readers: 0,
  released: true,
};

test("removing the last protection permits one physical deletion", () => {
  for (const veto of [
    { readers: 1 },
    { pinned: true },
    { released: false },
    { retention: "protected" },
    { retention: "owned" },
  ] as const) {
    expect(
      recommend([base, { ...base, ...veto, id: "two" }], 100).candidates,
    ).toEqual([]);
  }
  expect(recommend([base, { ...base, id: "two" }], 100)).toEqual({
    candidates: ["shared"],
    reclaimableBytes: 42,
    shortfallBytes: 58,
  });
  expect(recommend([base], 0).candidates).toEqual([]);
});

test("inconsistent state must not produce deletion advice", () => {
  for (const n of [-1, NaN, 0.1, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
    expect(() => recommend([base], n)).toThrow();
    expect(() => recommend([{ ...base, readers: n }], 22)).toThrow();
    expect(() => recommend([{ ...base, bytes: n }], 22)).toThrow();
  }
  expect(() => recommend([base, base], 10)).toThrow();
  expect(() =>
    recommend([base, { ...base, id: "two", bytes: 77 }], 10),
  ).toThrow();
  expect(
    recommend([{ ...base, pinned: undefined } as unknown as Reference], 1)
      .candidates,
  ).toEqual([]);
});

test("agrees with set subtraction after every reference update", () => {
  const update = fc.record({
    id: fc.integer({ min: 1, max: 10 }).map(String),
    content: fc.constantFrom("__proto__", "α", "constructor", "shared"),
    pinned: fc.boolean(),
    released: fc.boolean(),
    readers: fc.integer({ min: 0, max: 1 }),
    retention: fc.constantFrom<Reference["retention"]>(
      "temporary",
      "reproducible",
      "owned",
      "protected",
    ),
    bytes: fc.constant(42),
  });
  return fc.assert(
    fc.property(fc.array(update, { maxLength: 80 }), (updates) => {
      const model = new Map<string, Reference>();
      for (const update of updates) {
        model.set(update.id, update);
        const current = [...model.values()];
        const allowed = new Set(current.map((ref) => ref.content));
        for (const ref of current) {
          if (
            ref.pinned ||
            !ref.released ||
            ref.readers > 0 ||
            ["owned", "protected"].includes(ref.retention)
          )
            allowed.delete(ref.content);
        }
        const result = recommend(current, 999);
        expect(result.candidates.sort()).toEqual([...allowed].sort());
        expect(result.reclaimableBytes).toBe(allowed.size * 42);
        expect(recommend(current.reverse(), 999).candidates.sort()).toEqual(
          [...allowed].sort(),
        );
      }
    }),
    { seed: 42315, numRuns: 300 },
  );
});
