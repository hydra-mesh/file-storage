import { openDB, deleteDB } from "idb";
import { compare } from "../src/core/fixture";
const now = () => performance.now();
const sizes = [1, 4, 16, 64, 256, 1024, 4096];
const kinds = ["json", "md", "bin"] as const;
type Kind = (typeof kinds)[number];

// Equal byte lengths. Keep fixture generation and validation outside I/O timers.
function make(kind: Kind, n: number, seed: number) {
  const data = new Uint8Array(n);
  let x = seed + 1;
  for (let i = 0; i < n; i++) {
    x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
    data[i] = x >>> 24;
  }
  if (kind === "bin") return data;
  const words = [
    "draak",
    "grot",
    "heuvel",
    "bos",
    "kasteel",
    "poort",
    "steen",
    "mist",
  ];
  const parts = [];
  for (let i = 0; i < n / 3; i++) parts.push(words[data[i] % 8]);
  const content = parts.join(" ");
  const wrap = (s: string) =>
    kind === "md" ? "# Kaart\n" + s : JSON.stringify({ description: s });
  return new TextEncoder().encode(wrap(content.slice(0, n - wrap("").length)));
}

async function bench() {
  const name = "hm-lab-threshold-" + crypto.randomUUID();
  const root = await navigator.storage.getDirectory();
  const dir = await root.getDirectoryHandle(name, { create: true });
  const db = await openDB(name, 1, {
    upgrade(db) {
      db.createObjectStore("files");
    },
  });
  const rows = [];
  try {
    for (let round = 0; round <= 16; round++) {
      for (let j = 0; j < sizes.length; j++) {
        const kib = sizes[(j * 3 + round) % sizes.length];
        for (let k = 0; k < kinds.length; k++) {
          const kind = kinds[(k + round) % 3];
          const key = round + "-" + kib + "." + kind;
          const data = make(kind, kib * 1024, round * 10000 + kib);
          if (data.length !== kib * 1024) throw Error("fixture size");
          for (const backend of (round + j + k) % 2
            ? ["idb", "sync"]
            : ["sync", "idb"]) {
            const start = now();
            let written: number;
            let result: Uint8Array<ArrayBuffer>;
            if (backend === "idb") {
              const tx = db.transaction("files", "readwrite", {
                durability: "strict",
              });
              await Promise.all([tx.store.put(data, key), tx.done]);
              written = now();
              result = await db.get("files", key);
            } else {
              const file = await dir.getFileHandle(key, { create: true });
              const w = await file.createSyncAccessHandle();
              try {
                if (w.write(data, { at: 0 }) !== data.length)
                  throw Error("short write");
                w.flush();
              } finally {
                w.close();
              }
              written = now();
              const r = await (
                await dir.getFileHandle(key)
              ).createSyncAccessHandle();
              try {
                result = new Uint8Array(r.getSize());
                if (r.read(result, { at: 0 }) !== data.length)
                  throw Error("short read");
              } finally {
                r.close();
              }
            }
            const end = now();
            if (result.length !== data.length) throw Error("length");
            compare(result, data, 0);
            if (round)
              rows.push({
                round,
                kind,
                kib,
                backend,
                write: written - start,
                read: end - written,
                total: end - start,
              });
          }
          await db.delete("files", key);
          await dir.removeEntry(key);
        }
      }
    }
    return { status: "PASS", rows };
  } finally {
    db.close();
    await deleteDB(name);
    await root.removeEntry(name, { recursive: true });
  }
}
bench()
  .then((record) => postMessage(record))
  .catch((error) => postMessage({ status: "FAIL", error: String(error) }));
