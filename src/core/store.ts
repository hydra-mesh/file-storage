import type { Backend, Store } from "./types";
import { blockStore } from "./blocks";
import { blobReader, opfs } from "./opfs";
import { guardedStore, unsupported } from "./guard";

const namespace = "hydra-mesh-file-storage-phase1-fixtures-v1";

async function responses(name: string): Promise<Store> {
  const cache = await caches.open(name);
  const url = (key: string) =>
    new URL("/" + namespace + "/" + key, location.origin).href;
  return {
    async put(key, source) {
      // Finite Blob responses avoid implementation-dependent streaming upload buffering.
      // Keep only small fixtures here. Blob construction makes its own snapshot.
      const parts: Blob[] = [];
      for await (const data of source) parts.push(new Blob([data]));
      await cache.put(url(key), new Response(new Blob(parts)));
    },
    async open(key) {
      const object = await cache.match(url(key));
      if (!object) throw new DOMException("Missing response", "NotFoundError");
      return blobReader(await object.blob());
    },
    async list() {
      return (await cache.keys()).map((req) => req.url.split("/").pop()!);
    },
    async remove(key) {
      await cache.delete(url(key));
    },
    close() {},
  };
}

/** Open an experimental adapter under the exclusive lock. Sizes are bytes. */
export async function openStore(
  backend: Backend,
  chunk: number,
): Promise<Store> {
  if (!Number.isSafeInteger(chunk) || chunk < 1 || chunk > 16 * 1024 ** 2)
    throw new RangeError("Block size outside 1 B – 16 MiB");
  const name = namespace + "-" + backend;
  let store: Store;
  switch (backend) {
    case "opfs":
    case "sync":
      store = await opfs(name, backend === "sync");
      break;
    case "memory":
      store = await blockStore(chunk);
      break;
    case "indexeddb":
    case "idb":
      store = await blockStore(chunk, name, backend === "idb");
      break;
    case "cache":
      store = await responses(name);
      break;
    default:
      throw new TypeError("Unknown backend");
  }
  return guardedStore(store, chunk);
}

/** Remove one fixed lab namespace under the exclusive lock. Never clear origin-wide storage. */
export async function cleanupStore(backend: Backend) {
  const name = namespace + "-" + backend;
  switch (backend) {
    case "opfs":
    case "sync": {
      if (!navigator.storage?.getDirectory) return;
      const root = await navigator.storage.getDirectory();
      try {
        await root.removeEntry(name, { recursive: true });
      } catch (error) {
        if (!(error instanceof DOMException && error.name === "NotFoundError"))
          throw error;
      }
      break;
    }
    case "idb":
    case "indexeddb":
      if (globalThis.indexedDB)
        await new Promise<void>((resolve, reject) => {
          const req = indexedDB.deleteDatabase(name);
          // WebKit can signal blocked briefly while a just-closed connection drains.
          let timeout: ReturnType<typeof setTimeout> | undefined;
          req.onblocked = () => {
            timeout ??= setTimeout(
              () =>
                reject(
                  new DOMException(
                    "Close active lab tabs",
                    "InvalidStateError",
                  ),
                ),
              3000,
            );
          };
          req.onerror = () => {
            clearTimeout(timeout);
            reject(req.error);
          };
          req.onsuccess = () => {
            clearTimeout(timeout);
            resolve();
          };
        });
      break;
    case "cache":
      if (globalThis.caches) await caches.delete(name);
      break;
  }
}

/** Reject conflicting runs or cleanup in another tab. Web Locks required for persistence. */
export async function exclusive<T>(job: () => Promise<T>): Promise<T> {
  if (!navigator.locks) unsupported("The benchmark requires Web Locks");
  return navigator.locks.request(namespace, { ifAvailable: true }, (lock) => {
    if (!lock)
      throw new DOMException(
        "Another storage benchmark is active",
        "InvalidStateError",
      );
    return job();
  });
}
