import { compare, fill, fraction } from "../src/core/fixture";
import { cleanupStore, exclusive, openStore } from "../src/core/store";
import { detect } from "../src/core/plan";
import type { Backend, Reader, Store } from "../src/core/types";

type Bytes = Uint8Array<ArrayBuffer>;
type FileSpec = { key: string; seed: number; header: Bytes; size: number };
const chunk = 256 * 1024;
const layer = 1024 ** 2;
const layers = 8;
const now = () => performance.now();
const text = new TextEncoder();
const align = (n: number) => 32 * Math.ceil(n / 32);

// Synthetic little-endian GGUF v3 with F16 tensor descriptors. No executable model.
function shard(id: number): FileSpec {
  const b = new Uint8Array(4096);
  const v = new DataView(b.buffer);
  let pos = 0;
  function u16(n: number) {
    v.setUint16(pos, n, true);
    pos += 2;
  }
  function u32(n: number) {
    v.setUint32(pos, n, true);
    pos += 4;
  }
  function u64(n: number) {
    v.setBigUint64(pos, BigInt(n), true);
    pos += 8;
  }
  function string(s: string) {
    const bytes = text.encode(s);
    u64(bytes.length);
    b.set(bytes, pos);
    pos += bytes.length;
  }
  u32(0x46554747);
  u32(3);
  u64(layers);
  u64(4);
  string("general.architecture");
  u32(8);
  string("llama");
  string("split.no");
  u32(2);
  u16(id);
  string("split.count");
  u32(2);
  u16(2);
  string("split.tensors.count");
  u32(5);
  u32(2 * layers);
  for (let i = 0; i < layers; ++i) {
    string(`blk.${id * layers + i}.attn_q.weight`);
    u32(2);
    u64(512);
    u64(1024);
    u32(1);
    u64(i * layer);
  }
  const header = b.slice(0, align(pos));
  return {
    key: "shard_" + id,
    seed: 4217 + id,
    header,
    size: header.length + layer * layers,
  };
}

function sections(bytes: Bytes, shardId: number) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  let p = 0;
  function u16() {
    p += 2;
    return v.getUint16(p - 2, true);
  }
  function u32() {
    p += 4;
    return v.getUint32(p - 4, true);
  }
  function u64() {
    p += 8;
    return Number(v.getBigUint64(p - 8, true));
  }
  function string() {
    const n = u64();
    p += n;
    return new TextDecoder().decode(bytes.subarray(p - n, p));
  }
  if (u32() !== 0x46554747 || u32() !== 3 || u64() !== layers || u64() !== 4)
    throw Error("Bad GGUF header");
  if (
    string() !== "general.architecture" ||
    u32() !== 8 ||
    string() !== "llama" ||
    string() !== "split.no" ||
    u32() !== 2 ||
    u16() !== shardId ||
    string() !== "split.count" ||
    u32() !== 2 ||
    u16() !== 2 ||
    string() !== "split.tensors.count" ||
    u32() !== 5 ||
    u32() !== layers * 2
  )
    throw Error("Bad GGUF metadata");
  const entries = [];
  for (let i = 0; i < layers; i++) {
    const name = string();
    if (u32() !== 2 || u64() !== 512 || u64() !== 1024 || u32() !== 1)
      throw Error("Bad tensor shape");
    const offset = u64();
    if (
      offset !== i * layer ||
      name !== `blk.${i + layers * shardId}.attn_q.weight`
    )
      throw Error("Bad tensor index");
    entries.push({ name, offset });
  }
  if (align(p) !== bytes.length) throw Error("Unexpected padding");
  return entries.map((x) => ({ name: x.name, at: x.offset + align(p) }));
}

function bytesFor(spec: FileSpec, at: number, n: number) {
  const b = new Uint8Array(n);
  if (at + n > spec.header.length) fill(b, at, spec.seed, false);
  if (at < spec.header.length) b.set(spec.header.subarray(at, at + n));
  return b;
}

async function* generate(spec: FileSpec) {
  for (let at = 0; at < spec.size; at += chunk)
    yield bytesFor(spec, at, Math.min(chunk, spec.size - at));
}

async function withFile<T>(
  store: Store,
  spec: FileSpec,
  task: (r: Reader) => Promise<T>,
) {
  const reader = await store.open(spec.key);
  try {
    if (reader.size !== spec.size) throw Error("File size mismatch");
    return await task(reader);
  } finally {
    reader.close();
  }
}

async function read(
  store: Store,
  spec: FileSpec,
  at = 0,
  size = spec.size,
  random = false,
) {
  const start = now();
  let ioMs = 0,
    verifyMs = 0,
    bytes = 0,
    firstByteMs: number | undefined,
    operations = 0;
  await withFile(store, spec, async (reader) => {
    const scratch = new Uint8Array(Math.min(size, chunk));
    while (bytes < size) {
      const length = Math.min(random ? 4096 : chunk, size - bytes);
      const offset = random
        ? spec.header.length +
          Math.floor(
            fraction(operations, spec.seed) * (layers * layer - length + 1),
          )
        : at + bytes;
      const t = now();
      const b = await reader.read(offset, length, scratch);
      const done = now();
      ioMs += done - t;
      firstByteMs ??= done - start;
      compare(b, bytesFor(spec, offset, length), offset);
      verifyMs += now() - done;
      operations++;
      bytes += length;
    }
  });
  return { ms: now() - start, ioMs, verifyMs, bytes, operations, firstByteMs };
}

async function metadata(store: Store, spec: FileSpec, id: number) {
  const start = now();
  const b = await withFile(store, spec, (r) => r.read(0, spec.header.length));
  const loaded = now();
  const index = sections(b, id);
  const parsed = now();
  compare(b, spec.header, 0);
  return {
    ms: now() - start,
    loadMs: loaded - start,
    parseMs: parsed - loaded,
    bytes: b.length,
    index,
  };
}

function asset(key: string, content: string): FileSpec {
  const header = text.encode(content);
  return { key, header, size: header.length, seed: 0 };
}

function pdf() {
  let s = "%PDF-1.4\n";
  const entries = [];
  for (const body of [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 300] /Resources << >> /Contents 4 0 R >>",
    "<< /Length 20 >>\nstream\n0 0 m 100 100 l S\n\n\nendstream",
  ]) {
    entries.push(s.length);
    s += `${entries.length} 0 obj\n${body}\nendobj\n`;
  }
  const start = s.length;
  s += "xref\n0 5\n0000000000 65535 f \n";
  for (const offset of entries)
    s += String(offset).padStart(10, "0") + " 00000 n \n";
  return s + `trailer\n<< /Size 5 /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`;
}

function assets() {
  const svg = (n: number) =>
    '<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024">' +
    Array.from(
      { length: n },
      (_, i) => `<circle cx="${i % 1024}" cy="${(17 * i) % 1024}" r="2"/>`,
    ).join("") +
    "</svg>";
  return [
    asset("config", JSON.stringify({ map: "map", zoom: 3, grid: 32 })),
    asset("thumbnail", svg(60)),
    asset("map", svg(12000)),
    asset("reference", pdf()),
    asset("items", "rope\ntorch\nlantern\n".repeat(60)),
  ];
}

async function browse(store: Store, files: FileSpec[]) {
  const start = now();
  const names = await store.list();
  if (!files.every((f) => names.includes(f.key)))
    throw Error("Incomplete file list");
  const listMs = now() - start;
  const samples = [];
  for (let i = 0; i < 8; i++) {
    const t = now();
    const pair = await Promise.all([
      read(store, files[0]),
      read(store, files[1]),
    ]);
    samples.push({
      configMs: pair[0].ms,
      thumbnailMs: pair[1].ms,
      pairMs: now() - t,
    });
  }
  const documents = [];
  for (const spec of files.slice(2)) documents.push(await read(store, spec));
  return { listMs, samples, documents, ms: now() - start };
}

async function migrate(store: Store, spec: FileSpec, target: Backend) {
  const start = now();
  const to = await openStore(target, chunk);
  try {
    await withFile(store, spec, async (r) => {
      async function* blocks() {
        for (let at = 0; at < spec.size; at += chunk)
          yield await r.read(at, Math.min(chunk, spec.size - at));
      }
      await to.put(spec.key, blocks());
    });
    const copied = now();
    const verification = await read(to, spec);
    return {
      target,
      copyMs: copied - start,
      bytes: spec.size,
      verification,
      ms: now() - start,
    };
  } finally {
    to.close();
  }
}

async function mixed(store: Store, shards: FileSpec[], files: FileSpec[]) {
  const cpu = new Worker("/dot.js");
  const incoming = {
    key: "incoming",
    seed: 8800,
    size: 2 * layer,
    header: new Uint8Array(0),
  };
  try {
    const wait = () =>
      new Promise<number>((resolve, reject) => {
        cpu.onmessage = (e) => resolve(e.data);
        cpu.onerror = (e) => reject(Error(e.message));
      });
    await wait();
    const start = now();
    const upload = store
      .put(incoming.key, generate(incoming))
      .then(() => now() - start);
    const [assets, model, uploadMs] = await Promise.all([
      browse(store, files),
      read(store, shards[0]),
      upload,
    ]);
    const ms = now() - start;
    const reply = wait();
    cpu.postMessage("stop");
    const dotProducts = await reply;
    if (!dotProducts) throw Error("Missing CPU load");
    const verified = await read(store, incoming);
    return { ms, assets, model, uploadMs, dotProducts, verified };
  } finally {
    cpu.terminate();
  }
}

async function trial(backend: Backend, round: number) {
  const target = backend === "indexeddb" ? "sync" : "indexeddb";
  const info = await navigator.storage.estimate();
  if ((info.quota ?? 0) - (info.usage ?? 0) < 128 * layer)
    throw new DOMException("Require 128 MiB free", "QuotaExceededError");
  if (!detect()[backend] || !detect()[target])
    throw new DOMException("Missing backend", "NotSupportedError");
  const shards = [shard(0), shard(1)];
  const files = assets();
  const start = now();
  const store = await openStore(backend, chunk);
  try {
    for (const spec of [...shards, ...files])
      await store.put(spec.key, generate(spec));
    const setupMs = now() - start;
    const headers: Awaited<ReturnType<typeof metadata>>[] = [];
    for (const [id, spec] of shards.entries())
      headers.push(await metadata(store, spec, id));
    const assigned = async () => {
      const start = now();
      const readers = await Promise.all(
        shards.map((s, i) =>
          read(store, s, headers[i].index[i ? 0 : layers - 1].at, layer),
        ),
      );
      return { ms: now() - start, readers };
    };
    const sequential = async () => {
      const start = now();
      const scans = [];
      for (const s of shards) scans.push(await read(store, s));
      return { ms: now() - start, scans };
    };
    const random = await read(store, shards[1], 0, 32 * 4096, true);
    const selected = round % 2 ? await assigned() : undefined;
    const full = await sequential();
    const partial = selected ?? (await assigned());
    const before = round % 2 ? await browse(store, files) : undefined;
    const simultaneous = await mixed(store, shards, files);
    const isolated = before ?? (await browse(store, files));
    const migration = await migrate(store, shards[0], target);
    return {
      setupMs,
      headers,
      random,
      full,
      partial,
      isolated,
      simultaneous,
      migration,
      files: [...shards, ...files].map(({ key, size }) => ({ key, size })),
      chunk,
      ms: now() - start,
    };
  } finally {
    store.close();
  }
}

globalThis.onmessage = async ({ data }) => {
  const { backend, round } = data;
  try {
    const metrics = await exclusive(async () => {
      try {
        return await trial(backend, round);
      } finally {
        for (const candidate of ["opfs", "sync", "indexeddb"] as const) {
          if (detect()[candidate]) await cleanupStore(candidate);
        }
      }
    });
    postMessage({ status: "PASS", metrics });
  } catch (error) {
    const code = error instanceof DOMException ? error.name : "";
    const status =
      code === "NotSupportedError"
        ? "UNSUPPORTED"
        : code === "QuotaExceededError"
          ? "BLOCKED"
          : "FAIL";
    postMessage({ status, error: String(error) });
  }
};
