import type { Reader, Store } from "./types";
import { parallel, Trial, usingReader, type Session } from "./metrics";
import { fraction } from "./fixture";

/** One bounded producer with optional delays for transfer experiments. */
export async function* source(
  t: Trial,
  salt: number,
  size = t.c.size,
  delay = 0,
) {
  const data = new Uint8Array(Math.min(t.c.chunk, size));
  t.add("sourceBufferBytes", data.length);
  for (let at = 0; at < size; at += data.length) {
    await t.checkpoint();
    if (delay) await new Promise((resolve) => setTimeout(resolve, delay));
    const part = data.subarray(0, Math.min(data.length, size - at));
    yield t.generate(part, at, salt);
    t.add("bytes", part.length);
    t.add("writeCalls");
  }
}

/** Replace the selected files, with no more than n active writes at once. */
export async function writeSet(t: Trial, store: Store, n = 1) {
  const lanes = Math.min(t.c.count, n);
  t.sample.lanes = lanes;
  await parallel(lanes, async (lane) => {
    for (let i = lane; i < t.c.count; i += lanes) {
      await store.put(String(i), source(t, t.c.seed + i));
      t.add("operations");
    }
  });
}

/** Read the entire logical file with a single optional destination and check the contents. */
export async function scan(t: Trial, r: Reader, salt: number, reuse = true) {
  const size = Math.min(t.c.chunk, r.size);
  const out = reuse ? new Uint8Array(size) : undefined;
  if (out) t.add("destinationBytes", out.length);
  for (let at = 0; at < r.size; at += size) {
    await t.checkpoint();
    const bytes = await r.read(at, Math.min(size, r.size - at), out);
    if (bytes.buffer === out?.buffer) t.add("destinationUses");
    t.check(bytes, at, salt);
  }
  t.add("operations");
}

/** Scan and verify the full fixture set. */
export async function readSet(t: Trial, store: Store) {
  for (let i = 0; i < t.c.count; i++)
    await usingReader(store, String(i), t.c.size, (r) =>
      scan(t, r, t.c.seed + i),
    );
}

/** Reopen after writing. Verification I/O is outside the write timer. */
export async function verifySet(s: Session) {
  await readSet(new Trial(s.c, s.checkpoint), s.store);
}

/** Random offsets include headers, tails and offsets surrounding the 2/4 GiB boundaries. */
export function offsets(size: number, seed: number) {
  const points = [0, size - 1, Math.max(0, size - 4096)];
  for (const edge of [2e9, 2 ** 31, 4e9, 2 ** 32])
    for (const delta of [-1, 0, 1])
      if (edge + delta < size) points.push(edge + delta);
  for (let i = 0; i < 32; i++)
    points.push(Math.floor(fraction(i, seed) * size));
  return points;
}

async function random(s: Session) {
  await s.test("random ranges", async (t) => {
    const { size, chunk, count, seed } = s.c;
    const cap = Math.min(chunk, size, 4096);
    const out = new Uint8Array(cap);
    for (let i = 0; i < count; i++) {
      await usingReader(s.store, String(i), size, async (r) => {
        for (const at of offsets(size, seed + i)) {
          await t.checkpoint();
          const bytes = await r.read(at, Math.min(cap, size - at), out);
          t.check(bytes, at, seed + i);
          t.add("operations");
        }
      });
    }
  });
}

async function concurrent(s: Session) {
  const { size, count, seed, concurrency } = s.c;
  await s.test("independent writes", (t) => writeSet(t, s.store, concurrency), {
    after: () => verifySet(s),
  });
  await s.test("parallel reads", async (t) => {
    t.sample.lanes = concurrency;
    // Sync OPFS takes an exclusive handle. Share the reader when lanes outnumber files.
    if (count < concurrency) {
      await parallel(count, (i) =>
        usingReader(s.store, String(i), size, async (reader) => {
          const lanes = 1 + Math.floor((concurrency - 1 - i) / count);
          await parallel(lanes, () => scan(t, reader, seed + i));
        }),
      );
    } else {
      await parallel(concurrency, async (lane) => {
        for (let i = lane; i < count; i += concurrency)
          await usingReader(s.store, String(i), size, (r) =>
            scan(t, r, seed + i),
          );
      });
    }
  });
}

/** Prepare fixtures for read-only patterns or run write/read/concurrent benchmarks. */
export async function basic(s: Session) {
  const mode = s.c.pattern;
  if (mode === "management") return;
  if (mode === "concurrent") return concurrent(s);
  if (mode === "sequential" || mode === "write") {
    await s.test("write", (t) => writeSet(t, s.store), {
      after: () => verifySet(s),
    });
  } else {
    await writeSet(new Trial(s.c, s.checkpoint), s.store);
    await verifySet(s);
  }
  if (mode === "sequential" || mode === "read")
    await s.test("read", (t) => readSet(t, s.store));
  if (mode === "random") await random(s);
}
