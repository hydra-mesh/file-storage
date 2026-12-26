import type { Reader, Store } from "./types";

/** Fail with a stable browser error code for unavailable capabilities. */
export function unsupported(reason: string): never {
  throw new DOMException(reason, "NotSupportedError");
}

/** Guard against fractional values, overflow and accidental sparse reads. */
export function checkRange(size: number, at: number, length: number) {
  if (
    !Number.isSafeInteger(at) ||
    !Number.isSafeInteger(length) ||
    at < 0 ||
    length < 0 ||
    length > size - at
  )
    throw new RangeError("Outside file");
}

/** Wrap native and memory readers with the same borrowed-buffer contract. */
export function guardedReader(reader: Reader): Reader {
  let closed = false;
  return {
    ...reader,
    async read(at, length, into) {
      if (closed) throw new DOMException("Closed reader", "InvalidStateError");
      checkRange(reader.size, at, length);
      if (into && into.byteLength < length)
        throw new RangeError("Short destination");
      if (!length) return new Uint8Array(0);
      const bytes = await reader.read(at, length, into);
      if (bytes.byteLength !== length) throw new Error("Short read");
      return bytes;
    },
    close() {
      if (!closed) reader.close();
      closed = true;
    },
  };
}

async function* checked(
  source: AsyncIterable<Uint8Array<ArrayBuffer>>,
  chunk: number,
) {
  let short = false;
  for await (const data of source) {
    if (!(data instanceof Uint8Array) || !(data.buffer instanceof ArrayBuffer))
      throw new TypeError("Expected Uint8Array backed by ArrayBuffer");
    if (!data.length || short || data.length > chunk)
      throw new RangeError(
        "Only the last block may be short. For empty files yield nothing.",
      );
    short = data.length < chunk;
    yield data;
  }
}

/** Enforce the lab's flat keys and fixed logical block format on every backend. */
export function guardedStore(store: Store, chunk: number): Store {
  let closed = false;
  function ready() {
    if (closed) throw new DOMException("Closed store", "InvalidStateError");
  }
  function valid(key: string) {
    ready();
    if (typeof key !== "string" || !/^[a-z0-9_-]{1,120}$/.test(key))
      throw new TypeError("Invalid fixture key");
    return key;
  }
  return {
    async put(key, source) {
      return store.put(valid(key), checked(source, chunk));
    },
    async open(key) {
      return guardedReader(await store.open(valid(key)));
    },
    async list() {
      ready();
      return store.list();
    },
    async remove(key) {
      return store.remove(valid(key));
    },
    patch:
      store.patch &&
      (async (key, at, data) => {
        if (!(data instanceof Uint8Array) || !data.length)
          throw new TypeError("Expected bytes");
        return store.patch!(valid(key), at, data);
      }),
    close() {
      if (!closed) store.close();
      closed = true;
    },
  };
}
