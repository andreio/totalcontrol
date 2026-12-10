// The Mod block (firmware 1.3; amplifire-nam schema/blocks/mod.toml, docs/notes/fx-mod.md): one of
// four effects at a time, chosen by mod.mode: a tremolo (five shapes; Photocell the blackface Fender's
// light cell), the 6G12's harmonic tremolo, the Phase 90 (4 stages its circuit; 6, 8, 12 a plain
// phaser), the Uni-Vibe. Mono, between the drive and the pre-EQ. What each mode shows comes from the
// schema's conditions; here only what they cannot say, and how a player looks for the controls.
// Everything goes by the schema's names: a mode, shape or parameter it does not have is left out.

import type { ParamWhen, Schema, SchemaParam } from "./schema.ts";

export interface ControlGroup {
  label: string;
  keys: string[];
  /** Lines under the group (the firmware's own reference points). */
  note?: string | string[];
}

/** Each mode's controls as the player of that effect looks for them, by mode name. */
/** What the two shapes that are a circuit are, said under the Tremolo's shapes (the owner looked for the
 * Fender tremolo and did not find "Photocell", the schema's name): fx-mod.md 2a and 2. */
export const SHAPE_NOTES = [
  "Photocell: the blackface Fender amp tremolo (AB763), its neon lamp and light cell.",
  "Opto: an optical tremolo's lamp and light cell (Guitarix's model): quick to brighten, slower to go dark.",
];

export const MOD_GROUPS: Record<string, ControlGroup[]> = {
  Tremolo: [
    { label: "Tremolo", keys: ["mod.rate", "mod.depth"] },
    { label: "Shape", keys: ["mod.shape", "mod.cell"], note: SHAPE_NOTES },
    { label: "Output", keys: ["mod.level"] },
    { label: "Position", keys: ["mod.place"] },
  ],
  Harmonic: [
    { label: "Vibrato", keys: ["mod.rate", "mod.depth"] },
    { label: "Shape", keys: ["mod.shape"] },
    { label: "Tone", keys: ["mod.xover"], note: "Where bass and treble split: 387 Hz is the 6G12's." },
    { label: "Output", keys: ["mod.level"] },
    { label: "Position", keys: ["mod.place"] },
  ],
  Phaser: [
    { label: "Sweep", keys: ["mod.rate", "mod.depth", "mod.manual"], note: "Depth 50: the Phase 90's own swing; Manual: its trimmer." },
    { label: "Voice", keys: ["mod.stages", "mod.fbk"], note: "4 stages: the Phase 90's circuit; 6, 8, 12: a plain phaser. Feedback 69: the block-logo Phase 90." },
    { label: "Output", keys: ["mod.mix", "mod.level"], note: "Mix 50: the Phase 90's." },
    { label: "Position", keys: ["mod.place"] },
  ],
  "Uni-Vibe": [
    { label: "Vibe", keys: ["mod.rate", "mod.depth", "mod.manual"], note: "Depth is the Intensity; Manual the lamp's idle." },
    { label: "Output", keys: ["mod.mix", "mod.level"], note: "Mix 50: Chorus; 100: Vibrato." },
    { label: "Position", keys: ["mod.place"] },
  ],
};

/** Each mode's typical Rate (Hz), where it is not the schema's default (4 Hz: the tremolo's, 4-6, and
 * the Harmonic's): fx-mod.md 6 and open point 11, "the Uni-Vibe and the Phase 90 want about 1 Hz". */
export const TYPICAL_RATE_HZ: Record<string, number> = { Phaser: 1.0, "Uni-Vibe": 1.0 };

/** What the editor sets beside a change of mod.mode to `next` (the owner, 2026-12-09: one Rate
 * default in the firmware, the editor fits it to the mode): a Rate still at the typical value of the
 * mode it leaves goes to the typical value of the mode it comes to; one he set is left alone. Empty
 * on a schema without the block, and for every other parameter. */
export function modRateFollow(schema: Schema, p: SchemaParam, next: number, values: ArrayLike<number>): { index: number; raw: number }[] {
  const mode = schema.param("mod.mode");
  const rate = schema.param("mod.rate");
  if (!mode || !rate || p.index !== mode.index || values[p.index] === next) return [];
  const typical = (raw: number) => {
    const hz = TYPICAL_RATE_HZ[mode.values[raw] ?? ""];
    return hz === undefined ? rate.default : Math.min(rate.max, Math.max(rate.min, Math.round(hz / rate.step)));
  };
  const from = typical(values[p.index]);
  const to = typical(next);
  return values[rate.index] === from && to !== from ? [{ index: rate.index, raw: to }] : [];
}

/** Each mode's typical Position (the owner, 2026-12-10: "That would be nice"): a phaser and a vibe in
 * front of the drive, the vintage place; a tremolo, harmonic or not, behind the amp, where the blackface
 * Fender's acts (amplifire-nam docs/notes/main.md 23). By the place's value name. */
export const TYPICAL_PLACE: Record<string, string> = { Tremolo: "After amp", Harmonic: "After amp", Phaser: "Before drive", "Uni-Vibe": "Before drive" };

/** What the editor sets beside a change of mod.mode to `next`, by the Rate's rule: a Position still at
 * the typical place of the mode it leaves goes to that of the mode it comes to; one he chose is kept.
 * Empty on a schema without the Position, and for every other parameter. */
export function modPlaceFollow(schema: Schema, p: SchemaParam, next: number, values: ArrayLike<number>): { index: number; raw: number }[] {
  const mode = schema.param("mod.mode");
  const place = schema.param("mod.place");
  if (!mode || !place || p.index !== mode.index || values[p.index] === next) return [];
  const typical = (raw: number) => place.values.indexOf(TYPICAL_PLACE[mode.values[raw] ?? ""] ?? "");
  const from = typical(values[p.index]);
  const to = typical(next);
  return from >= 0 && to >= 0 && values[place.index] === from && to !== from ? [{ index: place.index, raw: to }] : [];
}

/** Said under Cell speed (Tremolo, Photocell). */
export const CELL_NOTE = "1.0: the cell as its data sheets have it, softer and about 10 dB quieter; 4.0: close to a square wave.";

/** Shapes the Harmonic plays as Sine (fx-mod.md 3 and 6: it has no opto; its triode is its shape). */
const AS_SINE_IN_HARMONIC = ["Opto", "Photocell"];

/** The mode's name at these values, where the schema has the block. */
export function modMode(schema: Schema, values: ArrayLike<number>): string | null {
  const m = schema.param("mod.mode");
  return m ? m.values[values[m.index]] ?? null : null;
}

/** The groups of the mode in use; null for a mode this file does not know (shown as the schema has it). */
export function modGroups(schema: Schema, values: ArrayLike<number>): ControlGroup[] | null {
  const mode = modMode(schema, values);
  return mode ? MOD_GROUPS[mode] ?? null : null;
}

/** A condition besides the schema's own, which has room for one: Cell speed (its `when`: Shape
 * Photocell) does something in the Tremolo alone, not in the Harmonic, where the Photocell is a sine.
 * Null for every other parameter, and where the schema has no Tremolo. */
export function modAlso(schema: Schema, p: SchemaParam): ParamWhen | null {
  if (p.key !== "mod.cell") return null;
  const m = schema.param("mod.mode");
  const t = m ? m.values.indexOf("Tremolo") : -1;
  return m && t >= 0 ? { param: m.key, index: m.index, values: [t] } : null;
}

/** The Shape's choices in the mode in use, as buttons side by side: the Tremolo's five (Photocell in
 * sight), the Harmonic's without the two it plays as Sine (the one chosen of those then shows as Sine).
 * Null: another parameter, or another mode. */
export function shapeOptions(schema: Schema, p: SchemaParam, values: ArrayLike<number>): { options: number[]; checked: number } | null {
  if (p.key !== "mod.shape") return null;
  const mode = modMode(schema, values);
  if (mode === "Tremolo") return { options: p.values.map((_, i) => i), checked: values[p.index] };
  if (mode !== "Harmonic") return null;
  const sine = p.values.indexOf("Sine");
  const options = p.values.map((_, i) => i).filter((i) => !AS_SINE_IN_HARMONIC.includes(p.values[i]));
  const raw = values[p.index];
  return { options, checked: options.includes(raw) ? raw : sine };
}

/** The headline: what the block is now, in the player's words. */
export function modLine(schema: Schema, values: ArrayLike<number>): string {
  const v = (k: string) => {
    const p = schema.param(k);
    return p ? values[p.index] * p.step : 0;
  };
  const name = (k: string) => {
    const p = schema.param(k);
    return p ? p.values[values[p.index]] ?? "" : "";
  };
  switch (modMode(schema, values)) {
    case "Tremolo":
      return name("mod.shape") === "Photocell"
        ? `Photocell tremolo, the blackface Fender's light cell, ${Math.round(v("mod.depth"))} % deep`
        : `${name("mod.shape")} tremolo, ${Math.round(v("mod.depth"))} % deep`;
    case "Harmonic": {
      const shape = name("mod.shape");
      return `Harmonic tremolo: bass and treble in turn, split at ${Math.round(v("mod.xover"))} Hz${AS_SINE_IN_HARMONIC.includes(shape) || shape === "Sine" ? "" : `, ${shape.toLowerCase()} wave`}`;
    }
    case "Phaser": {
      const stages = name("mod.stages");
      return stages === "4" ? "4-stage phaser: the Phase 90's circuit" : `${stages}-stage phaser`;
    }
    case "Uni-Vibe": {
      const mix = v("mod.mix");
      return `Uni-Vibe, ${mix >= 100 ? "Vibrato" : mix === 50 ? "Chorus" : mix > 50 ? "between Chorus and Vibrato" : "Chorus, the dry sound stronger"}`;
    }
    default:
      return "";
  }
}
