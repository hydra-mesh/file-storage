/** Physical adapters. "indexeddb" is native and "idb" uses Jake Archibald's wrapper. */
export const backends = [
  "opfs",
  "sync",
  "indexeddb",
  "idb",
  "cache",
  "memory",
] as const;
export type Backend = (typeof backends)[number];

export const patterns = [
  "sequential",
  "read",
  "write",
  "random",
  "concurrent",
  "cache",
  "mixed",
  "management",
  "update",
  "movement",
  "peer",
] as const;
export type Pattern = (typeof patterns)[number];

/** Sizes and budgets in bytes. Concurrency counts tasks in one dedicated worker. */
export interface Config {
  backends: Backend[];
  size: number;
  count: number;
  chunk: number;
  concurrency: number;
  repeats: number;
  memory: number;
  storage: number;
  cache: number;
  pattern: Pattern;
  seed: number;
  compressible: boolean;
}

export type Status =
  "PASS" | "FAIL" | "PARTIAL" | "BLOCKED" | "UNSUPPORTED" | "UNTESTED";

/** One complete trial. Extra numeric counters depend on the operation. */
export interface Sample {
  ms: number;
  wallMs: number;
  generateMs: number;
  verifyMs: number;
  bytes: number;
  operations: number;
  firstByteMs?: number;
  [metric: string]: number | undefined;
}

/** Median throughput in decimal MB/s. Zero denotes no bytes or unresolved time. */
export interface Row {
  backend: Backend;
  operation: string;
  status: Status;
  samples: Sample[];
  medianMs: number;
  p95Ms: number;
  p99Ms: number;
  mbps: number;
  error?: string;
}

/** Count completed adapters. Each completed row is sent once. */
export interface Progress {
  done: number;
  total: number;
  label: string;
  row?: Row;
}

/** Borrowed byte ranges are valid until the next call on the same reader. */
export interface Reader {
  readonly size: number;
  /** Read an exact range, rejecting out-of-bounds requests. Optional scratch space for sync OPFS. */
  read(
    at: number,
    length: number,
    into?: Uint8Array<ArrayBuffer>,
  ): Promise<Uint8Array<ArrayBuffer>>;
  /** Available where the platform exposes a native Blob. */
  blob?: Blob;
  /** Release any native handle. Idempotent. */
  close(): void;
}

export interface Store {
  /** Replace one fixture from chunks <= chunk size. Interrupted writes may leave partial data. */
  put(
    key: string,
    chunks: AsyncIterable<Uint8Array<ArrayBuffer>>,
  ): Promise<void>;
  /** Open an existing fixture. The caller must close the reader. */
  open(key: string): Promise<Reader>;
  /** List all completed logical names. */
  list(): Promise<string[]>;
  /** Remove one existing fixture. */
  remove(key: string): Promise<void>;
  /** Overwrite or append starting at an existing offset, in bytes. */
  patch?(key: string, at: number, data: Uint8Array<ArrayBuffer>): Promise<void>;
  /** Release the database connection after all operations settle. */
  close(): void;
}
