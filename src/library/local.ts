import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import {
  StorageError,
  active,
  check,
  choose,
  isBytes,
  keyOf,
  type Condition,
  type Entry,
  type Source,
  type WriteOptions,
} from "./contract.js";
import { directory, stage } from "./io.js";

import {
  checked,
  corrupt,
  inspect,
  seal,
  validKey,
  versionId,
  type RecordEntry,
} from "./integrity.js";
interface Schema extends DBSchema {
  entries: { key: string; value: RecordEntry };
  bytes: { key: string; value: Uint8Array<ArrayBuffer> };
  pending: { key: string; value: string };
}
type DB = IDBPDatabase<Schema>;
const strict = { durability: "strict" } as const;
function match(old: Entry | undefined, expected?: string | null) {
  if (expected !== undefined && (old?.version ?? null) !== expected)
    throw new StorageError("CONFLICT", "Version changed");
}

export async function connect(
  name: string,
  threshold: number,
  signal?: AbortSignal,
) {
  if (
    typeof globalThis.navigator?.storage?.getDirectory !== "function" ||
    typeof navigator.locks?.request !== "function" ||
    typeof globalThis.indexedDB?.open !== "function" ||
    typeof globalThis.crypto?.subtle?.digest !== "function" ||
    typeof globalThis.ReadableStream !== "function" ||
    typeof globalThis.Blob !== "function" ||
    typeof globalThis.File !== "function" ||
    typeof globalThis.AbortSignal !== "function" ||
    typeof globalThis.crypto?.randomUUID !== "function"
  )
    throw new StorageError(
      "UNSUPPORTED",
      "Secure OPFS, Web Locks and IndexedDB required",
    );
  const dir = await directory(name, signal);
  active(signal);
  const db = await openDB<Schema>(name, 1, {
    upgrade(db) {
      db.createObjectStore("entries");
      db.createObjectStore("bytes");
      db.createObjectStore("pending");
    },
    blocking() {
      db.close();
    },
  });
  const local = new Local(db, dir, name, threshold);
  try {
    await local.recover();
    return local;
  } catch (e) {
    db.close();
    throw e;
  }
}

/** Writers stage concurrently on different keys. Readers block only publication. */
class Local {
  constructor(
    private db: DB,
    private dir: FileSystemDirectoryHandle,
    private name: string,
    private threshold: number,
  ) {}
  close() {
    this.db.close();
  }
  async list() {
    const tx = this.db.transaction("entries");
    const [keys, rows] = await Promise.all([
      tx.store.getAllKeys(),
      tx.store.getAll(),
      tx.done,
    ]);
    const seen = new Set<string>();
    return rows.map((row, i) => {
      const item = checked(keys[i], row);
      if (seen.has(item.version)) corrupt("Duplicate version");
      seen.add(item.version);
      return item;
    });
  }
  private async lookup(key: string) {
    const row = await this.db.get("entries", key);
    if (row === undefined) return;
    checked(key, row);
    // v0.1 rows have no redundant owner. Reject ambiguous legacy aliases.
    if (
      !row.integrity &&
      (await this.db.getAll("entries")).some(
        (r) => r?.version === row.version && r.key !== key,
      )
    )
      corrupt("Ambiguous legacy version");
    return row;
  }
  private async lock(key: string, slot: "write" | "publish") {
    const prefix = this.name + ":" + slot;
    const full = prefix + ":" + keyOf(key);
    // WebKit caps the entire lock name at 1024, including our namespace.
    if (full.length <= 1024) return full;
    // Keep coordinating with v0.1 tabs wherever the original name is legal.
    // Probe without queuing behind active writers. Only a name rejection permits a fallback.
    try {
      await navigator.locks.request(full, { ifAvailable: true }, () => {});
      return full;
    } catch (error) {
      if (!(
        error instanceof DOMException && error.name === "NotSupportedError"
      ))
        throw error;
    }
    const digest = await crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(key),
    );
    return (
      prefix +
      "#" +
      Array.from(new Uint8Array(digest), (n) =>
        n.toString(16).padStart(2, "0"),
      ).join("")
    );
  }

  // Only the journal authorizes deletion. An absent catalog must never imply an empty volume.
  private async clean(id: string) {
    if (!versionId(id)) throw new StorageError("CORRUPT", "Bad journal entry");
    try {
      await this.dir.removeEntry(id, { recursive: true });
    } catch (e) {
      if (!(e instanceof DOMException && e.name === "NotFoundError")) throw e;
    }
    await this.db.delete("pending", id);
  }
  async recover() {
    for (const id of await this.db.getAllKeys("pending")) {
      const key = await this.db.get("pending", id);
      if (!versionId(id) || !key || !validKey(key)) continue;
      await navigator.locks.request(
        await this.lock(key, "write"),
        { ifAvailable: true },
        async (lock) => {
          if (
            lock &&
            (await this.db.get("pending", id)) === key &&
            !(await this.db.getAll("entries")).some(
              (row) => row?.version === id,
            )
          )
            await this.clean(id).catch(() => {}); // Leave the journal for a later open.
        },
      );
    }
  }
  async read<T>(
    key: string,
    version: string | undefined,
    use: (blob: Blob) => Promise<T>,
    signal?: AbortSignal,
    full = false,
  ): Promise<T> {
    return navigator.locks.request(
      await this.lock(key, "publish"),
      { mode: "shared", signal },
      async () => {
        active(signal);
        const entry = await this.lookup(key);
        if (!entry) throw new StorageError("NOT_FOUND", "Unknown file");
        match(entry, version);
        let blob: Blob;
        if (entry.backend === "indexeddb") {
          const data = await this.db.get("bytes", key);
          if (!(data instanceof Uint8Array))
            throw new StorageError("CORRUPT", "Missing bytes");
          blob = new Blob([data], { type: entry.type });
        } else {
          try {
            const file = await (
              await (
                await this.dir.getDirectoryHandle(entry.version)
              ).getFileHandle("data")
            ).getFile();
            blob = file;
          } catch (e) {
            if (
              e instanceof DOMException &&
              ["NotFoundError", "TypeMismatchError"].includes(e.name)
            )
              throw new StorageError("CORRUPT", "Missing version", e);
            throw e;
          }
        }
        await inspect(entry, blob, full, signal);
        active(signal);
        return use(
          blob.type === entry.type
            ? blob
            : blob.slice(0, blob.size, entry.type),
        );
      },
    );
  }

  /** A strict transaction transfers ownership from the journal to the live catalog. */
  private async publish(
    key: string,
    old?: Entry,
    next?: Entry,
    bytes?: Uint8Array<ArrayBuffer>,
  ) {
    const tx = this.db.transaction(
      ["entries", "bytes", "pending"],
      "readwrite",
      strict,
    );
    const jobs: Promise<unknown>[] = [tx.done];
    try {
      jobs.push(
        next
          ? tx.objectStore("entries").put(next, key)
          : tx.objectStore("entries").delete(key),
      );
      if (bytes) jobs.push(tx.objectStore("bytes").put(bytes, key));
      else if (old?.backend === "indexeddb")
        jobs.push(tx.objectStore("bytes").delete(key));
      if (next?.backend === "opfs")
        jobs.push(tx.objectStore("pending").delete(next.version));
      if (old?.backend === "opfs")
        jobs.push(tx.objectStore("pending").put(key, old.version));
      await Promise.all(jobs);
    } catch (e) {
      try {
        tx.abort();
      } catch {
        /* already aborted */
      }
      await Promise.allSettled(jobs);
      throw e;
    }
  }
  private async commit(
    key: string,
    signal: AbortSignal | undefined,
    old?: Entry,
    next?: Entry,
    bytes?: Uint8Array<ArrayBuffer>,
  ) {
    await navigator.locks.request(
      await this.lock(key, "publish"),
      { signal },
      () => {
        active(signal);
        return this.publish(key, old, next, bytes);
      },
    );
    if (old?.backend === "opfs") await this.clean(old.version).catch(() => {});
  }
  async remove(key: string, { expectedVersion, signal }: Condition) {
    return navigator.locks.request(
      await this.lock(key, "write"),
      { signal },
      async () => {
        const old = await this.lookup(key);
        match(old, expectedVersion);
        if (!old) return false;
        await this.commit(key, signal, old);
        return true;
      },
    );
  }
  async save(key: string, input: Source, options: WriteOptions) {
    const {
      signal,
      expectedVersion,
      size,
      requiresRandomAccess = false,
    } = options;
    check(typeof requiresRandomAccess === "boolean", "requiresRandomAccess");
    check(size === undefined || isBytes(size), "size");
    check(
      input instanceof Blob ||
        (input instanceof ReadableStream && !input.locked) ||
        (input instanceof Uint8Array && input.buffer instanceof ArrayBuffer),
      "source",
    );
    const source = input instanceof Uint8Array ? new Uint8Array(input) : input;
    const known =
      source instanceof Blob
        ? source.size
        : source instanceof Uint8Array
          ? source.length
          : undefined;
    check(
      size === undefined || known === undefined || size === known,
      "source length",
    );
    const backend = choose(known, requiresRandomAccess, this.threshold);
    return navigator.locks.request(
      await this.lock(key, "write"),
      { signal },
      async () => {
        const old = await this.lookup(key);
        match(old, expectedVersion);
        active(signal);
        const version = crypto.randomUUID();
        if (!versionId(version) || old?.version === version)
          throw new StorageError("IO", "Invalid or reused version identifier");
        let reserved = false;
        let bytes: Uint8Array<ArrayBuffer> | undefined;
        let staged: Blob;
        try {
          if (backend === "opfs") {
            // Never adopt an existing OPFS directory, even with a broken UUID source.
            try {
              await this.dir.getDirectoryHandle(version);
              throw new StorageError("IO", "Version directory already exists");
            } catch (error) {
              if (!(
                error instanceof DOMException && error.name === "NotFoundError"
              ))
                throw error;
            }
            const tx = this.db.transaction("pending", "readwrite", strict);
            await Promise.all([tx.done, tx.store.add(key, version)]);
            reserved = true;
            const folder = await this.dir.getDirectoryHandle(version, {
              create: true,
            });
            staged = await stage(folder, "data", source, size, signal);
          } else {
            if (source instanceof ReadableStream)
              throw new StorageError("INVALID", "Unexpected stream");
            bytes =
              source instanceof Blob
                ? new Uint8Array(await source.arrayBuffer())
                : source;
            staged = new Blob([bytes]);
            if (bytes.length !== known)
              throw new StorageError("CORRUPT", "Incomplete input");
          }
          const next: Entry = {
            key,
            version,
            size: staged.size,
            backend,
            type: source instanceof Blob ? source.type : "",
          };
          await this.commit(
            key,
            signal,
            old,
            await seal(next, staged, signal),
            bytes,
          );
          return next;
        } catch (e) {
          // A failed acknowledgement must never delete a published file.
          if (
            reserved &&
            (await this.db.get("pending", version).catch(() => undefined)) ===
              key
          )
            await this.clean(version).catch(() => {});
          throw e;
        }
      },
    );
  }
}
