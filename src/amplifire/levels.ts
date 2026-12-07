// "Match levels": how loud a preset comes out, from the peak meters the pedal already has (METERS
// words out_l, out_r, and in_lo for how hard the guitar was played). No React here.
//
// The method (the coordinator's, measured offline on the owner's take through his 37 captures
// against BS.1770 loudness: amplifire-nam pedal/scripts/levels/level_methods_lib.py,
// level_holdout.py): each read of METERS gives the peak since the read before. The reads' squares
// are averaged over 100 ms blocks, the blocks gated as BS.1770 gates (400 ms blocks made of four,
// one starting every 100 ms; those above -70 dB; then those within 10 dB below the mean of those;
// the mean of what is left, in dB); then 0.445 x the crest is taken off, the crest being the
// highest read in dB less that level. Worst 1.4 dB, 0.64 rms off true loudness on the captures
// it was not fitted on, with reads every 35 ms. The input's level is the same without the
// correction.
//
// Reads come at uneven times (the link, the browser). Each read covers the time since the read
// before it, and its square is spread over the 100 ms bins that time overlaps, weighted by the
// overlap: a slow read counts for the time it covers, a fast one for less. A read that covers more
// than MAX_READ_MS (a stall) is left out, and the bins it would have covered with it; a bin needs
// half its time covered to count, and a 400 ms block four bins in a row that count.

export const BIN_MS = 100;
export const BLOCK_BINS = 4;
export const ABS_GATE_DB = -70;
export const REL_GATE_DB = -10;
/** A read covering longer than this (the link stalled) is not used. */
export const MAX_READ_MS = 120;
/** A bin counts when this share of it is covered by reads. */
export const MIN_COVER = 0.5;
/** The crest's weight in the correction (fitted on ten of the owner's captures, held on 27). */
export const CREST_K = 0.445;
/** What the result can be trusted to: printed with it. */
export const CLAIM = "Within about 1.5 dB; touch up by ear.";

const db10 = (x: number) => 10 * Math.log10(x);

/** One read of METERS: when it came (ms, the transport's clock), the output's two peaks, the
 * headroom input channel's peak, the clip flags. */
export interface MeterRead {
  t: number;
  outL: number;
  outR: number;
  inLo: number;
  clip?: number;
}

/** Squares spread over 100 ms bins by the time each read covers. */
export class Bins {
  private sum: number[] = [];
  private cover: number[] = [];
  /** The highest square of a read that was used. */
  top = 0;
  readonly t0: number;
  constructor(t0: number) {
    this.t0 = t0;
  }

  /** A read covering [a, b] (ms) with this square. */
  add(a: number, b: number, sq: number) {
    if (!(b > a) || b - a > MAX_READ_MS) return;
    a = Math.max(a, this.t0);
    if (b <= a) return;
    if (sq > this.top) this.top = sq;
    for (let k = Math.floor((a - this.t0) / BIN_MS); this.t0 + k * BIN_MS < b; k++) {
      const lo = Math.max(a, this.t0 + k * BIN_MS);
      const hi = Math.min(b, this.t0 + (k + 1) * BIN_MS);
      if (hi <= lo) continue;
      this.sum[k] = (this.sum[k] ?? 0) + sq * (hi - lo);
      this.cover[k] = (this.cover[k] ?? 0) + (hi - lo);
    }
  }

  /** Each bin's mean square, or null where too little of it is covered. */
  means(): (number | null)[] {
    const n = this.cover.length;
    return Array.from({ length: n }, (_, k) => ((this.cover[k] ?? 0) >= MIN_COVER * BIN_MS ? this.sum[k] / this.cover[k] : null));
  }
}

/** BS.1770's gating on the bins' mean squares: the level in dB (null: nothing above the gates)
 * and the blocks kept (one starts every 100 ms: blocks x 0.1 is about the seconds of sound). */
export function gated(bins: (number | null)[]): { level: number | null; kept: number; blocks: number[] } {
  const blocks: number[] = [];
  for (let k = 0; k + BLOCK_BINS <= bins.length; k++) {
    const run = bins.slice(k, k + BLOCK_BINS);
    if (run.some((x) => x === null)) continue;
    blocks.push((run as number[]).reduce((s, x) => s + x, 0) / BLOCK_BINS);
  }
  const loud = blocks.filter((b) => b > 0 && db10(b) > ABS_GATE_DB);
  if (!loud.length) return { level: null, kept: 0, blocks };
  const rel = db10(loud.reduce((s, x) => s + x, 0) / loud.length) + REL_GATE_DB;
  const kept = loud.filter((b) => db10(b) > rel);
  return { level: db10(kept.reduce((s, x) => s + x, 0) / kept.length), kept: kept.length, blocks };
}

/** What a take of one preset measured. */
export interface TakeResult {
  /** The output's level, corrected by its crest: what is matched (dB, an arbitrary zero). */
  level: number | null;
  /** The same before the correction, and the crest. */
  raw: number | null;
  crest: number | null;
  /** How hard the guitar was played: the headroom channel's level, gated, not corrected. */
  input: number | null;
  /** Seconds of sound above the gates at the output. */
  sound: number;
  /** The output reached full scale: its peaks were flattened, it reads too quiet. */
  clipped: boolean;
  /** The guitar came in (the input above the gate) but nothing came out. */
  silentOut: boolean;
  /** The input's level over the last second or so (for the zone shown while he plays). */
  inputNow: number | null;
}

/** The reads of one take, from `t0` (reads before it, the gap after a load, are not used). */
export class Take {
  private readonly out: Bins;
  private readonly inp: Bins;
  private last: number | null = null;
  private clipped = false;
  private outTop = 0;
  private recent: { t: number; sq: number }[] = [];
  reads = 0;

  constructor(t0: number) {
    this.out = new Bins(t0);
    this.inp = new Bins(t0);
  }

  push(r: MeterRead) {
    const a = this.last;
    this.last = r.t;
    if (a === null) return;
    this.reads++;
    const sq = (r.outL * r.outL + r.outR * r.outR) / 2;
    this.out.add(a, r.t, sq);
    this.inp.add(a, r.t, r.inLo * r.inLo);
    if (r.t >= this.out.t0) {
      if (Math.max(r.outL, r.outR) >= 0.999 || ((r.clip ?? 0) & 8) !== 0) this.clipped = true;
      this.outTop = Math.max(this.outTop, r.outL, r.outR);
      this.recent.push({ t: r.t, sq: r.inLo * r.inLo });
      while (this.recent.length && this.recent[0].t < r.t - 1000) this.recent.shift();
    }
  }

  result(): TakeResult {
    const o = gated(this.out.means());
    const i = gated(this.inp.means());
    const crest = o.level !== null && this.out.top > 0 ? db10(this.out.top) - o.level : null;
    const recent = this.recent.length ? this.recent.reduce((s, x) => s + x.sq, 0) / this.recent.length : 0;
    return {
      level: o.level !== null && crest !== null ? o.level - CREST_K * crest : null,
      raw: o.level,
      crest,
      input: i.level,
      sound: o.kept * (BIN_MS / 1000),
      clipped: this.clipped,
      silentOut: i.kept > 0 && this.outTop < 1e-4,
      inputNow: recent > 0 ? db10(recent) : null,
    };
  }

  /** Seconds of sound at the input (for "no sound came" while the output may be silent). */
  inputSound(): number {
    return gated(this.inp.means()).kept * (BIN_MS / 1000);
  }
}

// ------------------------------------------------------------------ the match

export interface MatchRow {
  preset: number;
  name: string;
  lead: boolean;
  /** The measured level (TakeResult.level). */
  measured: number;
  /** out.level before, raw (tenths of a dB). */
  before: number;
}

export interface PlannedRow extends MatchRow {
  /** out.level after, raw; the dB it moves. */
  after: number;
  change: number;
  /** How far it falls short of the target (dB, 0 when reached): out.level's range is spent. */
  short: number;
}

/** The level setting each preset needs: the target is the median of the presets that are not
 * leads (or the reference preset's measured level), leads `offset` dB above it; each moved by
 * what it is off, held to the setting's range (`min`, `max`, `step`: raw and its unit). */
export function matchPlan(
  rows: MatchRow[],
  opts: { offset: number; reference?: number | null; min: number; max: number; step: number }
): { target: number; rows: PlannedRow[] } {
  const ref = opts.reference !== undefined && opts.reference !== null ? rows.find((r) => r.preset === opts.reference) : undefined;
  const base = rows.filter((r) => !r.lead).map((r) => r.measured);
  const pool = base.length ? base : rows.map((r) => r.measured - (r.lead ? opts.offset : 0));
  const target = ref ? ref.measured - (ref.lead ? opts.offset : 0) : median(pool);
  return {
    target,
    rows: rows.map((r) => {
      const want = target + (r.lead ? opts.offset : 0) - r.measured;
      const ideal = r.before + want / opts.step;
      const after = Math.min(opts.max, Math.max(opts.min, Math.round(ideal)));
      return { ...r, after, change: (after - r.before) * opts.step, short: Math.abs(ideal - after) * opts.step > opts.step ? (ideal - after) * opts.step : 0 };
    }),
  };
}

export function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length ? (s.length & 1 ? s[m] : (s[m - 1] + s[m]) / 2) : 0;
}
