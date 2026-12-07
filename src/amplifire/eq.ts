// The pedal's equalisers as the pedal computes them: each band's sections designed with the
// firmware's own formulas, and the exact response of those digital filters at 48 kHz.
//
// The filter is the firmware's state-variable section (src/dsp1/fxlib_filt.asm): with g, the
// damping k and a mix (m0, m1, m2) of input, band-pass and low-pass it is the bilinear
// transform of m0 + (m1 s + m2) / (s^2 + k s + 1) at s = j tan(pi f / fs) / g. The designs
// are those of src/dsp1/fxlib_eq.asm, ported from its C twin ref/common/fxlib_eq.c
// operation for operation, in doubles: the plain ones (the analog prototype, exact at the
// corner) and the matched ones (Vicanek: the analog magnitude kept up to the Nyquist
// frequency), which the library uses from 1 kHz up. Which band takes which design, and that
// a flat band has no section at all, is the blocks' engine (ref/fx_eq/fx_eq.c).
// tests/amplifire/eq.test.ts holds this against responses computed from the C twins.

import type { BandMark, BandType, Schema, SchemaParam } from "./schema.ts";

const FS = 48000;
const FMAX = 22000;
const QMIN = 0.025;
const BUTTER = Math.SQRT1_2;
const MATCH_FMIN = 1000;
const MATCH_QMIN = 0.1;
const MATCH_QMAX = 30;
/** tan(pi f / fs) at 0.1 Hz: a first-order section's k = g + 1/g has no f = 0. */
const G1MIN = 6.5e-6;

/** One state-variable section. */
export interface Section {
  g: number;
  k: number;
  m0: number;
  m1: number;
  m2: number;
}

export type FilterType = "lowpass" | "highpass" | "bell" | "lowshelf" | "highshelf";

const clampF = (f: number) => Math.min(Math.max(f, 0), FMAX);
const clampQ = (q: number) => Math.min(Math.max(q, MATCH_QMIN), MATCH_QMAX);
/** The firmware's root: 0 for what is not positive. */
const sqrt0 = (x: number) => (x <= 0 ? 0 : Math.sqrt(x));
const db2lin = (db: number) => Math.pow(10, db / 20);

/** The mixes of the two cuts: low-pass (0, 0, 1), high-pass (1, -k, -1). */
const cutMix = (type: FilterType, g: number, k: number): Section =>
  type === "highpass" ? { g, k, m0: 1, m1: -k, m2: -1 } : { g, k, m0: 0, m1: 0, m2: 1 };

/** fxlib_eq_svf: the plain design. */
function plain(type: FilterType, f: number, q: number, gainDb = 0): Section {
  q = Math.max(q, QMIN);
  const g = Math.tan((clampF(f) * Math.PI) / FS);
  if (type === "bell") {
    const A = db2lin(0.5 * gainDb);
    const qa = q * A;
    return { g, k: 1 / qa, m0: 1, m1: (A * A - 1) / qa, m2: 0 };
  }
  if (type === "lowshelf") {
    const A = db2lin(0.5 * gainDb);
    return { g: g / Math.sqrt(A), k: 1 / q, m0: 1, m1: (A - 1) / q, m2: A * A - 1 };
  }
  if (type === "highshelf") {
    const A = db2lin(0.5 * gainDb);
    return { g: g * Math.sqrt(A), k: 1 / q, m0: A * A, m1: ((1 - A) / q) * A, m2: 1 - A * A };
  }
  return cutMix(type, g, 1 / q);
}

/** eq_map: a section from six sums of a biquad's coefficients (its gain at DC, the
 * numerator at the Nyquist frequency, b0 - b2, and the same three of the denominator). */
function fromSums(dc: number, nyn: number, dn: number, dcd: number, nyd: number, dd: number): Section {
  const rn = 1 / nyd;
  const g = sqrt0(dcd * rn);
  const h = (1 / g) * (rn + rn);
  const k = dd * h;
  const m0 = nyn * rn;
  return { g, k, m0, m1: dn * h - k * m0, m2: dc - m0 };
}

/** eq_vic: what every matched design works with, from the prototype's poles
 * s^2 + 2 beta s + alpha taken to the z plane by impulse invariance. */
function vicanek(w0: number, w: number, beta: number, alpha: number) {
  const s = Math.sin(0.5 * w0);
  const p1 = s * s;
  const p0 = 1 - p1;
  const p2 = 4 * p0 * p1;
  const e = Math.exp(-(beta * w));
  const d = beta * beta;
  let P: number, a1: number, a2: number, f1: number, f2: number;
  if (d <= alpha) {
    const th = sqrt0(alpha - d) * w;
    const h = Math.sin(0.5 * th) ** 2;
    const t = (1 - e) ** 2;
    const e4 = 4 * e;
    P = t + e4 * h;
    a1 = e4 * h - (e + e);
    a2 = e * e;
    f1 = t + e4 * Math.sin(0.5 * (w0 - th)) ** 2;
    f2 = t + e4 * Math.sin(0.5 * (w0 + th)) ** 2;
  } else {
    const ei = Math.exp(sqrt0(d - alpha) * w);
    const r1 = e * ei;
    const r2 = e / ei;
    P = (1 - r1) * (1 - r2);
    a1 = -(r1 + r2);
    a2 = r1 * r2;
    f1 = (1 - r1) ** 2 + 4 * r1 * p1;
    f2 = (1 - r2) ** 2 + 4 * r2 * p1;
  }
  const N = 1 - a1 + a2;
  return { p0, p1, p2, P, N, A0: P * P, A1: N * N, A2: -4 * a2, R: f1 * f2, a2 };
}

/** eq_vic_finish: `sign` negative turns the design upside down (a cut from its boost). */
function finish(v: ReturnType<typeof vicanek>, sign: number, dc: number, sB0: number, sB1: number, B2: number): Section {
  const W = 0.5 * (sB0 + sB1);
  const S = sqrt0(W * W + B2);
  return sign < 0 ? fromSums(dc, v.N, 1 - v.a2, sB0, sB1, S) : fromSums(dc, sB1, S, v.P, v.N, 1 - v.a2);
}

function matchedCut(type: FilterType, f: number, q: number): Section {
  q = clampQ(q);
  const w0 = (f * 2 * Math.PI) / FS;
  const v = vicanek(w0, w0, 0.5 / q, 1);
  if (type === "highpass") return fromSums(0, (sqrt0(v.R) * q) / v.p1, 0, v.P, v.N, 1 - v.a2);
  const sB1 = sqrt0((v.R * (q * q) - v.A0 * v.p0) / v.p1);
  return fromSums(1, sB1, 0.5 * (v.P + sB1), v.P, v.N, 1 - v.a2);
}

function matchedBell(f: number, q: number, gainDb: number): Section {
  const w0 = (f * 2 * Math.PI) / FS;
  const Ab = db2lin(0.5 * Math.abs(gainDb));
  const G2 = Ab ** 4;
  const v = vicanek(w0, w0, 0.5 / clampQ(q * Ab), 1);
  const t = 4 * (v.p0 - v.p1);
  const R2 = (v.A1 - v.A0 + t * v.A2) * G2;
  const B2 = (v.R * G2 - R2 * v.p1 - v.A0) / (4 * v.p1 * v.p1);
  const B1 = R2 + v.A0 - t * B2;
  return finish(v, gainDb, 1, v.P, Math.sqrt(Math.max(B1, 1e-20)), B2);
}

/** The low shelf is designed as the boost, the high shelf as the cut; the other is the
 * inverse. Besides DC and f the magnitude is matched near the Nyquist frequency. */
function matchedShelf(type: FilterType, f: number, q: number, gainDb: number): Section {
  q = clampQ(q);
  const low = type === "lowshelf";
  const Ab = db2lin(0.5 * Math.abs(gainDb));
  const rA = 1 / Ab;
  const sA = Math.sqrt(Ab);
  const f0 = FS / f;
  const w0 = (f * 2 * Math.PI) / FS;
  const g = low ? Ab * Ab : rA * rA;
  const dc = low ? (gainDb < 0 ? rA * rA : g) : 1;
  const beta = low ? sA * (0.5 / q) : 0.5 / (sA * q);
  const alpha = low ? Ab : rA;
  const wN2 = ((low ? 0.5 : 0.49) * f0) ** 2;
  const C = (beta * f0) ** 2;
  const n1 = (alpha - wN2) ** 2 + C;
  const n2 = (1 - alpha * wN2) ** 2 + C;
  const G2 = g * (low ? n1 / n2 : n2 / n1);
  const v = vicanek(w0, low ? w0 * rA : w0, beta, alpha);
  const sB0 = low ? v.P * g : v.P;
  const B0 = low ? sB0 * sB0 : v.A0;
  const B2 = (v.R * g - B0 * v.p0 - v.A1 * G2 * v.p1) / v.p2;
  return finish(v, low ? gainDb : -gainDb, dc, sB0, v.N * Math.sqrt(G2), B2);
}

/** fxlib_eq_svf_m: the matched design; below 1 kHz it is the plain one. */
function matched(type: FilterType, f: number, q: number, gainDb = 0): Section {
  f = clampF(f);
  if (f < MATCH_FMIN) return plain(type, f, q, gainDb);
  q = Math.max(q, QMIN);
  if (type === "bell") return matchedBell(f, q, gainDb);
  if (type === "lowshelf" || type === "highshelf") return matchedShelf(type, f, q, gainDb);
  return matchedCut(type, f, q);
}

/** A first-order low-pass or high-pass as one section (fxlib_eq_first). */
function firstOrder(type: FilterType, f: number, isMatched: boolean): Section {
  if (!isMatched) {
    const g = Math.sqrt(Math.max(Math.tan((f * Math.PI) / FS), G1MIN));
    const k = g + 1 / g;
    return type === "highpass" ? { g, k, m0: 1, m1: -g, m2: -1 } : { g, k, m0: 0, m1: g, m2: 1 };
  }
  const w0 = (f * 2 * Math.PI) / FS;
  const p = Math.exp(-w0);
  const p1 = Math.sin(0.5 * w0) ** 2;
  const S = 1 - p;
  const t = S * S;
  if (type === "highpass") {
    const c = sqrt0((t + 4 * p * p1) / (8 * p1));
    return fromSums(0, c + c, c, S, 1 + p, 1);
  }
  const nyn = sqrt0(p + p + (t - t / (p1 + p1)));
  return fromSums(1, nyn, 0.5 * (S + nyn), S, 1 + p, 1);
}

/** fxlib_eq_cut: a Butterworth cut of order 1 to 8 (6 to 48 dB an octave) as its sections,
 * for an odd order a first-order one first, then the second-order ones from the lowest Q. */
function cut(type: "lowpass" | "highpass", order: number, f: number, isMatched: boolean, q = BUTTER): Section[] {
  f = clampF(f);
  q = Math.max(q, QMIN);
  order = Math.min(8, Math.max(1, order));
  isMatched = isMatched && f >= MATCH_FMIN;
  const odd = order & 1;
  const pairs = order >> 1;
  const out: Section[] = [];
  if (odd) out.push(firstOrder(type, f, isMatched));
  for (let j = 0; j < pairs; j++) {
    // the damping of this section of the Butterworth cut; the sharpest takes the resonance
    let k = 2 * Math.cos(odd ? ((j + 1) * Math.PI) / order : ((2 * j + 1) * Math.PI) / (2 * order));
    if (j === pairs - 1) k /= q * Math.SQRT2;
    out.push(isMatched ? matchedCut(type, f, 1 / k) : cutMix(type, Math.tan((f * Math.PI) / FS), k));
  }
  return out;
}

/** The response of sections in series, times `gain`, in dB at the frequencies given. */
export function sectionsDb(sections: Section[], freqs: ArrayLike<number>, gain = 1): Float64Array {
  const out = new Float64Array(freqs.length);
  const level = 20 * Math.log10(gain);
  for (let i = 0; i < freqs.length; i++) {
    const t = Math.tan((Math.PI * freqs[i]) / FS);
    let power = 1;
    for (const c of sections) {
      const x = t / c.g;
      const dr = 1 - x * x;
      const di = c.k * x;
      const nr = c.m0 * dr + c.m2;
      const ni = c.m0 * di + c.m1 * x;
      power *= (nr * nr + ni * ni) / (dr * dr + di * di);
    }
    out[i] = 10 * Math.log10(power) + level;
  }
  return out;
}

// ------------------------------------------------------------------ an equaliser block's bands

/** A band of an equaliser block with its parameters found. */
export interface Band {
  type: BandType;
  name: string;
  design: "plain" | "matched" | "";
  freq?: SchemaParam;
  gain?: SchemaParam;
  q?: SchemaParam;
  slope?: SchemaParam;
}

/** The bands whose parameters the schema has (a band needs what its type is made of). */
export function resolveBands(schema: Schema, marks: BandMark[]): Band[] {
  const out: Band[] = [];
  for (const m of marks) {
    const b: Band = {
      type: m.type,
      name: m.name,
      design: m.design,
      freq: schema.param(m.freq),
      gain: schema.param(m.gain),
      q: schema.param(m.q),
      slope: schema.param(m.slope),
    };
    const cutBand = b.type === "lowcut" || b.type === "highcut";
    if (b.type === "level" ? b.gain : b.freq && (cutBand ? b.slope : b.gain)) out.push(b);
  }
  return out;
}

export const value = (p: SchemaParam | undefined, values: ArrayLike<number>, fallback = 0) =>
  p ? values[p.index] * p.step : fallback;

/** The sections the block runs for this band: none while it is flat (a gain of exactly
 * 0 dB, a cut that is off). A slope's raw value is the cut's order. */
function bandSections(b: Band, values: ArrayLike<number>): Section[] {
  if (b.type === "level") return [];
  const f = value(b.freq, values);
  if (b.type === "lowcut" || b.type === "highcut") {
    const order = values[b.slope!.index];
    return order > 0 ? cut(b.type === "lowcut" ? "highpass" : "lowpass", order, f, b.design === "matched") : [];
  }
  if (values[b.gain!.index] === 0) return [];
  const q = b.type === "bell" && b.q ? value(b.q, values) : BUTTER;
  return [(b.design === "matched" ? matched : plain)(b.type, f, q, value(b.gain, values))];
}

/** One band's response in dB (a level band: its gain). */
export function bandDb(b: Band, values: ArrayLike<number>, freqs: ArrayLike<number>): Float64Array {
  return b.type === "level" ? new Float64Array(freqs.length).fill(value(b.gain, values)) : sectionsDb(bandSections(b, values), freqs);
}

/** The whole equaliser's response in dB. */
export function curveDb(bands: Band[], values: ArrayLike<number>, freqs: ArrayLike<number>): Float64Array {
  const out = new Float64Array(freqs.length);
  for (const b of bands) {
    const d = bandDb(b, values, freqs);
    for (let i = 0; i < out.length; i++) out[i] += d[i];
  }
  return out;
}

/** Log-spaced frequencies from lo to hi. */
export function logFreqs(n: number, lo = 20, hi = 20000): Float64Array {
  return Float64Array.from({ length: n }, (_, i) => lo * Math.pow(hi / lo, i / (n - 1)));
}

// ------------------------------------------------------------------ the amp's tone section

/** The amp block's tone section, a table of src/dsp1/fx_nam.asm (fx_nam_ts_b) that the
 * schema does not carry: each knob is a band at a fixed frequency, flat at its centre (raw
 * 50), `db` for one raw step, plain designs, the Q of a boost and of a cut. The test
 * compares this table with the firmware's source. */
export const AMP_TONE: { param: string; type: FilterType; freq: number; q: number; qCut: number; db: number }[] = [
  { param: "nam.bass", type: "lowshelf", freq: 150, q: 0.707, qCut: 0.707, db: 0.4 },
  { param: "nam.mid", type: "bell", freq: 425, q: 0.7, qCut: 1.5, db: 0.3 },
  { param: "nam.treble", type: "highshelf", freq: 1800, q: 0.707, qCut: 0.707, db: 0.2 },
  { param: "nam.presence", type: "bell", freq: 4500, q: 0.7, qCut: 0.7, db: 0.16 },
];
export const AMP_TONE_CENTRE = 50;

/** The tone section's sections for the knobs' raw values (in the table's order). */
export function ampToneSections(raw: ArrayLike<number>): Section[] {
  const out: Section[] = [];
  AMP_TONE.forEach((band, i) => {
    const gain = (raw[i] - AMP_TONE_CENTRE) * band.db;
    if (gain !== 0) out.push(plain(band.type, band.freq, gain > 0 ? band.q : band.qCut, gain));
  });
  return out;
}
