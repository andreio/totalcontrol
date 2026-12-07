// The pedal's input (block `in`, amplifire-nam schema/blocks/in.toml): the guitar reaches the
// converters twice, on a headroom channel and on a quiet one `in.ratio` times hotter (about
// 20 dB) with far less hiss. Since 2026-12-06 (schema 0xa8aba9ca) the player sets how the pedal
// hands over from the quiet channel to the headroom one (in.blend, in.blend_w, in.hold, in.rel)
// and a trim on the guitar after the two (in.trim). A schema from before has none of them.
//
// The input meters (METERS words 0 and 1): the headroom channel's peak, the level the pedal works
// with, and the quiet channel's, which reaches its top in ordinary playing: the pedal has handed
// over before it does. The clip flag's bit 0 is the headroom channel's alone on the same firmware;
// before it, either channel's, so a quiet channel at its top lit it.

import type { Schema, SchemaParam } from "./schema.ts";

/** The player's input settings, in the order Setup shows them (the trim first). */
export const INPUT_KEYS = ["in.trim", "in.blend", "in.blend_w", "in.hold", "in.rel"] as const;
/** The input's calibration, the hardware's (Advanced). */
export const CALIBRATION_KEYS = ["in.ratio", "in.pol"] as const;

export interface InputParams {
  trim: SchemaParam;
  blend: SchemaParam;
  width: SchemaParam;
  hold: SchemaParam;
  rel: SchemaParam;
  /** The quiet channel's gain over the headroom one (the hardware's calibration). */
  ratio?: SchemaParam;
  /** The five, in INPUT_KEYS' order. */
  list: SchemaParam[];
}

/** The input's player settings, if this schema has them (0xa8aba9ca on). */
export function inputOf(schema: Schema): InputParams | null {
  const list = INPUT_KEYS.map((k) => schema.param(k));
  if (list.some((p) => !p)) return null;
  const [trim, blend, width, hold, rel] = list as SchemaParam[];
  return { trim, blend, width, hold, rel, ratio: schema.param("in.ratio"), list: list as SchemaParam[] };
}

/** What each setting does, as one hears it (in.toml's comments, in the owner's words). */
export const INPUT_HELP: Record<(typeof INPUT_KEYS)[number], string> = {
  "in.trim":
    "The guitar's level into everything after the input (tuner, wah, compressor, drive, amp), for weak or hot pickups. It does not move where the inputs clip. A change steps at once: it can click under a held note.",
  "in.blend": "The level on the quiet channel from which the headroom channel plays alone. Higher: quieter, the quiet channel used closer to its top.",
  "in.blend_w": "How far below the hand-over the blend begins. Narrow: the change of hiss comes as a step; wide: it starts earlier and creeps in.",
  "in.hold": "How long a loud note keeps the headroom channel after its peak, before the way back to the quiet channel begins.",
  "in.rel": "How fast the way back to the quiet channel goes after the hold. Short: the hiss drops quickly, but a fading note may cross back and forth; long: the tail stays on the headroom channel, its hiss with it.",
};

/** The section's explanation of the two channels; `ratio`: the quiet channel's gain (x). */
export function inputExplanation(ratio = 10): string {
  const db = Math.round(20 * Math.log10(ratio));
  return (
    `The guitar is taken in twice: on a headroom channel, and on a quiet channel ${db} dB hotter with far less hiss, used while you play softly. ` +
    "The hand-over sets how close to its top the quiet channel is used: later means less of a hiss step when a note, or a hand on the strings, crosses it; " +
    "too late, and the quiet channel's own distortion near its top comes through."
  );
}

/** The five settings at their defaults: [setting, raw default]. */
export const inputDefaults = (p: InputParams): [SchemaParam, number][] => p.list.map((x) => [x, x.default]);

/** "Back to defaults": the five set to the schema's defaults, live, as when they are moved (the
 * calibration is not touched; nothing is stored). */
export function resetInput(s: { setParam(index: number, raw: number): void }, p: InputParams) {
  for (const [x, raw] of inputDefaults(p)) s.setParam(x.index, raw);
}

/** The meters' bars by the chain: their scale, from -60 dB (the bottom) to full scale (the top). */
export const BAR_FLOOR_DB = -60;
/** Where a level (full scale 1) sits on a bar, 0 the bottom to 1 the top. */
export const barShare = (x: number) => (x > 0 ? Math.max(0, Math.min(1, (20 * Math.log10(x) - BAR_FLOOR_DB) / -BAR_FLOOR_DB)) : 0);

/** A level in dB as these settings count it: 6 dB to a factor of two (in.toml). */
export const fromDb6 = (db: number) => Math.pow(2, db / 6);

/** Where the hand-over lies on the quiet channel's own scale (its full scale 1): the blend
 * begins at `from` and the headroom channel plays alone from `to`. */
export function handOver(p: InputParams, values: ArrayLike<number>): { from: number; to: number } {
  const blend = values[p.blend.index] * p.blend.step;
  const width = values[p.width.index] * p.width.step;
  return { from: fromDb6(blend - width), to: fromDb6(blend) };
}

/** The red light by the input meters: real clipping only. On a firmware with the hand-over the
 * clip flag's bit 0 is the headroom channel's alone; before it either channel's (the quiet
 * channel at its top lit it), so there the headroom channel's own peak tells. */
export function inputClipped(newMeaning: boolean, clipBits: number, inLo: number): boolean {
  return newMeaning ? (clipBits & 1) !== 0 : inLo >= 0.999;
}
