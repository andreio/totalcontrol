// A Room IR response's summary: what the owner judges it by (how long it rings, its decay time,
// its level over time with the fade marked, a coarse frequency response, a waveform thumbnail,
// and the figures of what preparing its file did), its format as words stored with the response
// on the pedal, and where it comes from.
//
// THE WORDS (format 1). A side's record is its header (16 words), the side's own header (8), its
// taps (15,872), then this summary (S words, 0 to 256; the firmware stores it and does not look
// at it), then the two check words. So n = 15,898 + S and the summary starts at record word
// 15,896. Format 1 is 89 words a side, all integers, multi-byte fields little-endian within a
// word, signed ones two's complement:
//
//   0      0x524D5301: "RMS" and the format number (1) in the low byte
//   1      bits 0-15 S (89), 16-23 the side (0 left, 1 right), 24-31 flags: 1 made from a file
//          (words 2-8 hold its figures; else they are 0), 2 the file was longer than kept (faded),
//          4 resampled, 8 mono (both sides' taps the same)
//   2      the file's sample rate, Hz                 3   its length, samples
//   4      the onset, samples into the file           5   samples cut before it
//   6      bits 0-15 the fade, taps (at 24 kHz); 16-31 the ramp in front of the onset, samples
//   7      bits 0-15 the energy's decay at the cut, 16-31 where the fade begins: signed, 0.1 dB
//   8      bits 0-15 the levelling, 20 log10(level factor); 16-31 left against right,
//          10 log10(energy left / energy right): signed, 0.01 dB
//   9      bits 0-15 this side's decay time, ms (0xFFFF: none); 16-23 envelope points (132);
//          24-31 response bands (53)
//   10-42  the envelope: 132 bytes, point k in byte k (word 10 + k / 4, bits 8 (k mod 4)): the
//          mean power of taps 120 k .. 120 k + 239 (to the end for the last), in 0.5 dB steps
//          under the loudest point, at most 240 (-120 dB)
//   43-56  the response: 53 bytes, signed, 0.5 dB steps (0 dB: the gain white noise keeps), band
//          b the mean of |X|^2 over FFT bins BAND_EDGES[b] .. BAND_EDGES[b + 1] - 1 of the taps
//          zero-padded to 16,384 (bin j: j x 24000 / 16384 Hz); 3 bytes of 0 behind
//   57-88  the thumbnail: 64 columns of 248 taps, byte 2c its lowest tap and 2c + 1 its highest,
//          signed, in 1/127 of the side's largest tap
//
// Every value is quantised as floor(x * m + 0.5) for its step 1/m, held to its field's range,
// from computations done in the same order in the TypeScript here and in the Python for
// mkrevir.py (tests/amplifire/room_summary.py): a last-bit difference in a float (sin, cos, log,
// pow are not the same libraries') moves a value by at most one step. A test allows one step in
// each quantised value and none in the integers taken from the preparation; the decay time can,
// in a case too rare to meet, take its other rule (-5 to -15 dB) when -25 dB falls right at 95 %
// of the length.
//
// WHERE IT COMES FROM. Three providers of the same thing, asked in this order:
//
//   browser   kept in this browser by the response's pair number (made from its taps, so the
//             same response has the same number wherever it is): an upload from here, a read
//             before. At once, no link.
//   pedal     the summary words stored with the response: two short reads, about a quarter of a
//             second; asked by itself when a place is shown.
//   read      both sides read back from the pedal and summed up here: about 18 s on the link,
//             so only when the owner asks for it.
//
// What the pedal's words or a read give is kept by the browser's provider.

import { fftInPlace } from "./irprep.ts";
import { ROOM_FS, ROOM_TAPS, SIDE_HDR, SIDE_WORDS, type RoomPlace } from "./room.ts";
import type { Schema } from "./schema.ts";

export const SUM_MAGIC = 0x524d5300;
export const SUM_FORMAT = 1;
/** Words of a format-1 summary, a side; the most a side may carry. */
export const SUM_WORDS = 89;
export const SUM_MAX = 256;
export const SUM_FLAG = { file: 1, faded: 2, resampled: 4, mono: 8 };
export const ENV_WINDOW = 240;
export const ENV_HOP = 120;
export const ENV_POINTS = 132;
export const BAND_NFFT = 16384;
/** The response's bands: 1/6 octave around 25 x 2^(b/6) Hz, as FFT bins (fixed integers, so
 * that both implementations take the same bins). */
export const BAND_EDGES = [
  16, 18, 20, 23, 26, 29, 32, 36, 41, 46, 51, 57, 64, 72, 81, 91, 102, 115, 129, 145, 162, 182, 205, 230, 258, 289, 325, 365, 409, 459, 515, 579, 649,
  729, 818, 918, 1031, 1157, 1299, 1458, 1637, 1837, 2062, 2314, 2598, 2916, 3273, 3674, 4124, 4629, 5196, 5832, 6546, 7348,
];
export const BANDS = BAND_EDGES.length - 1;
/** A band's frequency for drawing, Hz. */
export const BAND_FREQS = Array.from({ length: BANDS }, (_, b) => 25 * Math.pow(2, b / 6));
export const THUMB_COLUMNS = 64;
export const THUMB_TAPS = ROOM_TAPS / THUMB_COLUMNS;
const ENV_AT = 10;
const BANDS_AT = 43;
const THUMB_AT = 57;

/** Schemas whose firmware takes a side only without a summary (n = 15,898 exactly): the Room's
 * first image, 0x4413ad68. Every later one with the Room block takes it. */
export const NO_SUMMARY_SCHEMAS = [0x4413ad68];

/** Whether an upload to this pedal carries the summary words. */
export const summaryFits = (schema: Schema) =>
  schema.block("room") !== undefined && schema.proto.bank.magic_room !== undefined && !NO_SUMMARY_SCHEMAS.includes(schema.hash);

/** A side's words for the store with its summary behind its taps. */
export function withSummary(side: ArrayLike<number>, summary: ArrayLike<number>): Uint32Array {
  const out = new Uint32Array(SIDE_WORDS + summary.length);
  out.set(Array.from(side).slice(0, SIDE_WORDS));
  out.set(Array.from(summary), SIDE_WORDS);
  return out;
}

/** The record words a side's summary starts at (15,896). */
export const summaryAt = (header: number) => header + SIDE_HDR + ROOM_TAPS;

/** What preparing the file did, as the summary keeps it. */
export interface PrepFigures {
  rate: number;
  frames: number;
  onset: number;
  cutBefore: number;
  ramp: number;
  fadeTaps: number;
  faded: boolean;
  resampled: boolean;
  /** dB, 0.1 steps (negative: down). */
  decayAtCut: number;
  decayAtFadeStart: number;
  /** dB, 0.01 steps. */
  levelDb: number;
  lrDb: number;
}

export interface RoomSummary {
  /** The response's length as stored: 0.661 s. */
  seconds: number;
  /** Seconds between two points of env. */
  hop: number;
  /** The level over time, dB under its loudest point (0.5 dB steps), left and right. */
  env: [number[], number[]];
  /** The decay time to 60 dB (from the fall between -5 and -25 dB of the energy decay; -5 to
   * -15 where it does not fall so far within 95 % of the length), s; null: it falls less. */
  rt60: [number | null, number | null];
  /** How long it is heard: until its level stays 60 dB under its loudest point (from env). */
  ring: [number, number];
  /** The response in its bands, dB (0.5 dB steps), at BAND_FREQS. */
  bands: [number[], number[]];
  /** The waveform, THUMB_COLUMNS columns: lowest and highest tap, in -1 .. 1 of the largest. */
  thumb: [{ lo: number[]; hi: number[] }, { lo: number[]; hi: number[] }];
  mono: boolean;
  /** What preparing its file did; null where it was not made from a file here or by mkrevir. */
  prep: PrepFigures | null;
}

/** The figures of mkrevir's info (its keys) the summary takes; absent ones: not made from a file. */
export interface PrepInfo {
  rate?: number;
  frames?: number;
  onset?: number;
  cut_before?: number;
  ramp?: number;
  fade_taps?: number;
  longer_than_kept?: boolean;
  resample?: { up: number; down: number } | null;
  decay_at_cut_db?: number;
  decay_at_fade_start_db?: number;
  level_factor?: number;
  energy?: [number, number] | number[];
}

// ------------------------------------------------------------------ making the words

const q = (x: number, m: number) => Math.floor(x * m + 0.5);
const hold = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const u16 = (v: number) => hold(v, -32768, 32767) & 0xffff;

/** The decay time to 60 dB from Schroeder's backward-integrated energy, s; null: none. */
export function decayTime(h: ArrayLike<number>, fs = ROOM_FS): number | null {
  const n = h.length;
  const edc = new Float64Array(n + 1);
  for (let i = n - 1; i >= 0; i--) edc[i] = edc[i + 1] + h[i] * h[i];
  if (edc[0] <= 0) return null;
  const at = (db: number) => {
    const lim = edc[0] * Math.pow(10, db / 10);
    for (let i = 1; i < n; i++) if (edc[i] <= lim) return (i - 1 + (edc[i - 1] - lim) / (edc[i - 1] - edc[i])) / fs;
    return null;
  };
  const t5 = at(-5);
  const t25 = at(-25);
  if (t5 !== null && t25 !== null && t25 < (0.95 * n) / fs) return 3 * (t25 - t5);
  const t15 = at(-15);
  return t5 !== null && t15 !== null ? 6 * (t15 - t5) : null;
}

function putByte(w: Uint32Array, at: number, k: number, b: number) {
  w[at + (k >> 2)] = (w[at + (k >> 2)] | ((b & 0xff) << (8 * (k & 3)))) >>> 0;
}

/** One side's summary words. */
function sideSummary(h: ArrayLike<number>, side: 0 | 1, flags: number, info: PrepInfo | null): Uint32Array {
  const w = new Uint32Array(SUM_WORDS);
  w[0] = (SUM_MAGIC | SUM_FORMAT) >>> 0;
  w[1] = (SUM_WORDS | (side << 16) | (flags << 24)) >>> 0;
  if (info) {
    w[2] = info.rate! >>> 0;
    w[3] = info.frames! >>> 0;
    w[4] = info.onset! >>> 0;
    w[5] = info.cut_before! >>> 0;
    w[6] = ((info.fade_taps! & 0xffff) | ((info.ramp! & 0xffff) << 16)) >>> 0;
    w[7] = (u16(q(info.decay_at_cut_db!, 10)) | (u16(q(info.decay_at_fade_start_db!, 10)) << 16)) >>> 0;
    const [e0, e1] = info.energy!;
    const lr = e0 > 0 && e1 > 0 ? q(10 * Math.log10(e0 / e1), 100) : e0 > 0 ? 32767 : e1 > 0 ? -32768 : 0;
    w[8] = (u16(q(20 * Math.log10(info.level_factor!), 100)) | (u16(lr) << 16)) >>> 0;
  }
  const rt = decayTime(h);
  w[9] = ((rt === null ? 0xffff : hold(q(rt, 1000), 0, 0xfffe)) | (ENV_POINTS << 16) | (BANDS << 24)) >>> 0;
  // the envelope
  const pts: number[] = [];
  for (let k = 0; k < ENV_POINTS; k++) {
    const s = k * ENV_HOP;
    const end = Math.min(h.length, s + ENV_WINDOW);
    let e = 0;
    for (let i = s; i < end; i++) e += h[i] * h[i];
    pts.push(e / (end - s));
  }
  let top = 0;
  for (const e of pts) if (e > top) top = e;
  pts.forEach((e, k) => putByte(w, ENV_AT, k, top > 0 ? Math.min(240, q(-10 * Math.log10(Math.max(e, top * 1e-12) / top), 2)) : 240));
  // the response in its bands
  const re = new Float64Array(BAND_NFFT);
  const im = new Float64Array(BAND_NFFT);
  for (let i = 0; i < Math.min(h.length, BAND_NFFT); i++) re[i] = h[i];
  fftInPlace(re, im);
  for (let b = 0; b < BANDS; b++) {
    let sum = 0;
    for (let j = BAND_EDGES[b]; j < BAND_EDGES[b + 1]; j++) sum += re[j] * re[j] + im[j] * im[j];
    const mean = sum / (BAND_EDGES[b + 1] - BAND_EDGES[b]);
    putByte(w, BANDS_AT, b, hold(q(10 * Math.log10(Math.max(mean, 1e-30)), 2), -128, 127));
  }
  // the thumbnail
  let peak = 0;
  for (let i = 0; i < h.length; i++) peak = Math.max(peak, Math.abs(h[i]));
  for (let c = 0; c < THUMB_COLUMNS; c++) {
    let lo = 0;
    let hi = 0;
    for (let i = c * THUMB_TAPS; i < (c + 1) * THUMB_TAPS; i++) {
      if (h[i] < lo) lo = h[i];
      if (h[i] > hi) hi = h[i];
    }
    const s8 = (v: number) => (peak > 0 ? hold(q((v / peak) * 127, 1), -127, 127) : 0);
    putByte(w, THUMB_AT, 2 * c, s8(lo));
    putByte(w, THUMB_AT, 2 * c + 1, s8(hi));
  }
  return w;
}

/** Both sides' summary words from the taps (h[0] first, the float32 values the DSP holds) and,
 * for a response made from a file, the figures of mkrevir's info. */
export function summaryWords(left: ArrayLike<number>, right: ArrayLike<number>, info?: PrepInfo | null): [Uint32Array, Uint32Array] {
  let mono = left.length === right.length;
  for (let i = 0; mono && i < left.length; i++) mono = left[i] === right[i];
  const file = !!info && info.onset !== undefined ? info : null;
  const flags =
    (file ? SUM_FLAG.file : 0) |
    (file?.longer_than_kept ? SUM_FLAG.faded : 0) |
    (file?.resample && file.resample.up !== file.resample.down ? SUM_FLAG.resampled : 0) |
    (mono ? SUM_FLAG.mono : 0);
  return [sideSummary(left, 0, flags, file), sideSummary(right, 1, flags, file)];
}

// ------------------------------------------------------------------ reading the words

const byte = (w: ArrayLike<number>, at: number, k: number) => (w[at + (k >> 2)] >>> (8 * (k & 3))) & 0xff;
const s8 = (b: number) => (b ^ 0x80) - 0x80;
const s16 = (v: number) => ((v & 0xffff) ^ 0x8000) - 0x8000;

/** Whether these words are a summary of a format this editor reads, for this side. */
export function summaryTrouble(w: ArrayLike<number> | null | undefined, side: 0 | 1): string {
  if (!w || w.length === 0) return "none";
  if (((w[0] >>> 8) << 8) >>> 0 !== SUM_MAGIC) return "not a summary";
  if ((w[0] & 0xff) !== SUM_FORMAT) return `format ${w[0] & 0xff}`;
  if (w.length < SUM_WORDS || (w[1] & 0xffff) !== w.length || ((w[1] >>> 16) & 0xff) !== side) return "its length or side is wrong";
  if (((w[9] >>> 16) & 0xff) !== ENV_POINTS || ((w[9] >>> 24) & 0xff) !== BANDS) return "its counts are wrong";
  return "";
}

/** The summary of a response from its two sides' words; null where either is missing, of
 * another format, or not this side's (the owner's read is then the way). */
export function decodeSummary(lw: ArrayLike<number> | null | undefined, rw: ArrayLike<number> | null | undefined): RoomSummary | null {
  if (summaryTrouble(lw, 0) || summaryTrouble(rw, 1)) return null;
  const sides = [lw!, rw!];
  const seconds = ROOM_TAPS / ROOM_FS;
  const hop = ENV_HOP / ROOM_FS;
  // (0 - b: never -0, which JSON would not keep)
  const env = sides.map((w) => Array.from({ length: ENV_POINTS }, (_, k) => (0 - byte(w, ENV_AT, k)) / 2)) as [number[], number[]];
  const ring = env.map((e) => {
    let k = e.length - 1;
    while (k >= 0 && e[k] < -60) k--;
    return Math.min(seconds, (k + 1) * hop + ((ENV_WINDOW - ENV_HOP) / ROOM_FS));
  }) as [number, number];
  const flags = (lw![1] >>> 24) & 0xff;
  const w = lw!;
  return {
    seconds,
    hop,
    env,
    rt60: sides.map((x) => ((x[9] & 0xffff) === 0xffff ? null : (x[9] & 0xffff) / 1000)) as [number | null, number | null],
    ring,
    bands: sides.map((x) => Array.from({ length: BANDS }, (_, b) => s8(byte(x, BANDS_AT, b)) / 2)) as [number[], number[]],
    thumb: sides.map((x) => ({
      lo: Array.from({ length: THUMB_COLUMNS }, (_, c) => s8(byte(x, THUMB_AT, 2 * c)) / 127),
      hi: Array.from({ length: THUMB_COLUMNS }, (_, c) => s8(byte(x, THUMB_AT, 2 * c + 1)) / 127),
    })) as RoomSummary["thumb"],
    mono: (flags & SUM_FLAG.mono) !== 0,
    prep:
      flags & SUM_FLAG.file
        ? {
            rate: w[2],
            frames: w[3],
            onset: w[4],
            cutBefore: w[5],
            fadeTaps: w[6] & 0xffff,
            ramp: w[6] >>> 16,
            faded: (flags & SUM_FLAG.faded) !== 0,
            resampled: (flags & SUM_FLAG.resampled) !== 0,
            decayAtCut: s16(w[7]) / 10,
            decayAtFadeStart: s16(w[7] >>> 16) / 10,
            levelDb: s16(w[8]) / 100,
            lrDb: s16(w[8] >>> 16) / 100,
          }
        : null,
  };
}

/** A response summed up for showing: exactly what its words would say (so one uploaded here and
 * one read from the pedal look the same). */
export function summarizeRoom(left: ArrayLike<number>, right: ArrayLike<number>, info?: PrepInfo | null): RoomSummary {
  return decodeSummary(...summaryWords(left, right, info))!;
}

// ------------------------------------------------------------------ in the owner's words

const sec3 = (x: number) => `${Number(x.toFixed(3))} s`;
const signed = (x: number) => {
  const t = Math.abs(x) < 0.05 ? 0 : x;
  return (t >= 0 ? "+" : "") + t.toFixed(1);
};

/** What preparing the file did, a line each. */
export function prepLines(sum: RoomSummary): string[] {
  const p = sum.prep;
  if (!p) return [];
  const ms = (n: number) => `${((1000 * n) / p.rate).toFixed(1)} ms`;
  const lines: string[] = [];
  lines.push(
    p.cutBefore
      ? `The sound starts ${ms(p.onset)} into the file: what lies before ${ms(p.cutBefore)} is cut, the rest faded in.`
      : "The sound starts at the file's beginning: nothing cut."
  );
  lines.push(
    p.faded
      ? `Kept ${sec3(sum.seconds)} of the file's ${sec3(p.frames / p.rate)}. At the cut its energy is ${-p.decayAtCut} dB down, where the fade begins ${-p.decayAtFadeStart} dB; faded over the last ${sec3(p.fadeTaps / ROOM_FS)}.`
      : `The file ends before ${sec3(sum.seconds)}: kept whole, no fade.`
  );
  if (p.resampled) lines.push(`Resampled from ${p.rate / 1000} kHz to 24 kHz.`);
  lines.push(`Levelled by ${signed(p.levelDb)} dB: white noise comes out as loud as it goes in.`);
  lines.push(sum.mono ? "A mono file: both sides the same." : `Left against right as recorded: ${signed(p.lrDb)} dB.`);
  return lines;
}

/** Where the fade begins, s; undefined: not faded (or not known). */
export const fadeStart = (sum: RoomSummary) => (sum.prep?.faded ? sum.seconds - sum.prep.fadeTaps / ROOM_FS : undefined);

export type SummarySource = "browser" | "pedal" | "read";

export interface SummaryProvider {
  readonly source: SummarySource;
  /** Asked only on the owner's request (it holds the link a long while). */
  readonly onRequest: boolean;
  /** About how long asking takes on the link, ms (0: no link). */
  linkMs(): number;
  /** The summary of the response in a whole place, or null where this provider has none. */
  get(place: RoomPlace): RoomSummary | null | Promise<RoomSummary | null>;
}

/** A place's response by its pair number; null where the place is not whole. */
export const pairOf = (x: RoomPlace | undefined): number | null => (x?.whole && x.pairs[0] ? x.pairs[0] : null);

// ------------------------------------------------------------------ the browser's

/** Where kept summaries last beyond a visit (the browser's localStorage), or nothing. */
export interface KeptStore {
  load(): Record<string, RoomSummary>;
  save(all: Record<string, RoomSummary>): void;
}

/** localStorage under `key`, where the page may use it (a private window, a test: kept for the
 * visit only). */
export function localKept(key: string): KeptStore {
  return {
    load() {
      try {
        return JSON.parse(globalThis.localStorage?.getItem(key) ?? "{}") as Record<string, RoomSummary>;
      } catch {
        return {};
      }
    },
    save(all) {
      try {
        globalThis.localStorage?.setItem(key, JSON.stringify(all));
      } catch {
        // kept for this visit only
      }
    },
  };
}

/** The summaries this browser knows, by pair number: the newest `keep` of them. */
export class BrowserSummaries implements SummaryProvider {
  readonly source = "browser" as const;
  readonly onRequest = false;
  private readonly map = new Map<number, RoomSummary>();
  private readonly listeners = new Set<() => void>();
  private loaded = false;
  private readonly store: KeptStore | null;
  private readonly keep: number;

  constructor(store: KeptStore | null, keep = 32) {
    this.store = store;
    this.keep = keep;
  }

  linkMs() {
    return 0;
  }

  private load() {
    if (this.loaded) return;
    this.loaded = true;
    for (const [k, v] of Object.entries(this.store?.load() ?? {})) this.map.set(Number(k), v);
  }

  get(place: RoomPlace): RoomSummary | null {
    const pair = pairOf(place);
    return pair === null ? null : this.byPair(pair);
  }

  byPair(pair: number): RoomSummary | null {
    this.load();
    return this.map.get(pair) ?? null;
  }

  remember(pair: number, sum: RoomSummary) {
    this.load();
    this.map.delete(pair);
    this.map.set(pair, sum);
    while (this.map.size > this.keep) this.map.delete(this.map.keys().next().value!);
    this.store?.save(Object.fromEntries(this.map));
    for (const fn of this.listeners) fn();
  }

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };
}

// ------------------------------------------------------------------ the pedal's

/** The summary words stored with the response (two short reads: `read`, the session's
 * readRoomSummary), where the pedal has them. */
export function pedalWords(read: (place: number, pair: number) => Promise<RoomSummary | null>, linkMs: () => number): SummaryProvider {
  return {
    source: "pedal",
    onRequest: false,
    linkMs,
    get(place) {
      const pair = pairOf(place);
      return pair === null ? null : read(place.place, pair);
    },
  };
}

/** Both sides read back from the pedal (`read`: the session's readRoom) and summed up. */
export function fullRead(
  read: (place: number, pair: number) => Promise<{ left: ArrayLike<number>; right: ArrayLike<number> } | null>,
  linkMs: () => number
): SummaryProvider {
  return {
    source: "read",
    onRequest: true,
    linkMs,
    async get(place) {
      const pair = pairOf(place);
      if (pair === null) return null;
      const got = await read(place.place, pair);
      return got ? summarizeRoom(got.left, got.right) : null;
    },
  };
}

// ------------------------------------------------------------------ all of them

export interface Summed {
  summary: RoomSummary;
  source: SummarySource;
}

/** The providers in their order; the browser's keeps what the others give. */
export class RoomSummaries {
  readonly kept: BrowserSummaries;
  readonly providers: SummaryProvider[];

  constructor(kept: BrowserSummaries, others: SummaryProvider[]) {
    this.kept = kept;
    this.providers = [kept, ...others];
  }

  /** At once, from this browser alone. */
  known(place: RoomPlace | undefined): RoomSummary | null {
    return place ? this.kept.get(place) : null;
  }

  /** From the providers that need no asking (this browser, the pedal's words), in order. */
  quiet(place: RoomPlace): Promise<Summed | null> {
    return this.first(place, this.providers.filter((p) => !p.onRequest));
  }

  /** On the owner's request: the quiet providers, then the long ones. */
  ask(place: RoomPlace): Promise<Summed | null> {
    return this.first(place, this.providers);
  }

  /** The provider the owner may ask, and what it costs: the button's words. */
  onRequest(): SummaryProvider | undefined {
    return this.providers.find((p) => p.onRequest);
  }

  private async first(place: RoomPlace, list: SummaryProvider[]): Promise<Summed | null> {
    const pair = pairOf(place);
    if (pair === null) return null;
    for (const p of list) {
      const summary = await p.get(place);
      if (!summary) continue;
      if (p !== this.kept) this.kept.remember(pair, summary);
      return { summary, source: p.source };
    }
    return null;
  }
}
