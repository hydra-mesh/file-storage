import { clearProbe } from "./probe";
import { cleanupStore, exclusive } from "./store";
import { validate } from "./plan";
import {
  backends,
  type Backend,
  type Config,
  type Progress,
  type Row,
} from "./types";
export * from "./types";
export { estimate } from "./plan";
export { openStore, cleanupStore, exclusive } from "./store";

async function invoke(
  request: object,
  signal?: AbortSignal,
  notify?: (p: Progress) => void,
) {
  signal?.throwIfAborted();
  const worker = new Worker(new URL("./worker.ts", import.meta.url), {
    type: "module",
  });
  let timeout: ReturnType<typeof setTimeout> | undefined;
  let cancel: (() => void) | undefined;
  try {
    return await new Promise<unknown>((resolve, reject) => {
      cancel = () => {
        worker.postMessage({ kind: "abort" });
        timeout = setTimeout(() => reject(signal?.reason), 8000);
      };
      signal?.addEventListener("abort", cancel, { once: true });
      worker.onmessage = ({ data }) => {
        if (data.kind === "echo") {
          worker.postMessage(
            { kind: "reply", buffer: data.buffer },
            data.transfer ? [data.buffer] : [],
          );
          return;
        }
        if (data.kind === "progress") {
          try {
            notify?.(data.progress);
          } catch (error) {
            reject(error);
          }
        } else if (signal?.aborted) reject(signal.reason);
        else if (data.kind === "error") reject(new Error(data.message));
        else resolve(data.value);
      };
      worker.onerror = (event) =>
        reject(new Error(event.message || "Worker failed to load"));
      worker.onmessageerror = () =>
        reject(new Error("Worker message could not be decoded"));
      worker.postMessage(request);
    });
  } finally {
    if (cancel) signal?.removeEventListener("abort", cancel);
    clearTimeout(timeout);
    worker.onmessage = null;
    worker.onerror = null;
    worker.onmessageerror = null;
    worker.terminate();
  }
}

/** Probe feature presence and exercise both OPFS byte paths in a dedicated worker. */
export async function capabilities(): Promise<Record<Backend, boolean>> {
  return (await invoke({ kind: "detect" })) as Record<Backend, boolean>;
}

/** Remove only the lab namespaces, skipping absent APIs. Reject if a run is in progress. */
export async function cleanup(): Promise<void> {
  await exclusive(async () => {
    const errors: string[] = [];
    for (const backend of backends)
      try {
        await cleanupStore(backend);
      } catch (error) {
        errors.push(backend + ": " + String(error));
      }
    try {
      await clearProbe();
    } catch (e) {
      errors.push("probe: " + String(e));
    }
    if (errors.length) throw new Error(errors.join(", "));
  });
}

/** Run a validated experiment, streaming completed rows. Reject on abort or worker failure. */
export async function run(
  config: Config,
  signal: AbortSignal,
  progress: (p: Progress) => void,
): Promise<Row[]> {
  validate(config);
  const rows: Row[] = [];
  await invoke({ kind: "run", config }, signal, (p) => {
    if (p.row) rows.push(p.row);
    progress(p);
  });
  return rows;
}
