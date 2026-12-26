import { wrap } from "idb";
import type { Store } from "./types";
import { checkRange } from "./guard";

type Bytes = Uint8Array<ArrayBuffer>;

// One transaction per block, including the current length record.
// Both native and wrapped IndexedDB use exactly this schema and operation sequence.
interface Blocks {
  get(key: string, index: number): Promise<Bytes>;
  size(key: string): Promise<number | undefined>;
  write(
    key: string,
    index: number,
    data: Bytes,
    length: number,
    reset: boolean,
  ): Promise<void>;
  remove(key: string): Promise<void>;
  keys(): Promise<string[]>;
  close(): void;
}

function ram(): Blocks {
  const values = new Map<string, Bytes[]>();
  const sizes = new Map<string, number>();
  return {
    async get(key, index) {
      return values.get(key)![index];
    },
    async size(key) {
      return sizes.get(key);
    },
    async write(key, index, data, length, reset) {
      if (reset) values.set(key, []);
      values.get(key)![index] = data.slice();
      sizes.set(key, length);
    },
    async remove(key) {
      values.delete(key);
      sizes.delete(key);
    },
    async keys() {
      return [...sizes.keys()];
    },
    close() {
      values.clear();
      sizes.clear();
    },
  };
}

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function database(name: string) {
  const req = indexedDB.open(name, 1);
  req.onupgradeneeded = () => {
    req.result.createObjectStore("sizes");
    req.result.createObjectStore("data");
  };
  const db = await request(req);
  db.onversionchange = () => db.close();
  return db;
}

const range = (key: string) => IDBKeyRange.bound([key, 0], [key, Infinity]);

function native(db: IDBDatabase): Blocks {
  function transaction(
    apply: (data: IDBObjectStore, sizes: IDBObjectStore) => void,
  ): Promise<void> {
    return new Promise((resolve, reject) => {
      const tx = db.transaction(["data", "sizes"], "readwrite");
      tx.oncomplete = () => resolve();
      tx.onabort = () =>
        reject(tx.error ?? new DOMException("Aborted", "AbortError"));
      try {
        apply(tx.objectStore("data"), tx.objectStore("sizes"));
      } catch (error) {
        tx.abort();
        reject(error);
      }
    });
  }
  const read = (table: string) => db.transaction(table).objectStore(table);
  return {
    get: (key, index) => request(read("data").get([key, index])),
    size: (key) => request(read("sizes").get(key)),
    write: (key, index, data, length, reset) =>
      transaction((blocks, sizes) => {
        if (reset) blocks.delete(range(key));
        blocks.put(data, [key, index]);
        sizes.put(length, key);
      }),
    remove: (key) =>
      transaction((blocks, sizes) => {
        blocks.delete(range(key));
        sizes.delete(key);
      }),
    keys: () => request(read("sizes").getAllKeys()) as Promise<string[]>,
    close() {
      db.close();
    },
  };
}

function wrapped(raw: IDBDatabase): Blocks {
  const db = wrap(raw);
  return {
    get: (key, index) => db.get("data", [key, index]),
    size: (key) => db.get("sizes", key),
    async write(key, index, data, length, reset) {
      const tx = db.transaction(["data", "sizes"], "readwrite");
      const blocks = tx.objectStore("data");
      await Promise.all([
        tx.done,
        reset && blocks.delete(range(key)),
        blocks.put(data, [key, index]),
        tx.objectStore("sizes").put(length, key),
      ]);
    },
    async remove(key) {
      const tx = db.transaction(["data", "sizes"], "readwrite");
      await Promise.all([
        tx.done,
        tx.objectStore("data").delete(range(key)),
        tx.objectStore("sizes").delete(key),
      ]);
    },
    keys: () => db.getAllKeys("sizes") as Promise<string[]>,
    close() {
      db.close();
    },
  };
}

async function lengthOf(blocks: Blocks, key: string) {
  const size = await blocks.size(key);
  if (size === undefined)
    throw new DOMException("Missing file", "NotFoundError");
  return size;
}

/** Use fixed blocks for bounded range reads. Each committed block publishes the length so far. */
export async function blockStore(
  chunk: number,
  dbName?: string,
  useWrapper = false,
): Promise<Store> {
  const blocks = dbName
    ? (useWrapper ? wrapped : native)(await database(dbName))
    : ram();
  return {
    async put(key, source) {
      let size = 0;
      let i = 0;
      for await (const data of source) {
        size += data.length;
        await blocks.write(key, i, data, size, i === 0);
        i++;
      }
      if (!size) await blocks.write(key, 0, new Uint8Array(0), 0, true);
    },
    async open(key) {
      return {
        size: await lengthOf(blocks, key),
        async read(at, length, into) {
          const index = Math.floor(at / chunk);
          const start = at % chunk;
          const first = await blocks.get(key, index);
          if (start + length <= first.length)
            return first.subarray(start, start + length);
          const dest = into ? into.subarray(0, length) : new Uint8Array(length);
          dest.set(first.subarray(start));
          let n = first.length - start;
          for (let i = index + 1; n < length; i++) {
            const data = await blocks.get(key, i);
            if (!data.length) throw new Error("Empty interior block");
            dest.set(data.subarray(0, length - n), n);
            n += data.length;
          }
          return dest;
        },
        close() {},
      };
    },
    async patch(key, at, data) {
      let size = await lengthOf(blocks, key);
      checkRange(size, at, 0);
      for (let n = 0; n < data.length;) {
        const pos = at + n;
        const idx = Math.floor(pos / chunk);
        const start = pos % chunk;
        const take = Math.min(chunk - start, data.length - n);
        const prev =
          pos - start < size ? await blocks.get(key, idx) : new Uint8Array(0);
        const next = new Uint8Array(Math.max(prev.length, start + take));
        next.set(prev);
        next.set(data.subarray(n, n + take), start);
        size = Math.max(size, pos + take);
        await blocks.write(key, idx, next, size, false);
        n += take;
      }
    },
    list: () => blocks.keys(),
    remove: (key) => blocks.remove(key),
    close() {
      blocks.close();
    },
  };
}
