import { run, type Config, type Row } from "../src/core";

/** Exercise the dedicated benchmark worker with 4 KiB plus one byte, respecting cancellation. */
export async function checkWorker(signal: AbortSignal): Promise<Row[]> {
  const config: Config = {
    backends: ["memory"],
    pattern: "sequential",
    chunk: 4096,
    count: 1,
    size: 4097,
    repeats: 2,
    concurrency: 1,
    memory: 8 * 2 ** 20,
    storage: 0,
    cache: 0,
    seed: 1729,
    compressible: false,
  };
  return run(config, signal, () => {});
}
