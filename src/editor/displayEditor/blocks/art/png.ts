// A PNG writer of our own, so that the same pixels give the same bytes in
// every browser and version (the platform's compressor makes no such promise,
// and the bytes end up inside the .HMI). 8-bit RGBA, one of the five row
// filters per row by the usual smallest-sum rule, one deflate block with the
// fixed code tables and a simple hash-chain search.

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array, start: number, end: number): number {
  let c = 0xffffffff;
  for (let i = start; i < end; i++) c = CRC_TABLE[(c ^ bytes[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function adler32(bytes: Uint8Array): number {
  let a = 1;
  let b = 0;
  for (let i = 0; i < bytes.length; ) {
    const end = Math.min(bytes.length, i + 3800);
    for (; i < end; i++) {
      a += bytes[i];
      b += a;
    }
    a %= 65521;
    b %= 65521;
  }
  return ((b << 16) | a) >>> 0;
}

class BitWriter {
  bytes: Uint8Array;
  length = 0;
  private hold = 0;
  private held = 0;
  constructor(capacity: number) {
    this.bytes = new Uint8Array(capacity);
  }
  private push(byte: number): void {
    if (this.length === this.bytes.length) {
      const grown = new Uint8Array(this.bytes.length * 2 + 16);
      grown.set(this.bytes);
      this.bytes = grown;
    }
    this.bytes[this.length++] = byte;
  }
  /** `count` bits, lowest first. */
  bits(value: number, count: number): void {
    this.hold |= value << this.held;
    this.held += count;
    while (this.held >= 8) {
      this.push(this.hold & 255);
      this.hold >>>= 8;
      this.held -= 8;
    }
  }
  /** A Huffman code: highest bit first. */
  code(value: number, count: number): void {
    let reversed = 0;
    for (let i = 0; i < count; i++) reversed |= ((value >>> i) & 1) << (count - 1 - i);
    this.bits(reversed, count);
  }
  finish(): Uint8Array {
    if (this.held > 0) this.push(this.hold & 255);
    this.hold = 0;
    this.held = 0;
    return this.bytes.subarray(0, this.length);
  }
}

const LENGTH_BASE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
const LENGTH_EXTRA = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
const DIST_BASE = [
  1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577,
];
const DIST_EXTRA = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];

function literal(out: BitWriter, symbol: number): void {
  if (symbol < 144) out.code(0x30 + symbol, 8);
  else if (symbol < 256) out.code(0x190 + symbol - 144, 9);
  else if (symbol < 280) out.code(symbol - 256, 7);
  else out.code(0xc0 + symbol - 280, 8);
}

function match(out: BitWriter, length: number, distance: number): void {
  let l = 28;
  while (LENGTH_BASE[l] > length) l--;
  literal(out, 257 + l);
  if (LENGTH_EXTRA[l]) out.bits(length - LENGTH_BASE[l], LENGTH_EXTRA[l]);
  let d = 29;
  while (DIST_BASE[d] > distance) d--;
  out.code(d, 5);
  if (DIST_EXTRA[d]) out.bits(distance - DIST_BASE[d], DIST_EXTRA[d]);
}

const WINDOW = 32768;
const HASH_SIZE = 1 << 15;
const MAX_CHAIN = 48;
const MAX_MATCH = 258;

/** Raw deflate data: a single block with the fixed codes. */
function deflate(data: Uint8Array): Uint8Array {
  const out = new BitWriter((data.length >> 2) + 64);
  out.bits(1, 1);
  out.bits(1, 2);
  const head = new Int32Array(HASH_SIZE).fill(-1);
  const prev = new Int32Array(WINDOW).fill(-1);
  const n = data.length;
  const hashAt = (i: number) => ((data[i] << 10) ^ (data[i + 1] << 5) ^ data[i + 2]) & (HASH_SIZE - 1);
  const insert = (i: number) => {
    const h = hashAt(i);
    prev[i & (WINDOW - 1)] = head[h];
    head[h] = i;
  };
  let i = 0;
  while (i < n) {
    let bestLength = 0;
    let bestDistance = 0;
    if (i + 2 < n) {
      const limit = Math.min(MAX_MATCH, n - i);
      let candidate = head[hashAt(i)];
      let chain = MAX_CHAIN;
      while (candidate >= 0 && i - candidate <= WINDOW && chain-- > 0) {
        if (data[candidate + bestLength] === data[i + bestLength]) {
          let length = 0;
          while (length < limit && data[candidate + length] === data[i + length]) length++;
          if (length > bestLength) {
            bestLength = length;
            bestDistance = i - candidate;
            if (length === limit) break;
          }
        }
        const before = prev[candidate & (WINDOW - 1)];
        if (before >= candidate) break;
        candidate = before;
      }
    }
    if (bestLength >= 3) {
      match(out, bestLength, bestDistance);
      const end = i + bestLength;
      for (; i < end; i++) if (i + 2 < n) insert(i);
    } else {
      literal(out, data[i]);
      if (i + 2 < n) insert(i);
      i++;
    }
  }
  literal(out, 256);
  return out.finish();
}

function paeth(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}

/** The rows with a filter byte in front of each, as PNG wants them compressed. */
function filterRows(rgba: Uint8ClampedArray | Uint8Array, width: number, height: number): Uint8Array {
  const stride = width * 4;
  const out = new Uint8Array((stride + 1) * height);
  const tries = [0, 1, 2, 3, 4].map(() => new Uint8Array(stride));
  for (let y = 0; y < height; y++) {
    const row = y * stride;
    let best = 0;
    let bestSum = Infinity;
    for (let f = 0; f < 5; f++) {
      const line = tries[f];
      let sum = 0;
      for (let x = 0; x < stride; x++) {
        const value = rgba[row + x];
        const left = x >= 4 ? rgba[row + x - 4] : 0;
        const up = y > 0 ? rgba[row - stride + x] : 0;
        const corner = x >= 4 && y > 0 ? rgba[row - stride + x - 4] : 0;
        const predicted = f === 0 ? 0 : f === 1 ? left : f === 2 ? up : f === 3 ? (left + up) >> 1 : paeth(left, up, corner);
        const v = (value - predicted) & 255;
        line[x] = v;
        sum += v < 128 ? v : 256 - v;
      }
      if (sum < bestSum) {
        bestSum = sum;
        best = f;
      }
    }
    out[y * (stride + 1)] = best;
    out.set(tries[best], y * (stride + 1) + 1);
  }
  return out;
}

function chunk(type: string, body: Uint8Array): Uint8Array {
  const out = new Uint8Array(body.length + 12);
  const view = new DataView(out.buffer);
  view.setUint32(0, body.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(body, 8);
  view.setUint32(8 + body.length, crc32(out, 4, 8 + body.length));
  return out;
}

/** PNG bytes for 8-bit RGBA pixels (alpha not premultiplied), rows top to bottom. */
export function pngBytes(rgba: Uint8ClampedArray | Uint8Array, width: number, height: number): Uint8Array {
  const header = new Uint8Array(13);
  const view = new DataView(header.buffer);
  view.setUint32(0, width);
  view.setUint32(4, height);
  header[8] = 8; // bits per channel
  header[9] = 6; // RGBA
  const raw = filterRows(rgba, width, height);
  const packed = deflate(raw);
  const stream = new Uint8Array(packed.length + 6);
  stream[0] = 0x78;
  stream[1] = 0x01;
  stream.set(packed, 2);
  new DataView(stream.buffer).setUint32(packed.length + 2, adler32(raw));
  const parts = [
    new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("IDAT", stream),
    chunk("IEND", new Uint8Array(0)),
  ];
  const out = new Uint8Array(parts.reduce((sum, p) => sum + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

export function encodePng(image: ImageData): Promise<Uint8Array> {
  return Promise.resolve(pngBytes(image.data, image.width, image.height));
}
