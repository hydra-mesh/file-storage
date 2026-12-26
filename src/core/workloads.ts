import { source, readSet, scan } from "./io";
import {
  parallel,
  percentile,
  Trial,
  usingReader,
  type Session,
} from "./metrics";
import { unsupported } from "./guard";

async function verifyIncoming(s: Session) {
  const t = new Trial(s.c, s.checkpoint);
  await usingReader(s.store, "incoming", s.c.size, (r) =>
    scan(t, r, s.c.seed + 91),
  );
}

async function interactive(s: Session, t: Trial) {
  const waits: number[] = [];
  for (let i = 0; i < 32; i++) {
    await s.checkpoint();
    const j = i % 4;
    const size = Math.min(s.c.size, [100, 4096, 65536, 262144][j]);
    const start = performance.now();
    await usingReader(s.store, "asset" + j, size, async (r) => {
      const bytes = await r.read(0, Math.min(size, 16384));
      waits.push(performance.now() - start);
      t.check(bytes, 0, s.c.seed + 100 + j);
      t.add("operations");
    });
  }
  t.sample.uiP95Ms = percentile(waits, 0.95);
  t.sample.uiMaxMs = Math.max(...waits);
}

/** Repeated metadata/thumbnail opens with and without a simultaneous model scan and upload. */
export async function mixed(s: Session) {
  const { store, c } = s;
  for (const [j, bytes] of [100, 4096, 65536, 262144].entries()) {
    const t = new Trial(c, s.checkpoint);
    const size = Math.min(c.size, bytes);
    await store.put("asset" + j, source(t, c.seed + 100 + j, size));
    await usingReader(store, "asset" + j, size, (r) =>
      scan(t, r, c.seed + 100 + j),
    );
  }
  await s.test("assets isolated", (t) => interactive(s, t));
  await s.test(
    "assets + model + incoming",
    async (t) => {
      await parallel(3, async (lane) => {
        if (lane === 0) return interactive(s, t);
        if (lane === 1) return readSet(t, store);
        await store.put("incoming", source(t, c.seed + 91));
        t.add("operations");
      });
    },
    { after: () => verifyIncoming(s) },
  );
}

const pause = () => new Promise((resolve) => setTimeout(resolve, 2));

async function* paced(t: Trial, mode: string) {
  let index = 0;
  for await (const data of source(t, t.c.seed + 91)) {
    const stall = index++ % 16 === 0;
    if (stall && mode === "producer") await pause();
    const start = performance.now();
    yield data;
    if (stall && mode === "consumer") await pause();
    t.sample.maxDemandGapMs = Math.max(
      t.sample.maxDemandGapMs ?? 0,
      performance.now() - start,
    );
  }
}

/** Pull-driven chunk transfer plus a durable checkpoint and append of the final segment. */
export async function peer(s: Session) {
  const { store, c } = s;
  for (const mode of ["steady", "producer", "consumer"]) {
    await s.test(
      "peer " + mode,
      async (t) => {
        await store.put("incoming", paced(t, mode));
        t.add("operations");
      },
      { after: () => verifyIncoming(s) },
    );
  }
  await s.test("peer cancel", async (t) => {
    const stop = new DOMException("Producer cancelled", "AbortError");
    async function* interrupted() {
      const n = Math.min(c.size, c.chunk);
      yield t.generate(new Uint8Array(n), 0, c.seed + 91);
      throw stop;
    }
    try {
      await store.put("incoming", interrupted());
    } catch (error) {
      if (error !== stop) throw error;
      t.add("operations");
      return;
    }
    throw new Error("Cancelled stream acknowledged as complete");
  });
  const tail = Math.min(c.chunk, Math.ceil(c.size / 2));
  const at = c.size - tail;
  await s.test(
    "peer resume tail",
    async (t) => {
      if (!store.patch) unsupported("No append support");
      const data = t.generate(new Uint8Array(tail), at, c.seed + 91);
      await store.patch("incoming", at, data);
      t.add("operations");
      t.add("bytes", tail);
      t.sample.checkpointBytes = at;
    },
    {
      before: async () => {
        await store.put(
          "incoming",
          source(new Trial(c, s.checkpoint), c.seed + 91, at),
        );
      },
      after: () => verifyIncoming(s),
      optional: true,
    },
  );
}
