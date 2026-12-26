import { openStore } from "../src/core/index.ts";

/** Write one synthetic file progressively and read a range spanning two blocks. */
export async function readGreeting() {
  const blockBytes = 4;
  const store = await openStore("memory", blockBytes);
  try {
    async function* chunks() {
      const fixture = new TextEncoder().encode("Hello Hydra");
      for (let at = 0; at < fixture.length; at += blockBytes) {
        yield fixture.subarray(at, at + blockBytes);
      }
    }
    await store.put("greeting", chunks());
    const reader = await store.open("greeting");
    try {
      return new TextDecoder().decode(await reader.read(6, 5));
    } finally {
      reader.close();
    }
  } finally {
    store.close();
  }
}
