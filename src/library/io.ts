import { StorageError, active, check, type Source } from "./contract.js";

/** Only generated names are ever passed to OPFS. Test actual writes, including re-opening. */
export async function directory(name: string, signal?: AbortSignal) {
  const dir = await (
    await navigator.storage.getDirectory()
  ).getDirectoryHandle(name, { create: true });
  await navigator.locks.request(name + ":probe", { signal }, async () => {
    try {
      const probe = await dir.getDirectoryHandle("probe", { create: true });
      const file = await stage(probe, "test", new Uint8Array([37]), 1, signal);
      if (new Uint8Array(await file.arrayBuffer())[0] !== 37)
        throw new StorageError("UNSUPPORTED", "OPFS probe failed");
    } catch (e) {
      // A full origin must still let the caller read and remove its files.
      if (!(e instanceof DOMException && e.name === "QuotaExceededError"))
        throw e;
    } finally {
      await dir.removeEntry("probe", { recursive: true }).catch(() => {});
    }
  });
  return dir;
}

/** One pending write at a time. A stalled producer must not prevent cancellation. */
async function pump(
  stream: ReadableStream<Uint8Array<ArrayBuffer>>,
  out: FileSystemWritableFileStream,
  expected?: number,
  signal?: AbortSignal,
) {
  const reader = stream.getReader();
  const cancel = () => {
    void reader.cancel().catch(() => {});
  };
  signal?.addEventListener("abort", cancel, { once: true });
  let size = 0;
  try {
    for (;;) {
      active(signal);
      const { value, done } = await reader.read();
      active(signal);
      if (done) break;
      check(
        value instanceof Uint8Array && value.buffer instanceof ArrayBuffer,
        "byte chunk",
      );
      size += value.byteLength;
      check(
        Number.isSafeInteger(size) &&
          (expected === undefined || size <= expected),
        "stream length",
      );
      if (value.byteLength)
        await out.write(
          value.byteLength === value.buffer.byteLength
            ? value
            : new Uint8Array(value),
        );
    }
    check(expected === undefined || size === expected, "stream length");
    return size;
  } catch (e) {
    cancel();
    throw e;
  } finally {
    signal?.removeEventListener("abort", cancel);
    reader.releaseLock();
  }
}

/** Write a fresh, unpublished version and verify its physical length. */
export async function stage(
  dir: FileSystemDirectoryHandle,
  id: string,
  source: Source,
  expected?: number,
  signal?: AbortSignal,
) {
  const handle = await dir.getFileHandle(id, { create: true });
  if (typeof handle.createWritable !== "function")
    throw new StorageError("UNSUPPORTED", "OPFS file writing unavailable");
  const out = await handle.createWritable();
  let size: number;
  try {
    active(signal);
    if (source instanceof ReadableStream)
      size = await pump(source, out, expected, signal);
    else {
      size = source instanceof Blob ? source.size : source.byteLength;
      if (size) await out.write(source);
    }
    active(signal);
    await out.close();
  } catch (e) {
    await out.abort().catch(() => {});
    throw e;
  }
  const file = await handle.getFile();
  if (file.size !== size)
    throw new StorageError("CORRUPT", "Staged file length differs");
  return file;
}
