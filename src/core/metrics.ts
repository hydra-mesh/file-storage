import type {
  Backend,
  Config,
  Reader,
  Row,
  Sample,
  Status,
  Store,
} from "./types";
import { compare, fill } from "./fixture";

type Bytes = Uint8Array<ArrayBuffer>;

/** A single timed operation, with explicit JS generation and verification intervals. */
export class Trial {
  readonly sample: Sample = {
    ms: 0,
    wallMs: 0,
    generateMs: 0,
    verifyMs: 0,
    bytes: 0,
    operations: 0,
  };
  readonly start = performance.now();
  private expected = new Uint8Array();
  constructor(
    readonly c: Config,
    readonly checkpoint: () => Promise<void>,
  ) {}

  /** Add a counter with the given unit, e.g. readCalls or hits. */
  add(name: string, value = 1) {
    this.sample[name] = (this.sample[name] ?? 0) + value;
  }

  /** Materialize the next write block into a reusable buffer. */
  generate(data: Bytes, at: number, salt: number) {
    const start = performance.now();
    fill(data, at, salt, this.c.compressible);
    this.sample.generateMs += performance.now() - start;
    return data;
  }

  /** Check every byte after the API returns, preserving the first-byte timestamp. */
  check(bytes: Bytes, at: number, salt: number) {
    const start = performance.now();
    this.sample.firstByteMs ??= start - this.start;
    if (this.expected.length < bytes.length)
      this.expected = new Uint8Array(bytes.length);
    const expected = this.expected.subarray(0, bytes.length);
    compare(bytes, fill(expected, at, salt, this.c.compressible), at);
    this.sample.verifyMs += performance.now() - start;
    this.add("bytes", bytes.length);
    this.add("readCalls");
  }

  /** End the measured phase. Concurrent tasks may have overlapped the JS intervals. */
  finish() {
    const s = this.sample;
    s.wallMs = performance.now() - this.start;
    s.ms = Math.max(0, s.wallMs - s.generateMs - s.verifyMs);
    return s;
  }
}

/** Nearest-rank percentile in original units. */
export function percentile(values: number[], p: number) {
  return values.length
    ? [...values].sort((a, b) => a - b)[Math.ceil(p * values.length) - 1]
    : 0;
}

function median(values: number[]) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return (
    (sorted[Math.floor((values.length - 1) / 2)] +
      sorted[Math.floor(values.length / 2)]) /
    2
  );
}

/** Preserve successful trials and errors together, including failed warmups. */
export function row(
  backend: Backend,
  operation: string,
  samples: Sample[],
  error?: unknown,
): Row {
  let status: Status = "PASS";
  const failed = arguments.length === 4;
  if (failed) {
    const name = error instanceof Error ? error.name : "";
    if (samples.length) status = "PARTIAL";
    else if (name === "NotSupportedError") status = "UNSUPPORTED";
    else if (
      [
        "RangeError",
        "QuotaExceededError",
        "SecurityError",
        "NotAllowedError",
      ].includes(name)
    )
      status = "BLOCKED";
    else status = "FAIL";
  }
  const times = samples.map((s) => s.ms);
  return {
    backend,
    operation,
    status,
    samples,
    medianMs: median(times),
    p95Ms: percentile(times, 0.95),
    p99Ms: percentile(times, 0.99),
    mbps: median(samples.map((s) => (s.ms ? s.bytes / (1000 * s.ms) : 0))),
    error: failed ? String(error) : undefined,
  };
}

export interface Session {
  c: Config;
  backend: Backend;
  store: Store;
  checkpoint: () => Promise<void>;
  /** One warmup, then the requested repetitions. Before/after phases are untimed. */
  test(
    name: string,
    run: (t: Trial) => Promise<void>,
    options?: {
      before?: () => Promise<void>;
      after?: (t: Trial) => Promise<void>;
      optional?: boolean;
    },
  ): Promise<void>;
}

/** Close readers on both the success and exception paths. */
export async function usingReader(
  store: Store,
  key: string,
  size: number,
  task: (r: Reader) => Promise<void>,
) {
  const reader = await store.open(key);
  try {
    if (reader.size !== size)
      throw new Error(
        "Size mismatch for " + key + " (" + reader.size + " vs " + size + ")",
      );
    await task(reader);
  } finally {
    reader.close();
  }
}

/** Wait for all sibling tasks to settle before the namespace is reused or removed. */
export async function parallel(n: number, task: (i: number) => Promise<void>) {
  const outcomes = await Promise.allSettled(
    Array.from({ length: n }, (_, i) => task(i)),
  );
  const failed = outcomes.find((r) => r.status === "rejected");
  if (failed) throw failed.reason;
}
