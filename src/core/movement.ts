import { unsupported } from "./guard";
import { scan } from "./io";
import { usingReader, type Session, type Trial } from "./metrics";
import type { Reader } from "./types";

async function stream(t: Trial, r: Reader, byob: boolean) {
  if (!r.blob) unsupported("No native Blob stream");
  const body = r.blob.stream();
  const size = Math.min(t.c.chunk, r.size);
  let buffer = new Uint8Array(size);
  let reader:
    ReadableStreamDefaultReader<Uint8Array> | ReadableStreamBYOBReader;
  try {
    reader = byob ? body.getReader({ mode: "byob" }) : body.getReader();
  } catch {
    unsupported("No BYOB reader");
  }
  let at = 0;
  try {
    while (at < r.size) {
      await t.checkpoint();
      const { value, done } = byob
        ? await (reader as ReadableStreamBYOBReader).read(buffer)
        : await (
            reader as ReadableStreamDefaultReader<Uint8Array<ArrayBuffer>>
          ).read();
      if (done || !value.length) throw new Error("Short stream");
      t.check(value, at, t.c.seed);
      at += value.length;
      if (byob) buffer = new Uint8Array(value.buffer);
    }
    if (at !== r.size) throw new Error("Long stream");
    t.add("operations");
  } finally {
    await reader.cancel();
    reader.releaseLock();
  }
}

async function prefetch(t: Trial, r: Reader) {
  const size = Math.min(t.c.chunk, r.size);
  let pending: Promise<Uint8Array<ArrayBuffer>> | undefined;
  try {
    pending = r.read(0, size);
    for (let at = 0; at < r.size; at += size) {
      const current: Uint8Array<ArrayBuffer> = await pending!;
      const next = at + size;
      pending =
        next < r.size ? r.read(next, Math.min(size, r.size - next)) : undefined;
      // Ensure the next rejection is handled even if the current check throws.
      pending?.catch(() => undefined);
      t.check(current, at, t.c.seed);
      await t.checkpoint();
    }
    t.add("operations");
  } finally {
    await pending;
  }
}

async function wasm(t: Trial, r: Reader) {
  const length = Math.min(t.c.chunk, r.size);
  const memory = new WebAssembly.Memory({ initial: Math.ceil(length / 65536) });
  const out = new Uint8Array(memory.buffer, 0, length);
  for (let at = 0; at < r.size; at += length) {
    await t.checkpoint();
    const result = await r.read(at, Math.min(length, r.size - at), out);
    if (result.buffer !== memory.buffer)
      unsupported("No direct WASM destination");
    t.check(result, at, t.c.seed);
    t.add("destinationUses");
  }
  t.add("operations");
}

type Transport = "clone" | "transfer" | "shared";
async function echo(t: Trial, r: Reader, mode: Transport) {
  if (
    mode === "shared" &&
    (!globalThis.crossOriginIsolated || !globalThis.SharedArrayBuffer)
  )
    unsupported("SharedArrayBuffer requires cross-origin isolation");
  const length = Math.min(t.c.chunk, r.size);
  let buffer =
    mode === "shared" ? new SharedArrayBuffer(length) : new ArrayBuffer(length);
  for (let at = 0; at < r.size; at += length) {
    await t.checkpoint();
    const bytes = await r.read(at, Math.min(length, r.size - at));
    // Stage once for all transports, keeping the backend reader independent of ownership transfer.
    new Uint8Array(buffer).set(bytes);
    t.add("stagingCopies", bytes.length);
    const start = performance.now();
    buffer = await new Promise<ArrayBuffer | SharedArrayBuffer>(
      (resolve, reject) => {
        function reply(event: MessageEvent) {
          if (event.data.kind !== "reply") return;
          clearTimeout(timeout);
          self.removeEventListener("message", reply);
          resolve(event.data.buffer);
        }
        const timeout = setTimeout(() => {
          self.removeEventListener("message", reply);
          reject(new Error("Main thread echo timeout"));
        }, 5000);
        self.addEventListener("message", reply);
        const transfer = mode === "transfer";
        self.postMessage(
          { kind: "echo", buffer, transfer },
          { transfer: transfer ? [buffer as ArrayBuffer] : [] },
        );
      },
    );
    t.add("roundTripMs", performance.now() - start);
    t.check(
      new Uint8Array(buffer, 0, bytes.length) as Uint8Array<ArrayBuffer>,
      at,
      t.c.seed,
    );
    t.add("operations");
  }
}

/** Compare multiple routes to the same bytes. Each trial opens and closes file zero. */
export async function movement(s: Session) {
  const read = (name: string, task: (t: Trial, r: Reader) => Promise<void>) =>
    s.test(
      name,
      (t) => usingReader(s.store, "0", s.c.size, (r) => task(t, r)),
      { optional: true },
    );
  await read("whole buffer", async (t, r) => {
    t.check(await r.read(0, r.size), 0, s.c.seed);
    t.add("operations");
  });
  await read("chunked", (t, r) => scan(t, r, s.c.seed, false));
  await read("destination supplied", (t, r) => scan(t, r, s.c.seed));
  await read("prefetch one", prefetch);
  if (s.backend === "sync") await read("WASM destination", wasm);
  if (s.backend === "opfs" || s.backend === "cache") {
    await read("Blob stream", (t, r) => stream(t, r, false));
    await read("Blob BYOB", (t, r) => stream(t, r, true));
  }
  for (const mode of ["clone", "transfer", "shared"] as const) {
    await read("worker " + mode, (t, r) => echo(t, r, mode));
  }
}
