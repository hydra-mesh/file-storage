import { cleanupStore, openStore, exclusive } from "../src/core/store.ts";
import { detect } from "../src/core/plan.ts";

function generator(seed) {
  let x = seed;
  return (limit) => {
    x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
    return Math.floor((x / 2 ** 32) * limit);
  };
}

// Derive each final image independently of the adapters. Offsets and chunk boundaries
// use distinct random streams so that adding probes cannot perturb the command sequence.
function* commands({ steps, chunk, seed }) {
  const random = generator(seed);
  const model = new Map();
  const sizes = [
    0,
    1,
    chunk - 1,
    chunk,
    chunk + 1,
    chunk * 2 - 1,
    chunk * 2,
    chunk * 2 + 1,
  ];
  for (let i = 0; i < steps; i++) {
    const key = "key" + random(4);
    const previous = model.get(key);
    const choice = random(5);
    let change = "replace";
    let at = 0;
    let size = i < sizes.length ? sizes[i] : random(3 * chunk);
    if (i >= sizes.length && previous && choice < 4) {
      if (choice === 0) change = "remove";
      else {
        change = choice === 1 ? "append" : "patch";
        at = choice === 1 ? previous.length : random(previous.length + 1);
        size = 1 + random(chunk + 1);
      }
    }
    const data = Uint8Array.from({ length: size }, () => random(256));
    if (change === "remove") model.delete(key);
    else if (change === "replace") model.set(key, data);
    else {
      const next = new Uint8Array(Math.max(previous.length, at + size));
      next.set(previous);
      next.set(data, at);
      model.set(key, next);
    }
    yield { i, key, change, at, data, model };
  }
}

async function* reusable(bytes, chunk) {
  // A nonzero byteOffset catches mishandling of typed-array backing stores.
  const buffer = new Uint8Array(chunk + 2).fill(0xbd);
  for (let at = 0; at < bytes.length; at += chunk) {
    const length = Math.min(bytes.length - at, chunk);
    buffer.set(bytes.subarray(at, at + length), 1);
    yield buffer.subarray(1, 1 + length);
    buffer.fill(0xee);
  }
}

function same(actual, expected) {
  if (actual.length !== expected.length)
    throw Error("Length mismatch: " + actual.length + " vs " + expected.length);
  for (let i = 0; i < actual.length; i++)
    if (actual[i] !== expected[i]) throw Error("Wrong byte at " + i);
}

async function reject(task, name, stats) {
  try {
    await task();
  } catch (error) {
    if (name && error.name !== name) throw error;
    stats.rejected++;
    return;
  }
  throw Error("Expected rejection: " + name);
}

async function reader(store, key, stats, task) {
  const r = await store.open(key);
  stats.opened++;
  try {
    await task(r);
  } finally {
    r.close();
    r.close();
    stats.closed++;
  }
  await reject(() => r.read(0, 0), "InvalidStateError", stats);
}

async function invalid(store, stats, chunk) {
  for (const key of ["", ".", undefined, {}, "../x", "x/y"])
    await reject(() => store.open(key), "TypeError", stats);
  await reject(() => store.open("missing"), "NotFoundError", stats);
  await store.put("invalid", reusable(Uint8Array.of(1, 2), chunk));
  await reader(store, "invalid", stats, async (r) => {
    for (const n of [
      undefined,
      3,
      -1,
      Infinity,
      NaN,
      Number.MAX_SAFE_INTEGER + 1,
      0.5,
    ]) {
      await reject(() => r.read(n, 0), "RangeError", stats);
      await reject(() => r.read(0, n), "RangeError", stats);
    }
    await reject(() => r.read(1, 2), "RangeError", stats);
    await reject(() => r.read(0, 2, new Uint8Array(1)), "RangeError", stats);
    same(await r.read(0, 2), [1, 2]);
  });
  async function* invalidBody() {
    yield "wrong type";
  }
  await reject(() => store.put("invalid", invalidBody()), "TypeError", stats);
  await store.remove("invalid");
}

async function verify(store, model, stats, random) {
  const keys = (await store.list()).sort();
  if (keys.join() !== [...model.keys()].sort().join())
    throw Error("Wrong keys: " + keys.join());
  let fingerprint = 0;
  for (const key of keys) {
    const expected = model.get(key);
    await reader(store, key, stats, async (r) => {
      if (r.size !== expected.length) throw Error("Wrong size: " + key);
      const all = await r.read(0, r.size);
      same(all, expected);
      // Diagnostic transcript only. Full byte comparisons above and below determine success.
      for (const value of all)
        fingerprint = (Math.imul(fingerprint, 31) + value) >>> 0;
      stats.verifiedBytes += all.length;
      const start = random(r.size + 1);
      const length = random(r.size - start + 1);
      const dest = new Uint8Array(length + 2).fill(0xfa);
      same(
        await r.read(start, length, dest.subarray(1, 1 + length)),
        expected.subarray(start, start + length),
      );
      if (dest[0] !== 0xfa || dest[length + 1] !== 0xfa)
        throw Error("Out-of-range write");
      stats.verifiedBytes += length;
    });
  }
  stats.transcript.push(fingerprint);
}

async function phase(args, stats) {
  const { backend, phase, chunk, seed } = args;
  if (!detect()[backend]) {
    stats.status = "UNSUPPORTED";
    return;
  }
  const random = generator(seed + 1);
  await exclusive(async () => {
    if (phase === "apply") await cleanupStore(backend);
    const store = await openStore(backend, chunk);
    let preserve = false;
    try {
      if (phase === "apply") await invalid(store, stats, chunk);
      let final;
      for (const { i, key, change, at, data, model } of commands(args)) {
        final = model;
        stats.prefix = i + 1;
        if (phase !== "apply") continue;
        stats.last = change;
        if (change === "remove") await store.remove(key);
        else if (change !== "replace" && store.patch)
          await store.patch(key, at, data);
        else {
          if (change !== "replace") stats.replacements++;
          await store.put(key, reusable(model.get(key), chunk));
        }
        await verify(store, model, stats, random);
      }
      if (phase === "reopen") {
        const expected = backend === "memory" ? new Map() : final;
        await verify(store, expected, stats, random);
        // Reacquire a physical OPFS exclusive handle repeatedly where supported.
        for (const key of expected.keys()) {
          for (let n = 0; n < 4; n++)
            await reader(store, key, stats, async (r) =>
              same(await r.read(0, r.size), expected.get(key)),
            );
        }
      }
      if (stats.opened !== stats.closed) throw Error("Reader imbalance");
      store.close();
      await reject(() => store.list(), "InvalidStateError", stats);
      preserve = phase === "apply";
    } finally {
      store.close();
      if (!preserve) await cleanupStore(backend);
    }
  });
}

self.onmessage = async ({ data }) => {
  const stats = {
    status: "PASS",
    opened: 0,
    closed: 0,
    verifiedBytes: 0,
    rejected: 0,
    replacements: 0,
    transcript: [],
  };
  try {
    await phase(data, stats);
  } catch (error) {
    stats.status = "FAIL";
    stats.error = String(error);
  }
  self.postMessage(stats);
};
