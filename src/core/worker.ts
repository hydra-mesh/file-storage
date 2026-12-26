import { execute } from "./benchmark";
import { probe } from "./probe";

const abort = new AbortController();

self.onmessage = async ({ data }: MessageEvent) => {
  try {
    if (data.kind === "reply") return;
    if (data.kind === "abort") return abort.abort();
    if (data.kind === "detect") {
      const value = await probe();
      return self.postMessage({ kind: "done", value });
    }
    await execute(data.config, abort.signal, (progress) =>
      self.postMessage({ kind: "progress", progress }),
    );
    self.postMessage({ kind: "done" });
  } catch (error) {
    self.postMessage({ kind: "error", message: String(error) });
  }
};
