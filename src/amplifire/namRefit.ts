// Shortening a NAM capture's delay by a few samples: the head re-fit of amplifire-nam-15-nam's
// REPORT.md, 3.2 (its prototype: build/work/silence/align.py, nam_delay.py --realign).
//
// A2's last step is linear: 16 taps over the activations' sums (a row a channel), a bias and a
// scale. Everything before it is left as it is; a new head (16 x channels weights and a bias) is
// fitted by least squares so that the model gives now what it gave D samples later:
//     y'[n] ~ y[n + D]
// on synthetic signals (plucked strings, noise, sweeps). Its error is measured on other
// synthetic plucks, which the fit has not seen and which were the strictest of the prototype's
// test signals for every one of the 38 captures it was run on (the owner's playing gave 1 to
// 12 dB less error). D is the largest shift whose error, and every smaller shift's, stays under
// LIMIT_DB on every test signal; 0 when even one sample does not. The bias is then set so that
// the model's output at rest is what it was. The pedal runs the same number of weights in the
// same places: nothing changes on it but those numbers.
//
// A model re-fitted so is marked in its words (markShift): word 10, which says what the file
// gives (bit 0 an input level, bit 1 a loudness), has the shift in bits 2 to 5. The firmware
// reads bit 0 of that word only (DSP 1's fx_nam.asm, 1.3.1 and 1.4.0) and DSP 2 none of it, so
// the pedal keeps and plays the model as any other; the editor reads the mark back
// (models.ts decodeHead) to show that the model was shortened. Only the editor makes the mark:
// tools/nam_model.py, whose words namModel.ts makes word for word, does not know it.

import { A2Run, FS, checkProbe, type NamProbe, type NamTimingResult } from "./namLatency.ts";
import { SHIFT_BIT, SHIFT_MASK } from "./models.ts";
import { HEAD_TAPS, checkWord, split } from "./namModel.ts";

/** The largest shift tried (the prototype's), the error allowed, the fit's ridge. */
export const DMAX = 8;
export const LIMIT_DB = -40;
const RIDGE = 1e-10;

export interface RefitResult {
  /** samples the capture answers sooner by; 0: none could be taken off within LIMIT_DB */
  shift: number;
  /** the worst error on the test signals (ESR in dB) for D = 0, 1, ... up to the first over
   * LIMIT_DB (or DMAX) */
  errorDb: number[];
  /** the model's weights with the new head; the original's when shift is 0 */
  weights: Float64Array;
  /** how far the output at rest moved (in double precision, with the weights as the pedal
   * stores them: floats) */
  restChange: number;
  /** how long it took, in ms */
  ms: number;
}

export type RefitProgress = (done: number, total: number) => void;

/** What the upload dialog asks its worker (namLatency.worker.ts), and what it answers. */
export type NamWorkerRequest = { kind: "measure"; probe: NamProbe } | { kind: "refit"; probe: NamProbe };
export type NamWorkerReply =
  | { kind: "measure"; result: NamTimingResult }
  | { kind: "progress"; done: number; total: number }
  | { kind: "refit"; result: RefitResult }
  | { kind: "refit"; error: string };

// ------------------------------------------------------------------ the signals
/** A plucked string as a magnetic pickup hears it, from rest at sample 0, its peak 1: the modes
 * of an ideal string plucked at `pick` of its length, heard at `pickup`, each decaying faster the
 * higher it is, a little stiff; then the pickup's resonant low-pass (measure.py's pluck(), with
 * each mode made by a two-pole recursion instead of sin and exp: the same to about 1e-12). */
export function pluck(f0: number, n: number, pick = 0.13, pickup = 0.085, t1 = 1.2, fc = 4200, q = 1.6): Float64Array {
  const x = new Float64Array(n);
  for (let k = 1; ; k++) {
    const fk = k * f0 * Math.sqrt(1 + 3e-5 * k * k);
    if (fk > 0.45 * FS) break;
    const amp = (Math.sin(Math.PI * k * pick) * Math.sin(Math.PI * k * pickup)) / k;
    const r = Math.exp(-(1 / t1) * (1 + (k / 12) ** 2) / FS);
    const wk = (2 * Math.PI * fk) / FS;
    const a1 = 2 * r * Math.cos(wk);
    const a2 = r * r;
    let s1 = 0;
    let s0 = amp * r * Math.sin(wk); // sample 1 (sample 0 is 0)
    for (let i = 1; i < n; i++) {
      x[i] += s0;
      const s = a1 * s0 - a2 * s1;
      s1 = s0;
      s0 = s;
    }
  }
  const w0 = (2 * Math.PI * fc) / FS;
  const al = Math.sin(w0) / (2 * q);
  const a0 = 1 + al;
  const b0 = (1 - Math.cos(w0)) / 2 / a0;
  const b1 = (1 - Math.cos(w0)) / a0;
  const b2 = b0;
  const c1 = (-2 * Math.cos(w0)) / a0;
  const c2 = (1 - al) / a0;
  const y = new Float64Array(n);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0, top = 0;
  for (let i = 0; i < n; i++) {
    const v = b0 * x[i] + b1 * x1 + b2 * x2 - c1 * y1 - c2 * y2;
    x2 = x1;
    x1 = x[i];
    y2 = y1;
    y1 = v;
    y[i] = v;
    top = Math.max(top, Math.abs(v));
  }
  for (let i = 0; i < n; i++) y[i] /= top;
  return y;
}

/** A logarithmic sweep from f0 to f1 over n samples. */
export function sweep(n: number, f0 = 40, f1 = 10000): Float64Array {
  const k = Math.log(f1 / f0) / ((n - 1) / FS);
  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) out[i] = Math.sin((2 * Math.PI * f0 * (Math.exp((k * i) / FS) - 1)) / k);
  return out;
}

/** Noise with a guitar's tilt (one pole at 3 kHz), its peak 1, rising from nothing to full and
 * swelling at 3.1 Hz. */
export function noise(n: number, seed: number): Float64Array {
  let st = seed >>> 0;
  const uniform = () => {
    // mulberry32
    st = (st + 0x6d2b79f5) >>> 0;
    let t = st;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return (((t ^ (t >>> 14)) >>> 0) + 0.5) / 4294967296;
  };
  const a = Math.exp((-2 * Math.PI * 3000) / FS);
  const y = new Float64Array(n);
  let s = 0;
  let top = 0;
  for (let i = 0; i < n; i++) {
    const g = Math.sqrt(-2 * Math.log(uniform())) * Math.cos(2 * Math.PI * uniform());
    s = a * s + (1 - a) * g;
    y[i] = s;
    top = Math.max(top, Math.abs(s));
  }
  for (let i = 0; i < n; i++) {
    const rise = i / (n - 1);
    y[i] = (y[i] / top) * rise * rise * (0.6 + 0.4 * Math.sin((2 * Math.PI * 3.1 * i) / FS));
  }
  return y;
}

function scaled(x: Float64Array, g: number, lead = 0): Float64Array {
  const out = new Float64Array(lead + x.length);
  for (let i = 0; i < x.length; i++) out[lead + i] = g * x[i];
  return out;
}

/** What the head is fitted on: plucks at seven pitches and three levels, noise, two sweeps
 * (225,000 samples, 4.7 s). */
export function fitSignals(): Float64Array[] {
  const out: Float64Array[] = [];
  for (const f0 of [82.41, 110.0, 146.83, 196.0, 246.94, 329.63, 440.0]) {
    const p = pluck(f0, 4800);
    for (const level of [0.05, 0.2, 0.6]) out.push(scaled(p, level, 200));
  }
  const s = sweep(36000);
  out.push(scaled(noise(48000, 1), 0.5), scaled(s, 0.03), scaled(s, 0.3));
  return out;
}

/** What it is tested on: other plucks (another place on the string, another pickup), three
 * pitches at two levels (87,600 samples): the prototype's own test plucks. */
export function testSignals(): { name: string; signal: Float64Array }[] {
  const out: { name: string; signal: Float64Array }[] = [];
  for (const f0 of [98, 185, 392]) {
    const p = pluck(f0, 14400, 0.2, 0.12);
    for (const level of [0.1, 0.4]) out.push({ name: `pluck ${f0} Hz x${level}`, signal: scaled(p, level, 200) });
  }
  return out;
}

// ------------------------------------------------------------------ the fit
/**
 * Adds one signal's share to the normal equations A w = B of the fit, for D = 0 .. dmax: the
 * rows are its samples 0 .. N - dmax - 1, the features the head's input (hp, c rows of N + 15:
 * hp[j][n + t] is tap t at sample n) and a 1 for the bias, the targets y[n + D] / scale.
 * A[(j, a), (j', b)] = sum_n hp_j[n + a] hp_j'[n + b] depends on b - a but for the ends, so it
 * is worked out a lag at a time, as one sum moved along (about 8 times as quick as row by row).
 */
export function accumulate(hp: Float64Array, yt: Float64Array, c: number, dmax: number, A: Float64Array, B: Float64Array) {
  const N = yt.length;
  const width = N + HEAD_TAPS - 1;
  const M = N - dmax;
  const nf = c * HEAD_TAPS + 1;
  const T = HEAD_TAPS - 1;
  const nd = dmax + 1;
  const bias = nf - 1;
  for (let j = 0; j < c; j++) {
    const hj = j * width;
    for (let j2 = j; j2 < c; j2++) {
      const h2 = j2 * width;
      for (let delta = j2 === j ? 0 : -T; delta <= T; delta++) {
        const lo = Math.max(0, -delta);
        const hi = T - Math.max(0, delta);
        let s = 0;
        for (let u = lo; u < lo + M; u++) s += hp[hj + u] * hp[h2 + u + delta];
        for (let a = lo; a <= hi; a++) {
          const r = j * HEAD_TAPS + a;
          const q = j2 * HEAD_TAPS + a + delta;
          A[r * nf + q] += s;
          if (r !== q) A[q * nf + r] += s;
          s += hp[hj + a + M] * hp[h2 + a + M + delta] - hp[hj + a] * hp[h2 + a + delta];
        }
      }
    }
    // with the bias
    let s = 0;
    for (let u = 0; u < M; u++) s += hp[hj + u];
    for (let a = 0; a <= T; a++) {
      const r = j * HEAD_TAPS + a;
      A[r * nf + bias] += s;
      A[bias * nf + r] += s;
      s += hp[hj + a + M] - hp[hj + a];
    }
    // with the targets: e = D - a
    for (let e = -T; e <= dmax; e++) {
      const lo = Math.max(0, -e);
      const hi = Math.min(T, dmax - e);
      let s = 0;
      for (let u = lo; u < lo + M; u++) s += hp[hj + u] * yt[u + e];
      for (let a = lo; a <= hi; a++) {
        B[(j * HEAD_TAPS + a) * nd + a + e] += s;
        s += hp[hj + a + M] * yt[a + M + e] - hp[hj + a] * yt[a + e];
      }
    }
  }
  A[bias * nf + bias] += M;
  let s = 0;
  for (let u = 0; u < M; u++) s += yt[u];
  for (let d = 0; d <= dmax; d++) {
    B[bias * nd + d] += s;
    s += yt[d + M] - yt[d];
  }
}

/** Solves A x = B (A symmetric, positive definite: n x n; B: n x m, row-major) in place of B. */
export function solveSpd(A: Float64Array, B: Float64Array, n: number, m: number) {
  const L = Float64Array.from(A);
  for (let j = 0; j < n; j++) {
    let d = L[j * n + j];
    for (let k = 0; k < j; k++) d -= L[j * n + k] * L[j * n + k];
    if (!(d > 0)) throw new Error("The fit could not be solved.");
    d = Math.sqrt(d);
    L[j * n + j] = d;
    for (let i = j + 1; i < n; i++) {
      let v = L[i * n + j];
      for (let k = 0; k < j; k++) v -= L[i * n + k] * L[j * n + k];
      L[i * n + j] = v / d;
    }
  }
  for (let col = 0; col < m; col++) {
    for (let i = 0; i < n; i++) {
      let v = B[i * m + col];
      for (let k = 0; k < i; k++) v -= L[i * n + k] * B[k * m + col];
      B[i * m + col] = v / L[i * n + i];
    }
    for (let i = n - 1; i >= 0; i--) {
      let v = B[i * m + col];
      for (let k = i + 1; k < n; k++) v -= L[k * n + i] * B[k * m + col];
      B[i * m + col] = v / L[i * n + i];
    }
  }
}

export interface Head {
  /** head[j][t], j * HEAD_TAPS + t, as the file has it; floats, as the pedal stores them */
  weights: Float64Array;
  bias: number;
}

/** The fitted heads for D = 0 .. dmax, each with its bias set so that the output at rest is the
 * model's own. */
export function fitHeads(run: A2Run, fit: Float64Array[], dmax = DMAX, progress?: (samples: number) => void): Head[] {
  const { c, w } = run;
  const s = split(c);
  const scale = w[s.scale];
  const nf = c * HEAD_TAPS + 1;
  const nd = dmax + 1;
  const A = new Float64Array(nf * nf);
  const B = new Float64Array(nf * nd);
  for (const sig of fit) {
    const { y, hp } = run.run(sig, true);
    for (let n = 0; n < y.length; n++) y[n] /= scale;
    accumulate(hp!, y, c, dmax, A, B);
    progress?.(sig.length);
  }
  let trace = 0;
  for (let i = 0; i < nf; i++) trace += A[i * nf + i];
  for (let i = 0; i < nf; i++) A[i * nf + i] += (RIDGE * trace) / nf;
  solveSpd(A, B, nf, nd);
  const { hs, y0 } = run.rest;
  const heads: Head[] = [];
  for (let d = 0; d < nd; d++) {
    const weights = new Float64Array(c * HEAD_TAPS);
    for (let i = 0; i < weights.length; i++) weights[i] = Math.fround(B[i * nd + d]);
    let b = y0 / scale;
    for (let j = 0; j < c; j++) for (let t = 0; t < HEAD_TAPS; t++) b -= hs[j] * weights[j * HEAD_TAPS + t];
    heads.push({ weights, bias: Math.fround(b) });
  }
  return heads;
}

/** The error of each head against the model moved by its D, on each test signal: ESR,
 * sum (y' - y_moved)^2 / sum (y_moved - rest)^2, the worst signal's, for D = 0, 1, ... while
 * they stay under `limit` (and the first that does not). */
export function testHeads(run: A2Run, heads: Head[], test: Float64Array[], limit = 10 ** (LIMIT_DB / 10), progress?: (samples: number) => void): number[] {
  const { c, w } = run;
  const s = split(c);
  const scale = w[s.scale];
  const y0 = run.rest.y0;
  const worst = new Array<number>(heads.length).fill(0);
  const outs: { y: Float64Array; hp: Float64Array }[] = [];
  for (const sig of test) {
    const { y, hp } = run.run(sig, true);
    outs.push({ y, hp: hp! });
    progress?.(sig.length);
  }
  for (let d = 0; d < heads.length; d++) {
    const { weights, bias } = heads[d];
    for (const { y, hp } of outs) {
      const N = y.length;
      const width = N + HEAD_TAPS - 1;
      const v = new Float64Array(N - d);
      for (let j = 0; j < c; j++) {
        for (let t = 0; t < HEAD_TAPS; t++) {
          const g = weights[j * HEAD_TAPS + t];
          const o = j * width + t;
          for (let n = 0; n < N - d; n++) v[n] += g * hp[o + n];
        }
      }
      let err = 0;
      let ref = 0;
      for (let n = 0; n < N - d; n++) {
        const e = scale * (bias + v[n]) - y[n + d];
        err += e * e;
        ref += (y[n + d] - y0) ** 2;
      }
      worst[d] = Math.max(worst[d], err / ref);
    }
    if (worst[d] > limit) return worst.slice(0, d + 1);
  }
  return worst;
}

const db = (x: number) => 10 * Math.log10(Math.max(x, 1e-30));

/**
 * The capture re-fitted to answer as many samples sooner as it can within LIMIT_DB on signals
 * the fit did not see (the top of this file has how). `progress` is told the samples run
 * through the model so far and how many there will be.
 */
export function refitNam(probe: NamProbe, progress?: RefitProgress): RefitResult {
  checkProbe(probe);
  const t0 = performance.now();
  const { channels: c, weights } = probe;
  const run = new A2Run(c, weights);
  const fit = fitSignals();
  const test = testSignals().map((x) => x.signal);
  const total = [...fit, ...test].reduce((n, x) => n + x.length, 0);
  let done = 0;
  const step = (n: number) => {
    done += n;
    progress?.(done, total);
  };
  const heads = fitHeads(run, fit, DMAX, step);
  const worst = testHeads(run, heads, test, 10 ** (LIMIT_DB / 10), step);
  if (done < total) progress?.(total, total);
  let shift = 0;
  while (shift + 1 < worst.length && db(worst[shift + 1]) <= LIMIT_DB) shift++;
  const s = split(c);
  let out = weights;
  let restChange = 0;
  if (shift > 0) {
    out = Float64Array.from(weights);
    out.set(heads[shift].weights, s.head);
    out[s.hbias] = heads[shift].bias;
    const before = run.rest.y0;
    const { hs } = run.rest;
    let after = out[s.hbias];
    for (let j = 0; j < c; j++) for (let t = 0; t < HEAD_TAPS; t++) after += hs[j] * out[s.head + j * HEAD_TAPS + t];
    restChange = Math.abs(after * out[s.scale] - before);
  }
  return { shift, errorDb: worst.map(db), weights: out, restChange, ms: performance.now() - t0 };
}

// ------------------------------------------------------------------ the mark
/** A model's words (namModel.ts modelWords) marked as shortened by `shift` samples: bits 2 to 5
 * of word 10, and the check word made again. The words are changed in place and returned. */
export function markShift(words: Uint32Array, shift: number): Uint32Array {
  if (shift < 0 || shift > 15 || !Number.isInteger(shift)) throw new Error(`a shift of ${shift} cannot be marked`);
  words[10] = ((words[10] & ~SHIFT_MASK) | (shift << SHIFT_BIT)) >>> 0;
  words[words.length - 1] = checkWord(words.subarray(0, words.length - 1));
  return words;
}

/** The shift a model's words are marked with (0: none). */
export function shiftOf(words: ArrayLike<number>): number {
  return (words[10] & SHIFT_MASK) >>> SHIFT_BIT;
}
