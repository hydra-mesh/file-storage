import { detect } from "./plan";
import { opfs } from "./opfs";

const directory = "hydra-mesh-file-storage-phase1-probe-v1";
async function clear() {
  const root = await navigator.storage.getDirectory();
  try {
    await root.removeEntry(directory, { recursive: true });
  } catch (error) {
    if (!(error instanceof DOMException && error.name === "NotFoundError"))
      throw error;
  }
}
/** Remove only the one-byte probe area after an interrupted detection. */
export async function clearProbe() {
  if (typeof navigator.storage?.getDirectory === "function" && navigator.locks)
    await navigator.locks.request(directory, clear);
}
/** Check actual writes. WebKit on some platforms exposes handles that fail on first use. */
export async function probe() {
  const result = detect();
  if (result.opfs || result.sync)
    await navigator.locks.request(directory, async () => {
      for (const b of ["opfs", "sync"] as const) {
        if (!result[b]) continue;
        try {
          const s = await opfs(directory, b === "sync");
          try {
            await s.put(
              b,
              (async function* () {
                yield Uint8Array.of(71);
              })(),
            );
            const r = await s.open(b);
            try {
              result[b] = r.size === 1 && (await r.read(0, 1))[0] === 71;
            } finally {
              r.close();
            }
          } finally {
            s.close();
          }
        } catch {
          result[b] = false;
        }
      }
      await clear().catch(() => undefined);
    });
  return result;
}
