import { backends, patterns, type Backend, type Config } from "./types";
import { unsupported } from "./guard";

const MiB = 2 ** 20;
const GiB = 2 ** 30;

/** Validate all untrusted run parameters before allocating or touching storage. */
export function validate(c: Config) {
  if (
    !Array.isArray(c.backends) ||
    !c.backends.length ||
    c.backends.some((b) => !backends.includes(b)) ||
    c.backends.length !== new Set(c.backends).size ||
    !patterns.includes(c.pattern) ||
    typeof c.compressible !== "boolean"
  )
    throw new TypeError("Invalid benchmark configuration");
  for (const [key, low, high] of [
    ["count", 1, 50000],
    ["size", 1, 32 * GiB],
    ["chunk", 1, 16 * MiB],
    ["repeats", 1, 1000],
    ["memory", 1, 8 * GiB],
    ["storage", 0, 128 * GiB],
    ["cache", 0, GiB],
    ["seed", 0, 2 ** 32 - 1],
    ["concurrency", 1, 32],
  ] as const) {
    const n = c[key];
    if (!Number.isSafeInteger(n) || n < low || n > high)
      throw new RangeError(key + " outside " + low + "–" + high);
  }
}

/** Upper planning allowance for lab buffers and working files. Browser internals are unobservable. */
export function estimate(c: Config) {
  const block = Math.min(c.chunk, c.size);
  const parallel =
    c.pattern === "concurrent" ? c.concurrency : c.pattern === "mixed" ? 3 : 1;
  const files =
    c.count +
    (c.pattern === "mixed"
      ? 5
      : c.pattern === "peer"
        ? 1
        : c.pattern === "management"
          ? 1
          : 0);
  const payload = files * (c.size + (c.pattern === "update" ? block : 0));
  const inPlace = c.backends.every((b) => b === "sync" || b === "memory");
  const storage = c.backends.some((b) => b !== "memory")
    ? (inPlace ? 1 : 2) * payload +
      files * 16384 +
      Math.ceil(payload / c.chunk) * 256 +
      MiB
    : 0;
  const cache = c.pattern === "cache" ? c.cache : 0;
  const scratch = Math.max(256 * 1024, block) * (4 + 4 * parallel) + cache;
  const held = Math.max(
    c.backends.includes("memory")
      ? payload + Math.ceil(payload / c.chunk) * 256
      : 0,
    c.backends.includes("cache") ? c.size * parallel * 3 : 0,
    c.pattern === "movement" ? c.size * 2 : 0,
  );
  return { memory: scratch + held + files * 512, storage };
}

/** Reject oversized jobs before setup. Reserve at least half the available origin estimate. */
export async function budget(c: Config, backend: Backend) {
  const { storage, memory } = estimate({ ...c, backends: [backend] });
  if (Math.ceil(c.size / c.chunk) * c.count > 8 * 2 ** 20)
    throw new RangeError("Too many blocks");
  if (backend === "cache" && Math.ceil(c.size / c.chunk) > 8192)
    unsupported("Cache response limit: 8192 parts");
  if (backend === "cache" && c.size > 32 * MiB)
    unsupported("Cache response limit in lab: 32 MiB");
  if (c.pattern === "movement" && c.size > 64 * MiB)
    unsupported("Whole-buffer test limited to 64 MiB");
  if (c.pattern === "cache" && c.cache > 128 * MiB)
    unsupported("Trace cap: 128 MiB cache");
  if (memory > Math.min(c.memory, 512 * MiB))
    throw new RangeError("RAM allowance exceeded (" + memory + " bytes)");
  if (storage > c.storage)
    throw new RangeError("Storage allowance exceeded (" + storage + " bytes)");
  if (!storage) return;
  const info = await navigator.storage?.estimate?.();
  const free =
    info?.quota === undefined ? undefined : info.quota - (info.usage ?? 0);
  if (free === undefined ? storage > 32 * MiB : 2 * storage > free)
    throw new DOMException(
      "Insufficient reported free quota or no estimate",
      "QuotaExceededError",
    );
}

/** Feature presence in the current realm. Successful I/O is established separately by each trial. */
export function detect(): Record<Backend, boolean> {
  const locks = !!navigator.locks;
  const opfs =
    locks &&
    !!navigator.storage?.getDirectory &&
    !!globalThis.FileSystemFileHandle;
  let db = false,
    cache = false;
  try {
    db = locks && !!globalThis.indexedDB;
  } catch {
    /* blocked by browser policy */
  }
  try {
    cache = locks && !!globalThis.caches;
  } catch {
    /* blocked by browser policy */
  }
  return {
    opfs: opfs && !!FileSystemFileHandle.prototype.createWritable,
    sync: opfs && !!FileSystemFileHandle.prototype.createSyncAccessHandle,
    memory: true,
    cache,
    indexeddb: db,
    idb: db,
  };
}
