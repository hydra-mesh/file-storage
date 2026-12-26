/** Spin up exactly one worker per phase. Messages contain only synthetic case parameters or counters. */
globalThis.checkPhase = async (args) => {
  const worker = new Worker(new URL("./fuzz.worker.js", import.meta.url), {
    type: "module",
  });
  let timeout;
  try {
    return await new Promise((resolve, reject) => {
      timeout = setTimeout(() => reject(Error("Worker timeout")), 120000);
      worker.onmessage = (event) => resolve(event.data);
      worker.onerror = (event) =>
        reject(Error(event.message || "Worker failed"));
      worker.onmessageerror = () => reject(Error("Invalid result"));
      worker.postMessage(args);
    });
  } finally {
    clearTimeout(timeout);
    worker.terminate();
  }
};
