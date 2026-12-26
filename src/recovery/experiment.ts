import {
  directory,
  openIndex,
  payload,
  readActive,
  removeEntry,
  seed,
  verify,
  type Version,
} from "./fixture";

const stages = [
  "index",
  "directory",
  "create",
  "writable",
  "first chunk",
  "last chunk",
  "close",
  "snapshot",
  "read back",
  "publish",
  "unlink old",
] as const;
type Stage = (typeof stages)[number];
type Failure = "once" | "persistent";
type Checkpoint = (name: Stage) => void;

async function replace(check: Checkpoint) {
  const db = await openIndex();
  try {
    check("index");
    const dir = await directory();
    check("directory");
    const next = await dir.getFileHandle("new", { create: true });
    check("create");
    const writer = await next.createWritable();
    try {
      check("writable");
      const data = payload("new");
      await writer.write(data.subarray(0, 4096));
      check("first chunk");
      await writer.write(data.subarray(4096));
      check("last chunk");
      await writer.close();
    } catch (error) {
      // Always release the writer, including when further storage I/O is unavailable.
      await writer.abort().catch(() => undefined);
      throw error;
    }
    check("close");
    const file = await next.getFile();
    check("snapshot");
    verify(await file.arrayBuffer(), "new");
    check("read back");
    await db.put("versions", "new", "active");
    check("publish");
    await dir.removeEntry("old");
    check("unlink old");
  } finally {
    db.close();
  }
}

// Never unlink anything until the complete active generation has been verified.
async function reconcile(expected: Version) {
  const active = await readActive();
  if (active !== expected)
    throw new Error(`Expected ${expected}, got ${active}`);
  await removeEntry(await directory(), active === "old" ? "new" : "old");
}

async function inject(after: Stage | undefined, failure: Failure) {
  await seed();
  let injected = false;
  let completed = 0;
  const fault = new DOMException("Injected storage failure", "UnknownError");
  const check = (stage: Stage) => {
    if (stage !== stages[completed++])
      throw new Error("Unexpected operation sequence");
    if (after === stage) {
      injected = true;
      throw fault;
    }
  };
  const expected =
    after === undefined || after === "publish" || after === "unlink old"
      ? "new"
      : "old";
  try {
    await replace(check);
  } catch (error) {
    if (error !== fault) throw error;
    // Same failure domain on the first attempt at reconciliation. No blind write retries.
    try {
      if (failure === "persistent") throw fault;
      await reconcile(expected);
    } catch (retryError) {
      if (retryError !== fault) throw retryError;
    }
  }
  if (
    injected !== (after !== undefined) ||
    (!injected && completed !== stages.length)
  ) {
    throw new Error("Fault checkpoint missing");
  }
  const start = performance.now();
  await reconcile(expected);
  await reconcile(expected); // idempotent on a second reopen
  return performance.now() - start;
}

async function damage(kind: "truncated" | "corrupt" | "missing" | "stale") {
  await seed();
  const dir = await directory();
  if (kind === "stale") {
    const db = await openIndex();
    try {
      await db.put("versions", "new", "active");
    } finally {
      db.close();
    }
  } else if (kind === "missing") {
    await dir.removeEntry("old");
  } else {
    const writer = await (await dir.getFileHandle("old")).createWritable();
    try {
      const bytes = payload("old");
      if (kind === "corrupt") bytes[4096] = 81;
      await writer.write(
        kind === "truncated" ? bytes.subarray(0, 4096) : bytes,
      );
      await writer.close();
    } finally {
      await writer.abort().catch(() => undefined);
    }
  }
  const start = performance.now();
  let detected = false;
  try {
    await readActive();
  } catch (error) {
    if (kind === "missing" || kind === "stale") {
      detected =
        error instanceof DOMException && error.name === "NotFoundError";
    } else {
      detected =
        error instanceof Error &&
        error.message === "Invalid generation contents";
    }
    if (!detected) throw error;
  }
  if (!detected) throw new Error("Damage missed");
  // Only for this reproducible fixture. A protected file would need a backup or user action.
  await seed();
  await reconcile("old");
  return performance.now() - start;
}

export const experiments = [
  ...(["once", "persistent"] as const).flatMap((mode) =>
    [...stages, undefined].map((stage) => ({
      name: `${mode} · ${stage ?? "control"}`,
      run: () => inject(stage, mode),
    })),
  ),
  ...(["truncated", "corrupt", "missing", "stale"] as const).map((kind) => ({
    name: `detect · ${kind}`,
    run: () => damage(kind),
  })),
];
