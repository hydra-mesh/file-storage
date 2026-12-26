import { namespace, reset } from "./fixture";
import { experiments } from "./experiment";

export interface RecoveryResult {
  case: string;
  status: "PASS" | "FAIL" | "UNSUPPORTED" | "BLOCKED";
  ms: number;
  error?: string;
  recoveryMs?: number;
}

function reason(error: unknown) {
  return error instanceof Error
    ? `${error.name} · ${error.message}`
    : String(error);
}

/** Remove recovery data only when no other recovery experiment owns the lock. */
export async function cleanupRecovery() {
  if (
    !navigator.locks ||
    !navigator.storage?.getDirectory ||
    !globalThis.indexedDB
  )
    return;
  await navigator.locks.request(
    namespace,
    { ifAvailable: true },
    async (lock) => {
      if (!lock) throw new Error("Recovery test active in another tab");
      await reset();
    },
  );
}

/** Test OPFS + IndexedDB publication. Durations in ms. Aborts between cases after cleanup. */
export async function runRecovery(
  signal: AbortSignal,
  progress?: (item: RecoveryResult, done: number, total: number) => void,
): Promise<RecoveryResult[]> {
  signal.throwIfAborted();
  function unavailable(status: "UNSUPPORTED" | "BLOCKED", error: string) {
    const item = { case: "recovery", status, ms: 0, error };
    progress?.(item, 1, 1);
    return [item];
  }
  if (
    !navigator.locks ||
    !navigator.storage?.getDirectory ||
    !globalThis.indexedDB ||
    typeof FileSystemFileHandle === "undefined" ||
    !FileSystemFileHandle.prototype.createWritable
  ) {
    return unavailable(
      "UNSUPPORTED",
      "Requires Web Locks, writable OPFS and IndexedDB",
    );
  }
  return navigator.locks.request(
    namespace,
    { ifAvailable: true },
    async (lock) => {
      if (!lock)
        return unavailable("BLOCKED", "Recovery test active in another tab");
      const results: RecoveryResult[] = [];
      await reset();
      for (const experiment of experiments) {
        signal.throwIfAborted();
        const start = performance.now();
        const item: RecoveryResult = {
          case: experiment.name,
          status: "PASS",
          ms: 0,
        };
        try {
          item.recoveryMs = await experiment.run();
        } catch (error) {
          item.status = "FAIL";
          item.error = reason(error);
        } finally {
          item.ms = performance.now() - start;
          await reset();
        }
        results.push(item);
        progress?.(item, results.length, experiments.length);
      }
      return results;
    },
  );
}
