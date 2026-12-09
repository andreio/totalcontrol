// Cabinet impulse responses for the AmpliFIRE: a WAV file -> what the pedal runs
// (48 kHz, 1024 or 2048 float32 taps, a linear gain and a 12-character name).
//
// A port of amplifire-nam tools/irprep.py, and it must follow it: the same steps in
// the same order, the same constants and defaults, the same report (step, text,
// numbers) with the texts formatted as Python's f-strings format them. Reasons and
// numbers are in amplifire-nam docs/notes/cab-ir.md (2.1 the .afcb file, 2.2 the
// words for the DSP, 3 the steps). Change irprep.py first, then this, and run
// tests/amplifire/irprep.test.ts, which compares the two.
//
// Steps, in this order; each can be switched off and each reports what it did:
//   1. resample   to 48 kHz with a Kaiser-windowed sinc, scaled by fs_in / 48000
//   2. onset      cut what lies before the first sample above -40 dB of the peak
//   3. min phase  real-cepstrum fold on a 65536-point FFT (same magnitude)
//   4. truncate   to the tap count, half-Hann fade over the last eighth
//   5. loudness   a gain, beside the taps, that brings K-weighted pink noise to +5.8 dB
//
// Numerics: the arithmetic is done in Python's order. math.fsum is CPython's
// algorithm (exact, correctly rounded) and is used exactly where Python uses it;
// the FFT does the butterflies of irprep's recursive FFT with the same twiddle
// angles; |z| is computed as the macOS libm hypot computes it. What still differs
// is the last bit of a few library functions (sin, cos, log, exp, pow), which
// moves the results by parts in 1e15.
//
// Browser code: no Node APIs.

// ---------------------------------------------------------------- constants

export const FS = 48000;
export const TAPS = 1024;
export const NAME_LEN = 12;
export const MAGIC = "AFCB";
export const EXT = ".afcb"; // not .cab: the stock editor has cabinet files of that name
export const VERSION = 1;
export const HEADER_SIZE = 28; // "<4sHH12sfI", then the taps
export const FLAG_MINPHASE = 1;
export const FLAG_STOCK = 2;
export const FLAG_LEFT = 4;
export const FLAG_RIGHT = 8;
export const REC_HEADER = 16; // words before the taps in a record for the DSP
export const BANK_MAGIC = 0x41464342; // "AFCB"

export const ONSET_DB = -40.0; // ToobAmp's RemovePredelay rule
export const ONSET_FLOOR_DB = -60.0;
export const ONSET_RAMP = 30;
export const MINPHASE_NFFT = 65536; // 64 x 1024 taps: keeps the cepstrum from aliasing
export const MINPHASE_FLOOR_DB = -120.0; // magnitude floor under the peak before the log
export const FADE = 0.125; // half-Hann over this share of the taps
export const RESAMPLE_ATTEN_DB = 120.0; // stop band of the resampling filter
export const MAG_ABOVE_DB = -40.0; // magnitude changes are reported for bins above this
export const MAG_BAND: readonly [number, number] = [20.0, 20000.0]; // ... and inside this band, Hz
export const LOUDNESS_NFFT = 16384;
// K-weighted pink noise (20 Hz - 20 kHz) through the cabinet, dB re the same noise
// through a wire: the mean of the 11 stock cabinets under the stock scaling.
export const LOUDNESS_REF_DB = 5.8;

// ---------------------------------------------------------------- types

/** One cabinet: name (up to 12 ASCII characters), linear gain, taps (h[0] first), flags. */
export interface Cab {
  name: string;
  gain: number;
  taps: Float32Array;
  flags: number;
  right?: Float32Array;
  pairToken?: number;
}

/** One step of the preparation: what it did, as text and as numbers. */
export interface ReportStep {
  step: string;
  text: string;
  numbers: Record<string, number | boolean>;
}

export type LoudnessRule = "pink-k" | "energy" | "peak" | "none";

/** Python prepare()'s keyword arguments; the defaults are Python's. */
export interface PrepareOptions {
  taps?: number; // TAPS
  doResample?: boolean; // true
  doTrim?: boolean; // true
  minPhase?: boolean; // true
  fade?: number; // FADE
  loudness?: LoudnessRule; // "pink-k"
  trimDb?: number; // 0
  nfft?: number; // MINPHASE_NFFT
}

/** The response as it stood after a step, for drawing what each step did: "input" (at the
 * file's rate), "resample", "onset", "min phase", "truncate" (the taps before float32); a
 * step that was off repeats the one before. */
export interface Stage {
  step: string;
  h: Float64Array;
}

export interface PrepareResult {
  cab: Cab;
  report: ReportStep[];
  stages: Stage[];
}

export interface WavData {
  samples: Float64Array;
  rate: number;
  channels: number;
  description: string;
}

/** Python describe(): one listing line's worth of numbers (Python's keys). */
export interface CabDescription {
  taps: number;
  gain_db: number;
  energy_db: number;
  peak: number;
  t90: number;
  loudness_db: number;
}

// ---------------------------------------------------------------- Python's formatting

const f64 = new DataView(new ArrayBuffer(8));

/** Python's f"{x:.{digits}f}" (or f"{x:+.{digits}f}" with plus): the exact binary value
 * rounded half to even, "-0.0" for negative zero, "inf" and "nan". */
export function formatFixed(x: number, digits: number, plus = false): string {
  if (Number.isNaN(x)) return (plus ? "+" : "") + "nan";
  const neg = x < 0 || Object.is(x, -0);
  const sign = neg ? "-" : plus ? "+" : "";
  const a = Math.abs(x);
  if (a === Infinity) return sign + "inf";
  f64.setFloat64(0, a);
  const hi = f64.getUint32(0);
  const lo = f64.getUint32(4);
  const biased = (hi >>> 20) & 0x7ff;
  const frac = BigInt(hi & 0xfffff) * 4294967296n + BigInt(lo);
  const mant = biased === 0 ? frac : frac + 4503599627370496n; // 2^52
  const exp = biased === 0 ? -1074 : biased - 1075; // a = mant * 2^exp
  const p10 = 10n ** BigInt(digits);
  let q: bigint;
  if (exp >= 0) {
    q = (mant << BigInt(exp)) * p10;
  } else {
    const num = mant * p10;
    const den = 1n << BigInt(-exp);
    q = num / den;
    const twice = 2n * (num - q * den);
    if (twice > den || (twice === den && (q & 1n) === 1n)) q += 1n;
  }
  let s = q.toString();
  if (digits > 0) {
    s = s.padStart(digits + 1, "0");
    s = s.slice(0, s.length - digits) + "." + s.slice(s.length - digits);
  }
  return sign + s;
}

/** Python's repr() of a string (enough for names and rule names). */
function pyRepr(s: string): string {
  const q = s.includes("'") && !s.includes('"') ? '"' : "'";
  let out = "";
  for (const c of s) {
    const cp = c.codePointAt(0) ?? 0;
    if (c === "\\" || c === q) out += "\\" + c;
    else if (c === "\n") out += "\\n";
    else if (c === "\r") out += "\\r";
    else if (c === "\t") out += "\\t";
    else if (cp < 32 || cp === 127) out += "\\x" + cp.toString(16).padStart(2, "0");
    else out += c;
  }
  return q + out + q;
}

/** Python's round(x) for a float: half to even. */
export function roundHalfEven(x: number): number {
  const f = Math.floor(x);
  const d = x - f;
  if (d > 0.5) return f + 1;
  if (d < 0.5) return f;
  return f % 2 === 0 ? f : f + 1;
}

/** Python's a // b for integers held in doubles. */
function idiv(a: number, b: number): number {
  let q = Math.floor(a / b);
  while (q * b > a) q -= 1;
  while ((q + 1) * b <= a) q += 1;
  return q;
}

function gcd(a: number, b: number): number {
  a = Math.abs(a);
  b = Math.abs(b);
  while (b !== 0) {
    const r = a % b;
    a = b;
    b = r;
  }
  return a;
}

/** Python's 10 ** e for a float e; whole exponents exactly as a correctly rounded pow gives them. */
export function pow10(e: number): number {
  return Number.isInteger(e) && Math.abs(e) <= 400 ? Number(`1e${e}`) : Math.pow(10, e);
}

// ---------------------------------------------------------------- math.fsum

/** CPython's math_fsum: Shewchuk's partials, then the half-even fix-up across them. */
class Fsum {
  p = new Float64Array(32);
  n = 0;
  special = 0;
  infSum = 0;

  reset(): void {
    this.n = 0;
    this.special = 0;
    this.infSum = 0;
  }

  add(x: number): void {
    const xsave = x;
    let p = this.p;
    let i = 0;
    for (let j = 0; j < this.n; j++) {
      let y = p[j];
      if (Math.abs(x) < Math.abs(y)) {
        const t = x;
        x = y;
        y = t;
      }
      const hi = x + y;
      const yr = hi - x;
      const lo = y - yr;
      if (lo !== 0) p[i++] = lo;
      x = hi;
    }
    this.n = i;
    if (x !== 0) {
      if (!Number.isFinite(x)) {
        // a nonfinite x: an intermediate overflow, or a nan or inf among the summands
        if (Number.isFinite(xsave)) throw new RangeError("intermediate overflow in fsum");
        if (xsave === Infinity || xsave === -Infinity) this.infSum += xsave;
        this.special += xsave;
        this.n = 0;
      } else {
        if (this.n >= p.length) {
          const q = new Float64Array(2 * p.length);
          q.set(p);
          this.p = p = q;
        }
        p[this.n++] = x;
      }
    }
  }

  value(): number {
    if (this.special !== 0) {
      if (Number.isNaN(this.infSum)) throw new RangeError("-inf + inf in fsum");
      return this.special;
    }
    const p = this.p;
    let n = this.n;
    let hi = 0.0;
    if (n > 0) {
      let lo = 0.0;
      hi = p[--n];
      // sum_exact(ps, hi) from the top, stop when the sum becomes inexact
      while (n > 0) {
        const x = hi;
        const y = p[--n];
        hi = x + y;
        const yr = hi - x;
        lo = y - yr;
        if (lo !== 0) break;
      }
      // make half-even rounding work across multiple partials
      if (n > 0 && ((lo < 0 && p[n - 1] < 0) || (lo > 0 && p[n - 1] > 0))) {
        const y = lo * 2;
        const x = hi + y;
        const yr = x - hi;
        if (y === yr) hi = x;
      }
    }
    return hi;
  }
}

const acc = new Fsum();

/** math.fsum of xs[start:end]. */
export function fsum(xs: ArrayLike<number>, start = 0, end = xs.length): number {
  acc.reset();
  for (let i = start; i < end; i++) acc.add(xs[i]);
  return acc.value();
}

/** math.fsum(x * x for x in h[start:end]): Python's energy(). */
function energy(h: ArrayLike<number>, start = 0, end = h.length): number {
  acc.reset();
  for (let i = start; i < end; i++) {
    const x = h[i];
    acc.add(x * x);
  }
  return acc.value();
}

/** energy(a - b for a, b in zip(a, b)) over the first n. */
function energyDiff(a: ArrayLike<number>, b: ArrayLike<number>, n: number): number {
  acc.reset();
  for (let i = 0; i < n; i++) {
    const d = a[i] - b[i];
    acc.add(d * d);
  }
  return acc.value();
}

// ---------------------------------------------------------------- small helpers

/** Printable ASCII, blanks squeezed, cut to the LCD's 12 characters. */
export function cleanName(name: string): string {
  let s = "";
  for (const c of String(name)) {
    const cp = c.codePointAt(0) ?? 0;
    s += cp >= 32 && cp < 127 ? c : " ";
  }
  return s
    .split(" ")
    .filter((w) => w !== "")
    .join(" ")
    .slice(0, NAME_LEN)
    .replace(/ +$/, "");
}

function db(x: number, floor = -300.0): number {
  return x > pow10(floor / 20) ? 20 * Math.log10(x) : floor;
}

function dbPower(x: number, floor = -300.0): number {
  return x > pow10(floor / 10) ? 10 * Math.log10(x) : floor;
}

function gainDb(gain: number): number {
  return gain > 0 ? 20 * Math.log10(gain) : -Infinity;
}

function maxAbs(h: ArrayLike<number>): number {
  let m = 0.0;
  for (let i = 0; i < h.length; i++) {
    const a = Math.abs(h[i]);
    if (a > m) m = a;
  }
  return m;
}

/** max(range(len(h)), key=lambda i: abs(h[i])): the first index of the largest |h|. */
function argmaxAbs(h: ArrayLike<number>): number {
  if (h.length === 0) throw new Error("max() arg is an empty sequence");
  let best = 0;
  let m = Math.abs(h[0]);
  for (let i = 1; i < h.length; i++) {
    const a = Math.abs(h[i]);
    if (a > m) {
      m = a;
      best = i;
    }
  }
  return best;
}

/** Length of h without the trailing samples under belowDb of the peak (numerical dust). */
function effectiveLength(h: ArrayLike<number>, belowDb = -160.0): number {
  const lim = maxAbs(h) * pow10(belowDb / 20);
  let n = h.length;
  while (n > 1 && Math.abs(h[n - 1]) <= lim) n -= 1;
  return n;
}

/** Energy centroid in samples: where the response sits in time. */
function centroid(h: ArrayLike<number>): number {
  const e = energy(h);
  if (e === 0) return 0.0;
  acc.reset();
  for (let k = 0; k < h.length; k++) {
    const x = h[k];
    acc.add(k * x * x);
  }
  return acc.value() / e;
}

const f32view = new DataView(new ArrayBuffer(4));

function f32Check(x: number): void {
  if (Number.isFinite(x) && !Number.isFinite(Math.fround(x)))
    throw new RangeError("float too large to pack with f format");
}

/** struct.pack("<f", x) read back as "<I". */
function f32Word(x: number): number {
  f32Check(x);
  f32view.setFloat32(0, x, true);
  return f32view.getUint32(0, true);
}

function f32FromWord(w: number): number {
  f32view.setUint32(0, w >>> 0, true);
  return f32view.getFloat32(0, true);
}

function f32Array(h: ArrayLike<number>): Float32Array {
  const out = new Float32Array(h.length);
  for (let i = 0; i < h.length; i++) {
    f32Check(h[i]);
    out[i] = h[i];
  }
  return out;
}

// ---------------------------------------------------------------- complex magnitude

const SPLIT = 134217729; // 2^27 + 1, Dekker's splitter
const fma3 = new Fsum();
const P400 = 2 ** 400;
const M400 = 2 ** -400;
const P200 = 2 ** 200;
const M200 = 2 ** -200;

/** b * b + c rounded once (a fused multiply-add), b and c finite and not huge. */
function fmaSquare(b: number, c: number): number {
  const p = b * b;
  const t = SPLIT * b;
  const bh = t - (t - b);
  const bl = b - bh;
  const e = bh * bh - p + bh * bl + bl * bh + bl * bl; // exact: b * b = p + e
  fma3.reset();
  fma3.add(c);
  fma3.add(p);
  fma3.add(e);
  return fma3.value();
}

/** abs(complex(re, im)) as CPython gives it: hypot(), which on macOS is
 * sqrt(fma(small, small, big * big)) (checked bit for bit); within an ulp of any libm's. */
function cabs(re: number, im: number): number {
  let a = Math.abs(re);
  let b = Math.abs(im);
  if (a === Infinity || b === Infinity) return Infinity;
  if (Number.isNaN(a) || Number.isNaN(b)) return NaN;
  if (a < b) {
    const t = a;
    a = b;
    b = t;
  }
  if (b === 0) return a;
  let steps = 0;
  while (a > P200) {
    a *= M400;
    b *= M400;
    steps += 1;
  }
  while (a < M200) {
    a *= P400;
    b *= P400;
    steps -= 1;
  }
  let r = Math.sqrt(fmaSquare(b, a * a));
  for (; steps > 0; steps--) r *= P400;
  for (; steps < 0; steps++) r *= M400;
  return r;
}

// ---------------------------------------------------------------- FFT

interface Twiddles {
  re: Float64Array;
  im: Float64Array;
}

const twiddleCache = new Map<number, Twiddles>();

/** cmath.exp(-2j * math.pi * k / n) for k < n / 2, with Python's angle fl(fl(-2 pi k) / n). */
function twiddles(n: number): Twiddles {
  let t = twiddleCache.get(n);
  if (t === undefined) {
    const half = n / 2;
    const re = new Float64Array(half);
    const im = new Float64Array(half);
    if (half > 0) re[0] = 1.0;
    for (let k = 1; k < half; k++) {
      const th = (-2 * Math.PI * k) / n;
      re[k] = Math.cos(th);
      im[k] = Math.sin(th);
    }
    t = { re, im };
    twiddleCache.set(n, t);
  }
  return t;
}

function isPow2(n: number): boolean {
  return Number.isInteger(n) && n >= 1 && n <= 2 ** 30 && (n & (n - 1)) === 0;
}

/** Forward DFT in place, length a power of two. Iterative radix 2; the butterflies and
 * twiddles of irprep's recursive decimation-in-time FFT, in the same arithmetic. */
export function fftInPlace(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  if (im.length !== n) throw new Error("fft: real and imaginary parts differ in length");
  if (!isPow2(n)) throw new Error("fft length must be a power of two");
  if (n === 1) return;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      let t = re[i];
      re[i] = re[j];
      re[j] = t;
      t = im[i];
      im[i] = im[j];
      im[j] = t;
    }
  }
  const tw = twiddles(n);
  const twr = tw.re;
  const twi = tw.im;
  for (let size = 2; size <= n; size <<= 1) {
    const halfSize = size >> 1;
    const step = n / size;
    for (let start = 0; start < n; start += size) {
      for (let k = 0, w = 0; k < halfSize; k++, w += step) {
        const i = start + k;
        const j = i + halfSize;
        const wr = twr[w];
        const wi = twi[w];
        const br = re[j];
        const bi = im[j];
        const tr = wr * br - wi * bi;
        const ti = wr * bi + wi * br;
        const ar = re[i];
        const ai = im[i];
        re[i] = ar + tr;
        im[i] = ai + ti;
        re[j] = ar - tr;
        im[j] = ai - ti;
      }
    }
  }
}

/** Python's ifft: conjugate, forward FFT, conjugate, divide by n. */
function ifftInPlace(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  for (let k = 0; k < n; k++) im[k] = -im[k];
  fftInPlace(re, im);
  for (let k = 0; k < n; k++) {
    re[k] = re[k] / n;
    im[k] = -im[k] / n;
  }
}

/** DFT of h zero-padded to nfft (all nfft bins; Python's spectrum() keeps 0..nfft/2). */
function spectrum(h: ArrayLike<number>, nfft: number): Twiddles {
  if (h.length > nfft) throw new Error("response longer than the FFT");
  const re = new Float64Array(nfft);
  const im = new Float64Array(nfft);
  for (let i = 0; i < h.length; i++) re[i] = h[i];
  fftInPlace(re, im);
  return { re, im };
}

function nextPow2(n: number): number {
  let v = Math.abs(n - 1);
  let bits = 0;
  while (v > 0) {
    bits += 1;
    v = Math.floor(v / 2);
  }
  return 2 ** Math.max(1, bits);
}

/** 20 log10 |H| for bins 0..nfft/2 of h zero-padded to nfft (floor -300 dB). */
export function magnitudeDb(h: ArrayLike<number>, nfft: number): Float64Array {
  const sp = spectrum(h, nfft);
  const out = new Float64Array(Math.floor(nfft / 2) + 1);
  for (let k = 0; k < out.length; k++) out[k] = db(cabs(sp.re[k], sp.im[k]));
  return out;
}

/** (max, rms, frequency of the max in Hz) of |20 log10(|A|/|B|)| over the bins from 20 Hz
 * to 20 kHz where |B| is within aboveDb of its peak. Both at 48 kHz. */
function magnitudeDiff(
  a: ArrayLike<number>,
  b: ArrayLike<number>,
  aboveDb = MAG_ABOVE_DB,
  nfft?: number,
): [number, number, number] {
  const n = nfft || nextPow2(2 * Math.max(a.length, b.length));
  const sa = spectrum(a, n);
  const sb = spectrum(b, n);
  const bins = Math.floor(n / 2) + 1;
  const mb = new Float64Array(bins);
  let peak = 0;
  for (let k = 0; k < bins; k++) {
    mb[k] = cabs(sb.re[k], sb.im[k]);
    if (k === 0 || mb[k] > peak) peak = mb[k];
  }
  const lim = peak * pow10(aboveDb / 20);
  const lo = Math.ceil((MAG_BAND[0] * n) / FS);
  const hi = Math.ceil((MAG_BAND[1] * n) / FS);
  const last = Math.min(hi, Math.floor(n / 2));
  const d: number[] = [];
  let worst = -Infinity;
  let at = 0;
  for (let k = lo; k <= last; k++) {
    if (mb[k] >= lim && mb[k] > 0) {
      const v = Math.abs(db(cabs(sa.re[k], sa.im[k]) / mb[k]));
      d.push(v);
      if (v >= worst) {
        worst = v; // max((v, k)): the largest v, the last k among equals
        at = k;
      }
    }
  }
  if (d.length === 0) return [0.0, 0.0, 0.0];
  acc.reset();
  for (const v of d) acc.add(v * v);
  return [worst, Math.sqrt(acc.value() / d.length), (at * FS) / n];
}

// ---------------------------------------------------------------- WAV

function toBytes(bytes: ArrayBuffer | Uint8Array): Uint8Array {
  return bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
}

function fourcc(d: Uint8Array, off: number): string {
  return String.fromCharCode(d[off], d[off + 1], d[off + 2], d[off + 3]);
}

/** Samples as floats in +-1.0, the rate, the channel count and a description. PCM
 * 8/16/24/32 bit, float 32/64, plain or WAVE_FORMAT_EXTENSIBLE; one channel is taken.
 * Python's read_wav; the errors are its messages without the "{path}: " in front. */
export function readWav(bytes: ArrayBuffer | Uint8Array, channel = 0): WavData {
  const data = toBytes(bytes);
  const len = data.length;
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  if (len < 12 || fourcc(data, 0) !== "RIFF" || fourcc(data, 8) !== "WAVE")
    throw new Error("not a RIFF/WAVE file");
  let fmt: Uint8Array | null = null;
  let body: Uint8Array | null = null;
  let off = 12;
  while (off + 8 <= len) {
    const cid = fourcc(data, off);
    let size = view.getUint32(off + 4, true);
    const start = off + 8;
    if (cid === "data" && (size === 0xffffffff || start + size > len)) size = len - start; // streamed or cut short
    if (cid === "fmt ") {
      fmt = data.subarray(Math.min(start, len), Math.min(start + size, len));
    } else if (cid === "data") {
      body = data.subarray(start, start + size);
      break;
    }
    off = start + size + (size % 2);
  }
  if (fmt === null || body === null || fmt.length < 16) throw new Error("no fmt or data chunk");
  const fv = new DataView(fmt.buffer, fmt.byteOffset, fmt.byteLength);
  let tag = fv.getUint16(0, true);
  const nch = fv.getUint16(2, true);
  const rate = fv.getUint32(4, true);
  const align = fv.getUint16(12, true);
  const bits = fv.getUint16(14, true);
  if (tag === 0xfffe && fmt.length >= 26) tag = fv.getUint16(24, true); // extensible: the real tag starts the sub-format
  if (nch < 1 || rate < 1) throw new Error("bad fmt chunk");
  const width = align ? Math.floor(align / nch) : Math.floor((bits + 7) / 8);
  if (!(Number.isInteger(channel) && channel >= 0 && channel < nch))
    throw new Error(`no channel ${channel} (the file has ${nch})`);
  const stride = width * nch;
  if (stride === 0) throw new Error("integer division or modulo by zero");
  const frames = Math.floor(body.length / stride);
  const bv = new DataView(body.buffer, body.byteOffset, body.byteLength);
  const x = new Float64Array(frames);
  let kind: string;
  if (tag === 3 && (width === 4 || width === 8)) {
    for (let i = 0, o = channel * width; i < frames; i++, o += stride)
      x[i] = width === 4 ? bv.getFloat32(o, true) : bv.getFloat64(o, true);
    kind = `${8 * width}-bit float`;
  } else if (tag === 1 && width >= 1 && width <= 4) {
    for (let i = 0, o = channel * width; i < frames; i++, o += stride) {
      if (width === 1) x[i] = (body[o] - 128) / 128.0;
      else if (width === 2) x[i] = bv.getInt16(o, true) / 32768.0;
      else if (width === 3) x[i] = (((body[o] | (body[o + 1] << 8) | (body[o + 2] << 16)) << 8) >> 8) / 8388608.0;
      else x[i] = bv.getInt32(o, true) / 2147483648.0;
    }
    kind = `${bits}-bit PCM`;
  } else {
    throw new Error(`unsupported WAV format (tag 0x${tag.toString(16)}, ${8 * width} bits)`);
  }
  for (let i = 0; i < frames; i++)
    if (!Number.isFinite(x[i])) throw new Error("the file holds NaN or infinite samples");
  return { samples: x, rate, channels: nch, description: `${rate} Hz, ${kind}, ${nch} channel${nch > 1 ? "s" : ""}` };
}

// ---------------------------------------------------------------- 1. resampling

function besselI0(x: number): number {
  let s = 1.0;
  let t = 1.0;
  let k = 0;
  while (t > 1e-17 * s) {
    k += 1;
    const q = x / (2 * k);
    t *= q * q;
    s += t;
  }
  return s;
}

/** Impulse response x at fsIn -> the same filter at fsOut: Kaiser-windowed sinc evaluated
 * per output phase, cut-off at the lower Nyquist, zero delay, scaled by fsIn / fsOut.
 * (Also the Room IR's resampling to 24 kHz: roomprep.ts.) */
export function resample(
  x: Float64Array,
  fsIn: number,
  fsOut = FS,
  attenDb = RESAMPLE_ATTEN_DB,
): { y: Float64Array; info: { up: number; down: number; taps: number } } {
  if (fsIn === fsOut) return { y: x.slice(), info: { up: 1, down: 1, taps: 0 } };
  if (!Number.isInteger(fsIn) || !Number.isInteger(fsOut))
    throw new TypeError("'float' object cannot be interpreted as an integer");
  const g = gcd(fsIn, fsOut);
  const up = fsOut / g;
  const down = fsIn / g;
  const nyq = 0.5 * Math.min(fsIn, fsOut);
  const fPass = Math.min(20000.0, 0.907 * nyq);
  const width = 2 * (nyq - fPass); // full transition width, Hz
  const half = Math.ceil((attenDb - 7.95) / ((14.36 * width) / fsIn) / 2); // Kaiser's length, input samples
  const beta = 0.1102 * (attenDb - 8.7);
  const i0b = besselI0(beta);
  const fc = (2 * nyq) / fsIn; // cut-off, cycles per input sample x 2
  const scale = fsIn / fsOut;
  const L = 2 * half;
  const rows = new Map<number, Float64Array>();

  const row = (phase: number): Float64Array => {
    // taps for input k0-half+1 .. k0+half
    const r = new Float64Array(L);
    for (let idx = 0, j = -half + 1; j <= half; j++, idx++) {
      const tau = phase / up - j;
      const u = tau / half;
      if (Math.abs(u) >= 1) continue; // 0.0
      const s = tau === 0 ? 1.0 : Math.sin(Math.PI * fc * tau) / (Math.PI * fc * tau);
      r[idx] = (fc * s * besselI0(beta * Math.sqrt(1 - u * u))) / i0b;
    }
    const norm = fsum(r); // unity gain at DC in every phase
    for (let idx = 0; idx < L; idx++) r[idx] = (r[idx] * scale) / norm;
    return r;
  };

  const nx = x.length;
  const nOut = idiv(nx * up + down - 1, down);
  const y = new Float64Array(nOut);
  for (let m = 0; m < nOut; m++) {
    const k0 = idiv(m * down, up);
    const phase = m * down - k0 * up;
    let r = rows.get(phase);
    if (r === undefined) {
      r = row(phase);
      rows.set(phase, r);
    }
    // y[m] = fsum(r[t] * x[k0 + 1 + t - half]), the samples outside x being zero
    // (zero terms leave a correctly rounded sum as it is)
    const base = k0 + 1 - half;
    const t0 = Math.max(0, -base);
    const t1 = Math.min(L, nx - base);
    acc.reset();
    for (let t = t0; t < t1; t++) acc.add(r[t] * x[base + t]);
    y[m] = acc.value();
  }
  return { y, info: { up, down, taps: L } };
}

// ---------------------------------------------------------------- 2. onset

/** [start, onset]: onset = first sample above onDb of the peak; start = where to cut: just
 * after the last sample under floorDb before the onset, at most maxRamp back. */
export function findOnset(
  h: ArrayLike<number>,
  onDb = ONSET_DB,
  floorDb = ONSET_FLOOR_DB,
  maxRamp = ONSET_RAMP,
): [number, number] {
  const peak = maxAbs(h);
  if (peak === 0.0) return [0, 0];
  const on = peak * pow10(onDb / 20);
  const floor = peak * pow10(floorDb / 20);
  let onset = 0;
  while (!(Math.abs(h[onset]) > on)) onset += 1;
  let start = onset;
  while (start > 0 && onset - start < maxRamp && Math.abs(h[start - 1]) >= floor) start -= 1;
  return [start, onset];
}

/** Cut the silence and the time of flight before the onset. */
function trimOnset(h: Float64Array): { h: Float64Array; info: { onset: number; cut: number; ramp: number } } {
  const [start, onset] = findOnset(h);
  const out = h.slice(start);
  const n = onset - start; // samples under onDb kept: ramp them in
  for (let j = 0; j < n; j++) out[j] *= 0.5 * (1 - Math.cos((Math.PI * (j + 1)) / (n + 1)));
  return { h: out, info: { onset, cut: start, ramp: n } };
}

// ---------------------------------------------------------------- 3. minimum phase

const CM_LOG_LARGE_DOUBLE = Math.log(Number.MAX_VALUE / 4);

/** Minimum-phase response with the magnitude response of h (real cepstrum folded onto
 * positive time); h_min has nfft / 2 samples. */
function minimumPhase(
  h: Float64Array,
  nfft = MINPHASE_NFFT,
  floorDb = MINPHASE_FLOOR_DB,
): { h: Float64Array; info: Record<string, number> } {
  if (!isPow2(nfft)) throw new Error("fft length must be a power of two");
  const info: Record<string, number> = { nfft, cut_db: -Infinity };
  const half = nfft / 2;
  if (h.length > half) {
    // too long for the FFT: fade it out
    const keep = half;
    const n = Math.floor(nfft / 16);
    const cut = h.slice(0, keep);
    for (let j = 0; j < n; j++) {
      const c = Math.cos((0.5 * Math.PI * (j + 1)) / (n + 1));
      cut[keep - n + j] *= c * c;
    }
    const err = energy(h, keep) + energyDiff(h, cut, keep);
    info.cut_db = dbPower(err / energy(h));
    h = cut;
  }
  const re = new Float64Array(nfft);
  const im = new Float64Array(nfft);
  re.set(h);
  fftInPlace(re, im);
  const mag = new Float64Array(nfft);
  let peak = 0;
  for (let k = 0; k < nfft; k++) {
    mag[k] = cabs(re[k], im[k]);
    if (k === 0 || mag[k] > peak) peak = mag[k];
  }
  if (peak === 0.0) return { h: new Float64Array(half), info: { ...info, max_db: 0.0, rms_db: 0.0 } };
  const floor = peak * pow10(floorDb / 20);
  // the real cepstrum of log |H|
  for (let k = 0; k < nfft; k++) {
    re[k] = Math.log(mag[k] >= floor ? mag[k] : floor);
    im[k] = 0;
  }
  ifftInPlace(re, im);
  // fold: c[0], 2 c[1..half-1], c[half], zeros
  for (let k = 1; k < half; k++) re[k] = 2 * re[k];
  re.fill(0, half + 1);
  im.fill(0);
  fftInPlace(re, im);
  for (let k = 0; k < nfft; k++) {
    // cmath.exp
    const zr = re[k];
    const zi = im[k];
    if (zr > CM_LOG_LARGE_DOUBLE) {
      const l = Math.exp(zr - 1);
      re[k] = l * Math.cos(zi) * Math.E;
      im[k] = l * Math.sin(zi) * Math.E;
    } else {
      const l = Math.exp(zr);
      re[k] = l * Math.cos(zi);
      im[k] = l * Math.sin(zi);
    }
  }
  ifftInPlace(re, im);
  const hmin = re.slice(0, half);
  // what the conversion left of the magnitude response, measured on the result itself
  re.fill(0);
  re.set(hmin);
  im.fill(0);
  fftInPlace(re, im);
  const lim = peak * pow10(MAG_ABOVE_DB / 20);
  const lo = Math.ceil((MAG_BAND[0] * nfft) / FS);
  const hi = Math.ceil((MAG_BAND[1] * nfft) / FS);
  const d: number[] = [];
  for (let k = lo; k <= hi; k++) if (mag[k] >= lim) d.push(Math.abs(db(cabs(re[k], im[k]) / mag[k])));
  if (d.length === 0) d.push(0.0);
  let mx = d[0];
  for (const v of d) if (v > mx) mx = v;
  info.max_db = mx;
  acc.reset();
  for (const v of d) acc.add(v * v);
  info.rms_db = Math.sqrt(acc.value() / d.length);
  return { h: hmin, info };
}

// ---------------------------------------------------------------- 4. truncation

/** First `taps` samples of h, the last fade x taps of them under a half-Hann window. A
 * response that already fits (under -120 dB beyond the taps) is not faded. */
function truncate(
  h: Float64Array,
  taps = TAPS,
  fade = FADE,
): {
  h: Float64Array;
  info: { taps: number; fade: number; fits: boolean; error_db: number; beyond_db: number };
} {
  const total = energy(h);
  const out = new Float64Array(taps);
  const kept = Math.min(taps, h.length);
  out.set(h.subarray(0, kept));
  const beyond = energy(h, kept);
  const n = beyond > 1e-12 * total ? roundHalfEven(fade * taps) : 0; // under -120 dB: it fits
  for (let j = 0; j < n; j++) {
    let idx = taps - n + j; // a Python list index
    if (idx < 0) idx += taps;
    if (idx < 0 || idx >= taps) throw new RangeError("list index out of range");
    const c = Math.cos((0.5 * Math.PI * (j + 1)) / (n + 1));
    out[idx] *= c * c;
  }
  const err = beyond + energyDiff(h, out, kept);
  return {
    h: out,
    info: {
      taps,
      fade: n,
      fits: n === 0 && beyond <= 1e-12 * total,
      error_db: total !== 0 ? dbPower(err / total) : -Infinity,
      beyond_db: total !== 0 ? dbPower(beyond / total) : -Infinity,
    },
  };
}

// ---------------------------------------------------------------- 5. loudness

// ITU-R BS.1770 K-weighting at 48 kHz: high shelf, then high-pass (b0 b1 b2 a1 a2)
const K_STAGES: readonly (readonly number[])[] = [
  [1.53512485958697, -2.69169618940638, 1.19839281085285, -1.69065929318241, 0.73248077421585],
  [1.0, -2.0, 1.0, -1.99004745483398, 0.99007225036621],
];
const weightCache = new Map<number, Float64Array>();

/** Power weight per bin 0..nfft/2: pink noise (1/f) from 20 Hz to 20 kHz, K-weighted.
 * The complex arithmetic is CPython's (_Py_c_prod, _Py_c_quot) in Python's order. */
function pinkKWeights(nfft: number): Float64Array {
  let w = weightCache.get(nfft);
  if (w === undefined) {
    const half = Math.floor(nfft / 2);
    w = new Float64Array(half + 1);
    for (let k = 1; k <= half; k++) {
      const f = (k * FS) / nfft;
      if (f >= 20.0 && f <= 20000.0) {
        const th = (-2 * Math.PI * k) / nfft;
        const zr = Math.cos(th);
        const zi = Math.sin(th);
        let kw = 1.0;
        for (const [b0, b1, b2, a1, a2] of K_STAGES) {
          // b0 + b1 * z + b2 * z * z
          let tr = b2 * zr;
          let ti = b2 * zi;
          const nr = b0 + b1 * zr + (tr * zr - ti * zi);
          const ni = b1 * zi + (tr * zi + ti * zr);
          // 1 + a1 * z + a2 * z * z
          tr = a2 * zr;
          ti = a2 * zi;
          const dr = 1 + a1 * zr + (tr * zr - ti * zi);
          const di = a1 * zi + (tr * zi + ti * zr);
          // num / den
          let qr: number;
          let qi: number;
          if (Math.abs(dr) >= Math.abs(di)) {
            const ratio = di / dr;
            const denom = dr + di * ratio;
            qr = (nr + ni * ratio) / denom;
            qi = (ni - nr * ratio) / denom;
          } else {
            const ratio = dr / di;
            const denom = dr * ratio + di;
            qr = (nr * ratio + ni) / denom;
            qi = (ni * ratio - nr) / denom;
          }
          const m = cabs(qr, qi);
          kw *= m * m;
        }
        w[k] = kw / f;
      }
    }
    weightCache.set(nfft, w);
  }
  return w;
}

/** Level of K-weighted pink noise (20 Hz - 20 kHz) through the taps, in dB relative to the
 * same noise through a wire (a unit impulse gives 0 dB). */
export function loudnessDb(taps: ArrayLike<number>, nfft?: number): number {
  const n = nfft || Math.max(LOUDNESS_NFFT, nextPow2(2 * taps.length));
  const w = pinkKWeights(n);
  const sp = spectrum(taps, n);
  acc.reset();
  for (let k = 0; k < w.length; k++) {
    const re = sp.re[k];
    const im = sp.im[k];
    acc.add(w[k] * (re * re + im * im));
  }
  const num = acc.value();
  return dbPower(num / fsum(w));
}

/** [linear gain, measured level in dB by the rule's own measure, before the gain]. */
function loudnessGain(taps: Float64Array, rule = "pink-k"): [number, number] {
  if (rule === "pink-k") {
    const level = loudnessDb(taps);
    return [pow10((LOUDNESS_REF_DB - level) / 20), level];
  }
  if (rule === "energy") {
    // unit energy: white-noise level
    const level = dbPower(energy(taps));
    return [pow10(-level / 20), level];
  }
  if (rule === "peak") {
    const level = db(maxAbs(taps));
    return [pow10(-level / 20), level];
  }
  if (rule === "none") return [1.0, 0.0];
  throw new Error(`unknown loudness rule ${pyRepr(rule)}`);
}

// ---------------------------------------------------------------- the whole preparation

/** Samples of an impulse response at fs -> the cabinet, the report (one entry a step, in
 * the order of the steps) and the response after each step. Python's prepare(). */
export function prepare(x: ArrayLike<number>, fs: number, name: string, opts: PrepareOptions = {}): PrepareResult {
  const taps = opts.taps ?? TAPS;
  const doResample = opts.doResample ?? true;
  const doTrim = opts.doTrim ?? true;
  const minPhase = opts.minPhase ?? true;
  const fade = opts.fade ?? FADE;
  const loudness = opts.loudness ?? "pink-k";
  const trimDb = opts.trimDb ?? 0.0;
  const nfft = opts.nfft ?? MINPHASE_NFFT;
  if (!Number.isInteger(taps) || taps < 1) throw new RangeError("the tap count must be a positive whole number");

  let silent = true;
  for (let i = 0; i < x.length && silent; i++) if (x[i] !== 0) silent = false;
  if (x.length === 0 || silent) throw new Error("the impulse response is empty or silent");
  const report: ReportStep[] = [];
  const stages: Stage[] = [];
  const input = Float64Array.from(x);
  let h = input;
  stages.push({ step: "input", h: input });

  if (doResample && fs !== FS) {
    const r = resample(h, fs);
    h = r.y;
    report.push({
      step: "resample",
      text:
        `${fs} -> ${FS} Hz (${r.info.up}/${r.info.down}, Kaiser sinc, ${r.info.taps} taps ` +
        `a phase, -${formatFixed(RESAMPLE_ATTEN_DB, 0)} dB): ${x.length} -> ${h.length} samples`,
      numbers: { ...r.info },
    });
  } else if (fs !== FS) {
    report.push({
      step: "resample",
      text:
        `off: the ${fs} Hz samples are used as if they were ${FS} Hz ` +
        `(the response moves by a factor ${formatFixed(FS / fs, 3)} in frequency)`,
      numbers: {},
    });
  } else {
    report.push({ step: "resample", text: `not needed: the file is at ${FS} Hz`, numbers: {} });
  }
  stages.push({ step: "resample", h });

  const before = { onset: findOnset(h)[1], peak: argmaxAbs(h), centroid: centroid(h) };
  if (doTrim) {
    const r = trimOnset(h);
    h = r.h;
    report.push({
      step: "onset",
      text:
        `at sample ${r.info.onset} (${formatFixed((1000 * r.info.onset) / FS, 2)} ms: first above ` +
        `${formatFixed(ONSET_DB, 0)} dB of the peak); ${r.info.cut} samples cut, ${r.info.ramp}-sample ramp`,
      numbers: { ...r.info },
    });
  } else {
    report.push({
      step: "onset",
      text:
        `off: onset at sample ${before.onset} ` +
        `(${formatFixed((1000 * before.onset) / FS, 2)} ms) left in place`,
      numbers: { onset: before.onset },
    });
  }
  stages.push({ step: "onset", h });

  let flags = 0;
  if (minPhase) {
    const r = minimumPhase(h, nfft);
    h = r.h;
    flags |= FLAG_MINPHASE;
    let text =
      `FFT ${r.info.nfft}, floor ${formatFixed(MINPHASE_FLOOR_DB, 0)} dB: magnitude kept within ` +
      `${formatFixed(r.info.max_db, 3)} dB (rms ${formatFixed(r.info.rms_db, 4)} dB) from 20 Hz to 20 kHz where above ` +
      `${formatFixed(MAG_ABOVE_DB, 0)} dB of the peak`;
    if (r.info.cut_db > -Infinity)
      text += `; input longer than the FFT allows, cut first at a cost of ${formatFixed(r.info.cut_db, 1)} dB`;
    report.push({ step: "min phase", text, numbers: r.info });
  } else {
    report.push({ step: "min phase", text: "off: phase kept as recorded", numbers: {} });
  }
  stages.push({ step: "min phase", h });

  const after = { onset: findOnset(h)[1], peak: argmaxAbs(h), centroid: centroid(h) };
  const moved = {
    onset: before.onset - after.onset,
    peak: before.peak - after.peak,
    centroid: before.centroid - after.centroid,
  };
  report.push({
    step: "delay",
    text:
      `removed: onset ${before.onset} -> ${after.onset} samples ` +
      `(${formatFixed((1000 * moved.onset) / FS, 2)} ms), peak ${before.peak} -> ${after.peak}, ` +
      `energy centroid ${formatFixed((1000 * before.centroid) / FS, 2)} -> ` +
      `${formatFixed((1000 * after.centroid) / FS, 2)} ms`,
    numbers: moved,
  });

  const full = h.subarray(0, Math.max(taps, effectiveLength(h)));
  const t = truncate(full, taps, fade);
  h = t.h;
  const [maxDb, rmsDb, maxAtHz] = magnitudeDiff(h, full);
  const r = { ...t.info, max_db: maxDb, rms_db: rmsDb, max_at_hz: maxAtHz };
  let text: string;
  if (r.fits) {
    text = `${taps} taps: the response fits (under -120 dB beyond them), nothing cut or faded`;
  } else {
    text =
      `${taps} taps, ` +
      (r.fade ? `half-Hann fade over the last ${r.fade}` : "no fade") +
      `: error ${formatFixed(r.error_db, 1)} dB (energy cut off or faded, relative to the whole ` +
      `response; ${formatFixed(r.beyond_db, 1)} dB lay beyond the taps); response changed by at most ` +
      `${formatFixed(r.max_db, 2)} dB (at ${formatFixed(r.max_at_hz, 0)} Hz; rms ${formatFixed(r.rms_db, 3)} dB) ` +
      `where above ${formatFixed(MAG_ABOVE_DB, 0)} dB`;
  }
  report.push({ step: "truncate", text, numbers: r });
  stages.push({ step: "truncate", h });

  const matched = loudnessGain(h, loudness);
  const level = matched[1];
  const gain = matched[0] * pow10(trimDb / 20);
  const what: Record<string, string> = {
    "pink-k":
      `K-weighted pink noise comes out at ${formatFixed(level, 1, true)} dB, ` +
      `reference ${formatFixed(LOUDNESS_REF_DB, 1, true)} dB`,
    energy: `energy ${formatFixed(level, 1, true)} dB, brought to 0 dB`,
    peak: `peak ${formatFixed(level, 1, true)} dB, brought to 0 dB`,
    none: "no matching",
  };
  report.push({
    step: "loudness",
    text:
      `${loudness}: ${what[loudness]}` +
      (trimDb !== 0 ? `, trim ${formatFixed(trimDb, 1, true)} dB` : "") +
      `: gain ${formatFixed(db(gain), 2, true)} dB`,
    numbers: { gain, level_db: level },
  });
  return { cab: { name: cleanName(name), gain, taps: f32Array(h), flags }, report, stages };
}

/** Prepare both channels with one onset cut and one gain, retaining their phase/balance. */
export function prepareStereo(left: ArrayLike<number>, right: ArrayLike<number>, fs: number, name: string, opts: PrepareOptions = {}): PrepareResult {
  if (opts.minPhase) throw new Error("Stereo cabinets preserve phase; disable minimum phase.");
  let hs = [Float64Array.from(left), Float64Array.from(right)];
  if (!left.length || left.length !== right.length || !hs.some(h => h.some(x => x !== 0)))
    throw new Error("A stereo cabinet needs two equally long channels, not both silent.");
  if (!hs.every(h => h.every(Number.isFinite))) throw new Error("The impulse response contains nonfinite samples.");
  const stages: Stage[] = [{ step: "input", h: hs[0] }];
  if ((opts.doResample ?? true) && fs !== FS) hs = hs.map(h => resample(h, fs).y);
  stages.push({ step: "resample", h: hs[0] });
  const envelope = Float64Array.from(hs[0], (x, i) => Math.max(Math.abs(x), Math.abs(hs[1][i])));
  const [cut, onset] = (opts.doTrim ?? true) ? findOnset(envelope) : [0, 0];
  const ramp = onset - cut;
  hs = hs.map(h => h.slice(cut));
  for (const h of hs) for (let j = 0; j < ramp; j++) h[j] *= 0.5 * (1 - Math.cos(Math.PI * (j + 1) / (ramp + 1)));
  stages.push({ step: "onset", h: hs[0] });
  hs = hs.map(h => truncate(h, opts.taps ?? TAPS, opts.fade ?? FADE).h);
  stages.push({ step: "truncate", h: hs[0] });
  if (!hs.some(h => h.some(x => x !== 0))) throw new Error("Both channels are silent within the retained taps.");
  const gain = Math.min(...hs.filter(h => h.some(x => x !== 0)).map(h => loudnessGain(h, opts.loudness ?? "pink-k")[0])) * pow10((opts.trimDb ?? 0) / 20);
  const report: ReportStep[] = [
    { step: "stereo", text: "Original left/right phase and balance retained", numbers: {} },
    { step: "onset", text: `Both channels: ${cut} samples cut, ${ramp}-sample ramp`, numbers: { cut, ramp } },
    { step: "loudness", text: `One gain for both channels: ${formatFixed(db(gain), 2, true)} dB`, numbers: { gain } },
  ];
  return { cab: { name: cleanName(name), gain, taps: f32Array(hs[0]), right: f32Array(hs[1]), flags: 0 }, stages, report };
}

// ---------------------------------------------------------------- words for the DSP

/** One cabinet as words for the DSP (Python cab_record, h[0] first): 0 tap count,
 * 1 gain (float32), 2 flags, 3 zero, 4-15 name, one character a word, padded with
 * spaces; 16.. the taps as float32, zero-padded to `taps`. */
export function cabRecord(cab: Cab, taps = TAPS): Uint32Array {
  if (cab.right) throw new Error("A stereo cabinet needs cabRecords() and two adjacent slots.");
  const n = taps || cab.taps.length;
  const name = cleanName(cab.name).padEnd(NAME_LEN);
  const gainWord = f32Word(cab.gain);
  if (cab.taps.length > n) throw new RangeError(`${pyRepr(cab.name)} has ${cab.taps.length} taps, more than ${n}`);
  const words = new Uint32Array(REC_HEADER + n);
  words[0] = n;
  words[1] = gainWord;
  words[2] = cab.flags;
  words[3] = cab.pairToken ?? 0;
  for (let i = 0; i < NAME_LEN; i++) words[4 + i] = name.charCodeAt(i);
  for (let i = 0; i < cab.taps.length; i++) words[REC_HEADER + i] = f32Word(cab.taps[i]);
  return words;
}

/** The cabinet in a record's words (a cabinet read back from the pedal): the inverse of
 * cabRecord. body[0] tap count, body[1] gain float32 bits, body[2] flags, 4..15 the name,
 * 16.. the taps as float32 bits. */
export function cabFromRecordBody(body: ArrayLike<number>): Cab {
  if (body.length < REC_HEADER) throw new Error("too short for a cabinet record");
  const n = body[0] >>> 0;
  if (body.length < REC_HEADER + n)
    throw new Error(`a cabinet record of ${n} taps needs ${REC_HEADER + n} words, not ${body.length}`);
  let name = "";
  for (let i = 4; i < REC_HEADER; i++) {
    const c = body[i] >>> 0;
    name += c >= 32 && c < 127 ? String.fromCharCode(c) : " ";
  }
  const taps = new Float32Array(n);
  for (let i = 0; i < n; i++) taps[i] = f32FromWord(body[REC_HEADER + i]);
  const cab: Cab = { name: cleanName(name), gain: f32FromWord(body[1]), taps, flags: body[2] >>> 0 };
  if (body[3]) cab.pairToken = body[3] >>> 0;
  return cab;
}

/** Linked records keep the existing flash format. Publish right first, then left. */
export function cabRecords(cab: Cab, pairToken?: number): Uint32Array[] {
  if (!cab.right) return [cabRecord({ ...cab, flags: cab.flags & ~12, pairToken: 0 })];
  if (cab.right.length !== cab.taps.length) throw new Error("Stereo channels need the same tap count.");
  const token = pairToken ?? (crypto.getRandomValues(new Uint32Array(1))[0] || 1);
  if (!Number.isInteger(token) || token < 1 || token > 0xffffffff) throw new Error("Invalid cabinet pair token.");
  return [cab.taps, cab.right].map((taps, side) => cabRecord({
    name: cab.name, gain: cab.gain, taps, flags: (cab.flags & ~12) | (side ? FLAG_RIGHT : FLAG_LEFT), pairToken: token,
  }));
}

/** Join only a complete adjacent pair. A partial upload must never combine unrelated IRs. */
export function joinCabRecords(left: ArrayLike<number>, right: ArrayLike<number>): Cab {
  const l = cabFromRecordBody(left), r = cabFromRecordBody(right);
  if ((l.flags & 12) !== FLAG_LEFT || (r.flags & 12) !== FLAG_RIGHT ||
      !l.pairToken || l.pairToken !== r.pairToken || l.taps.length !== r.taps.length)
    throw new Error("The stereo cabinet pair is incomplete. Upload both channels again.");
  // Files use one common gain; preserve the actual right response if a record was edited.
  if (!(l.gain > 0) || !Number.isFinite(r.gain)) throw new Error("Invalid stereo cabinet gain.");
  return { name: l.name, gain: l.gain, flags: l.flags & ~12, taps: l.taps,
    right: Float32Array.from(r.taps, x => x * r.gain / l.gain) };
}

// ---------------------------------------------------------------- the .afcb format

/** A .afcb file's bytes -> the cabinet (Python read_cab). */
export function readAfcb(bytes: ArrayBuffer | Uint8Array): Cab {
  const data = toBytes(bytes);
  if (data.length < HEADER_SIZE) throw new Error("too short for a cabinet file");
  const v = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const version = v.getUint16(4, true);
  const n = v.getUint16(6, true);
  if (fourcc(data, 0) !== MAGIC || (version !== 1 && version !== 2) || data.length !== HEADER_SIZE + 4 * n * version)
    throw new Error(`not a version-${VERSION} cabinet file`);
  let name = "";
  for (let i = 8; i < 20; i++) name += String.fromCharCode(data[i]); // cleanName blanks what is not ASCII
  const taps = new Float32Array(n);
  for (let i = 0; i < n; i++) taps[i] = v.getFloat32(HEADER_SIZE + 4 * i, true);
  const cab: Cab = { name: cleanName(name), gain: v.getFloat32(20, true), taps, flags: v.getUint32(24, true) };
  if (version === 2) cab.right = Float32Array.from({ length: n }, (_, i) => v.getFloat32(HEADER_SIZE + 4 * (n + i), true));
  return cab;
}

/** The cabinet -> a .afcb file's bytes (Python write_cab): "AFCB", u16 version, u16 taps,
 * 12 bytes name, f32 gain, u32 flags, taps x f32, little-endian. */
export function writeAfcb(cab: Cab): Uint8Array {
  const n = cab.taps.length;
  if (!(n >= 1 && n <= 0xffff)) throw new RangeError("bad tap count");
  const name = cleanName(cab.name).padEnd(NAME_LEN);
  if (!Number.isInteger(cab.flags) || cab.flags < 0 || cab.flags > 0xffffffff)
    throw new RangeError("argument out of range");
  f32Check(cab.gain);
  if (cab.right && cab.right.length !== n) throw new Error("Stereo channels need the same tap count.");
  const out = new Uint8Array(HEADER_SIZE + 4 * n * (cab.right ? 2 : 1));
  const v = new DataView(out.buffer);
  for (let i = 0; i < 4; i++) out[i] = MAGIC.charCodeAt(i);
  v.setUint16(4, cab.right ? 2 : VERSION, true);
  v.setUint16(6, n, true);
  for (let i = 0; i < NAME_LEN; i++) out[8 + i] = name.charCodeAt(i);
  v.setFloat32(20, cab.gain, true);
  v.setUint32(24, cab.flags & ~12, true);
  for (let i = 0; i < n; i++) {
    f32Check(cab.taps[i]);
    v.setFloat32(HEADER_SIZE + 4 * i, cab.taps[i], true);
  }
  if (cab.right) for (let i = 0; i < n; i++) {
    f32Check(cab.right[i]);
    v.setFloat32(HEADER_SIZE + 4 * (n + i), cab.right[i], true);
  }
  return out;
}

/** One listing line's worth of numbers for a cabinet (Python describe). */
export function describe(cab: Cab): CabDescription {
  const taps = cab.taps;
  const e = energy(taps);
  let sum = 0.0;
  let t90 = taps.length;
  for (let k = 0; k < taps.length; k++) {
    const v = taps[k];
    sum += v * v;
    if (sum >= 0.9 * e) {
      t90 = k;
      break;
    }
  }
  const g = gainDb(cab.gain);
  return {
    taps: taps.length,
    gain_db: g,
    energy_db: dbPower(e),
    peak: argmaxAbs(taps),
    t90,
    loudness_db: loudnessDb(taps) + g,
  };
}
