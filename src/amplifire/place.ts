// The Positions (firmware 1.3; amplifire-nam docs/notes/main.md 23 and 24; the chorus and the flanger
// since 1.3.1, main.md 26): where five blocks sit in the chain, by a parameter of their own, "Position"
// (short "Place"). The compressor, the chorus and the flanger: Before drive (behind the wah, in that
// order) or After amp. The Mod block: Before drive (behind the flanger), After drive (in front
// of the pre-EQ) or After amp. After amp is right behind the amp model, in front of the cabinet, one
// channel still; the compressor first, then the chorus, the flanger and the Mod block. The delay: After amp (its place in every mode) or Before amp (the
// last thing in front of the amp, mono), offered only in the modes its `values_when` names (Analog and
// Tape); in another mode the firmware keeps it after the amp whatever the parameter says. The chain
// draws each where it is (chain.ts PLACED); this is what the views say about it.

import type { Schema, SchemaParam } from "./schema.ts";

/** The Position parameters, by key. */
export const PLACE_KEYS = ["comp.place", "chorus.place", "flanger.place", "mod.place", "delay.place"];

/** What each place means to a player, by parameter and value name (the editor's words). */
const PLACE_NOTES: Record<string, string> = {
  "comp.place:Before drive": "In front of the drive: it evens out your playing before the drive and the amp.",
  "comp.place:After amp": "Behind the amp, in front of the cabinet: it levels the amped sound.",
  "chorus.place:Before drive": "In front of the drive: the pedal-into-amp sound, the amp's distortion thickens the chorus.",
  "chorus.place:After amp": "Behind the amp, in front of the cabinet: a cleaner, wider shimmer over the amped sound.",
  "flanger.place:Before drive": "In front of the drive: the pedal-into-amp sound, the sweep is smoothed by the amp's distortion.",
  "flanger.place:After amp": "Behind the amp, in front of the cabinet: the sweep is at its most pronounced, the jet over the whole amped sound.",
  "mod.place:Before drive": "In front of the drive: the vintage place for a phaser or a Uni-Vibe.",
  "mod.place:After drive": "Behind the drive: the sweep comes out more pronounced.",
  "mod.place:After amp": "Behind the amp, in front of the cabinet: where a tremolo belongs, and where the blackface Fender's own tremolo acts.",
  "delay.place:Before amp": "In front of the amp, one channel: the repeats run into the amp's distortion.",
  "delay.place:After amp": "Behind the amp, in stereo: the repeats of the amped sound.",
};

/** Whether value i of p is offered at these values (its `values_when`; always without one). */
export function valueOffered(p: SchemaParam, i: number, values: ArrayLike<number>): boolean {
  const w = p.values_when?.[String(i)];
  return !w || w.values.includes(values[w.index]);
}

/** Why value i of p is not offered, from its condition: "Only with Mode Analog or Tape". */
export function offeredReason(schema: Schema, p: SchemaParam, i: number): string | null {
  const w = p.values_when?.[String(i)];
  if (!w) return null;
  const by = schema.params[w.index];
  if (!by) return null;
  const names = w.values.map((v) => by.values[v] ?? String(v));
  return `Only with ${by.name} ${names.length > 1 ? `${names.slice(0, -1).join(", ")} or ${names[names.length - 1]}` : names[0]}`;
}

/** The place in force: the value asked for, or the default where that value's condition does not hold
 * (the firmware keeps the block there: the delay after the amp). */
export function placeInForce(p: SchemaParam, values: ArrayLike<number>): number {
  const v = values[p.index];
  return valueOffered(p, v, values) ? v : p.default;
}

/** The line said under a Position: what the place in force means, and that the one asked for is not it. */
export function placeNote(p: SchemaParam, values: ArrayLike<number>): string | null {
  const asked = values[p.index];
  const now = placeInForce(p, values);
  const note = PLACE_NOTES[`${p.key}:${p.values[now]}`] ?? null;
  if (asked === now) return note;
  return `${p.values[asked]} is not used in this mode: the block stays ${p.values[now].toLowerCase()}.${note ? ` ${note}` : ""}`;
}

/** Settings of the delay that do nothing while it is in front of the amp, with why (main.md 24): Spread
 * (one channel there), and Analog's Quality (its one line runs there, whatever is asked). Empty elsewhere. */
export function placeDim(schema: Schema, values: ArrayLike<number>): Map<string, string> {
  const out = new Map<string, string>();
  const place = schema.param("delay.place");
  if (!place) return out;
  const now = place.values[placeInForce(place, values)] ?? "";
  if (!/before amp/i.test(now)) return out;
  if (schema.param("delay.spread")) out.set("delay.spread", "No effect in front of the amp: the delay is one channel there.");
  const mode = schema.param("delay.mode");
  if (mode && /^analog$/i.test(mode.values[values[mode.index]] ?? "") && schema.param("delay.quality"))
    out.set("delay.quality", "In front of the amp Analog runs its one line (Eco), whatever is asked here.");
  return out;
}
