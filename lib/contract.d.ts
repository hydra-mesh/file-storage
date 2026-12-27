/** Measured compromise for new whole files. See results/THRESHOLD.md. */
export declare const DEFAULT_THRESHOLD: number;
export type Source = Blob | Uint8Array<ArrayBuffer> | ReadableStream<Uint8Array<ArrayBuffer>>;
export type Part = Readonly<{
    key: string;
    bytes: number;
    digest?: string;
}>;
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
    open(id: string, version: string, part: string, signal?: AbortSignal): Promise<Blob>;
    /** Publish a complete verified asset or reject without partial publication. */
    import?(asset: Asset, open: (part: string) => Promise<Blob>, signal?: AbortSignal): Promise<void>;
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
export type ErrorCode = "INVALID" | "UNSUPPORTED" | "NOT_FOUND" | "CONFLICT" | "ABORTED" | "QUOTA" | "CORRUPT" | "CLOSED" | "PROVIDER" | "IO";
/** Stable error code. Browser-specific detail remains available as cause. */
export declare class StorageError extends Error {
    readonly code: ErrorCode;
    constructor(code: ErrorCode, message: string, cause?: unknown);
}
export declare function check(value: unknown, label: string): asserts value;
export declare function keyOf(key: string): string;
export declare function active(signal?: AbortSignal): void;
export declare function failure(e: unknown, signal?: AbortSignal): StorageError;
export declare function isBytes(n: number): boolean;
export declare function choose(size: number | undefined, random: boolean, threshold: number): "opfs" | "indexeddb";
