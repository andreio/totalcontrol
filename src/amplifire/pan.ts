// The preset's two pans (firmware 1.1.0, schema 0x3601c24c on; block `out`, behind out.level):
// the guitar (the dry guitar with the tri chorus and the delay) and the reverb (what the reverb
// and the Room add), each -100 (left) to +100 (right), 0 the centre. The pedal pans by a
// balance law: the near side stays at full level, the far side falls in a straight line to
// silence at the end; both at the centre, the sound is as before. A schema without them has no
// pans: nothing is shown for them. No React here.

import type { Schema, SchemaParam } from "./schema.ts";

export const PAN_KEYS = { guitar: "out.pan", reverb: "out.rev_pan" } as const;

export interface Pans {
  guitar: SchemaParam;
  reverb: SchemaParam;
}

/** The preset's pans, if this schema has them. */
export function pansOf(schema: Schema): Pans | null {
  const guitar = schema.param(PAN_KEYS.guitar);
  const reverb = schema.param(PAN_KEYS.reverb);
  return guitar && reverb ? { guitar, reverb } : null;
}

export const isPan = (p: SchemaParam) => p.key === PAN_KEYS.guitar || p.key === PAN_KEYS.reverb;

/** What a pan says, as the pedal's own words would: "C", "L 100", "R 40". */
export function panText(raw: number): string {
  return raw === 0 ? "C" : raw < 0 ? `L ${-raw}` : `R ${raw}`;
}

/** A pan typed: "C" (or "centre"), "L 40", "R 40", "l40", or a number (minus: left). Undefined
 * for what is not one, or beyond 100. */
export function parsePan(text: string): number | undefined {
  const t = text.trim().toLowerCase().replace(/\s+/g, "");
  if (t === "c" || t === "centre" || t === "center" || t === "0" || t === "l0" || t === "r0") return 0;
  const m = /^([lr])?([+-]?\d+)$/.exec(t);
  if (!m) return undefined;
  const n = Number(m[2]);
  if (m[1] && n < 0) return undefined;
  const raw = m[1] === "l" ? -n : n;
  return Math.abs(raw) <= 100 ? raw : undefined;
}

/** Within this of the centre a drag rests at the centre: it is easy to find. */
export const PAN_DETENT = 3;

/** Where a drag puts a pan: on the centre when near it. */
export const snapPan = (raw: number) => (Math.abs(raw) <= PAN_DETENT ? 0 : raw);

/** The two sides' gains (0 to 1) for a pan, by the pedal's law. */
export function panGains(raw: number): [number, number] {
  const p = Math.max(-100, Math.min(100, raw)) / 100;
  return [p > 0 ? 1 - p : 1, p < 0 ? 1 + p : 1];
}

/** Whether a preset is panned: null where the schema has no pans or both are at the centre,
 * else the two values (for the mark on the Output block). */
export function panState(schema: Schema, values: ArrayLike<number>): { guitar: number; reverb: number } | null {
  const pans = pansOf(schema);
  if (!pans) return null;
  const guitar = values[pans.guitar.index];
  const reverb = values[pans.reverb.index];
  return guitar || reverb ? { guitar, reverb } : null;
}

/** What each pan moves, under its name. */
export const PAN_MOVES: Record<string, string> = {
  [PAN_KEYS.guitar]: "the guitar, tri chorus and delay",
  [PAN_KEYS.reverb]: "what the reverb and the Room add",
};

/** The line of help beside the pans: what he asked for, as the example. */
export const PAN_HELP = "Guitar L 100 and Reverb R 100: the guitar and its echo on the left, the plate on the right.";
