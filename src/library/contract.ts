/** Measured compromise for new whole files. See results/THRESHOLD.md. */
export const DEFAULT_THRESHOLD = 256 * 1024;
export type Source =
  Blob | Uint8Array<ArrayBuffer> | ReadableStream<Uint8Array<ArrayBuffer>>;
export type Part = Readonly<{ key: string; bytes: number; digest?: string }>;
export type Asset = Readonly<{
  id: string;
  version: string;
  parts: readonly Part[];
}>;
/** A runtime owns its own files and validates every requested version. */
export interface FileProvider {
  readonly id: string;
  /** Enumerate complete assets, including every required part. */
  list(signal?: AbortSignal): AsyncIterable<Asset>;
  /** Open the exact version or reject when stale or unavailable. */
  open(
    id: string,
    version: string,
    part: string,
    signal?: AbortSignal,
  ): Promise<Blob>;
  /** Publish a complete verified asset or reject without partial publication. */
  import?(
    asset: Asset,
    open: (part: string) => Promise<Blob>,
    signal?: AbortSignal,
  ): Promise<void>;
  /** Remove only the named version. */
  remove?(id: string, version: string, signal?: AbortSignal): Promise<void>;
}
export type Entry = Readonly<{
  key: string;
  version: string;
  size: number;
  backend: "opfs" | "indexeddb";
  type: string;
}>;
export type ExternalEntry = Readonly<{
  provider: string;
  key: string;
  part: string;
  version: string;
  size: number;
  backend: "provider";
  digest?: string;
}>;
export type FileEntry = Entry | ExternalEntry;
export type Options = {
  namespace?: string;
  thresholdBytes?: number;
  providers?: readonly FileProvider[];
  signal?: AbortSignal;
};
export type Condition = {
  expectedVersion?: string | null;
  signal?: AbortSignal;
};
export type WriteOptions = Condition & {
  requiresRandomAccess?: boolean;
  size?: number;
};
export type ErrorCode =
  | "INVALID"
  | "UNSUPPORTED"
  | "NOT_FOUND"
  | "CONFLICT"
  | "ABORTED"
  | "QUOTA"
  | "CORRUPT"
  | "CLOSED"
  | "PROVIDER"
  | "IO";
/** Stable error code. Browser-specific detail remains available as cause. */
export class StorageError extends Error {
  constructor(
    readonly code: ErrorCode,
    message: string,
    cause?: unknown,
  ) {
    super(message, { cause });
    this.name = "StorageError";
  }
}
export function check(value: unknown, label: string): asserts value {
  if (!value) throw new StorageError("INVALID", "Invalid " + label);
}
export function keyOf(key: string) {
  check(
    typeof key === "string" &&
      key.length > 0 &&
      key.length <= 1024 &&
      !/[\u0000\uD800-\uDFFF]/u.test(key),
    "key or identifier",
  );
  return key;
}
export function active(signal?: AbortSignal) {
  check(signal === undefined || signal instanceof AbortSignal, "signal");
  if (signal?.aborted)
    throw new StorageError("ABORTED", "Operation cancelled", signal.reason);
}
export function failure(e: unknown, signal?: AbortSignal) {
  if (e instanceof StorageError) return e;
  if (signal?.aborted)
    return new StorageError("ABORTED", "Operation cancelled", e);
  return new StorageError(
    e instanceof DOMException && e.name === "QuotaExceededError"
      ? "QUOTA"
      : "IO",
    "Storage operation failed",
    e,
  );
}
export function isBytes(n: number) {
  return Number.isSafeInteger(n) && n >= 0;
}
export function choose(
  size: number | undefined,
  random: boolean,
  threshold: number,
) {
  return size !== undefined && size <= threshold && !random
    ? "indexeddb"
    : "opfs";
}
