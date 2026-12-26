import { openDB, type DBSchema } from "idb";

// Reserved on the shared origin. All callers hold the matching Web Lock.
export const namespace = "hydra-mesh-file-storage-recovery-v1";
export type Version = "old" | "new";
interface Catalogue extends DBSchema {
  versions: { key: "active"; value: Version };
}

/** Open the test directory, creating it only for setup. */
export async function directory(create = false) {
  return (await navigator.storage.getDirectory()).getDirectoryHandle(
    namespace,
    { create },
  );
}

/** Create a deterministic, distinct 8 KiB payload for either generation. */
export function payload(version: Version) {
  return new Uint8Array(8192).fill(version === "old" ? 23 : 97);
}

/** Reject missing or inconsistent data, including same-length corruption. */
export function verify(data: ArrayBuffer, version: Version) {
  const expected = payload(version);
  if (
    data.byteLength !== expected.length ||
    !new Uint8Array(data).every((byte, i) => byte === expected[i])
  ) {
    throw new Error("Invalid generation contents");
  }
}

/** Reopen the index after each experiment. No OPFS work inside a transaction. */
export function openIndex() {
  return openDB<Catalogue>(namespace, 1, {
    upgrade(db) {
      db.createObjectStore("versions");
    },
  });
}

/** Read the published generation through a fresh connection, validating every byte. */
export async function readActive() {
  const db = await openIndex();
  try {
    const version = await db.get("versions", "active");
    if (version !== "old" && version !== "new")
      throw new Error("Unknown generation");
    const file = await (await directory()).getFileHandle(version);
    verify(await (await file.getFile()).arrayBuffer(), version);
    return version;
  } finally {
    db.close();
  }
}

/** Write and verify a single complete version before publishing its ID. */
export async function seed(version: Version = "old") {
  const dir = await directory(true);
  const handle = await dir.getFileHandle(version, { create: true });
  const writer = await handle.createWritable();
  try {
    await writer.write(payload(version));
    await writer.close();
  } finally {
    await writer.abort().catch(() => undefined);
  }
  verify(await (await handle.getFile()).arrayBuffer(), version);
  const db = await openIndex();
  try {
    await db.put("versions", version, "active");
  } finally {
    db.close();
  }
}

/** Remove one fixture, tolerating only absence. */
export async function removeEntry(
  dir: FileSystemDirectoryHandle,
  name: string,
) {
  try {
    await dir.removeEntry(name, { recursive: true });
  } catch (error) {
    if (!(error instanceof DOMException && error.name === "NotFoundError"))
      throw error;
  }
}

/** Delete just the two recovery fixtures under the caller's exclusive lock. */
export async function reset() {
  const results = await Promise.allSettled([
    navigator.storage
      .getDirectory()
      .then((root) => removeEntry(root, namespace)),
    new Promise<void>((resolve, reject) => {
      const request = indexedDB.deleteDatabase(namespace);
      // Allow briefly blocked, already-closing WebKit connections to drain.
      let timer: ReturnType<typeof setTimeout> | undefined;
      request.onsuccess = () => {
        clearTimeout(timer);
        resolve();
      };
      request.onerror = () => {
        clearTimeout(timer);
        reject(request.error);
      };
      request.onblocked = () => {
        timer ??= setTimeout(
          () => reject(new Error("Close other recovery tabs and retry")),
          3000,
        );
      };
    }),
  ]);
  for (const result of results)
    if (result.status === "rejected") throw result.reason;
}
