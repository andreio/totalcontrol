// The rotary speaker (firmware 1.3): the tri chorus block's fifth mode, tri.mode Rotary (amplifire-nam
// schema/blocks/tri.toml, docs/notes/fx-rotary.md): a horn and a drum turning, the amplifier's drive.
// Its seven rt_ parameters carry their own `when` (Rotary). Of the tri chorus's own, Mix and Stereo
// are the rotary's too (Mix: 0 the dry signal, 100 the rotary alone; Stereo: each side its
// microphone, off half of each in both); the rest do nothing in that mode, which the schema does not
// say (they have no `when`): rotaryWhen says it for them. A schema without the mode: nothing here applies.

import type { ParamWhen, Schema, SchemaParam } from "./schema.ts";
import type { ControlGroup } from "./mod.ts";

/** The tri chorus's parameters that the rotary uses as well. */
export const ROTARY_SHARED = ["tri.on", "tri.mode", "tri.mix", "tri.stereo"];

/** Its controls as a player looks for them: the speed switch and the speeds, the rotors, the drive,
 * the mix. */
export const MIX_NOTE = "100: the rotary alone; below it the dry sound comes in.";
export const ROTARY_GROUPS: ControlGroup[] = [
  { label: "Speed", keys: ["tri.rt_speed", "tri.rt_slow", "tri.rt_fast", "tri.rt_ramp"] },
  { label: "Rotors", keys: ["tri.rt_bal", "tri.rt_depth"] },
  { label: "Drive", keys: ["tri.rt_drive"] },
  { label: "Mix", keys: ["tri.mix", "tri.stereo"], note: MIX_NOTE },
];

/** The drum against the horn (a 147 measured: horn 48 / 400 rpm, drum 40 / 342 rpm), and the time
 * each takes to reach a new speed at Ramp time 100 (95 %, a 122XB measured): fx-rotary.md 3. */
export const DRUM_SLOW = 40 / 48;
export const DRUM_FAST = 342 / 400;
export const HORN_RAMP_S = 0.9;
export const DRUM_RAMP_S = 5.5;

/** tri.mode and its Rotary value, where the schema has the mode. */
export function rotaryMode(schema: Schema): { mode: SchemaParam; value: number } | null {
  const mode = schema.param("tri.mode");
  const value = mode ? mode.values.findIndex((v) => /^rotary$/i.test(v)) : -1;
  return mode && value >= 0 ? { mode, value } : null;
}

/** Whether the tri chorus is the rotary speaker at these values. */
export function isRotary(schema: Schema, values: ArrayLike<number>): boolean {
  const r = rotaryMode(schema);
  return !!r && values[r.mode.index] === r.value;
}

/** For a parameter of the tri chorus's own that means nothing to the rotary: shown in the other
 * modes only. Null for every other parameter, and on a schema without the mode. */
export function rotaryWhen(schema: Schema, p: SchemaParam): ParamWhen | null {
  if (p.block !== "tri" || p.key.startsWith("tri.rt_") || ROTARY_SHARED.includes(p.key)) return null;
  const r = rotaryMode(schema);
  if (!r) return null;
  return { param: r.mode.key, index: r.mode.index, values: r.mode.values.map((_, i) => i).filter((i) => i !== r.value) };
}

/** The rotors' speeds (Hz) at the speed switch's value (Slow, Fast; Stop: null, they coast to a halt). */
export function rotorSpeeds(speed: number, slowHz: number, fastHz: number): { horn: number; drum: number } | null {
  if (speed === 0) return { horn: slowHz, drum: slowHz * DRUM_SLOW };
  if (speed === 1) return { horn: fastHz, drum: fastHz * DRUM_FAST };
  return null;
}
