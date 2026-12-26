import {
  active,
  check,
  keyOf,
  isBytes,
  StorageError,
  type FileProvider,
  type ExternalEntry,
  type Asset,
} from "./contract.js";
function validate(asset: Asset) {
  check(asset && typeof asset === "object", "asset");
  keyOf(asset.id);
  keyOf(asset.version);
  check(Array.isArray(asset.parts) && asset.parts.length, "parts");
  const keys = new Set<string>();
  for (const part of asset.parts) {
    check(part && !keys.has(keyOf(part.key)) && isBytes(part.bytes), "part");
    keys.add(part.key);
    if (part.digest !== undefined) keyOf(part.digest);
  }
}
// Stop waiting on a read-only provider even if it ignores cancellation.
// Never report cancellation for a mutation that might already have committed.
async function interruptible<T>(
  signal: AbortSignal | undefined,
  work: () => Promise<T>,
) {
  active(signal);
  if (!signal) return work();
  let onAbort: () => void;
  const cancelled = new Promise<never>((_, reject) => {
    onAbort = () =>
      reject(
        new StorageError("ABORTED", "Provider read cancelled", signal.reason),
      );
    signal.addEventListener("abort", onAbort, { once: true });
  });
  try {
    return await Promise.race([cancelled, work()]);
  } finally {
    signal.removeEventListener("abort", onAbort!);
  }
}
export class Registry {
  private sources = new Map<string, FileProvider>();
  private index = new Map<string, ExternalEntry[]>();
  private offline = new Set<string>();
  constructor(providers: readonly FileProvider[]) {
    check(Array.isArray(providers), "providers");
    for (const p of providers) {
      check(
        p &&
          typeof p.list === "function" &&
          typeof p.open === "function" &&
          !this.sources.has(keyOf(p.id)),
        "provider",
      );
      this.sources.set(p.id, p);
    }
  }
  list() {
    return Array.from(this.index.values())
      .flat()
      .map((x) => ({ ...x }));
  }
  issues() {
    return [...this.offline];
  }
  private source(id: string) {
    const p = this.sources.get(keyOf(id));
    if (!p) throw new StorageError("NOT_FOUND", "Unknown provider");
    return p;
  }
  refresh(signal?: AbortSignal) {
    return interruptible(signal, () => this.inventory(signal));
  }
  private async inventory(signal?: AbortSignal) {
    for (const [id, p] of this.sources) {
      const entries: ExternalEntry[] = [];
      const seen = new Set<string>();
      try {
        active(signal);
        for await (const asset of p.list(signal)) {
          active(signal);
          validate(asset);
          const ref = JSON.stringify([asset.id, asset.version]);
          check(!seen.has(ref), "duplicate asset");
          seen.add(ref);
          for (const part of asset.parts)
            entries.push({
              backend: "provider",
              provider: id,
              key: asset.id,
              version: asset.version,
              part: part.key,
              size: part.bytes,
              digest: part.digest,
            });
        }
        active(signal);
        this.index.set(id, entries);
        this.offline.delete(id);
      } catch {
        active(signal);
        this.offline.add(id);
      }
    }
    return this.issues();
  }
  async open(entry: ExternalEntry, signal?: AbortSignal) {
    const { key, version, part, provider } = entry;
    const p = this.source(provider);
    const ref = this.index
      .get(provider)
      ?.find((x) => x.key === key && x.version === version && x.part === part);
    if (!ref) throw new StorageError("NOT_FOUND", "Unknown provider part");
    try {
      const data = await interruptible(signal, () =>
        p.open(key, version, part, signal),
      );
      active(signal);
      if (!(data instanceof Blob) || data.size !== ref.size)
        throw new StorageError("CORRUPT", "Provider length mismatch");
      return data;
    } catch (e) {
      active(signal);
      if (e instanceof StorageError) throw e;
      throw new StorageError("PROVIDER", "Cannot open provider part", e);
    }
  }
  private async change(task: () => Promise<void>, signal?: AbortSignal) {
    try {
      await task();
    } catch (e) {
      active(signal);
      if (e instanceof StorageError) throw e;
      throw new StorageError("PROVIDER", "Provider update failed", e);
    }
  }
  async transfer(
    id: string,
    asset: Asset,
    open: (part: string) => Promise<Blob>,
    signal?: AbortSignal,
  ) {
    const p = this.source(id);
    if (!p.import)
      throw new StorageError("UNSUPPORTED", "Provider has no import");
    validate(asset);
    check(typeof open === "function", "open");
    await this.change(() => p.import!(asset, open, signal), signal);
  }
  async remove(id: string, key: string, version: string, signal?: AbortSignal) {
    const p = this.source(id);
    if (!p.remove)
      throw new StorageError("UNSUPPORTED", "Provider has no remove");
    await this.change(
      () => p.remove!(keyOf(key), keyOf(version), signal),
      signal,
    );
  }
}
