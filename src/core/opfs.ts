import type { Reader, Store } from "./types";
import { checkRange, unsupported } from "./guard";

/** Expose Blob.slice plus the native stream path for comparison. */
export function blobReader(blob: Blob): Reader {
  return {
    blob,
    size: blob.size,
    async read(at, length) {
      return new Uint8Array(await blob.slice(at, at + length).arrayBuffer());
    },
    close() {},
  };
}

async function access(file: FileSystemFileHandle) {
  if (!file.createSyncAccessHandle)
    unsupported("Sync handles require a dedicated worker and browser support");
  return file.createSyncAccessHandle();
}

async function syncReader(file: FileSystemFileHandle): Promise<Reader> {
  const handle = await access(file);
  try {
    return {
      size: handle.getSize(),
      async read(at, length, into) {
        const out = into ? into.subarray(0, length) : new Uint8Array(length);
        let n = 0;
        while (n < length) {
          const got = handle.read(out.subarray(n), { at: at + n });
          if (!got) throw new Error("Unexpected EOF");
          n += got;
        }
        return out;
      },
      close() {
        handle.close();
      },
    };
  } catch (error) {
    handle.close();
    throw error;
  }
}

// WebKit 27.2 can write the entire backing buffer for a shorter view.
function exact(data: Uint8Array<ArrayBuffer>) {
  return data.byteLength === data.buffer.byteLength ? data : data.slice();
}

async function writeSync(
  file: FileSystemFileHandle,
  source: AsyncIterable<Uint8Array<ArrayBuffer>>,
  at?: number,
) {
  const handle = await access(file);
  try {
    if (at === undefined) handle.truncate(0);
    else checkRange(handle.getSize(), at, 0);
    let offset = at ?? 0;
    for await (const data of source) {
      let n = 0;
      while (n < data.length) {
        const wrote = handle.write(exact(data.subarray(n)), { at: offset });
        if (!wrote) throw new Error("Zero-byte write");
        n += wrote;
        offset += wrote;
      }
    }
    handle.flush();
  } finally {
    handle.close();
  }
}

async function writeAsync(
  file: FileSystemFileHandle,
  source: AsyncIterable<Uint8Array<ArrayBuffer>>,
  at?: number,
) {
  if (!file.createWritable) unsupported("No OPFS writable streams");
  if (at !== undefined) checkRange((await file.getFile()).size, at, 0);
  const sink = await file.createWritable({
    keepExistingData: at !== undefined,
  });
  try {
    if (at !== undefined) await sink.seek(at);
    for await (const data of source) await sink.write(exact(data));
    await sink.close();
  } catch (error) {
    await sink.abort().catch(() => undefined);
    throw error;
  }
}

async function* single(data: Uint8Array<ArrayBuffer>) {
  yield data;
}

/** Open a dedicated flat OPFS directory. Sync writes modify in place and may leave dirty files. */
export async function opfs(name: string, sync: boolean): Promise<Store> {
  const root = await navigator.storage.getDirectory();
  const dir = await root.getDirectoryHandle(name, { create: true });
  const write = sync ? writeSync : writeAsync;
  return {
    async put(key, source) {
      await write(await dir.getFileHandle(key, { create: true }), source);
    },
    async patch(key, at, data) {
      await write(await dir.getFileHandle(key), single(data), at);
    },
    async open(key) {
      const file = await dir.getFileHandle(key);
      return sync ? syncReader(file) : blobReader(await file.getFile());
    },
    async list() {
      const files: string[] = [];
      for await (const key of dir.keys()) files.push(key);
      return files;
    },
    remove: (key) => dir.removeEntry(key),
    close() {},
  };
}
