import {
  active,
  check,
  DEFAULT_THRESHOLD,
  failure,
  isBytes,
  keyOf,
  StorageError,
  type Asset,
  type Condition,
  type Entry,
  type FileEntry,
  type Options,
  type Source,
  type WriteOptions,
} from "./contract.js";
import { connect } from "./local.js";
import { Registry } from "./providers.js";
export { StorageError, DEFAULT_THRESHOLD } from "./contract.js";
export type {
  Source,
  Asset,
  Part,
  Options,
  Condition,
  WriteOptions,
  FileEntry,
  Entry,
  ExternalEntry,
  FileProvider,
  ErrorCode,
} from "./contract.js";

export interface FileStorage {
  /** Publish a new version. Streams always use OPFS. Size is in bytes. */
  save(key: string, input: Source, options?: WriteOptions): Promise<Entry>;
  /** Open the current local key or exact listed entry. Consume before replacement. */
  get(file: string | FileEntry, signal?: AbortSignal): Promise<Blob>;
  /** Scan the entire confirmed local version. Legacy versions without a checksum reject. */
  verify(file: string | Entry, signal?: AbortSignal): Promise<true>;
  /** Hold a local read lock until use settles. Never mutate the same key inside use. */
  withFile<T>(
    file: string | FileEntry,
    use: (blob: Blob) => Promise<T>,
    signal?: AbortSignal,
  ): Promise<T>;
  /** Delete a local file, returning false for an absent key. */
  remove(key: string, options?: Condition): Promise<boolean>;
  /** Current local records and last successful external inventories. */
  list(): Promise<FileEntry[]>;
  /** Exact key and/or provider match. Never resolves ambiguity silently. */
  find(query: { key?: string; provider?: string }): Promise<FileEntry[]>;
  /** Refresh inventories and report unavailable providers. */
  refresh(signal?: AbortSignal): Promise<string[]>;
  /** IDs with incomplete or stale inventories. */
  readonly unavailable: readonly string[];
  /** Ask the provider to install an asset, then refresh. */
  importAsset(
    provider: string,
    asset: Asset,
    open: (part: string) => Promise<Blob>,
    signal?: AbortSignal,
  ): Promise<void>;
  /** Explicitly remove one provider-owned asset version and refresh. */
  removeAsset(
    provider: string,
    id: string,
    version: string,
    signal?: AbortSignal,
  ): Promise<void>;
  /** Reject new work, drain outstanding operations and close IndexedDB. */
  close(): Promise<void>;
}

/** Open an isolated namespace in a secure context. The caller owns close(). */
export async function createFileStorage(
  options: Options = {},
): Promise<FileStorage> {
  check(
    options && typeof options === "object" && !Array.isArray(options),
    "options",
  );
  const {
    namespace = "default",
    thresholdBytes = DEFAULT_THRESHOLD,
    providers = [],
    signal,
  } = options;
  active(signal);
  check(
    typeof namespace === "string" && /^[a-z0-9_-]{1,64}$/.test(namespace),
    "namespace",
  );
  check(
    isBytes(thresholdBytes) && thresholdBytes <= 16 * 1024 * 1024,
    "thresholdBytes",
  );
  const registry = new Registry(providers);
  const local = await connect(
    "hydra-files-v1-" + namespace,
    thresholdBytes,
    signal,
  ).catch((e) => {
    throw failure(e, signal);
  });
  try {
    active(signal);
    await registry.refresh(signal);
    active(signal);
  } catch (e) {
    local.close();
    throw failure(e, signal);
  }

  let closed = false;
  const pending = new Set<Promise<unknown>>();
  async function run<T>(
    task: () => Promise<T>,
    signal?: AbortSignal,
  ): Promise<T> {
    if (closed) throw new StorageError("CLOSED", "Storage closed");
    active(signal);
    const job = (async () => task())();
    pending.add(job);
    try {
      return await job;
    } catch (e) {
      throw failure(e, signal);
    } finally {
      pending.delete(job);
    }
  }
  const inventory = async (): Promise<FileEntry[]> => [
    ...(await local.list()),
    ...registry.list(),
  ];
  let tail = Promise.resolve();
  function serialize<T>(task: () => Promise<T>) {
    const result = tail.then(task);
    tail = result.then(
      () => {},
      () => {},
    );
    return result;
  }
  function withFile<T>(
    file: string | FileEntry,
    use: (data: Blob) => Promise<T>,
    signal?: AbortSignal,
  ) {
    return run(async () => {
      check(typeof use === "function", "use");
      if (typeof file === "string")
        return local.read(file, undefined, use, signal);
      check(file && typeof file === "object", "entry");
      if (file.backend === "provider")
        return use(await registry.open(file, signal));
      check(file.backend === "indexeddb" || file.backend === "opfs", "backend");
      return local.read(file.key, keyOf(file.version), use, signal);
    }, signal);
  }
  function validate(o: Condition) {
    check(o && typeof o === "object" && !Array.isArray(o), "options");
    if (o.expectedVersion != null) keyOf(o.expectedVersion);
  }
  return {
    save: (key, input, o = {}) =>
      run(() => {
        validate(o);
        return local.save(key, input, o);
      }, o?.signal),
    get: (file, s) => withFile(file, async (data) => data, s),
    verify: (file, s) =>
      run(() => {
        if (typeof file !== "string")
          check(
            file && (file.backend === "indexeddb" || file.backend === "opfs"),
            "local entry",
          );
        return local.read(
          typeof file === "string" ? file : file.key,
          typeof file === "string" ? undefined : keyOf(file.version),
          async () => true as const,
          s,
          true,
        );
      }, s),
    withFile,
    remove: (key, o = {}) =>
      run(() => {
        validate(o);
        return local.remove(key, o);
      }, o?.signal),
    list: () => run(inventory),
    find: (q) =>
      run(async () => {
        check(
          q &&
            typeof q === "object" &&
            (q.key !== undefined || q.provider !== undefined),
          "query",
        );
        const { key, provider } = q;
        if (key !== undefined) keyOf(key);
        if (provider !== undefined) keyOf(provider);
        return (await inventory()).filter(
          (e) =>
            (key === undefined || e.key === key) &&
            (provider === undefined ||
              (e.backend === "provider" && e.provider === provider)),
        );
      }),
    get unavailable() {
      return registry.issues();
    },
    refresh: (s) => run(() => serialize(() => registry.refresh(s)), s),
    importAsset: (provider, asset, open, s) =>
      run(
        () =>
          serialize(async () => {
            active(s);
            await registry.transfer(provider, asset, open, s);
            await registry.refresh();
          }),
        s,
      ),
    removeAsset: (provider, id, version, s) =>
      run(
        () =>
          serialize(async () => {
            active(s);
            await registry.remove(provider, id, version, s);
            await registry.refresh();
          }),
        s,
      ),
    async close() {
      closed = true;
      await Promise.allSettled([...pending]);
      local.close();
    },
  };
}
