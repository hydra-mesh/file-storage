import { fill, compare } from "../src/core/fixture";
import { offsets } from "../src/core/io";
const Mi = 2 ** 20,
  Gi = 1024 * Mi;
const stamp = () => performance.now();
async function probe(size: number) {
  const { quota, usage } = await navigator.storage.estimate();
  if (!quota || quota - (usage ?? 0) < 2 * (size + Mi))
    return {
      size,
      quota,
      usage,
      status: "BLOCKED",
      reason: "50% quota reserve",
    };
  const root = await navigator.storage.getDirectory();
  const name = "hm-lab-" + crypto.randomUUID();
  const handle = await root.getFileHandle(name, { create: true });
  try {
    const buf = new Uint8Array(4 * Mi);
    const wasm = new Uint8Array(new WebAssembly.Memory({ initial: 64 }).buffer);
    let f = await handle.createSyncAccessHandle();
    const samples = [];
    try {
      let write = 0,
        gen = 0;
      for (let at = 0; at < size; at += buf.length) {
        const t = stamp();
        const data = fill(
          buf.subarray(0, Math.min(size - at, buf.length)),
          at,
          1337,
          false,
        );
        const ready = stamp();
        if (f.write(data, { at }) !== data.length) throw Error("short write");
        gen += ready - t;
        write += stamp() - ready;
      }
      const start = stamp();
      f.flush();
      f.close();
      write += stamp() - start;
      f = await handle.createSyncAccessHandle();
      if (f.getSize() !== size) throw Error("size");
      const positions = offsets(size, 123);
      for (const at of positions) {
        const n = Math.min(4096, size - at);
        if (f.read(wasm.subarray(0, n), { at }) !== n)
          throw Error("short read");
        compare(
          wasm.subarray(0, n),
          fill(buf.subarray(0, n), at, 1337, false),
          at,
        );
      }
      for (let pass = 0; pass < 3; pass++) {
        const t = stamp();
        let reads = 0,
          readMs = 0;
        for (let at = 0; at < size; at += wasm.length) {
          const n = Math.min(size - at, wasm.length);
          const t0 = stamp();
          const got = f.read(wasm.subarray(0, n), { at });
          readMs += stamp() - t0;
          if (got !== n) throw Error("truncated");
          compare(
            wasm.subarray(0, n),
            fill(buf.subarray(0, n), at, 1337, false),
            at,
          );
          reads++;
        }
        samples.push({ pass, reads, readMs, wallMs: stamp() - t });
      }
      return {
        status: "PASS",
        size,
        quota,
        usage,
        positions,
        write,
        gen,
        samples,
        chunk: buf.length,
      };
    } finally {
      f.close();
    }
  } finally {
    await root.removeEntry(name);
  }
}
self.onmessage = ({ data }) =>
  probe(data * Gi + 4097).then(
    (x) => postMessage(x),
    (e) => postMessage({ status: "FAIL", error: String(e) }),
  );
