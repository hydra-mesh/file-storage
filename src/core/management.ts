import { fraction, fill, compare } from "./fixture";
import { unsupported } from "./guard";
import { verifySet, writeSet } from "./io";
import { Trial, usingReader, type Session } from "./metrics";

async function verifyName(s: Session, key: string) {
  const { size, seed, chunk } = s.c;
  const t = new Trial(s.c, s.checkpoint);
  await usingReader(s.store, key, size, async (reader) => {
    for (let at = 0; at < size; at += chunk) {
      await s.checkpoint();
      t.check(await reader.read(at, Math.min(chunk, size - at)), at, seed);
    }
  });
}

async function copy(t: Trial, s: Session, from: string, to: string) {
  const { size, chunk, seed } = s.c;
  await usingReader(s.store, from, size, async (r) => {
    async function* contents() {
      const out = new Uint8Array(Math.min(size, chunk));
      for (let at = 0; at < size; at += chunk) {
        await t.checkpoint();
        const data = await r.read(at, Math.min(chunk, size - at), out);
        t.check(data, at, seed);
        yield data;
      }
    }
    await s.store.put(to, contents());
    t.add("operations");
  });
}

async function removeAll(s: Session, t?: Trial) {
  for (let i = 0; i < s.c.count; i++) {
    await s.checkpoint();
    await s.store.remove(String(i));
    t?.add("operations");
  }
}

/** Create, list, stat and delete every file. Compare explicit copy and reversible copy-delete moves. */
export async function management(s: Session) {
  const { store, c } = s;
  const prepare = () => writeSet(new Trial(c, s.checkpoint), store);
  let populated = false;
  await s.test("create", (t) => writeSet(t, store), {
    before: async () => {
      if (populated) await removeAll(s);
    },
    after: async () => {
      await verifySet(s);
      populated = true;
    },
  });
  const expected = Array.from({ length: c.count }, (_, i) => String(i));
  await s.test("list", async (t) => {
    const names = await store.list();
    const start = performance.now();
    const keys = new Set(names);
    if (
      keys.size !== c.count ||
      names.length !== c.count ||
      !expected.every((key) => keys.has(key))
    )
      throw new Error("Directory mismatch");
    t.add("verifyMs", performance.now() - start);
    t.add("operations", names.length);
  });
  await s.test("metadata", async (t) => {
    for (const name of expected) {
      await t.checkpoint();
      await usingReader(store, name, c.size, async () => {});
      t.add("operations");
    }
  });
  await s.test("copy one", (t) => copy(t, s, "0", "copy"), {
    after: async () => {
      await verifyName(s, "copy");
      await store.remove("copy");
    },
  });
  await s.test(
    "move via copy-delete",
    async (t) => {
      await copy(t, s, "0", "move");
      await store.remove("0");
    },
    {
      after: async () => {
        await verifyName(s, "move");
        await copy(new Trial(c, s.checkpoint), s, "move", "0");
        await store.remove("move");
      },
    },
  );
  await s.test("delete individually", (t) => removeAll(s, t), {
    before: async () => {
      if (!populated) await prepare();
    },
    after: async () => {
      if ((await store.list()).length) throw new Error("Residual files");
      populated = false;
    },
  });
}

/** Patch a seeded offset or append. Verify all modified and surrounding bytes after every trial. */
export async function update(s: Session) {
  const { store, c } = s;
  if (!store.patch) unsupported("Backend has no partial writes");
  const n = Math.min(4096, c.chunk, c.size);
  const block = Math.min(c.chunk, c.size);
  let round = 0;
  for (const append of [false, true]) {
    const offset = (i: number) =>
      append
        ? c.size
        : Math.floor(fraction(i + round, c.seed) * (c.size - n + 1));
    const data = new Uint8Array(n);
    await s.test(
      append ? "append" : "random update",
      async (t) => {
        for (let i = 0; i < c.count; i++) {
          await t.checkpoint();
          await store.patch!(String(i), offset(i), data);
          t.add("operations");
          t.add("bytes", data.length);
        }
      },
      {
        before: async () => {
          data.fill(0x80 + (round++ % 128));
          await writeSet(new Trial(c, s.checkpoint), store);
        },
        after: async () => {
          const expected = new Uint8Array(block);
          const size = c.size + (append ? n : 0);
          for (let i = 0; i < c.count; i++) {
            const start = offset(i);
            await usingReader(store, String(i), size, async (r) => {
              for (let at = 0; at < size; at += block) {
                await s.checkpoint();
                const part = expected.subarray(0, Math.min(block, size - at));
                fill(part, at, c.seed + i, c.compressible);
                const lo = Math.max(at, start),
                  hi = Math.min(at + part.length, start + n);
                if (lo < hi)
                  part.set(data.subarray(lo - start, hi - start), lo - at);
                compare(await r.read(at, part.length), part, at);
              }
            });
          }
        },
      },
    );
  }
}
