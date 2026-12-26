import { basic } from "./io";
import { budget, detect, validate } from "./plan";
import { unsupported } from "./guard";
import { Trial, row, type Session } from "./metrics";
import { cleanupStore, exclusive, openStore } from "./store";
import type { Backend, Config, Progress, Row, Sample, Store } from "./types";
import { extended } from "./extended";

type Message = (progress: Progress) => void;

async function measure(
  c: Config,
  backend: Backend,
  index: number,
  signal: AbortSignal,
  send: Message,
) {
  let label = "setup";
  let store: Store | undefined;
  let reported = false;
  let lastYield = performance.now();
  let lastProgress = lastYield;
  function report(result?: Row) {
    send({
      label: backend + " · " + label,
      done: index,
      total: c.backends.length,
      row: result,
    });
  }
  async function checkpoint() {
    signal.throwIfAborted();
    const now = performance.now();
    if (now - lastProgress > 250) {
      report();
      lastProgress = now;
    }
    if (now - lastYield > 80) {
      lastYield = now;
      await new Promise((resolve) => setTimeout(resolve, 0));
      signal.throwIfAborted();
    }
  }
  report();
  let cleanup = false;
  try {
    if (!detect()[backend]) unsupported("Backend unavailable in this worker");
    await budget(c, backend);
    await cleanupStore(backend);
    cleanup = true;
    store = await openStore(backend, c.chunk);
    const s: Session = {
      store,
      c,
      backend,
      checkpoint,
      async test(name, run, options) {
        const samples: Sample[] = [];
        try {
          for (let i = 0; i <= c.repeats; i++) {
            label = name + " · " + (i ? i + "/" + c.repeats : "warmup");
            report();
            await checkpoint();
            await options?.before?.();
            const t = new Trial(c, checkpoint);
            await run(t);
            const sample = t.finish();
            if (options?.after) {
              const start = performance.now();
              await options.after(t);
              sample.postcheckMs = performance.now() - start;
            }
            if (i) samples.push(sample);
          }
          report(row(backend, name, samples));
        } catch (error) {
          signal.throwIfAborted();
          report(row(backend, name, samples, error));
          if (!options?.optional) {
            reported = true;
            throw error;
          }
        }
        label = "setup";
      },
    };
    await basic(s);
    await extended(s);
  } catch (error) {
    if (!reported && !signal.aborted) report(row(backend, label, [], error));
  } finally {
    try {
      store?.close();
      if (cleanup) await cleanupStore(backend);
    } catch (error) {
      report(row(backend, "cleanup", [], error));
    }
    send({ done: index + 1, total: c.backends.length, label: backend });
  }
}

/** Run adapters in caller order, one at a time in the worker. */
export async function execute(c: Config, signal: AbortSignal, send: Message) {
  validate(c);
  const job = async () => {
    for (const [index, backend] of c.backends.entries()) {
      signal.throwIfAborted();
      await measure(c, backend, index, signal, send);
    }
    signal.throwIfAborted();
  };
  return c.backends.every((b) => b === "memory") ? job() : exclusive(job);
}
