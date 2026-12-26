import {
  active,
  isBytes,
  keyOf,
  StorageError,
  type Entry,
} from "./contract.js";

export type RecordEntry = Entry & {
  integrity?: { owner: string; hash: string; modified?: number };
};
export const windowBytes = 4 * 1024 * 1024;

/** OPFS folder names are generated UUIDs. Never coerce an IndexedDB key to a path. */
export function versionId(id: unknown): id is string {
  return (
    typeof id === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(
      id,
    )
  );
}
export function validKey(value: string) {
  try {
    keyOf(value);
    return true;
  } catch {
    return false;
  }
}
export function corrupt(message: string): never {
  throw new StorageError("CORRUPT", message);
}

// Redundant identity binds the private checksum to the catalog entry. It is not authentication.
function owner({ key, version, size, backend, type }: Entry) {
  return JSON.stringify([key, version, size, backend, type]);
}
export function checked(key: string, row: RecordEntry): Entry {
  if (
    !row ||
    !validKey(key) ||
    row.key !== key ||
    !versionId(row.version) ||
    !isBytes(row.size) ||
    !["opfs", "indexeddb"].includes(row.backend) ||
    typeof row.type !== "string"
  )
    corrupt("Invalid file record");
  const meta = row.integrity;
  if (
    "integrity" in row &&
    (!meta ||
      meta.owner !== owner(row) ||
      typeof meta.hash !== "string" ||
      !/^[a-f0-9]{64}$/.test(meta.hash) ||
      (row.backend === "opfs" && !Number.isFinite(meta.modified)))
  )
    corrupt("Invalid version metadata");
  const { version, size, backend, type } = row;
  return { key, version, size, backend, type };
}

/** Digest fixed-size windows, then the list of digests. Not a standard file SHA-256. */
async function fingerprint(blob: Blob, signal?: AbortSignal) {
  const hashes = new Uint8Array(32 * Math.ceil(blob.size / windowBytes));
  for (let offset = 0; offset < blob.size; offset += windowBytes) {
    active(signal);
    const end = Math.min(blob.size, offset + windowBytes);
    const bytes = await blob.slice(offset, end).arrayBuffer();
    if (bytes.byteLength !== end - offset)
      corrupt("Incomplete verification read");
    hashes.set(
      new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)),
      (offset / windowBytes) * 32,
    );
  }
  active(signal);
  const hash = await crypto.subtle.digest("SHA-256", hashes);
  return Array.from(new Uint8Array(hash), (n) =>
    n.toString(16).padStart(2, "0"),
  ).join("");
}
export async function seal(
  entry: Entry,
  data: Blob,
  signal?: AbortSignal,
): Promise<RecordEntry> {
  if (data.size !== entry.size) corrupt("Incomplete file");
  return {
    ...entry,
    integrity: {
      owner: owner(entry),
      hash: await fingerprint(data, signal),
      modified: data instanceof File ? data.lastModified : undefined,
    },
  };
}
export async function inspect(
  row: RecordEntry,
  data: Blob,
  full: boolean,
  signal?: AbortSignal,
) {
  if (data.size !== row.size) corrupt("Wrong file length");
  const meta = row.integrity;
  if (!meta) {
    if (full)
      throw new StorageError("UNSUPPORTED", "Legacy version has no checksum");
    return;
  }
  if (
    full ||
    row.backend === "indexeddb" ||
    data.size <= windowBytes ||
    (data instanceof File && data.lastModified !== meta.modified)
  ) {
    if ((await fingerprint(data, signal)) !== meta.hash)
      corrupt("Content changed");
  }
}
