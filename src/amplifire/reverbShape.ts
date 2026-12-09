// The reverb's sound over time as its picture draws it (reverbView.tsx), from the parameters and only
// from what the firmware's notes determine (amplifire-nam docs/notes/fx-reverb.md, fx-reverb-b.md and
// the engines' C models in ref/): the pre-delay as a gap, the early reflections where the engine has
// them, the tail falling 60 dB in its decay time, the Hall's bass and treble bands. Levels are the wet
// signal's against its own at Level 100 % (the engines' level against the dry is not given). What the
// notes do not measure (how much faster the Plate's, Room's or Spring's damping makes the top fall)
// is named, not drawn. Every engine and parameter goes by the schema's names: one it lacks is left out.

import type { Schema } from "./schema.ts";

export interface ReverbShape {
  engine: string;
  /** The block's pre-delay (s): the engine hears the input this much later, early reflections too. */
  predelay: number;
  /** The wet level (dB): Level's (level / 100)^2 (fx-reverb.md, the shell). */
  levelDb: number;
  /** Early reflections (Hall, Room): when (s, after the input) and how loud (dB). */
  early: { t: number; db: number }[];
  /** The tail: where it starts (s, dB) and how long it takes to fall 60 dB (s); null: it does not
   * decay (the Plate frozen, or its Decay at 100 %); `atLeast`: longer than this, by how much the notes
   * do not say. `measured`: within the notes' measured points (else the nearest ones' ratio). */
  tail: { start: number; db: number; rt: number | null; atLeast?: number; measured: boolean };
  /** The Hall's bands: below Low cross the decay times Low mult, above High cross times High mult
   * (what the engine is set to; the notes measured 3.9 s at 110 Hz and 0.66 s at 9 kHz for 2 s,
   * x2 and x0.2: nominal). */
  bands: { label: string; rt: number }[];
  /** The Spring: its loop (s, the feedback delay: a round trip) and its four reflections (s). */
  spring?: { loop: number; reflections: number[] };
  /** What the picture names without drawing it, in the player's words. */
  notes: string[];
  /** The time the picture spans (s). */
  span: number;
}

/** The early reflections, freeverb3's earlyref preset 1 as the Hall's and the Room's C models have it
 * (ref/fx_rev_hall/fx_rev_hall.c tap_d, tap_g, left): seconds at size 10 m, scaled by size / 10. */
const EARLY_S = [0.0199, 0.0354, 0.0389, 0.0414, 0.0699, 0.0796];
const EARLY_G = [1.02, 0.818, 0.635, 0.719, 0.267, 0.242];

/** Measured decay times (the decay set -> the tail's time, s): fx-reverb-b.md. */
const HALL_MEASURED: [number, number][] = [[0.5, 0.54], [1.3, 1.32], [3.0, 3.06], [8.0, 7.84]];
const ROOM_MEASURED: [number, number][] = [[0.4, 0.74], [1.0, 1.04], [3.0, 2.62], [8.0, 6.7]];
/** The Plate at Size 50 (fx-reverb.md): Decay % -> s; 100 % does not decay. */
const PLATE_MEASURED: [number, number][] = [[0, 1.0], [25, 2.0], [50, 5.0], [75, 10.7]];
/** The Spring (fx-reverb.md): at Decay 50 over Size (0, 50, 100 %), and at Size 100 over Decay. */
const SPRING_SIZE: [number, number][] = [[0, 0.46], [50, 1.07], [100, 4.0]];
const SPRING_DECAY: [number, number][] = [[0, 1.3], [50, 4.0], [100, 10.6]];

/** Through measured points, straight in the logarithm of the time (and of x where `logX`); beyond
 * them, the nearest end's ratio (`measured` false). */
export function throughMeasured(points: [number, number][], x: number, logX: boolean): { y: number; measured: boolean } {
  const fx = (v: number) => (logX ? Math.log(v) : v);
  const [first, last] = [points[0], points[points.length - 1]];
  if (x < first[0]) return { y: logX ? first[1] * (x / first[0]) : first[1], measured: false };
  if (x > last[0]) return { y: logX ? last[1] * (x / last[0]) : last[1], measured: false };
  for (let i = 1; i < points.length; i++) {
    const [a, b] = [points[i - 1], points[i]];
    if (x <= b[0]) {
      const f = (fx(x) - fx(a[0])) / (fx(b[0]) - fx(a[0]) || 1);
      return { y: Math.exp(Math.log(a[1]) + f * (Math.log(b[1]) - Math.log(a[1]))), measured: true };
    }
  }
  return { y: last[1], measured: true };
}

/** The Plate's tank, its lines times 0.01 + 3.99 (size / 100)^2 (fx-reverb.md): a pass through it
 * takes that much longer, every loss of a pass the same, so the decay time scales with it. */
export const plateScale = (sizePct: number) => (0.01 + 3.99 * (sizePct / 100) ** 2) / (0.01 + 3.99 * 0.25);

export function reverbShape(schema: Schema, values: ArrayLike<number>): ReverbShape | null {
  const engineP = schema.param("reverb.engine");
  if (!engineP) return null;
  const engine = engineP.values[values[engineP.index]] ?? "";
  const v = (key: string): number | undefined => {
    const p = schema.param(key);
    return p ? values[p.index] * p.step : undefined;
  };
  const sw = (key: string) => {
    const p = schema.param(key);
    return !!p && values[p.index] !== 0;
  };
  const predelay = (v("reverb.predelay") ?? 0) / 1000;
  const level = v("reverb.level") ?? 100;
  const levelDb = level > 0 ? 40 * Math.log10(level / 100) : -120;
  const db = (x: number) => (x > 0 ? 20 * Math.log10(x) : -120);
  const out: ReverbShape = { engine, predelay, levelDb, early: [], tail: { start: predelay, db: levelDb, rt: null, measured: true }, bands: [], notes: [], span: 1 };
  const k = engine.toLowerCase();
  const kHz = (hz: number) => (hz >= 1000 ? `${(hz / 1000).toFixed(1)} kHz` : `${Math.round(hz)} Hz`);

  if (k === "plate") {
    const decay = v("reverb_plate.decay");
    const size = v("reverb_plate.size") ?? 50;
    if (sw("reverb_plate.freeze") || decay === undefined || decay >= 100) out.tail.rt = null;
    else if (decay > 75) out.tail = { ...out.tail, rt: null, atLeast: 10.7 * plateScale(size) };
    else {
      const m = throughMeasured(PLATE_MEASURED, decay, false);
      out.tail = { ...out.tail, rt: m.y * plateScale(size), measured: m.measured };
    }
    const damp = v("reverb_plate.hicut");
    if (damp !== undefined) out.notes.push(`damping ${kHz(damp)}`);
  } else if (k === "spring") {
    const d = v("reverb_spring.decay");
    const s = v("reverb_spring.size") ?? 50;
    if (d !== undefined) {
      const atSize = throughMeasured(SPRING_SIZE, s, false);
      const atDecay = throughMeasured(SPRING_DECAY, d, false);
      out.tail = { ...out.tail, rt: (atDecay.y * atSize.y) / 4.0, measured: atSize.measured && atDecay.measured };
    }
    const f = s / 100;
    out.spring = { loop: (41.7 + 99 * f) / 1000, reflections: [70, 170, 230, 290].map((ms) => (predelay * 1000 + Math.max(ms * f, 2 / 24)) / 1000) };
    const damp = v("reverb_spring.damping");
    if (damp !== undefined) out.notes.push(`top cut ${kHz(4000 * Math.pow(2.88, 1 - damp / 100))}`);
  } else if (k === "hall" || k === "room") {
    const pre = `reverb_${k}`;
    const set = v(`${pre}.decay`);
    const size = v(`${pre}.size`) ?? 10;
    const early = (v(`${pre}.early`) ?? 0) / 100;
    const late = (v(`${pre}.late`) ?? 100) / 100;
    if (early > 0) out.early = EARLY_S.map((t, i) => ({ t: predelay + (t * size) / 10, db: levelDb + db(EARLY_G[i] * early) }));
    out.tail.db = levelDb + db(late);
    if (set !== undefined) {
      const m = throughMeasured(k === "hall" ? HALL_MEASURED : ROOM_MEASURED, set, true);
      out.tail = { ...out.tail, rt: m.y, measured: m.measured };
      if (k === "hall") {
        const lowx = v("reverb_hall.lowx"), lowm = v("reverb_hall.lowm"), highx = v("reverb_hall.highx"), highm = v("reverb_hall.highm");
        if (lowx !== undefined && lowm !== undefined) out.bands.push({ label: `below ${kHz(lowx)} x${lowm.toFixed(2)}`, rt: m.y * lowm });
        if (highx !== undefined && highm !== undefined) out.bands.push({ label: `above ${kHz(highx)} x${highm.toFixed(2)}`, rt: m.y * highm });
      } else {
        const ld = v("reverb_room.ldamp");
        if (ld !== undefined) out.notes.push(`late damping ${kHz(ld)}`);
      }
    }
  }
  const lc = v("reverb.locut"), hc = v("reverb.hicut");
  if (lc !== undefined && hc !== undefined) out.notes.push(`wet ${kHz(lc)} to ${kHz(hc)}`);
  const longest = Math.max(out.tail.rt ?? out.tail.atLeast ?? 3, ...out.bands.map((b) => b.rt));
  out.span = Math.max(0.3, predelay + longest * 1.1, ...out.early.map((e) => e.t * 1.2), ...(out.spring?.reflections ?? []).map((t) => t * 1.1));
  return out;
}

/** The tail's level (dB) at time t (s): flat until it starts, then falling 60 dB in its time. */
export function tailDb(tail: ReverbShape["tail"], t: number): number {
  if (t < tail.start) return -120;
  const rt = tail.rt ?? tail.atLeast;
  return rt ? tail.db - (60 * (t - tail.start)) / rt : tail.db;
}
