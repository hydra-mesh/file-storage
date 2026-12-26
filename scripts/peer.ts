// Browser-side consumer for scripts/peer.mjs. Never imported by the public site.
type Source = {
  size: number;
  read(at: number, length: number): Promise<Uint8Array<ArrayBuffer>>;
};
type Offer = {
  id: string;
  peerId: string;
  name: string;
  size: number;
  canResume?: boolean;
};
type Sink = {
  prefix?: Source;
  write(bytes: Uint8Array<ArrayBuffer>, at: number): Promise<void>;
  close(): Promise<void>;
  abort(): Promise<void>;
};
type Room = {
  onTransfer(accept: (offer: Offer) => Promise<Sink>): () => void;
  sendFile(
    source: Source & { name: string },
    options: {
      target: string;
      resume: boolean;
      signal: AbortSignal;
      onProgress: (bytes: number) => void;
    },
  ): Promise<void>;
};
type Mode =
  | "normal"
  | "slow-reader"
  | "slow-writer"
  | "cancel"
  | "interrupted"
  | "resume";
type Config = {
  mode: Mode;
  size: number;
  target: string;
  name: string;
  waitMs: number;
};
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const cutoff = 2 ** 20;
const directoryName = "hydra-phase1-local-peer";

/** Prepare an isolated producer and receiver with a shared immutable synthetic fixture. */
export async function connect(room: Room, fixture: number[]) {
  const frame = Uint8Array.from(fixture);
  const directory = await (
    await navigator.storage.getDirectory()
  ).getDirectoryHandle(directoryName, { create: true });
  let prefix: File | undefined;
  const byte = (offset: number) =>
    (frame[offset % frame.length] + Math.floor(offset / frame.length)) & 255;
  function generate(at: number, length: number) {
    const bytes = new Uint8Array(length);
    for (let i = 0; i < length; i++) bytes[i] = byte(at + i);
    return bytes;
  }
  async function verify(file: File, count: number) {
    if (file.size !== count) throw Error("Wrong staged length");
    for (let at = 0; at < count; at += 262144) {
      const view = new Uint8Array(
        await file.slice(at, at + 262144).arrayBuffer(),
      );
      for (let i = 0; i < view.length; i++)
        if (view[i] !== byte(at + i)) throw Error("Bad content at " + (at + i));
    }
  }
  function receive(config: Config) {
    const before = config.mode === "resume" ? prefix : undefined;
    if (config.mode === "resume" && !before) throw Error("Missing prefix");
    const stats = {
      prefixBytes: before?.size ?? 0,
      writes: 0,
      incomingBytes: 0,
      maxChunkBytes: 0,
      peakWriteBytes: 0,
      peakWrites: 0,
      writeMs: 0,
      closeMs: 0,
      verifyMs: 0,
      copyMs: 0,
      aborted: false,
      published: false,
    };
    let active = 0,
      bytesHeld = 0;
    let settled = false,
      error = "";
    const unsubscribe = room.onTransfer(async (offer) => {
      if (
        offer.peerId !== config.target ||
        offer.name !== config.name ||
        offer.size !== config.size ||
        Boolean(before) !== Boolean(offer.canResume)
      )
        throw Error("Unexpected offer");
      const stage = await directory.getFileHandle(crypto.randomUUID(), {
        create: true,
      });
      const writer = await stage.createWritable();
      let position = 0;
      if (before) {
        const start = performance.now();
        await writer.write(before);
        position = before.size;
        stats.copyMs = performance.now() - start;
      }
      async function finish(aborted: boolean) {
        if (settled) return;
        try {
          const started = performance.now();
          await writer.close();
          stats.closeMs = performance.now() - started;
          const snapshot = await stage.getFile();
          const verifyStart = performance.now();
          await verify(snapshot, aborted ? cutoff : offer.size);
          stats.verifyMs = performance.now() - verifyStart;
          stats.aborted = aborted;
          stats.published = !aborted;
          prefix = aborted ? snapshot : undefined;
        } catch (e) {
          error = String(e);
          await writer.abort().catch(() => {});
          throw e;
        } finally {
          settled = true;
        }
      }
      return {
        prefix: before
          ? {
              size: before.size,
              read: async (at, length) =>
                new Uint8Array(
                  await before.slice(at, at + length).arrayBuffer(),
                ),
            }
          : undefined,
        async write(bytes, at) {
          if (position !== at || settled) throw Error("Out of order write");
          stats.peakWrites = Math.max(stats.peakWrites, ++active);
          stats.peakWriteBytes = Math.max(
            stats.peakWriteBytes,
            (bytesHeld += bytes.length),
          );
          stats.maxChunkBytes = Math.max(stats.maxChunkBytes, bytes.length);
          try {
            if (config.mode === "slow-writer") await pause(config.waitMs);
            const start = performance.now();
            await writer.write(
              bytes.byteLength === bytes.buffer.byteLength
                ? bytes
                : bytes.slice(),
            );
            stats.writeMs += performance.now() - start;
            stats.incomingBytes += bytes.length;
            stats.writes++;
            position += bytes.length;
          } finally {
            active--;
            bytesHeld -= bytes.length;
          }
        },
        close: () => finish(false),
        // Only the two controlled interruptions save a prefix. Both stop at an acknowledged range.
        abort: () => finish(true),
      };
    });
    return {
      done: () => settled,
      result: () => {
        unsubscribe();
        if (error) throw Error(error);
        return stats;
      },
    };
  }
  async function send(config: Config) {
    const controller = new AbortController();
    let reads = 0,
      bytesRead = 0,
      generateMs = 0,
      firstAck = -1,
      lastAck = -1,
      code = "",
      induced = false;
    const started = performance.now();
    try {
      await room.sendFile(
        {
          name: config.name,
          size: config.size,
          async read(at, length) {
            if (config.mode === "interrupted" && at >= cutoff) {
              induced = true;
              throw Error("Injected source failure");
            }
            if (config.mode === "slow-reader") await pause(config.waitMs);
            const start = performance.now();
            const part = generate(at, length);
            generateMs += performance.now() - start;
            bytesRead += length;
            reads++;
            return part;
          },
        },
        {
          target: config.target,
          resume: config.mode === "resume",
          signal: controller.signal,
          onProgress(bytes) {
            if (firstAck < 0) firstAck = bytes;
            lastAck = bytes;
            if (config.mode === "cancel" && bytes === cutoff) {
              induced = true;
              controller.abort();
            }
          },
        },
      );
    } catch (error) {
      code = (error as { code?: string })?.code ?? String(error);
    }
    return {
      reads,
      bytesRead,
      generateMs,
      firstAck,
      lastAck,
      code,
      induced,
      totalMs: performance.now() - started,
    };
  }
  async function cleanup() {
    prefix = undefined;
    await (
      await navigator.storage.getDirectory()
    ).removeEntry(directoryName, { recursive: true });
  }
  return { receive, send, cleanup };
}
