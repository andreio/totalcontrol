// A guitar played into the stand-in pedal (fakePedal.ts), for "Match levels" (levels.ts) in the
// tests and the demo: plucked strings, chords and single notes with rests between, the same on
// every run, at 16 kHz (what the peak meters see of it is what matters), through each preset's "amp":
// a gain and, for a saturated one, a tanh that squeezes its dynamics (a low crest), a clean one
// leaving them (a high crest). The pedal's output stage after it: the preset's level (out.level),
// LEVEL (out_set.level, silent at 0) and the tuner's mute. Made up; no recording of anybody's.

import { panGains } from "./pan.ts";

export const PLAYER_RATE = 16000;
/** Samples kept back (a minute's): older ones are let go. */
const KEEP = 60 * PLAYER_RATE;

/** A preset's sound before the output stage: its gain (dB) and how hard it saturates (0: clean). */
export interface Amp {
  gainDb: number;
  drive: number;
}

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A plucked string (Karplus-Strong): a burst of noise in a loop of one period, averaged a little
 * on each pass: a guitar's rich, decaying waveform (a sum of sine partials is too smooth: its peaks
 * stand in another relation to its loudness than a real guitar's, 2026-12-06). */
interface Str {
  buf: Float64Array;
  k: number;
  end: number;
}

/** The guitar on the headroom channel's scale (full scale 1): chords and single notes, a pluck
 * every 0.35 to 1.25 s, rests now and then; endless, the same every time for a seed; `hard`
 * scales how hard it is played. */
export class FakeGuitar {
  readonly hard: number;
  private readonly seed: number;
  private r: () => number;
  private plucks: { at: number; f: number; a: number }[] = [];
  private until = 0.3;
  private strings: Str[] = [];
  /** The samples from `base` to `filled` (the last minute or so: the demo plays for hours). */
  private samples = new Float64Array(0);
  private base = 0;
  private filled = 0;

  constructor(seed = 7, hard = 1) {
    this.seed = seed;
    this.r = rng(seed);
    this.hard = hard;
  }

  /** From the start again (a sample asked for that was let go). */
  private rewind() {
    this.r = rng(this.seed);
    this.plucks = [];
    this.until = 0.3;
    this.strings = [];
    this.samples = new Float64Array(0);
    this.base = this.filled = 0;
  }

  /** Plucks planned up to sample i. */
  private plan(i: number) {
    const r = this.r;
    while (this.until * PLAYER_RATE < i + PLAYER_RATE) {
      const f = 82 * Math.pow(2, Math.floor(r() * 24) / 12);
      const a = (0.06 + 0.24 * r()) * this.hard;
      const chord = r() < 0.45;
      for (const m of chord ? [1, 1.26, 1.5] : [1]) this.plucks.push({ at: Math.floor((this.until + r() * 0.01) * PLAYER_RATE), f: f * m, a: chord ? a * 0.6 : a });
      this.until += r() < 0.12 ? 1.5 + 1.5 * r() : 0.35 + 0.9 * r();
    }
  }

  /** Sample i (at PLAYER_RATE); one let go (more than a minute before the latest) is made anew
   * from the start. */
  sample(i: number): number {
    if (i < 0) return 0;
    if (i < this.base) this.rewind();
    if (i < this.filled) return this.samples[i - this.base];
    if (i - this.filled > KEEP) {
      // asked for long after the last (the demo connected late): the playing starts a second before
      this.base = this.filled = i - PLAYER_RATE;
      this.samples = new Float64Array(0);
      this.strings = [];
      this.plucks = this.plucks.filter((p) => p.at >= this.filled);
      this.until = Math.max(this.until, this.filled / PLAYER_RATE);
    }
    if (i - this.base >= this.samples.length) {
      // the oldest half dropped once more than a minute is kept
      const drop = this.filled - this.base > KEEP ? Math.floor((this.filled - this.base) / 2) : 0;
      const grown = new Float64Array(Math.max(i + 1 - this.base - drop, (this.samples.length - drop) * 2, PLAYER_RATE * 8));
      grown.set(this.samples.subarray(drop, this.filled - this.base));
      this.samples = grown;
      this.base += drop;
    }
    const r = this.r;
    for (let k = this.filled; k <= i; k++) {
      this.plan(k);
      while (this.plucks.length && this.plucks[0].at <= k) {
        const p = this.plucks.shift()!;
        const n = Math.max(2, Math.round(PLAYER_RATE / p.f));
        this.strings.push({ buf: Float64Array.from({ length: n }, () => (r() * 2 - 1) * p.a), k: 0, end: k + 4 * PLAYER_RATE });
      }
      let x = 0;
      for (const st of this.strings) {
        const n = st.buf.length;
        const v = st.buf[st.k % n];
        st.buf[st.k % n] = 0.996 * 0.5 * (v + st.buf[(st.k + 1) % n]);
        st.k++;
        x += v;
      }
      if (this.strings.length && this.strings[0].end <= k) this.strings = this.strings.filter((st) => st.end > k);
      this.samples[k - this.base] = x;
    }
    this.filled = i + 1;
    return this.samples[i - this.base];
  }
}

/** What the amp makes of a sample, before the output stage. */
export function ampOut(x: number, amp: Amp): number {
  const y = amp.drive > 0 ? Math.tanh(amp.drive * x) : x;
  return y * Math.pow(10, amp.gainDb / 20);
}

/** The output stage: the preset's level (dB), LEVEL (0 to 10, 5 = unity here), muted or not,
 * and the guitar's pan (-100 left to 100 right, pan.ts; the stand-in has no reverb to pan). */
export interface OutStage {
  levelDb: number;
  knob: number;
  muted: boolean;
  pan?: number;
}

export const stageGain = (o: OutStage) => (o.muted ? 0 : Math.pow(10, o.levelDb / 20) * (o.knob / 5));

/** The peaks METERS gives for the time [t0, t1] (ms of the guitar's own time): the headroom
 * channel's and the quiet channel's (10 times hotter), and the output's two sides (held at full
 * scale, as the converters are); with the clip flags (bit 0 the headroom channel, bit 3 the output). */
export function playedPeaks(g: FakeGuitar, t0: number, t1: number, amp: Amp, out: OutStage) {
  const a = Math.max(0, Math.ceil((t0 * PLAYER_RATE) / 1000));
  const b = Math.floor((t1 * PLAYER_RATE) / 1000);
  const k = stageGain(out);
  let inPk = 0;
  let outPk = 0;
  for (let i = a; i <= b; i++) {
    const x = g.sample(i);
    inPk = Math.max(inPk, Math.abs(x));
    outPk = Math.max(outPk, Math.abs(ampOut(x, amp) * k));
  }
  const inLo = Math.min(1, inPk);
  const [gl, gr] = panGains(out.pan ?? 0);
  const l = outPk * gl;
  const r = outPk * gr;
  return { inLo, inHi: Math.min(1, inPk * 10), outL: Math.min(1, l), outR: Math.min(1, r), clip: (inPk >= 1 ? 1 : 0) | (Math.max(l, r) >= 1 ? 8 : 0) };
}

/** The true level of a preset's output over `seconds`: plain RMS in 100 ms blocks, gated as
 * BS.1770 gates (the stand-in's signal has no low or high end for K-weighting to change): what a
 * match from the meters is held to in the tests. */
export function trueLevel(g: FakeGuitar, amp: Amp, out: OutStage, seconds = 30, from = 0): number {
  const k = stageGain(out);
  const n = PLAYER_RATE / 10;
  const blocks: number[] = [];
  const start = Math.round(from * PLAYER_RATE);
  for (let b = 0; b < seconds * 10; b++) {
    let s = 0;
    for (let i = 0; i < n; i++) {
      const y = ampOut(g.sample(start + b * n + i), amp) * k;
      s += y * y;
    }
    blocks.push(s / n);
  }
  const b4: number[] = [];
  for (let i = 0; i + 4 <= blocks.length; i++) b4.push((blocks[i] + blocks[i + 1] + blocks[i + 2] + blocks[i + 3]) / 4);
  const loud = b4.filter((x) => x > 0 && 10 * Math.log10(x) > -70);
  const rel = 10 * Math.log10(loud.reduce((s, x) => s + x, 0) / loud.length) - 10;
  const kept = loud.filter((x) => 10 * Math.log10(x) > rel);
  return 10 * Math.log10(kept.reduce((s, x) => s + x, 0) / kept.length);
}
