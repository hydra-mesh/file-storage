import { openStore, exclusive, cleanupStore } from "../src/core/store";
import { fill, compare, fraction } from "../src/core/fixture";
import type { Store } from "../src/core/types";
const Ki = 1024,
  Mi = Ki * Ki,
  block = 256 * Ki;
type Choice = "sync" | "indexeddb";
type Job = { size: number; ranges: boolean; seed: number };
type Select = (job: Job) => Choice;
const choices: Choice[] = ["sync", "indexeddb"];
const now = () => performance.now();
const expected = new Uint8Array(block),
  source = new Uint8Array(block),
  dest = new Uint8Array(block);
async function trial(store: Store, { size, ranges, seed }: Job, key: string) {
  let other = 0;
  const start = now();
  async function* data() {
    for (let at = 0; at < size; at += block) {
      const t = now();
      const buf = fill(
        source.subarray(0, Math.min(block, size - at)),
        at,
        seed,
        false,
      );
      other += now() - t;
      yield buf;
    }
  }
  await store.put(key, data());
  const r = await store.open(key);
  try {
    if (r.size !== size) throw Error("wrong size");
    const n = ranges ? 24 : Math.ceil(size / block);
    for (let i = 0; i < n; i++) {
      const at = ranges ? Math.floor(fraction(i, seed) * size) : i * block;
      const bytes = await r.read(
        at,
        Math.min(size - at, ranges ? 4096 : block),
        dest,
      );
      const t = now();
      compare(
        bytes,
        fill(expected.subarray(0, bytes.length), at, seed, false),
        at,
      );
      other += now() - t;
    }
  } finally {
    r.close();
  }
  const end = now();
  // For sparse reads also check the entire write outside the measured interval.
  if (ranges) {
    const copy = await store.open(key);
    try {
      for (let at = 0; at < size; at += block) {
        const bytes = await copy.read(at, Math.min(block, size - at), dest);
        compare(
          bytes,
          fill(expected.subarray(0, bytes.length), at, seed, false),
          at,
        );
      }
    } finally {
      copy.close();
    }
  }
  return { wall: end - start, io: end - start - other };
}
async function evaluate() {
  const quota = await navigator.storage.estimate();
  if (!quota.quota || quota.quota - (quota.usage ?? 0) < 512 * Mi)
    throw Error("Quota");
  const stores = new Map<Choice, Store>();
  try {
    for (const choice of choices) {
      await cleanupStore(choice);
      stores.set(choice, await openStore(choice, block));
    }
    const calibration: {
      size: number;
      ranges: boolean;
      cost: Record<Choice, number>;
      choice: Choice;
    }[] = [];
    const begin = now();
    for (const size of [Ki, 64 * Ki, Mi])
      for (const ranges of [false, true]) {
        const cost = { sync: 0, indexeddb: 0 };
        for (let i = 0; i < 4; i++)
          for (const b of i % 2 ? [...choices].reverse() : choices) {
            const { io } = await trial(
              stores.get(b)!,
              { size, ranges, seed: 123 + i },
              "training",
            );
            if (i) cost[b] += io;
          }
        calibration.push({
          size,
          ranges,
          cost,
          choice: cost.indexeddb < cost.sync ? "indexeddb" : "sync",
        } as const);
      }
    const calibrationMs = now() - begin;
    const policies: Record<string, Select> = {
      sync: () => "sync",
      indexeddb: () => "indexeddb",
      static: (j) => (j.size <= 64 * Ki ? "indexeddb" : "sync"),
      hint: (j) => (j.size <= 64 * Ki && !j.ranges ? "indexeddb" : "sync"),
      calibrated: (j) =>
        calibration
          .filter((x) => x.ranges === j.ranges)
          .sort(
            (a, b) =>
              Math.abs(Math.log(a.size / j.size)) -
              Math.abs(Math.log(b.size / j.size)),
          )[0].choice,
    };
    const results = [];
    for (const mode of ["documents", "ranges", "change"]) {
      const tasks = Array.from({ length: 24 }, (_, i) => ({
        size: [100, 4 * Ki, 16 * Ki, 128 * Ki, 4 * Mi, 4 * Ki][i % 6],
        ranges: mode === "ranges" || (mode === "change" && i >= 12),
        seed: 65432 + i,
      }));
      const policiesList = Object.keys(policies);
      for (let round = 0; round <= 5; round++) {
        policiesList.push(policiesList.shift()!);
        for (const policy of policiesList) {
          const choose = policies[policy];
          let wall = 0,
            io = 0,
            small = 0;
          const t = now();
          let fingerprint = 0;
          for (let k = 0; k < 200; k++)
            for (const job of tasks)
              fingerprint += Number(choose(job) === "sync");
          const decisionUs = ((now() - t) * 1000) / (200 * tasks.length);
          for (const [i, job] of tasks.entries()) {
            const b = choose(job);
            if (b === "indexeddb") small++;
            const m = await trial(stores.get(b)!, job, "file" + i);
            io += m.io;
            wall += m.wall;
          }
          if (round)
            results.push({
              mode,
              round,
              policy,
              io,
              wall,
              small,
              decisionUs,
              fingerprint,
            });
          // Equal initial state, without measuring cleanup.
          for (const s of stores.values())
            for (const key of await s.list()) await s.remove(key);
        }
      }
    }
    return { status: "PASS", calibration, calibrationMs, results, quota };
  } finally {
    for (const [key, store] of stores) {
      store.close();
      await cleanupStore(key);
    }
  }
}
exclusive(evaluate).then(
  (result) => postMessage(result),
  (error) => postMessage({ status: "FAIL", error: String(error) }),
);
