// How late a NAM capture's sound comes, measured at import (the upload dialog shows it), and the
// model itself in double precision, a block of samples at a time, for that and for the head
// re-fit (namRefit.ts).
//
// What is measured (amplifire-nam-15-nam's REPORT.md, 1 and 3.1; its prototype is
// build/work/silence/nam_delay.py, whose figures tests/amplifire/namDelay.test.ts checks these
// against). Every response is the output less the model's output at rest, for a click at the
// model's own input (its gains left out: they move nothing in time), counted from the sample of
// the click (0 = the same sample):
//   delay    the capture's built-in delay: its response to a small click (0.001) against the
//            minimum-phase response with the same magnitude spectrum; the lag at which the two
//            agree best. It is the delay the capture's tone does not need, and the figure the
//            verdict goes by. Good to a few samples.
//   arrival  for a click at a guitar's level (0.03), the first sample at half its largest value.
//            The low wobble many captures have before their sound does not reach it (it does
//            reach the 5 % the dialog used to show, by hundreds of samples in a late capture).
//   peak     the sample of that response's largest value.

import { DILATION, FULL, HEAD_TAPS, KERNEL, LITE, SLOPE, split, weightCount } from "./namModel.ts";

export const FS = 48000;
/** How far back an A2 model looks: after this many samples a click has left it (6,346). */
export const LOOKBACK = KERNEL.reduce((n, k, i) => n + (k - 1) * DILATION[i], HEAD_TAPS - 1);

export interface NamProbe {
  channels: number;
  weights: Float64Array;
}

export interface NamTiming {
  /** the built-in delay, in samples */
  delay: number;
  /** the first sample at half the largest value, for a click at a guitar's level */
  arrival: number;
  peak: number;
  /** that response, from the click on */
  response: Float32Array;
}

export type NamTimingResult = { timing: NamTiming } | { error: string };

/** The click levels: a small one for the built-in delay, one at a guitar's level for the rest. */
export const SMALL_CLICK = 0.001;
export const GUITAR_CLICK = 0.03;
/** Samples of response looked at (more than LOOKBACK: the response is over by then). */
const SPAN = 8192;

/** Up to this many samples (1 ms) a capture's delay is what a microphone in front of a speaker
 * gives; past LATE_SAMPLES (2 ms) it is a capture trained on recordings that were not lined up
 * (in the 38 files measured: 4 to 33 samples, or 478 to 1,312: nothing in between). */
export const MIC_SAMPLES = 48;
export const LATE_SAMPLES = 96;
/** Air: 343 m/s, so 7.1 mm a sample. */
export const MM_PER_SAMPLE = 343000 / FS;

export function checkProbe({ channels: c, weights }: NamProbe) {
  if ((c !== FULL && c !== LITE) || weights.length !== weightCount(c)) {
    throw new Error("Expected a complete A2-Full or A2-Lite capture.");
  }
}

// ------------------------------------------------------------------ the model
/** The state an A2 model settles to in silence: each layer's input (a constant a channel), the
 * activations' sum and the output. Worked out directly, layer by layer, as a fixed point. */
export function restState(c: number, w: Float64Array): { xs: Float64Array[]; hs: Float64Array; y0: number } {
  const s = split(c);
  let x = new Float64Array(c);
  const xs: Float64Array[] = [];
  const hs = new Float64Array(c);
  const a = new Float64Array(c);
  for (const la of s.layers) {
    xs.push(x);
    for (let i = 0; i < c; i++) {
      let z = w[la.bias + i];
      for (let j = 0; j < c; j++) {
        let sum = 0;
        for (let t = 0; t < la.k; t++) sum += w[la.conv + (i * c + j) * la.k + t];
        z += sum * x[j];
      }
      a[i] = Math.max(z, SLOPE * z);
      hs[i] += a[i];
    }
    const next = new Float64Array(c);
    for (let i = 0; i < c; i++) {
      let v = x[i] + w[la.b1 + i];
      for (let j = 0; j < c; j++) v += w[la.w1 + i * c + j] * a[j];
      next[i] = v;
    }
    x = next;
  }
  let y = w[s.hbias];
  for (let j = 0; j < c; j++) {
    let sum = 0;
    for (let t = 0; t < HEAD_TAPS; t++) sum += w[s.head + j * HEAD_TAPS + t];
    y += sum * hs[j];
  }
  return { xs, hs, y0: y * w[s.scale] };
}

/**
 * An A2 model in double precision, from the state it settles to in silence, a signal at a time.
 * run() gives the model's output and the head's input: the activations' sums, a row a channel
 * with the HEAD_TAPS - 1 samples before the signal in front (hp[j][15 + n] belongs to sample n).
 * The arithmetic is namref.py's (the reference the investigation proved against the pedal's
 * kernel); only the order of the sums differs.
 */
export class A2Run {
  readonly c: number;
  readonly w: Float64Array;
  readonly rest: { xs: Float64Array[]; hs: Float64Array; y0: number };
  private readonly s: ReturnType<typeof split>;
  private readonly L: number;
  private readonly pads: number[];
  private readonly hist: Float64Array[];
  private readonly z: Float64Array;

  constructor(c: number, w: Float64Array, block = 2048) {
    this.c = c;
    this.w = w;
    this.s = split(c);
    this.L = block;
    this.rest = restState(c, w);
    this.pads = KERNEL.map((k, l) => (k - 1) * DILATION[l]);
    this.hist = this.pads.map((p) => new Float64Array(c * (p + block)));
    this.z = new Float64Array(c * block);
  }

  /** The output for `sig` from the settled state; with `features`, also the head's input. */
  run(sig: Float64Array, features = false): { y: Float64Array; hp: Float64Array | null } {
    const { c, w, s, L, pads, hist, z } = this;
    const n = sig.length;
    const width = HEAD_TAPS - 1 + n;
    const hp = new Float64Array(c * width); // the head's input, row j at j * width
    for (let j = 0; j < c; j++) hp.fill(this.rest.hs[j], j * width, j * width + HEAD_TAPS - 1);
    for (let l = 0; l < KERNEL.length; l++) {
      const R = pads[l] + L;
      for (let j = 0; j < c; j++) hist[l].fill(this.rest.xs[l][j], j * R, j * R + pads[l]);
    }
    for (let at = 0; at < n; at += L) {
      const len = Math.min(L, n - at);
      const h0 = hist[0];
      const R0 = pads[0] + L;
      for (let i = 0; i < c; i++) {
        const r = w[s.rech + i];
        const o = i * R0 + pads[0];
        for (let m = 0; m < len; m++) h0[o + m] = r * sig[at + m];
      }
      for (let l = 0; l < KERNEL.length; l++) {
        const la = s.layers[l];
        const k = la.k;
        const d = DILATION[l];
        const P = pads[l];
        const R = P + L;
        const h = hist[l];
        for (let i = 0; i < c; i++) {
          const zi = i * L;
          const b = w[la.bias + i];
          const mix = w[la.mixin + i];
          for (let m = 0; m < len; m++) z[zi + m] = b + mix * sig[at + m];
        }
        if (c === 8) {
          for (let i = 0; i < c; i += 4) {
            for (let t = 0; t < k; t++) conv8x4(z, i * L, h, R, t * d, w, la.conv + i * c * k + t, k, len);
          }
        } else {
          for (let i = 0; i < c; i++) {
            for (let t = 0; t < k; t++) conv(z, i * L, h, R, t * d, w, la.conv + i * c * k + t, k, c, len);
          }
        }
        for (let i = 0; i < c; i++) {
          const zi = i * L;
          // the activation, and its share of the head's input
          const ho = i * width + HEAD_TAPS - 1 + at;
          for (let m = 0; m < len; m++) {
            const v = z[zi + m];
            const a = v < 0 ? SLOPE * v : v;
            z[zi + m] = a;
            hp[ho + m] += a;
          }
        }
        if (l < KERNEL.length - 1) {
          const next = hist[l + 1];
          const P1 = pads[l + 1];
          const R1 = P1 + L;
          for (let i = 0; i < c; i++) mix1x1(next, i * R1 + P1, h, i * R + P, z, L, w, la.w1 + i * c, w[la.b1 + i], c, len);
        }
        // keep the last P samples of the layer's input for the next block
        for (let j = 0; j < c; j++) h.copyWithin(j * R, j * R + len, j * R + len + P);
      }
    }
    const y = new Float64Array(n);
    const hb = w[s.hbias];
    const sc = w[s.scale];
    y.fill(0);
    for (let j = 0; j < c; j++) {
      for (let t = 0; t < HEAD_TAPS; t++) {
        const g = w[s.head + j * HEAD_TAPS + t];
        const o = j * width + t;
        for (let m = 0; m < n; m++) y[m] += g * hp[o + m];
      }
    }
    for (let m = 0; m < n; m++) y[m] = sc * (hb + y[m]);
    return { y, hp: features ? hp : null };
  }
}

/** z[zi + m] += sum_j conv[i][j][t] * x_j[off + m]: the weights at wi, wi + k, ... */
function conv(z: Float64Array, zi: number, h: Float64Array, R: number, off: number, w: Float64Array, wi: number, k: number, c: number, len: number) {
  if (c === 8) {
    const w0 = w[wi], w1 = w[wi + k], w2 = w[wi + 2 * k], w3 = w[wi + 3 * k];
    const w4 = w[wi + 4 * k], w5 = w[wi + 5 * k], w6 = w[wi + 6 * k], w7 = w[wi + 7 * k];
    const x0 = off, x1 = R + off, x2 = 2 * R + off, x3 = 3 * R + off;
    const x4 = 4 * R + off, x5 = 5 * R + off, x6 = 6 * R + off, x7 = 7 * R + off;
    for (let m = 0; m < len; m++) {
      z[zi + m] +=
        w0 * h[x0 + m] + w1 * h[x1 + m] + w2 * h[x2 + m] + w3 * h[x3 + m] +
        w4 * h[x4 + m] + w5 * h[x5 + m] + w6 * h[x6 + m] + w7 * h[x7 + m];
    }
  } else if (c === 3) {
    const w0 = w[wi], w1 = w[wi + k], w2 = w[wi + 2 * k];
    const x0 = off, x1 = R + off, x2 = 2 * R + off;
    for (let m = 0; m < len; m++) z[zi + m] += w0 * h[x0 + m] + w1 * h[x1 + m] + w2 * h[x2 + m];
  } else {
    for (let j = 0; j < c; j++) {
      const g = w[wi + j * k];
      const xo = j * R + off;
      for (let m = 0; m < len; m++) z[zi + m] += g * h[xo + m];
    }
  }
}

/** conv() for 8 channels and four outputs at once (i to i + 3: z rows zi, zi + L, ...), each
 * input sample read once for all four: the model runs about 1.5 times as fast as one by one. */
function conv8x4(z: Float64Array, zi: number, h: Float64Array, R: number, off: number, w: Float64Array, wi: number, k: number, len: number) {
  const L = z.length >> 3;
  const K = 8 * k;
  const a0 = w[wi], a1 = w[wi + k], a2 = w[wi + 2 * k], a3 = w[wi + 3 * k];
  const a4 = w[wi + 4 * k], a5 = w[wi + 5 * k], a6 = w[wi + 6 * k], a7 = w[wi + 7 * k];
  let o = wi + K;
  const b0 = w[o], b1 = w[o + k], b2 = w[o + 2 * k], b3 = w[o + 3 * k];
  const b4 = w[o + 4 * k], b5 = w[o + 5 * k], b6 = w[o + 6 * k], b7 = w[o + 7 * k];
  o += K;
  const c0 = w[o], c1 = w[o + k], c2 = w[o + 2 * k], c3 = w[o + 3 * k];
  const c4 = w[o + 4 * k], c5 = w[o + 5 * k], c6 = w[o + 6 * k], c7 = w[o + 7 * k];
  o += K;
  const d0 = w[o], d1 = w[o + k], d2 = w[o + 2 * k], d3 = w[o + 3 * k];
  const d4 = w[o + 4 * k], d5 = w[o + 5 * k], d6 = w[o + 6 * k], d7 = w[o + 7 * k];
  const x0 = off, x1 = R + off, x2 = 2 * R + off, x3 = 3 * R + off;
  const x4 = 4 * R + off, x5 = 5 * R + off, x6 = 6 * R + off, x7 = 7 * R + off;
  const z1 = zi + L, z2 = zi + 2 * L, z3 = zi + 3 * L;
  for (let m = 0; m < len; m++) {
    const v0 = h[x0 + m], v1 = h[x1 + m], v2 = h[x2 + m], v3 = h[x3 + m];
    const v4 = h[x4 + m], v5 = h[x5 + m], v6 = h[x6 + m], v7 = h[x7 + m];
    z[zi + m] += a0 * v0 + a1 * v1 + a2 * v2 + a3 * v3 + a4 * v4 + a5 * v5 + a6 * v6 + a7 * v7;
    z[z1 + m] += b0 * v0 + b1 * v1 + b2 * v2 + b3 * v3 + b4 * v4 + b5 * v5 + b6 * v6 + b7 * v7;
    z[z2 + m] += c0 * v0 + c1 * v1 + c2 * v2 + c3 * v3 + c4 * v4 + c5 * v5 + c6 * v6 + c7 * v7;
    z[z3 + m] += d0 * v0 + d1 * v1 + d2 * v2 + d3 * v3 + d4 * v4 + d5 * v5 + d6 * v6 + d7 * v7;
  }
}

/** The next layer's input: out[oo + m] = x[xo + m] + b + sum_j w1[i][j] a_j[m]. */
function mix1x1(out: Float64Array, oo: number, x: Float64Array, xo: number, a: Float64Array, L: number, w: Float64Array, wi: number, b: number, c: number, len: number) {
  if (c === 8) {
    const w0 = w[wi], w1 = w[wi + 1], w2 = w[wi + 2], w3 = w[wi + 3];
    const w4 = w[wi + 4], w5 = w[wi + 5], w6 = w[wi + 6], w7 = w[wi + 7];
    for (let m = 0; m < len; m++) {
      out[oo + m] = x[xo + m] + b +
        w0 * a[m] + w1 * a[L + m] + w2 * a[2 * L + m] + w3 * a[3 * L + m] +
        w4 * a[4 * L + m] + w5 * a[5 * L + m] + w6 * a[6 * L + m] + w7 * a[7 * L + m];
    }
  } else if (c === 3) {
    const w0 = w[wi], w1 = w[wi + 1], w2 = w[wi + 2];
    for (let m = 0; m < len; m++) out[oo + m] = x[xo + m] + b + w0 * a[m] + w1 * a[L + m] + w2 * a[2 * L + m];
  } else {
    for (let m = 0; m < len; m++) out[oo + m] = x[xo + m] + b;
    for (let j = 0; j < c; j++) {
      const g = w[wi + j];
      for (let m = 0; m < len; m++) out[oo + m] += g * a[j * L + m];
    }
  }
}

// ------------------------------------------------------------------ the measure
const twiddles = new Map<number, { cos: Float64Array; sin: Float64Array; rev: Uint32Array }>();

/** An FFT in place (re, im: a power of two long); `inverse`: the inverse, scaled by 1 / n. */
export function fft(re: Float64Array, im: Float64Array, inverse = false) {
  const n = re.length;
  let tw = twiddles.get(n);
  if (!tw) {
    const cos = new Float64Array(n / 2);
    const sin = new Float64Array(n / 2);
    for (let k = 0; k < n / 2; k++) {
      cos[k] = Math.cos((2 * Math.PI * k) / n);
      sin[k] = Math.sin((2 * Math.PI * k) / n);
    }
    const rev = new Uint32Array(n);
    const bits = Math.log2(n);
    for (let i = 0; i < n; i++) {
      let r = 0;
      for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b);
      rev[i] = r;
    }
    tw = { cos, sin, rev };
    twiddles.set(n, tw);
  }
  for (let i = 0; i < n; i++) {
    const j = tw.rev[i];
    if (j > i) {
      let t = re[i];
      re[i] = re[j];
      re[j] = t;
      t = im[i];
      im[i] = im[j];
      im[j] = t;
    }
  }
  const sign = inverse ? 1 : -1;
  for (let size = 2; size <= n; size <<= 1) {
    const half = size >> 1;
    const step = n / size;
    for (let start = 0; start < n; start += size) {
      for (let k = 0; k < half; k++) {
        const c = tw.cos[k * step];
        const s = sign * tw.sin[k * step];
        const a = start + k;
        const b = a + half;
        const xr = re[b] * c - im[b] * s;
        const xi = re[b] * s + im[b] * c;
        re[b] = re[a] - xr;
        im[b] = im[a] - xi;
        re[a] += xr;
        im[a] += xi;
      }
    }
  }
  if (inverse) {
    for (let i = 0; i < n; i++) {
      re[i] /= n;
      im[i] /= n;
    }
  }
}

/** The minimum-phase response with the magnitude spectrum of h (through the real cepstrum, over
 * `nfft` points), as long as h. */
export function minPhase(h: Float64Array, nfft = 1 << 16): Float64Array {
  const re = new Float64Array(nfft);
  const im = new Float64Array(nfft);
  re.set(h.subarray(0, nfft));
  fft(re, im);
  let top = 0;
  for (let k = 0; k < nfft; k++) {
    re[k] = Math.hypot(re[k], im[k]);
    top = Math.max(top, re[k]);
  }
  const floor = top * 1e-7;
  for (let k = 0; k < nfft; k++) {
    re[k] = Math.log(Math.max(re[k], floor));
    im[k] = 0;
  }
  fft(re, im, true); // the cepstrum (real: log |H| is real and even)
  for (let k = 0; k < nfft; k++) {
    im[k] = 0;
    if (k > nfft / 2) re[k] = 0;
    else if (k > 0 && k < nfft / 2) re[k] *= 2;
  }
  fft(re, im);
  for (let k = 0; k < nfft; k++) {
    const m = Math.exp(re[k]);
    const p = im[k];
    re[k] = m * Math.cos(p);
    im[k] = m * Math.sin(p);
  }
  fft(re, im, true);
  return re.slice(0, h.length);
}

/** The built-in delay of a response h: the lag at which h agrees best with its minimum-phase
 * counterpart (the largest |cross-correlation| over lags 0 to h.length - 1). */
export function builtInDelay(h: Float64Array): number {
  const mp = minPhase(h);
  const n = h.length;
  let size = 1;
  while (size < 2 * n) size <<= 1;
  const ar = new Float64Array(size);
  const ai = new Float64Array(size);
  const br = new Float64Array(size);
  const bi = new Float64Array(size);
  ar.set(h);
  br.set(mp);
  fft(ar, ai);
  fft(br, bi);
  for (let k = 0; k < size; k++) {
    // h's spectrum times the conjugate of mp's
    const r = ar[k] * br[k] + ai[k] * bi[k];
    const i = ai[k] * br[k] - ar[k] * bi[k];
    ar[k] = r;
    ai[k] = i;
  }
  fft(ar, ai, true);
  let lag = 0;
  for (let k = 1; k < n; k++) if (Math.abs(ar[k]) > Math.abs(ar[lag])) lag = k;
  return lag;
}

/** The model's response to a click of `level` at its own input, from rest, less its output at
 * rest, SPAN samples long. */
export function clickResponse(run: A2Run, level: number): Float64Array {
  const x = new Float64Array(SPAN);
  x[0] = level;
  const { y } = run.run(x);
  const y0 = run.rest.y0;
  for (let n = 0; n < SPAN; n++) {
    y[n] -= y0;
    if (!Number.isFinite(y[n])) throw new Error("The capture produced an invalid response.");
  }
  return y;
}

/** How late the capture's sound comes: its built-in delay, the arrival and peak of its response
 * at a guitar's level, and that response (the top of this file says what each is). */
export function measureNamTiming(probe: NamProbe): NamTiming {
  checkProbe(probe);
  const run = new A2Run(probe.channels, probe.weights);
  const small = clickResponse(run, SMALL_CLICK);
  const d = clickResponse(run, GUITAR_CLICK);
  let peak = 0;
  for (let n = 1; n < SPAN; n++) if (Math.abs(d[n]) > Math.abs(d[peak])) peak = n;
  const top = Math.abs(d[peak]);
  let smallTop = 0;
  for (let n = 0; n < SPAN; n++) smallTop = Math.max(smallTop, Math.abs(small[n]));
  if (top < 1e-9 || smallTop < 1e-12) throw new Error("The capture was too quiet to measure.");
  for (let n = 0; n < SPAN; n++) small[n] /= SMALL_CLICK;
  const arrival = d.findIndex((v) => Math.abs(v) > 0.5 * top);
  return { delay: builtInDelay(small), arrival, peak, response: Float32Array.from(d.subarray(0, LOOKBACK + 1)) };
}

/** What a capture's built-in delay is, for the dialog: "mic" (what a microphone in front of a
 * speaker gives), "long" (more than a close microphone) or "late" (not lined up). */
export function delayKind(samples: number): "mic" | "long" | "late" {
  return samples <= MIC_SAMPLES ? "mic" : samples <= LATE_SAMPLES ? "long" : "late";
}
