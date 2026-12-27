import { type Asset, type Condition, type Entry, type FileEntry, type Options, type Source, type WriteOptions } from "./contract.js";
export { StorageError, DEFAULT_THRESHOLD } from "./contract.js";
export type { Source, Asset, Part, Options, Condition, WriteOptions, FileEntry, Entry, ExternalEntry, FileProvider, ErrorCode, } from "./contract.js";
export interface FileStorage {
    /** Publish a new version. Streams always use OPFS. Size is in bytes. */
    save(key: string, input: Source, options?: WriteOptions): Promise<Entry>;
    /** Open the current local key or exact listed entry. Consume before replacement. */
    get(file: string | FileEntry, signal?: AbortSignal): Promise<Blob>;
    /** Scan the entire confirmed local version. Legacy versions without a checksum reject. */
    verify(file: string | Entry, signal?: AbortSignal): Promise<true>;
    /** Hold a local read lock until use settles. Never mutate the same key inside use. */
    withFile<T>(file: string | FileEntry, use: (blob: Blob) => Promise<T>, signal?: AbortSignal): Promise<T>;
    /** Delete a local file, returning false for an absent key. */
    remove(key: string, options?: Condition): Promise<boolean>;
    /** Current local records and last successful external inventories. */
    list(): Promise<FileEntry[]>;
    /** Exact key and/or provider match. Never resolves ambiguity silently. */
    find(query: {
        key?: string;
        provider?: string;
    }): Promise<FileEntry[]>;
    /** Refresh inventories and report unavailable providers. */
    refresh(signal?: AbortSignal): Promise<string[]>;
    /** IDs with incomplete or stale inventories. */
    readonly unavailable: readonly string[];
    /** Ask the provider to install an asset, then refresh. */
    importAsset(provider: string, asset: Asset, open: (part: string) => Promise<Blob>, signal?: AbortSignal): Promise<void>;
    /** Explicitly remove one provider-owned asset version and refresh. */
    removeAsset(provider: string, id: string, version: string, signal?: AbortSignal): Promise<void>;
    /** Reject new work, drain outstanding operations and close IndexedDB. */
    close(): Promise<void>;
}
/** Open an isolated namespace in a secure context. The caller owns close(). */
export declare function createFileStorage(options?: Options): Promise<FileStorage>;
