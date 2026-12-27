# File Storage API

Import the named exports from `@hydra-mesh/file-storage` in a browser ES module. All operations return promises except the `unavailable` property. The caller owns the instance. See the [quick start](../../README.md) and [TypeScript declarations](../../lib/index.d.ts).

## Open a collection

```ts
import { createFileStorage, type FileProvider } from "@hydra-mesh/file-storage";

async function openHydra(llm: FileProvider, transcription: FileProvider) {
  return createFileStorage({
    namespace: "hydra",
    providers: [llm, transcription],
    signal: AbortSignal.timeout(30_000)
  });
}
```

- **namespace** defaults to `default`. Use 1–64 lowercase ASCII letters, digits, underscores or hyphens. The private directory and database both use `hydra-files-v1-<namespace>`. Namespaces separate cooperating clients on one origin. Other scripts on that origin can access the same data.
- **thresholdBytes** defaults to `DEFAULT_THRESHOLD` (262,144). Values from 0 through 16 MiB are valid. An empty blob qualifies for IndexedDB even at zero. Existing files retain their placement.
- **providers** is an array of trusted FileProvider objects with unique IDs. Opening refreshes their inventories. Check `storage.unavailable` for failures.
- **signal** controls opening. Supply a separate AbortSignal for each later operation that needs a deadline. Use same-realm objects and well-formed Unicode keys and IDs of 1–1,024 UTF-16 code units without NUL. Keys are never used as file paths.

Opening probes a real OPFS write. An explicit quota error may still allow access to existing files. The browser must support OPFS, IndexedDB, Web Locks, Web Crypto and streams in a secure context.

## Write and replace

```ts
const first = await storage.save("notes", new Blob(["v1"]), {
  expectedVersion: null
});
const second = await storage.save("notes", new Blob(["v2"]), {
  expectedVersion: first.version
});
const text = await storage.withFile(second, file => file.text());
await storage.remove("notes", { expectedVersion: second.version });
```

**save(key, source, options?)** accepts a Blob, File, Uint8Array backed by an ordinary ArrayBuffer, or ReadableStream of those byte arrays. Byte views are copied immediately. For large inputs, prefer a Blob or hand over exclusive use of a stream. The writer awaits each block. Bound your own producer queue and avoid mutating handed-off chunks. A conflict can leave a stream unconsumed.

Streams and `requiresRandomAccess: true` always use OPFS. Other values at or below the threshold use IndexedDB. Set `size` to check stream length in bytes. A successful save returns an Entry with key, version, size, type and backend. The default MIME type is empty.

**expectedVersion** omitted means the last successful writer wins. Use null to require absence or a version to require a match. If an acknowledgement is lost, inspect the current entry before retrying. Replacing a file can change its backend and temporarily require space for both versions.

**remove(key, options?)** supports the same condition and returns false for an absent key without a conflicting precondition. Physical cleanup can happen later. **close()** rejects new operations and waits for pending ones. Cancel stalled sources first. The application retains ownership of its providers.

## Read and check integrity

**get(keyOrEntry, signal?)** returns a Blob. A string opens the current local version. An entry selects its exact version. A disk-backed Blob may become unreadable after replacement or deletion. For long reads, use **withFile(keyOrEntry, use, signal?)**. It returns the callback result and holds a local read lock until the callback settles. Avoid waiting for a same-key mutation or close inside it. Avoid lock cycles across callbacks.

**verify(keyOrLocalEntry, signal?)** scans all bytes and returns true on success. A changed version fails with CONFLICT. A mismatch fails with CORRUPT. Always reuse the checked entry for the transfer.

```ts
await storage.verify(entry);
await storage.withFile(entry, async file => {
  await send(file);
});
```

The application supplies `send`. On each new local write the library rereads stored bytes in windows up to 4 MiB, computes SHA-256 per window, then hashes the ordered digests. The list needs 32 bytes per window. This internal fingerprint differs from a whole-file SHA-256. It detects later changes relative to the stored version. Validate the original download against a trusted manifest separately.

Opening checks metadata, presence and length. It also checks all bytes for IndexedDB, for OPFS up to 4 MiB, and when the OPFS modification time changes. Normal reads of larger files can miss equal-length damage with the same timestamp. Use explicit verification when that matters. Versions written by 0.1 remain readable but lack fingerprints. Explicit verification returns UNSUPPORTED until replaced from a trusted source.

## External assets

**list()** combines local entries and the last successful inventory of each provider. **find({ key, provider })** uses exact matches. Supply at least one field. Local keys and remote asset IDs can coincide. A bare string always selects local storage.

```ts
const candidates = await storage.find({ provider: "distributed-llm", key: modelId });
for (const part of candidates) {
  if (part.backend !== "provider" || part.version !== selectedVersion) continue;
  await storage.withFile(part, file => sendPart(part.part, file));
}
```

The application supplies the model ID, selected version and async transport. Check the recipient, licence, manifest, complete part list and order before transferring anything. A received part alone does not install a model.

| Provider member | Responsibility |
| --- | --- |
| id | Uniquely identify the source |
| list(signal?) | Yield complete assets with id, version and ordered parts. Each part has key, bytes and an optional digest |
| open(id, version, part, signal?) | Return a Blob for that exact version. The provider guarantees lifetime and integrity. The library checks length and treats digest as metadata |
| import(asset, openPart, signal?) | Optional. Verify and publish all parts atomically |
| remove(id, version, signal?) | Optional. Remove the specified version only |

**refresh(signal?)** rebuilds the in-memory external index and returns unavailable provider IDs. A failed provider keeps its last successful inventory. Inspect **unavailable** after opening or changing a provider. External bytes stay in their runtime. No runtime-specific adapters are bundled.

**importAsset(provider, asset, openPart, signal?)** and **removeAsset(provider, id, version, signal?)** delegate to the optional provider operations and refresh the index. The part opener takes a part key and returns a promise for a Blob. Bound provider work and avoid waiting for a subsequent inventory refresh from inside a provider callback.

## Errors

Catch `StorageError` and branch on `code`. Inspect `cause` when available.

| Code | Response |
| --- | --- |
| INVALID | Check arguments, byte ranges, key and stream length |
| UNSUPPORTED | Check secure context, required features, provider operation or legacy checksum |
| NOT_FOUND, CONFLICT | Refresh and choose a current version |
| ABORTED, CLOSED | Use a fresh signal or reopen the instance |
| QUOTA | Free space and check the current version |
| CORRUPT | Restore from a separate trusted copy |
| PROVIDER, IO | Inspect the cause and any committed version before retrying |

Cancellation can interrupt lock waits, streams and provider reads. A pending browser write may finish first. Once publication begins, the transaction determines the outcome. A completed commit stands. Provider reads can stop waiting, but the provider must cooperate to stop external work, especially mutations.

## Recovery

Every OPFS version gets a separate directory. IndexedDB records a pending directory before writes. A strict transaction publishes the reference, clears its pending entry and schedules the previous directory for deletion. Reopening retries authorized cleanup, skips active writers and leaves unknown directories alone.

Web Locks coordinate tabs on the same origin. Close older clients during upgrades because they lack newer checks. The browser provides no single atomic transaction across IndexedDB and OPFS. Protect against eviction, catalog loss, power failure and hostile same-origin scripts with an independent backup.
