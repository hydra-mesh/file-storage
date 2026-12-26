import { fraction } from "./fixture";
import { usingReader, type Session, type Trial } from "./metrics";

type Bytes = Uint8Array<ArrayBuffer>;
type Policy = "off" | "lru" | "second-touch";

/** One immutable-file cache. Keys are block indices. Values are owned snapshots. */
export class Blocks {
  private entries = new Map<number, { value: Bytes; used: boolean }>();
  private recent = new Set<number>();
  bytes = 0;
  evictions = 0;
  unused = 0;
  copied = 0;

  constructor(
    readonly limit: number,
    readonly policy: Policy,
  ) {}

  /** Read a borrowed view and refresh recency. */
  get(index: number) {
    const entry = this.entries.get(index);
    if (!entry) return;
    this.entries.delete(index);
    this.entries.set(index, entry);
    entry.used = true;
    return entry.value;
  }

  /** Admit on first or second sight, never retaining caller buffers. */
  insert(index: number, data: Bytes) {
    if (
      this.policy === "off" ||
      data.length > this.limit ||
      this.entries.has(index)
    )
      return;
    if (this.policy === "second-touch" && !this.recent.delete(index)) {
      this.recent.add(index);
      if (this.recent.size > 256)
        this.recent.delete(this.recent.values().next().value!);
      return;
    }
    while (this.bytes + data.length > this.limit || this.entries.size >= 1024) {
      const [old, entry] = this.entries.entries().next().value!;
      this.entries.delete(old);
      this.bytes -= entry.value.length;
      this.evictions++;
      if (!entry.used) this.unused++;
    }
    this.entries.set(index, { value: data.slice(), used: false });
    this.copied += data.length;
    this.bytes += data.length;
  }
}

/** Fixed trace independent of policy, with scan pollution and a change of hot set. */
export function trace(blocks: number, seed: number) {
  const hot = Math.min(4, Math.max(1, Math.floor(blocks / 8)));
  return Array.from({ length: 192 }, (_, i) => {
    const phase = i % 96;
    if (phase >= 40 && phase < 72) return (i + hot) % blocks;
    const base = i < 96 ? 0 : blocks - hot;
    if (fraction(i, seed + 7) < 0.2)
      return Math.floor(fraction(i, seed) * blocks);
    return base + Math.floor(fraction(i, seed) * hot);
  });
}

async function replay(t: Trial, s: Session, policy: Policy) {
  const { size, chunk, seed, cache } = s.c;
  const block = Math.min(chunk, size, 65536);
  const out = new Uint8Array(block);
  const pool = new Blocks(cache, policy);
  let hits = 0,
    hitBytes = 0,
    peak = 0,
    lookupMs = 0,
    insertMs = 0,
    fetchMs = 0;
  await usingReader(s.store, "0", size, async (r) => {
    for (const index of trace(Math.ceil(size / block), seed)) {
      await t.checkpoint();
      const at = index * block;
      const start = performance.now();
      let bytes = pool.get(index);
      const looked = performance.now();
      lookupMs += looked - start;
      if (bytes) {
        hits++;
        hitBytes += bytes.length;
      } else {
        bytes = await r.read(at, Math.min(block, size - at), out);
        const fetched = performance.now();
        fetchMs += fetched - looked;
        pool.insert(index, bytes);
        insertMs += performance.now() - fetched;
        peak = Math.max(peak, pool.bytes);
      }
      t.check(bytes, at, seed);
      t.add("operations");
    }
  });
  Object.assign(t.sample, {
    hits,
    hitBytes,
    hitRate: hits / t.sample.operations,
    byteHitRate: hitBytes / t.sample.bytes,
    peakCacheBytes: peak,
    evictions: pool.evictions,
    unusedEvictions: pool.unused,
    cacheCopiedBytes: pool.copied,
    lookupMs,
    insertMs,
    fetchMs,
    blockBytes: block,
  });
}

/** Compare matched holdout-compatible traces. Reverse order by seed to expose ordering effects. */
export async function cacheTrials(s: Session) {
  const policies: Policy[] = ["off", "lru", "second-touch"];
  if (s.c.seed % 2) policies.reverse();
  for (const policy of policies)
    await s.test("cache " + policy, (t) => replay(t, s, policy));
}
