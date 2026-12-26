type Bytes = Uint8Array<ArrayBuffer>;

// Fast seekable integer mixer. Include high offset bits to avoid repetition at 4 GiB.
function word(index: number, salt: number) {
  let x = Math.imul(index ^ Math.imul(salt, 0x9e3779b9), 0x7feb352d);
  x = Math.imul(x ^ (x >>> 15), 0x846ca68b);
  return (x ^ (x >>> 16)) >>> 0;
}

const phrase = new TextEncoder().encode('{"type":"map","layers":[],"x":1}');
const little = new Uint8Array(new Uint32Array([1]).buffer)[0] === 1;

/** Generate arbitrary slices in place. The result is independent of request boundaries. */
export function fill(
  data: Bytes,
  at: number,
  seed: number,
  compressible: boolean,
): Bytes {
  if (compressible) {
    for (let i = 0; i < data.length; i++) {
      const n = at + i;
      data[i] =
        n % 512 < 4
          ? word(Math.floor(n / 512), seed) >>> ((n % 4) * 8)
          : phrase[n % phrase.length];
    }
    return data;
  }
  let i = 0;
  if (little && at % 4 === 0 && data.byteOffset % 4 === 0) {
    const out = new Uint32Array(
      data.buffer,
      data.byteOffset,
      Math.floor(data.length / 4),
    );
    const start = at / 4;
    for (let j = 0; j < out.length; j++) {
      const n = start + j;
      out[j] = word(n, seed ^ Math.imul(Math.floor(n / 2 ** 30), 0x9e3779b9));
    }
    i = out.length * 4;
  }
  for (; i < data.length; i++) {
    const n = at + i;
    const salt = seed ^ Math.imul(Math.floor(n / 2 ** 32), 0x9e3779b9);
    data[i] = word(Math.floor(n / 4), salt) >>> ((n % 4) * 8);
  }
  return data;
}

/** Deterministic random number in [0,1) for a trace position. */
export function fraction(i: number, seed: number) {
  return word(i, seed) / 2 ** 32;
}

/** Verify every byte and report the first differing offset, including beyond 4 GiB. */
export function compare(bytes: Bytes, expected: Bytes, at: number) {
  if (bytes.length !== expected.length) throw new Error("Length mismatch");
  for (let i = 0; i < bytes.length; i++) {
    if (bytes[i] !== expected[i])
      throw new Error("Byte mismatch at " + (at + i));
  }
}
