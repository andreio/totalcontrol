// Responses for the Room IR block: a WAV or AIFF file -> two sides of 15,872 taps at 24 kHz, as
// amplifire-nam's tools/mkrevir.py --room makes them (the frozen delivery of 2026-12-05,
// build/img-room/tools/mkrevir.py), and its .rir file. The same steps in the same order, the same
// constants; the resampler and the onset rule are irprep.ts's (tools/irprep.py's, which mkrevir
// calls). tests/amplifire/roomprep.test.ts holds this to the Python.
//
// What is done to a file, in this order:
//   1. read      WAV (as irprep.readWav) or AIFF / AIFF-C (big-endian PCM 8-32 bit, sowt, fl32,
//                fl64), any rate. The first two channels are left and right; a mono file gives
//                both sides the same response.
//   2. onset     the first sample, on either channel, above -40 dB of the file's peak; what lies
//                before it is cut (a ramp back to the last sample under -60 dB, 30 samples at
//                most), on both channels at the same place.
//   3. resample  to 24 kHz (irprep's Kaiser-windowed sinc, 120 dB), scaled by fs / 24000.
//   4. cut       to 15,872 taps (0.661 s), with a raised-cosine fade over the last quarter of
//                them when the file goes on longer.
//   5. level     both sides by one factor, so that the mean of their energies is 1 (white noise
//                in: the same level out), then rounded to 32-bit floats.
// The pair's number is the first four bytes of the SHA-256 of the taps (left then right, f32
// little-endian), never 0: the same response has the same number wherever it is stored.
//
// Numerics: as irprep.ts. Where the two can differ is the last bit of sin and cos (the
// resampler's sinc, the ramp and the fade): a tap's float32 then differs by one unit in the last
// place in rare cases, and with it the pair's number. That is harmless (DSP 1 sends a response
// whose number it does not have; the number only has to be the same in both sides).
//
// Browser code: no Node APIs.

import { findOnset, formatFixed, fsum, pow10, readWav, resample, roundHalfEven } from "./irprep.ts";
import { ROOM_FS, ROOM_TAPS, SIDE_WORDS, sideWords } from "./room.ts";
import { summaryWords } from "./roomSummary.ts";

export const FADE = 0.25;
export const ONSET_DB = -40.0;
export const FLOOR_DB = -60.0;
export const RAMP = 30;
/** The .rir file's first word, "RMIF", and the name's characters (tools/mkrevir.py). */
export const RIF_MAGIC = 0x524d4946;
export const RIF_NAME = 12;

export interface AudioData {
  /** Left and right (a mono file: the same samples twice), floats in +-1.0. */
  chans: [Float64Array, Float64Array];
  rate: number;
  /** The file's channels. */
  channels: number;
  description: string;
}

/** What preparing a file did (mkrevir's info, by its keys). */
export interface RoomInfo {
  source: string;
  format: string;
  rate: number;
  frames?: number;
  seconds?: number;
  onset?: number;
  cut_before?: number;
  ramp?: number;
  resample?: { up: number; down: number; taps: number };
  kept_seconds: number;
  longer_than_kept: boolean;
  fade_taps: number;
  fade_seconds: number;
  decay_at_cut_db?: number;
  decay_at_fade_start_db?: number;
  taps: number;
  fs: number;
  level_factor: number;
  gain_db: number;
  energy: [number, number];
  peak: [number, number];
  sum_abs: [number, number];
  sha256: string;
}

export interface RoomResponse {
  /** The taps as the DSP holds them (float32 values), h[0] first. */
  left: Float32Array;
  right: Float32Array;
  info: RoomInfo;
  pair: number;
}

// ---------------------------------------------------------------- reading

function bytesOf(b: ArrayBuffer | Uint8Array): Uint8Array {
  return b instanceof Uint8Array ? b : new Uint8Array(b);
}

const tag4 = (d: Uint8Array, off: number) => String.fromCharCode(d[off], d[off + 1], d[off + 2], d[off + 3]);

/** An 80-bit IEEE extended number (AIFF's sample rate). */
function ext80(b: Uint8Array): number {
  const e = ((b[0] & 0x7f) << 8) | b[1];
  let m = 0n;
  for (let i = 2; i < 10; i++) m = (m << 8n) | BigInt(b[i]);
  if (e === 0 && m === 0n) return 0.0;
  return (b[0] & 0x80 ? -1.0 : 1.0) * Number(m) * Math.pow(2, e - 16383 - 63);
}

/** AIFF and AIFF-C, uncompressed (mkrevir read_aiff): every channel, the rate, a description.
 * The errors are its messages without the "{path}: " in front. */
export function readAiff(bytes: ArrayBuffer | Uint8Array): { chans: Float64Array[]; rate: number; description: string } {
  const data = bytesOf(bytes);
  const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const kindOf = data.length >= 12 ? tag4(data, 8) : "";
  if (data.length < 12 || tag4(data, 0) !== "FORM" || (kindOf !== "AIFF" && kindOf !== "AIFC")) throw new Error("not an AIFF file");
  const aifc = kindOf === "AIFC";
  let comm: Uint8Array | null = null;
  let ssnd: Uint8Array | null = null;
  let off = 12;
  while (off + 8 <= data.length) {
    const cid = tag4(data, off);
    const size = dv.getUint32(off + 4, false);
    const start = off + 8;
    if (cid === "COMM") comm = data.subarray(start, Math.min(start + size, data.length));
    else if (cid === "SSND") ssnd = data.subarray(start, Math.min(start + size, data.length));
    off = start + size + (size & 1);
  }
  if (comm === null || ssnd === null || comm.length < 18 || ssnd.length < 8) throw new Error("no COMM or SSND chunk");
  const cv = new DataView(comm.buffer, comm.byteOffset, comm.byteLength);
  const nch = cv.getInt16(0, false);
  const frames = cv.getUint32(2, false);
  const bits = cv.getInt16(6, false);
  const rate = ext80(comm.subarray(8, 18));
  const kind = aifc && comm.length >= 22 ? tag4(comm, 18) : "NONE";
  if (nch < 1 || rate < 1 || rate !== Math.trunc(rate)) throw new Error(`bad COMM chunk (${nch} channels, ${rate} Hz)`);
  const skip = new DataView(ssnd.buffer, ssnd.byteOffset, ssnd.byteLength).getUint32(0, false);
  const body = ssnd.subarray(8 + skip);
  const bv = new DataView(body.buffer, body.byteOffset, body.byteLength);
  let all: Float64Array;
  let what: string;
  if (["fl32", "FL32", "fl64", "FL64"].includes(kind)) {
    const width = kind.toLowerCase() === "fl32" ? 4 : 8;
    const n = Math.min(frames, Math.floor(body.length / (width * nch)));
    all = new Float64Array(n * nch);
    for (let i = 0; i < n * nch; i++) all[i] = width === 4 ? bv.getFloat32(i * 4, false) : bv.getFloat64(i * 8, false);
    what = `${8 * width}-bit float`;
  } else if (kind === "NONE" || kind === "sowt" || kind === "twos") {
    const width = Math.floor((bits + 7) / 8);
    if (!(width >= 1 && width <= 4)) throw new Error(`${bits}-bit samples`);
    const little = kind === "sowt";
    const n = Math.min(frames, Math.floor(body.length / (width * nch)));
    const scale = 2 ** (8 * width - 1);
    all = new Float64Array(n * nch);
    for (let i = 0; i < n * nch; i++) {
      const o = i * width;
      let v: number;
      if (width === 1) v = bv.getInt8(o);
      else if (width === 2) v = bv.getInt16(o, little);
      else if (width === 4) v = bv.getInt32(o, little);
      else {
        const [b0, b1, b2] = little ? [body[o + 2], body[o + 1], body[o]] : [body[o], body[o + 1], body[o + 2]];
        v = (((b0 << 16) | (b1 << 8) | b2) << 8) >> 8;
      }
      all[i] = v / scale;
    }
    what = `${bits}-bit PCM`;
  } else {
    throw new Error(`AIFF-C compression b'${kind}' is not read`);
  }
  const n = all.length / nch;
  const chans = Array.from({ length: nch }, (_, c) => Float64Array.from({ length: n }, (_, i) => all[i * nch + c]));
  if (chans.some((ch) => ch.some((v) => !Number.isFinite(v)))) throw new Error("the file holds NaN or infinite samples");
  return { chans, rate, description: `AIFF${aifc ? "-C" : ""}, ${rate} Hz, ${what}, ${nch} channel${nch > 1 ? "s" : ""}` };
}

/** Left and right of a WAV or AIFF file, by what it begins with (mkrevir read_audio). */
export function readAudio(bytes: ArrayBuffer | Uint8Array): AudioData {
  const data = bytesOf(bytes);
  const head = data.length >= 4 ? tag4(data, 0) : "";
  let chans: Float64Array[];
  let rate: number;
  let description: string;
  let channels: number;
  if (head === "FORM") {
    const a = readAiff(data);
    ({ chans, rate, description } = a);
    channels = a.chans.length;
  } else if (head === "RIFF") {
    const left = readWav(data, 0);
    chans = [left.samples];
    if (left.channels > 1) chans.push(readWav(data, 1).samples);
    rate = left.rate;
    channels = left.channels;
    description = "WAV, " + left.description;
  } else {
    throw new Error("neither a WAV (RIFF) nor an AIFF (FORM) file");
  }
  const two: [Float64Array, Float64Array] = chans.length === 1 ? [chans[0], chans[0].slice()] : [chans[0], chans[1]];
  return { chans: two, rate, channels, description };
}

// ---------------------------------------------------------------- a file's response

/** Python's round(x, d): the binary value rounded half to even at d decimals. */
const roundTo = (x: number, d: number) => Number(formatFixed(x, d));

/** How far the energy from sample `at` on has fallen below all of it from `start` on, dB (both
 * channels; Python's built-in sum, left to right, as Python 3.11 adds). */
function decayDb(chans: Float64Array[], start: number, at: number): number {
  let tot = 0;
  let rest = 0;
  for (const ch of chans) for (let i = start; i < ch.length; i++) tot += ch[i] * ch[i];
  for (const ch of chans) for (let i = Math.max(start, at); i < ch.length; i++) rest += ch[i] * ch[i];
  return rest <= 0 || tot <= 0 ? -300.0 : 10 * Math.log10(rest / tot);
}

/** The two sides at 24 kHz, `taps` each, cut and faded, not yet levelled (mkrevir from_file). */
export function fromAudio(a: AudioData, source: string, taps = ROOM_TAPS, fade = FADE): { left: Float64Array; right: Float64Array; info: Partial<RoomInfo> } {
  const { chans, rate } = a;
  const len = chans[0].length;
  const both = new Float64Array(len);
  for (let i = 0; i < len; i++) both[i] = Math.max(Math.abs(chans[0][i]), Math.abs(chans[1][i]));
  const [start, onset] = findOnset(both, ONSET_DB, FLOOR_DB, RAMP);
  const need = Math.ceil(((taps + 8) * rate) / ROOM_FS) + 1;
  const cut = chans.map((ch) => ch.slice(start, start + need));
  const ramp = onset - start;
  for (const ch of cut) for (let j = 0; j < Math.min(ramp, ch.length); j++) ch[j] *= 0.5 * (1 - Math.cos((Math.PI * (j + 1)) / (ramp + 1)));
  const out: Float64Array[] = [];
  let rs: { up: number; down: number; taps: number } = { up: 1, down: 1, taps: 0 };
  for (const ch of cut) {
    const r = resample(ch, rate, ROOM_FS);
    rs = r.info;
    const y = new Float64Array(taps);
    y.set(r.y.subarray(0, taps));
    out.push(y);
  }
  const longer = len - start > need;
  const nf = longer ? roundHalfEven(fade * taps) : 0;
  for (const y of out) for (let j = 0; j < nf; j++) y[taps - nf + j] *= 0.5 * (1 + Math.cos((Math.PI * (j + 1)) / (nf + 1)));
  const at = start + roundHalfEven((taps * rate) / ROOM_FS);
  const info: Partial<RoomInfo> = {
    source,
    format: a.description,
    rate,
    frames: len,
    seconds: roundTo(len / rate, 3),
    onset,
    cut_before: start,
    ramp,
    resample: rs,
    kept_seconds: roundTo(taps / ROOM_FS, 4),
    longer_than_kept: longer,
    fade_taps: nf,
    fade_seconds: roundTo(nf / ROOM_FS, 4),
    decay_at_cut_db: roundTo(decayDb(chans, start, at), 1),
    decay_at_fade_start_db: roundTo(decayDb(chans, start, start + roundHalfEven(((taps - nf) * rate) / ROOM_FS)), 1),
  };
  return { left: out[0], right: out[1], info };
}

// ---------------------------------------------------------------- the synthetic room

/** xorshift32 (mkrevir _Rng): the same numbers on every computer. */
class Rng {
  s: number;
  constructor(seed: number) {
    this.s = seed >>> 0 || 1;
  }
  u(): number {
    let s = this.s;
    s = (s ^ (s << 13)) >>> 0;
    s = (s ^ (s >>> 17)) >>> 0;
    s = (s ^ (s << 5)) >>> 0;
    this.s = s;
    return s / 4294967296.0;
  }
  n(): number {
    return (this.u() + this.u() + this.u() - 1.5) * 2.0;
  }
}

/** mkrevir synthetic(): a made-up room at 24 kHz, not levelled. A direct sound, a dozen early
 * reflections in the first 45 ms and a noise tail that builds up over 12 ms and decays 60 dB in
 * 0.38 s (its top, above 2.5 kHz, in 0.2 s), each side from its own numbers. Not a measurement
 * of anything: something to hear and see the block with. */
export function synthetic(taps = ROOM_TAPS, seed = 0x52564952): { left: Float64Array; right: Float64Array; info: Partial<RoomInfo> } {
  const out: Float64Array[] = [];
  for (const side of [0, 1]) {
    const r = new Rng(Number((BigInt(seed) + 0x9e3779b9n * BigInt(side + 1)) & 0xffffffffn));
    const h = new Float64Array(taps);
    h[0] = 0.5;
    for (let k = 0; k < 12; k++) {
      const t = 0.0035 + 0.0415 * Math.pow((k + r.u()) / 12.0, 1.4);
      const g = (k % 2 === side ? 0.42 : 0.3) * (1.0 - 0.055 * k) * (r.u() < 0.6 ? 1 : -1);
      const i = Math.trunc(t * ROOM_FS);
      if (i + 1 < taps) {
        const fr = t * ROOM_FS - i;
        h[i] += g * (1 - fr);
        h[i + 1] += g * fr;
      }
    }
    let lp = 0.0;
    let hp = 0.0;
    const aLp = 1 - Math.exp((-2 * Math.PI * 2500.0) / ROOM_FS);
    const aHp = 1 - Math.exp((-2 * Math.PI * 120.0) / ROOM_FS);
    for (let i = 0; i < taps; i++) {
      const t = i / ROOM_FS;
      const x = r.n();
      lp += aLp * (x - lp);
      const hi = x - lp;
      const v = 0.9 * lp * Math.pow(10, (-3 * t) / 0.38) + 0.7 * hi * Math.pow(10, (-3 * t) / 0.2);
      hp += aHp * (v - hp);
      h[i] += 0.16 * (v - hp) * (1 - Math.exp(-t / 0.012));
    }
    out.push(h);
  }
  const info: Partial<RoomInfo> = {
    source: "synthetic room (tools/mkrevir.py)",
    format: "generated",
    rate: ROOM_FS,
    kept_seconds: roundTo(taps / ROOM_FS, 4),
    longer_than_kept: false,
    fade_taps: 0,
    fade_seconds: 0.0,
  };
  return { left: out[0], right: out[1], info };
}

// ---------------------------------------------------------------- levelling, the pair's number

/** The two sides levelled (the mean of their energies 1, `gainDb` on top) and rounded to
 * float32, the info completed, the pair's number made (mkrevir responses()). */
export function level(left: Float64Array, right: Float64Array, info: Partial<RoomInfo>, gainDb = 0.0): RoomResponse {
  const energyOf = (h: ArrayLike<number>) => fsum(Float64Array.from(h, (v) => v * v));
  const e = [energyOf(left), energyOf(right)];
  const mean = 0.5 * (e[0] + e[1]);
  if (mean <= 0) throw new Error("the response is silence");
  const g = pow10(gainDb / 20) / Math.sqrt(mean);
  const l = Float32Array.from(left, (v) => v * g);
  const r = Float32Array.from(right, (v) => v * g);
  const bytes = new Uint8Array(new Float32Array([...l, ...r]).buffer.slice(0));
  // (a Float32Array's bytes are the platform's order: little-endian everywhere this runs)
  const sha = sha256(bytes);
  const hex = Array.from(sha, (b) => b.toString(16).padStart(2, "0")).join("");
  const full: RoomInfo = {
    ...(info as RoomInfo),
    taps: l.length,
    fs: ROOM_FS,
    level_factor: g,
    gain_db: gainDb,
    energy: [energyOf(l), energyOf(r)],
    peak: [maxAbs(l), maxAbs(r)],
    sum_abs: [fsum(Float64Array.from(l, Math.abs)), fsum(Float64Array.from(r, Math.abs))],
    sha256: hex,
  };
  return { left: l, right: r, info: full, pair: pairId(sha) };
}

function maxAbs(h: ArrayLike<number>): number {
  let m = 0;
  for (let i = 0; i < h.length; i++) m = Math.max(m, Math.abs(h[i]));
  return m;
}

/** The pair's number: the SHA-256's first four bytes, little-endian; never 0. */
export function pairId(sha: Uint8Array): number {
  return ((sha[0] | (sha[1] << 8) | (sha[2] << 16) | (sha[3] << 24)) >>> 0) || 1;
}

/** A WAV or AIFF file's response, ready for the store (mkrevir --room --ir FILE). */
export function prepareRoom(bytes: ArrayBuffer | Uint8Array, source: string): RoomResponse {
  const a = readAudio(bytes);
  const { left, right, info } = fromAudio(a, source);
  return level(left, right, info);
}

/** The synthetic room, ready for the store (mkrevir --room without --ir). */
export function syntheticRoom(): RoomResponse {
  const { left, right, info } = synthetic();
  return level(left, right, info);
}

/** The two sides' words for the store (room.ts sideWords). */
export function responseSides(x: RoomResponse): [Uint32Array, Uint32Array] {
  return [sideWords(x.left, 0, x.pair), sideWords(x.right, 1, x.pair)];
}

// ---------------------------------------------------------------- the .rir file

/** Summary words a side at most in a .rir file (the store's room_more). */
export const RIF_MORE = 256;

/** The .rir file's bytes (mkrevir room_file): "RMIF", its format, the words of a side (15,880),
 * the summary's words a side; the name, 12 characters one a word; the left side and the right
 * side as the store keeps them; then, in format 2 (2026-12-05), the left side's summary and the
 * right side's (roomSummary.ts summaryWords). Format 1, as before: the sides alone. */
export function roomFile(x: RoomResponse, name: string, format: 1 | 2 = 2): Uint8Array {
  const n = (name ?? "").slice(0, RIF_NAME).padEnd(RIF_NAME);
  if ([...n].some((c) => c.charCodeAt(0) < 32 || c.charCodeAt(0) >= 127)) throw new Error("the name: 12 printable ASCII characters at most");
  const [l, r] = responseSides(x);
  const sums = format === 2 ? summaryWords(x.left, x.right, x.info) : [new Uint32Array(0), new Uint32Array(0)];
  const S = sums[0].length;
  const w = new Uint32Array(16 + 2 * SIDE_WORDS + 2 * S);
  w.set([RIF_MAGIC, format, SIDE_WORDS, S]);
  for (let i = 0; i < RIF_NAME; i++) w[4 + i] = n.charCodeAt(i);
  w.set(l, 16);
  w.set(r, 16 + SIDE_WORDS);
  w.set(sums[0], 16 + 2 * SIDE_WORDS);
  w.set(sums[1], 16 + 2 * SIDE_WORDS + S);
  const out = new Uint8Array(w.length * 4);
  const dv = new DataView(out.buffer);
  w.forEach((v, i) => dv.setUint32(4 * i, v, true));
  return out;
}

/** A .rir file (mkrevir room_read, formats 1 and 2): its name, the two sides' words (the side
 * alone: header and taps), the pair number, its format and the two sides' summary words as the
 * file has them (empty in format 1); an Error if it is none. */
export function roomRead(bytes: ArrayBuffer | Uint8Array): {
  name: string;
  left: Uint32Array;
  right: Uint32Array;
  pair: number;
  format: number;
  summaries: [Uint32Array, Uint32Array];
} {
  const data = bytesOf(bytes);
  const n = SIDE_WORDS;
  const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const head = data.length >= 16 ? [0, 1, 2, 3].map((i) => dv.getUint32(4 * i, true)) : [0, 0, 0, 0];
  const [magic, format, side, s] = head;
  if (magic !== RIF_MAGIC || (format !== 1 && format !== 2) || side !== n || (format === 1 && s) || !(s >= 0 && s <= RIF_MORE))
    throw new Error("not a .rir file of a format this knows (tools/mkrevir.py --room: 1 or 2)");
  const size = 4 * (16 + 2 * n + 2 * s);
  if (data.length !== size) throw new Error(`not a .rir file: ${data.length} bytes, not ${size}`);
  const w = Uint32Array.from({ length: 16 + 2 * n + 2 * s }, (_, i) => dv.getUint32(4 * i, true));
  const left = w.slice(16, 16 + n);
  const right = w.slice(16 + n, 16 + 2 * n);
  for (const [k, sd] of [left, right].entries()) {
    if (sd[0] !== 0x524d4952 || sd[1] !== k || sd[3] !== ROOM_TAPS || sd[2] !== left[2] || !sd[2]) throw new Error(".rir file: a side's header is wrong");
  }
  return {
    name: String.fromCharCode(...Array.from(w.subarray(4, 16), (c) => c & 0xff)),
    left,
    right,
    pair: left[2],
    format,
    summaries: [w.slice(16 + 2 * n, 16 + 2 * n + s), w.slice(16 + 2 * n + s)],
  };
}

// ---------------------------------------------------------------- SHA-256

const K256 = Uint32Array.from([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3,
  0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13,
  0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
  0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

/** SHA-256 of some bytes (FIPS 180-4), synchronous and the same in the browser and in Node. */
export function sha256(data: Uint8Array): Uint8Array {
  const h = Uint32Array.from([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]);
  const bits = data.length * 8;
  const total = Math.ceil((data.length + 9) / 64) * 64;
  const m = new Uint8Array(total);
  m.set(data);
  m[data.length] = 0x80;
  const mv = new DataView(m.buffer);
  mv.setUint32(total - 8, Math.floor(bits / 4294967296), false);
  mv.setUint32(total - 4, bits >>> 0, false);
  const w = new Uint32Array(64);
  const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n));
  for (let off = 0; off < total; off += 64) {
    for (let i = 0; i < 16; i++) w[i] = mv.getUint32(off + 4 * i, false);
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, hh] = h;
    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const t1 = (hh + S1 + ch + K256[i] + w[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) >>> 0;
      hh = g;
      g = f;
      f = e;
      e = (d + t1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (t1 + t2) >>> 0;
    }
    h[0] = (h[0] + a) >>> 0;
    h[1] = (h[1] + b) >>> 0;
    h[2] = (h[2] + c) >>> 0;
    h[3] = (h[3] + d) >>> 0;
    h[4] = (h[4] + e) >>> 0;
    h[5] = (h[5] + f) >>> 0;
    h[6] = (h[6] + g) >>> 0;
    h[7] = (h[7] + hh) >>> 0;
  }
  const out = new Uint8Array(32);
  const ov = new DataView(out.buffer);
  h.forEach((v, i) => ov.setUint32(4 * i, v, false));
  return out;
}
