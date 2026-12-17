// The Drop of firmware 1.5 (amplifire-nam: docs/notes/fx-drop.md, schema/blocks/drop.toml): a
// polyphonic drop tune, the guitar one to seven semitones or an octave down, as DigiTech's Drop has
// it, first in the chain. What a setting of its one knob makes of a guitar in standard tuning (the
// six strings, the tuning's name), how late a picked note comes, and which footswitches toggle it.

import type { Schema, SchemaParam } from "./schema.ts";

/** The six open strings in standard tuning, low to high, as MIDI numbers (E2 A2 D3 G3 B3 E4). */
export const STANDARD = [40, 45, 50, 55, 59, 64];

/** A setting of drop.shift, read from its value's name ("-2 semitones", "Octave", "Oct + Dry"). */
export interface DropShift {
  /** Semitones down. */
  semitones: number;
  /** The dry guitar beside the octave, each at equal level (the original's OCT + DRY). */
  dry: boolean;
  /** The dial's label ("-2", "OCT", "OCT+DRY"). */
  dial: string;
}

export function dropShift(name: string): DropShift | null {
  const st = /^-(\d+) semitones?$/.exec(name.trim());
  if (st) return { semitones: Number(st[1]), dry: false, dial: `−${st[1]}` };
  if (/^oct(ave)?$/i.test(name.trim())) return { semitones: 12, dry: false, dial: "OCT" };
  if (/^oct(ave)?\s*\+\s*dry$/i.test(name.trim())) return { semitones: 12, dry: true, dial: "OCT+DRY" };
  return null;
}

const SHARPS = ["C", "C♯", "D", "D♯", "E", "F", "F♯", "G", "G♯", "A", "A♯", "B"];
const FLATS = ["C", "D♭", "D", "E♭", "E", "F", "G♭", "G", "A♭", "A", "B♭", "B"];

/** The tunings a guitar in standard tuning becomes, by semitones down: their names and whether
 * their notes are written with flats (E♭ A♭ D♭ G♭ B♭ E♭) or sharps (C♯ F♯ B E G♯ C♯). */
const TUNINGS: Record<number, { name: string; flats: boolean }> = {
  0: { name: "Standard", flats: false },
  1: { name: "E♭ standard", flats: true },
  2: { name: "D standard", flats: false },
  3: { name: "C♯ standard", flats: false },
  4: { name: "C standard", flats: true },
  5: { name: "B standard", flats: false },
  6: { name: "B♭ standard", flats: true },
  7: { name: "A standard", flats: false },
  12: { name: "An octave down", flats: false },
};

export interface StringNote {
  /** "D", "E♭": the note's name; its octave (scientific: E2 is the low E string). */
  name: string;
  octave: number;
  midi: number;
}

export const noteOf = (midi: number, flats = false): StringNote => ({
  name: (flats ? FLATS : SHARPS)[((midi % 12) + 12) % 12],
  octave: Math.floor(midi / 12) - 1,
  midi,
});

/** What a guitar in standard tuning sounds like through the Drop at this setting: the tuning's
 * name, the six strings as they sound, and how late a picked note comes. */
export interface DropTuning {
  name: string;
  strings: StringNote[];
  /** The strings as they are tuned (standard). */
  open: StringNote[];
  dry: boolean;
  /** The pick to the sound, ms: 1 ms at the input's pace, 1 / r of it at the slower read
   * (docs/notes/fx-drop.md 1: "a picked note is late by 1 / r ms"). */
  pickMs: number;
}

export function dropTuning(shift: DropShift): DropTuning {
  const t = TUNINGS[shift.semitones] ?? { name: `${shift.semitones} semitones down`, flats: false };
  return {
    name: shift.dry ? "Octave and dry" : t.name,
    strings: STANDARD.map((m) => noteOf(m - shift.semitones, t.flats)),
    open: STANDARD.map((m) => noteOf(m)),
    dry: shift.dry,
    pickMs: Math.pow(2, shift.semitones / 12),
  };
}

/** The Drop's parameters; null for a schema without it (a pedal before 1.5). */
export interface DropParams {
  on: SchemaParam;
  shift: SchemaParam;
  mom?: SchemaParam;
}

export function dropOf(schema: Schema): DropParams | null {
  const on = schema.param("drop.on");
  const shift = schema.param("drop.shift");
  if (!schema.block("drop") || !on || !shift || shift.type !== "enum") return null;
  return { on, shift, mom: schema.param("drop.mom") };
}

/** The footswitches that toggle the Drop, by mode and the printed switch of their list's entry
 * ("Stomp 3", "Hybrid 6"): Momentary acts on these. `labels`: the printed switch of each entry
 * where the pedal's are not the settings' own (settings.ts SwitchLayout: the 6); an entry past
 * them has no switch. */
export function dropSwitches(
  schema: Schema,
  values: ArrayLike<number>,
  labels: { stomp: string[] | null; hybrid: string[] | null } = { stomp: null, hybrid: null }
): string[] {
  const on = schema.param("drop.on");
  if (!on) return [];
  const id = schema.ref(on);
  const out: string[] = [];
  for (const [fn, par, mode, names] of [
    ["fs_fn", "fs_par", "Stomp", labels.stomp],
    ["hy_fn", "hy_par", "Hybrid", labels.hybrid],
  ] as const) {
    for (let i = 0; schema.param(`panel.${fn}${i}`); i++) {
      const f = schema.param(`panel.${fn}${i}`)!;
      const p = schema.param(`panel.${par}${i}`);
      if (!p || !/toggle/i.test(f.values[values[f.index]] ?? "") || values[p.index] !== id) continue;
      const label = names ? names[i] : /(\S+)$/.exec(f.name)?.[1];
      if (label) out.push(`${mode} ${label}`);
    }
  }
  return out;
}
