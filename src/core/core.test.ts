import { describe, expect, it } from "vitest";
import * as fc from "fast-check";
import { execute } from "./benchmark";
import { Blocks, trace } from "./cache";
import { compare, fill } from "./fixture";
import { checkRange, guardedReader } from "./guard";
import { offsets, source } from "./io";
import { parallel, row, Trial } from "./metrics";
import { budget, estimate, validate } from "./plan";
import { openStore } from "./store";
import type { Config, Row } from "./types";

const seed = 0x5eed;
const config: Config = {
  backends: ["memory"],
  size: 127,
  chunk: 16,
  count: 2,
  cache: 32,
  concurrency: 3,
  seed,
  repeats: 2,
  compressible: false,
  memory: 16 * 2 ** 20,
  storage: 0,
  pattern: "sequential",
};

describe("seekable fixture", () => {
  it("matches the scalar path and is invariant under splitting at arbitrary positions", async () => {
    await fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 2 ** 32 - 1 }),
        fc.boolean(),
        fc.nat(300),
        fc.constantFrom(0, 2 ** 31 - 4, 2 ** 32 - 4, 2 ** 33 - 4, 2 ** 34 - 4),
        (salt, text, k, at) => {
          const fast = fill(new Uint8Array(300), at, salt, text);
          const slow = fill(new Uint8Array(301).subarray(1), at, salt, text);
          compare(fast, slow, at);
          compare(
            fast.subarray(k),
            fill(new Uint8Array(300 - k), at + k, salt, text),
            at + k,
          );
        },
      ),
      { seed, numRuns: 250 },
    );
  });
  it("includes signed and unsigned boundaries and reports corruption at an exact 64-bit offset", () => {
    const size = 2 ** 32 + 4097;
    const points = offsets(size, 123);
    for (const boundary of [2e9, 2 ** 31, 4e9, 2 ** 32])
      for (const d of [-1, 0, 1]) expect(points).toContain(boundary + d);
    const lo = fill(new Uint8Array(17), 0, 1, false);
    const hi = fill(new Uint8Array(17), 2 ** 32, 1, false);
    expect(hi).not.toEqual(lo);
    const bad = hi.slice();
    bad[16] ^= 1;
    expect(() => compare(bad, hi, 2 ** 32)).toThrow("4294967312");
    expect(() => compare(bad, lo.subarray(1), 0)).toThrow("Length mismatch");
  });
});

async function* parts(bytes: Uint8Array<ArrayBuffer>, chunk: number) {
  const temp = new Uint8Array(chunk);
  for (let i = 0; i < bytes.length; i += chunk) {
    const next = bytes.subarray(i, i + chunk);
    temp.set(next);
    yield temp.subarray(0, next.length);
    temp.fill(0);
  }
}

describe("storage contract", () => {
  it("matches a flat array model through replacements, partial updates, appends, removals and reads", async () => {
    const step = fc.record({
      action: fc.constantFrom("replace", "write", "append", "delete"),
      name: fc.constantFrom("a", "b"),
      at: fc.nat(200),
      bytes: fc.uint8Array({ maxLength: 31 }),
    });
    await fc.assert(
      fc.asyncProperty(
        fc.array(step, { minLength: 2, maxLength: 32 }),
        fc.integer({ min: 1, max: 32 }),
        async (steps, chunk) => {
          const s = await openStore("memory", chunk);
          const model = new Map<string, number[]>();
          try {
            for (const { action, name, at, bytes } of steps) {
              const before = model.get(name);
              if (action === "delete") {
                if (before) await s.remove(name);
                model.delete(name);
              } else if (!before || action === "replace" || !bytes.length) {
                await s.put(name, parts(new Uint8Array(bytes), chunk));
                model.set(name, [...bytes]);
              } else {
                const start =
                  action === "append"
                    ? before.length
                    : at % (before.length + 1);
                await s.patch!(name, start, new Uint8Array(bytes));
                before.splice(start, bytes.length, ...bytes);
              }
              expect((await s.list()).sort()).toEqual([...model.keys()].sort());
              for (const [key, expected] of model) {
                const r = await s.open(key);
                try {
                  expect(r.size).toBe(expected.length);
                  const start = at % (r.size + 1);
                  const dest = new Uint8Array(r.size);
                  expect([
                    ...(await r.read(start, r.size - start, dest)),
                  ]).toEqual(expected.slice(start));
                  expect([...(await r.read(0, r.size))]).toEqual(expected);
                } finally {
                  r.close();
                }
              }
            }
          } finally {
            s.close();
          }
        },
      ),
      { seed, numRuns: 60 },
    );
  });
  it("rejects malformed or missing inputs, short reads, disposed handles and sparse offsets", async () => {
    const s = await openStore("memory", 4);
    for (const bad of ["", ".", "../x", "x/y", undefined, {}])
      await expect(s.open(bad as string)).rejects.toThrow(TypeError);
    await expect(s.open("absent")).rejects.toMatchObject({
      name: "NotFoundError",
    });
    async function* malformed() {
      yield "str" as unknown as Uint8Array<ArrayBuffer>;
    }
    await expect(s.put("bad", malformed())).rejects.toThrow(TypeError);
    await expect(s.put("short", parts(new Uint8Array(3), 2))).rejects.toThrow(
      RangeError,
    );
    await s.put("x", parts(Uint8Array.of(1, 2, 3), 4));
    const r = await s.open("x");
    for (const bad of [
      NaN,
      -1,
      0.123,
      Infinity,
      Number.MAX_SAFE_INTEGER + 1,
      4,
      undefined,
    ]) {
      await expect(r.read(bad as number, 0)).rejects.toThrow(RangeError);
      await expect(r.read(0, bad as number)).rejects.toThrow(RangeError);
    }
    await expect(r.read(2, 2)).rejects.toThrow(RangeError);
    await expect(r.read(1, 2, new Uint8Array(1))).rejects.toThrow(RangeError);
    await expect(s.patch!("x", 4, Uint8Array.of(1))).rejects.toThrow(
      RangeError,
    );
    expect((await r.read(3, 0)).length).toBe(0);
    r.close();
    r.close();
    await expect(r.read(0, 1)).rejects.toMatchObject({
      name: "InvalidStateError",
    });
    s.close();
    s.close();
    await expect(s.list()).rejects.toMatchObject({ name: "InvalidStateError" });
    const truncated = guardedReader({
      size: 2,
      async read() {
        return Uint8Array.of(1);
      },
      close() {},
    });
    await expect(truncated.read(0, 2)).rejects.toThrow("Short read");
  });
  it("uses safe integer arithmetic even when a sum would lose precision", () => {
    const n = Number.MAX_SAFE_INTEGER;
    checkRange(n, n - 1, 1);
    expect(() => checkRange(n, n, 1)).toThrow(RangeError);
  });
  it("does not mark an interrupted transfer complete and a fresh replacement succeeds", async () => {
    const s = await openStore("memory", 2);
    async function* fault() {
      yield Uint8Array.of(1, 2);
      throw new Error("injected");
    }
    await expect(s.put("x", fault())).rejects.toThrow("injected");
    const incomplete = await s.open("x");
    expect(incomplete.size).toBe(2);
    incomplete.close();
    await s.put("x", parts(Uint8Array.of(9), 2));
    const r = await s.open("x");
    expect(await r.read(0, 1)).toEqual(Uint8Array.of(9));
    r.close();
    s.close();
  });
});

describe("cache policies", () => {
  it("matches an independent variable-sized LRU and never aliases the source", async () => {
    await fc.assert(
      fc.property(
        fc.array(fc.nat(15), { minLength: 1, maxLength: 80 }),
        fc.nat(24),
        (requests, cap) => {
          const cache = new Blocks(cap, "lru");
          const queue: number[] = [];
          let size = 0;
          for (const key of requests) {
            const len = key + 1;
            const hit = cache.get(key);
            const pos = queue.indexOf(key);
            expect(!!hit).toBe(pos !== -1);
            if (hit) {
              expect(hit[0]).toBe(42);
              queue.splice(pos, 1);
              queue.push(key);
            } else {
              const data = new Uint8Array(len).fill(42);
              cache.insert(key, data);
              data.fill(0);
              if (len <= cap) {
                while (size + len > cap) size -= queue.shift()! + 1;
                size += len;
                queue.push(key);
              }
            }
            expect(cache.bytes).toBe(size);
            expect(cache.bytes).toBeLessThanOrEqual(cap);
          }
        },
      ),
      { seed },
    );
  });
  it("keeps single-touch scans out of the protected set", () => {
    const pool = new Blocks(1, "second-touch");
    pool.insert(1, Uint8Array.of(7));
    expect(pool.get(1)).toBeUndefined();
    pool.insert(1, Uint8Array.of(7));
    for (let i = 2; i < 1000; i++) pool.insert(i, Uint8Array.of(8));
    expect(pool.get(1)).toEqual(Uint8Array.of(7));
    expect(trace(128, seed)).toHaveLength(192);
    expect(trace(128, seed)).not.toEqual(trace(128, seed + 1));
  });
});

describe("measurement, limits and cancellation", () => {
  it("checks structural limits and changing resource ceilings before setup", async () => {
    validate(config);
    for (const patch of [
      { chunk: 0 },
      { repeats: Infinity },
      { size: NaN },
      { backends: ["memory", "memory"] },
      { pattern: "bad" },
    ])
      expect(() => validate({ ...config, ...patch } as Config)).toThrow();
    const { memory, storage } = estimate(config);
    expect(storage).toBe(0);
    await budget({ ...config, memory }, "memory");
    await expect(
      budget({ ...config, memory: memory - 1 }, "memory"),
    ).rejects.toThrow(RangeError);
    await expect(budget(config, "opfs")).rejects.toThrow("Storage allowance");
    await expect(
      budget({ ...config, size: 1_000_000_000, chunk: 1 }, "memory"),
    ).rejects.toThrow("Too many blocks");
  });
  it("uses medians, nearest-rank p95 and preserves partial results", () => {
    const samples = [6, 1, 3, 2].map((ms) => ({
      ms,
      wallMs: ms,
      generateMs: 0,
      verifyMs: 0,
      bytes: 1000,
      operations: 1,
    }));
    const result = row("sync", "read", samples, new Error("fault"));
    expect(result).toMatchObject({
      medianMs: 2.5,
      p95Ms: 6,
      p99Ms: 6,
      status: "PARTIAL",
    });
    expect(result.mbps).toBeCloseTo((1 / 2 + 1 / 3) / 2);
    expect(
      row("sync", "read", [], new DOMException("missing", "NotSupportedError"))
        .status,
    ).toBe("UNSUPPORTED");
  });
  it("uses a single source backing allocation and does not advance without demand", async () => {
    let requests = 0;
    const t = new Trial(config, async () => {
      requests++;
    });
    const parts = source(t, 1);
    expect(requests).toBe(0);
    const first = await parts.next();
    await Promise.resolve();
    expect(requests).toBe(1);
    const second = await parts.next();
    if (first.done || second.done) throw Error("premature EOF");
    expect(first.value.buffer).toBe(second.value.buffer);
    await parts.return();
  });
  it("settles siblings before surfacing a fault", async () => {
    const events: number[] = [];
    await expect(
      parallel(2, async (i) => {
        if (!i) throw Error("failed");
        await new Promise((resolve) => setTimeout(resolve, 1));
        events.push(i);
      }),
    ).rejects.toThrow("failed");
    expect(events).toEqual([1]);
  });
  it("excludes warmups, publishes only complete rows and can restart after abort", async () => {
    const rows: Row[] = [];
    const ctrl = new AbortController();
    await expect(
      execute(config, ctrl.signal, (p) => {
        if (p.row) {
          rows.push(p.row);
          ctrl.abort();
        }
      }),
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(rows).toHaveLength(1);
    expect(rows[0].samples).toHaveLength(config.repeats);
    await execute(config, new AbortController().signal, (p) => {
      if (p.row) rows.push(p.row);
    });
    expect(rows.map((r) => r.operation)).toEqual(["write", "write", "read"]);
    for (const result of rows) {
      expect(result.status).toBe("PASS");
      for (const sample of result.samples)
        expect(sample.bytes).toBe(config.size * config.count);
    }
  });
});

it("does not mistake an undefined rejection reason for success", () => {
  expect(row("opfs", "write", [], undefined)).toMatchObject({
    status: "FAIL",
    error: "undefined",
  });
});
