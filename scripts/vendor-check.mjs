// Loaded only in the isolated hosted-browser jobs.
export async function check(createFileStorage, namespace = "vendor") {
  const ns = { namespace };
  let s = await createFileStorage(ns);
  const assert = (test, msg) => {
    if (!test) throw Error(msg);
  };
  const report = { roundTrips: 0, conflicts: 0 };
  try {
    for (const n of [0, 1, 262143, 262144, 262145, 1048576]) {
      const data = new Uint8Array(n + 2).fill(28);
      data[0] = 0;
      data[n + 1] = 1;
      const e = await s.save("model", data.subarray(1, n + 1));
      assert(e.backend === (n <= 262144 ? "indexeddb" : "opfs"), "routing");
      await s.close();
      s = await createFileStorage(ns);
      const bytes = new Uint8Array(await (await s.get(e)).arrayBuffer());
      assert(bytes.length === n && bytes.every((x) => x === 28), "wrong bytes");
      assert(await s.verify(e), "verification");
      report.roundTrips++;
    }
    const src = new ReadableStream({
      start(c) {
        c.enqueue(Uint8Array.of(9, 1, 2, 8).subarray(1, 3));
        c.close();
      },
    });
    const e = await s.save("model", src, { size: 2 });
    assert(
      String(new Uint8Array(await (await s.get(e)).arrayBuffer())) === "1,2",
      "subview",
    );
    const races = await Promise.allSettled(
      [0, 1, 2, 3].map((i) =>
        s.save("model", new Blob([String(i)]), { expectedVersion: e.version }),
      ),
    );
    report.conflicts = races.filter(
      (r) => r.status === "rejected" && r.reason.code === "CONFLICT",
    ).length;
    assert(
      report.conflicts === 3 && races.some((r) => r.status === "fulfilled"),
      "conflict",
    );
    const previous = await (await s.get("model")).text();
    const broken = new ReadableStream({
      start(c) {
        c.enqueue(new Uint8Array(8));
        c.close();
      },
    });
    await s.save("model", broken, { size: 9 }).then(
      () => {
        throw Error("accepted short stream");
      },
      (e) => assert(e.code === "INVALID", "length error"),
    );
    assert(
      (await (await s.get("model")).text()) === previous,
      "lost old version",
    );
    report.shortStream = "preserved";
    for (let i = 0; i < 4; i++) {
      await Promise.all(
        Array.from({ length: 8 }, async (_, j) => {
          const key = "spike" + j;
          const data = new Uint8Array(j % 2 ? 262145 : 4096).fill(i * 8 + j);
          const file = await s.save(key, data);
          const read = new Uint8Array(await (await s.get(file)).arrayBuffer());
          assert(
            read.length === data.length && read.every((b) => b === i * 8 + j),
            "spike data",
          );
          await s.remove(key, { expectedVersion: file.version });
        }),
      );
    }
    report.spikeCycles = 32;
    await s.remove("model");
    assert((await s.list()).length === 0, "cleanup");
    return report;
  } finally {
    await s.close();
  }
}
