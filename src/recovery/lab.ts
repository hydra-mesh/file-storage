// Test-only entrypoint. Served exclusively on loopback with a disposable browser profile.
import {
  directory,
  namespace,
  openIndex,
  payload,
  readActive,
  reset,
  seed,
  verify,
} from "./fixture";
import { runRecovery } from "./index";

async function initialise() {
  await reset();
  await seed();
}

async function expectOld() {
  if ((await readActive()) !== "old") throw new Error("Prior version was lost");
}

async function cancelled() {
  const file = await (await directory()).getFileHandle("old");
  const writer = await file.createWritable();
  await writer.write(payload("new"));
  await expectOld();
  await writer.abort();
  await expectOld();
  try {
    await writer.write(payload("new"));
    throw new Error("Disposed writer accepted data");
  } catch (error) {
    // WritableStream.abort() defaults its reason to undefined, including later rejections.
    if (
      error !== undefined &&
      !(error instanceof TypeError || error instanceof DOMException)
    )
      throw error;
  }
  await expectOld();
}

async function quota() {
  const file = await (await directory()).getFileHandle("old");
  // A large transfer may lose its pipe before Chromium surfaces the quota error.
  // Repeat with small blocks and require an explicit quota rejection on that path.
  const reasons = [];
  for (const chunk of [8 * 1024 ** 2, 32 * 1024]) {
    const writer = await file.createWritable();
    try {
      const part = new Uint8Array(chunk);
      for (let total = 0; total < 8 * 1024 ** 2; total += chunk)
        await writer.write(part);
      await writer.close();
      throw new Error("8 MiB write exceeded artificial quota without failing");
    } catch (error) {
      if (!(error instanceof DOMException)) throw error;
      const pipeClosed =
        chunk === 8 * 1024 ** 2 &&
        error.name === "AbortError" &&
        error.message.includes("data pipe");
      if (!pipeClosed && error.name !== "QuotaExceededError") throw error;
      reasons.push({ chunk, reason: error.name });
    } finally {
      await writer.abort().catch(() => undefined);
    }
    await expectOld();
  }
  return reasons;
}

async function migration() {
  const upgrade = (abort: boolean) =>
    new Promise<number>((resolve, reject) => {
      const request = indexedDB.open(namespace, 2);
      request.onupgradeneeded = () => {
        request.result.createObjectStore("v2");
        if (abort) request.transaction!.abort();
      };
      request.onsuccess = () => {
        const db = request.result;
        db.close();
        resolve(db.version);
      };
      request.onerror = () => reject(request.error);
    });
  try {
    await upgrade(true);
    throw new Error("Failed migration unexpectedly committed");
  } catch (error) {
    if (!(error instanceof DOMException && error.name === "AbortError"))
      throw error;
  }
  await expectOld();
  if ((await upgrade(false)) !== 2)
    throw new Error("Upgrade after rollback failed");
  try {
    const db = await openIndex();
    db.close();
    throw new Error("Accepted old schema");
  } catch (error) {
    if (!(error instanceof DOMException && error.name === "VersionError"))
      throw error;
  }
}

async function hold(
  report: () => void,
  stage: "mid" | "closed" | "published" = "mid",
) {
  await navigator.locks.request(namespace, async () => {
    const next = await (
      await directory()
    ).getFileHandle("new", { create: true });
    const writer = await next.createWritable();
    await writer.write(payload("new").slice(0, 4096));
    if (stage !== "mid") {
      await writer.write(payload("new").slice(4096));
      await writer.close();
      verify(await (await next.getFile()).arrayBuffer(), "new");
    }
    if (stage === "published") {
      const db = await openIndex();
      try {
        await db.put("versions", "new", "active");
      } finally {
        db.close();
      }
    }
    report();
    await new Promise(() => {}); // killed at a known publication boundary
    if (stage === "mid") await writer.close();
  });
}

async function tryLock() {
  return navigator.locks.request(namespace, { ifAvailable: true }, (lock) =>
    Boolean(lock),
  );
}

async function recover() {
  await navigator.locks.request(
    namespace,
    { signal: AbortSignal.timeout(6000) },
    async () => {
      await expectOld();
      await seed("new");
      if ((await readActive()) !== "new") throw new Error("Replacement failed");
    },
  );
}

async function lockedDelete() {
  let resume!: () => void;
  const pause = new Promise<void>((resolve) => {
    resume = resolve;
  });
  let ready!: () => void;
  const barrier = new Promise<void>((resolve) => {
    ready = resolve;
  });
  const reading = navigator.locks.request(
    namespace,
    { mode: "shared" },
    async () => {
      const file = await (
        await (await directory()).getFileHandle("old")
      ).getFile();
      ready();
      await pause;
      verify(await file.arrayBuffer(), "old");
    },
  );
  await Promise.race([barrier, reading]);
  const removing = navigator.locks.request(namespace, async () =>
    (await directory()).removeEntry("old"),
  );
  try {
    if (await tryLock()) throw new Error("Lock bypassed reader");
  } finally {
    resume();
  }
  await Promise.all([reading, removing]);
  try {
    await readActive();
    throw new Error("Deleted file returned");
  } catch (error) {
    if (!(error instanceof DOMException && error.name === "NotFoundError"))
      throw error;
  }
}

function worker(command: "hold" | "contend" | "sync") {
  const w = new Worker("/worker.js", { type: "module" });
  return new Promise<Worker>((resolve, reject) => {
    w.onmessage = ({ data }) => {
      if (data === "ready") resolve(w);
      else {
        w.terminate();
        reject(new Error(String(data)));
      }
    };
    w.onerror = (event) => {
      w.terminate();
      reject(new Error(event.message));
    };
    w.postMessage(command);
  });
}

async function interruptWorker(command: "hold" | "sync") {
  const active = await worker(command);
  try {
    await expectOld();
    const contender = await worker("contend");
    contender.terminate();
  } finally {
    active.terminate();
  }
  await recover();
}

async function holdSync(report: () => void) {
  await navigator.locks.request(namespace, async () => {
    const next = await (
      await directory()
    ).getFileHandle("new", { create: true });
    const sync = await next.createSyncAccessHandle();
    try {
      if (sync.write(payload("new").slice(0, 4096)) !== 4096)
        throw new Error("Short write");
      sync.flush();
      report();
      await new Promise(() => {});
    } finally {
      sync.close();
    }
  });
}

async function corruptor(command: string) {
  const ready = () => postMessage("ready");
  if (command === "hold") return hold(ready);
  if (command === "sync") return holdSync(ready);
  if (await tryLock()) throw new Error("Second worker bypassed lock");
  await expectOld();
  ready();
}

async function abortPublication() {
  const db = await openIndex();
  try {
    const tx = db.transaction("versions", "readwrite");
    await tx.store.put("new", "active");
    tx.abort();
    try {
      await tx.done;
      throw new Error("Aborted transaction committed");
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "AbortError"))
        throw error;
    }
  } finally {
    db.close();
  }
  await expectOld();
}

async function denied() {
  const proto = FileSystemFileHandle.prototype;
  const writable = proto.createWritable;
  try {
    proto.createWritable = async () => {
      throw new DOMException("Denied by fixture", "NotAllowedError");
    };
    await seed("new");
    throw new Error("Permission failure ignored");
  } catch (error) {
    if (!(error instanceof DOMException && error.name === "NotAllowedError"))
      throw error;
  } finally {
    proto.createWritable = writable;
  }
  await recover();
}

// Preserve the raw result as well as the guaranteed compact workaround.
async function partialView() {
  const file = await (
    await directory()
  ).getFileHandle("view", { create: true });
  const data = Uint8Array.of(1, 2, 3, 4);
  async function write(chunk: Uint8Array<ArrayBuffer>) {
    const w = await file.createWritable();
    try {
      await w.write(chunk);
      await w.close();
    } finally {
      await w.abort().catch(() => undefined);
    }
    return [...new Uint8Array(await (await file.getFile()).arrayBuffer())];
  }
  const raw = await write(data.subarray(1, 3));
  const compact = await write(data.slice(1, 3));
  if (compact.join() !== "2,3") throw new Error("Invalid compact write");
  return { raw, rawStatus: raw.join() === "2,3" ? "PASS" : "FAIL", compact };
}

const lab = {
  partialView,
  initialise,
  readActive,
  abortPublication,
  denied,
  expectOld,
  cancelled,
  hold,
  tryLock,
  recover,
  interruptWorker,
  migration,
  lockedDelete,
  quota,
  reset,
  run: () => runRecovery(new AbortController().signal),
};
if (typeof window !== "undefined") {
  Object.assign(window, { lab });
} else {
  globalThis.onmessage = (event) => {
    corruptor(event.data).catch((error) => postMessage(String(error)));
  };
}
