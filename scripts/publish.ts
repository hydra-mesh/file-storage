import { openDB, deleteDB } from "idb";
import { openStore, exclusive, cleanupStore } from "../src/core/store";
import { fill, compare } from "../src/core/fixture";
import type { Backend, Store } from "../src/core/types";
const now = () => performance.now();
const chunk = 256 * 1024;
const name = "hm-lab-publication-profile";
async function check(s: Store, key: string, size: number, salt: number) {
  const r = await s.open(key);
  const dst = new Uint8Array(chunk),
    expected = new Uint8Array(chunk);
  try {
    if (r.size !== size) throw Error("wrong size");
    for (let at = 0; at < size; at += chunk) {
      const length = Math.min(size - at, chunk);
      compare(
        await r.read(at, length, dst),
        fill(expected.subarray(0, length), at, salt, false),
        at,
      );
    }
  } finally {
    r.close();
  }
}
async function bench() {
  const space = await navigator.storage.estimate();
  if (!space.quota || space.quota - (space.usage ?? 0) < 128 * 1024 ** 2)
    throw Error("quota");
  const rows = [];
  const order: Backend[] = ["sync", "opfs", "indexeddb"];
  for (const size of [4096, 4 * 1024 ** 2]) {
    for (const backend of order.reverse()) {
      await cleanupStore(backend);
      const db = await openDB(name, 1, {
        upgrade(db) {
          db.createObjectStore("active");
        },
      });
      const s = await openStore(backend, chunk);
      try {
        for (let i = 0; i < 11; i++) {
          const key = "v" + i;
          const t = now();
          const old = await db.get("active", "key");
          const lookup = now();
          async function* data() {
            const source = new Uint8Array(Math.min(size, chunk));
            for (let at = 0; at < size; at += chunk)
              yield fill(source, at, i, false);
          }
          await s.put(key, data());
          const written = now();
          await check(s, key, size, i);
          const verified = now();
          const tx = db.transaction("active", "readwrite", {
            durability: "strict",
          });
          await Promise.all([tx.store.put(key, "key"), tx.done]);
          const published = now();
          if (old) await s.remove(old);
          const end = now();
          const active = await db.get("active", "key");
          if (active !== key) throw Error("wrong pointer");
          await check(s, active, size, i);
          if (i)
            rows.push({
              backend,
              size,
              i,
              lookup: lookup - t,
              write: written - lookup,
              verify: verified - written,
              commit: published - verified,
              remove: end - published,
              total: end - t,
            });
        }
      } finally {
        s.close();
        db.close();
        await deleteDB(name);
        await cleanupStore(backend);
      }
    }
  }
  return { status: "PASS", space, rows };
}
exclusive(bench).then(
  (r) => postMessage(r),
  (e) => postMessage({ status: "FAIL", error: String(e) }),
);
