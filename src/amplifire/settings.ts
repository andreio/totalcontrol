// The pedal's settings (the schema's global blocks) sorted for the Setup page: what a player
// sets (the input's hand-over and trim, outputs, footswitches, knobs, expression pedals, MIDI,
// the system, the tuner), and what
// only the hardware or a developer needs, kept in an "Advanced / hardware" place that is closed
// at first: the panel's maps (which switch, knob and light is which: right by default on the
// AmpliFIRE 12 since 2026-12-04), the inputs' raw calibration, the diagnostics' settings. Every
// setting lands in one section; one no rule names goes to the advanced "Other" section.

import type { Schema, SchemaParam } from "./schema.ts";
import { INPUT_KEYS } from "./input.ts";
import { MODEL_AF3, MODEL_AF6 } from "./hardware.ts";

export interface SettingsSection {
  id: string;
  title: string;
  params: SchemaParam[];
  advanced: boolean;
}

/** The sections in the order they are shown, each with the settings it takes (by key; the
 * first rule that matches wins). */
const RULES: { id: string; title: string; advanced: boolean; match: (p: SchemaParam) => boolean; order?: readonly string[] }[] = [
  // the guitar's way in (0xa8aba9ca on): the trim and the hand-over between the two channels;
  // the block's calibration (ratio, polarity) stays the hardware's, below
  { id: "input", title: "Input", advanced: false, match: (p) => (INPUT_KEYS as readonly string[]).includes(p.key), order: INPUT_KEYS },
  { id: "outputs", title: "Outputs", advanced: false, match: (p) => p.block === "out_set" },
  { id: "footswitches", title: "Footswitches", advanced: false, match: (p) => /^panel\.(fs_mode|fs_fn\d+|fs_par\d+|hy_fn\d+|hy_par\d+|tap_par)$/.test(p.key) },
  { id: "knobs", title: "Knobs", advanced: false, match: (p) => /^panel\.(kn_par\d+|kn_mode)$/.test(p.key) },
  { id: "expression", title: "Expression pedals", advanced: false, match: (p) => /^panel\.(ex_scope\d+|ex_dead\d+|gx_\w+)$/.test(p.key) },
  { id: "midi", title: "MIDI", advanced: false, match: (p) => /^panel\.cc_\w+$/.test(p.key) },
  { id: "system", title: "System", advanced: false, match: (p) => p.block === "sys" },
  { id: "tuner", title: "Tuner", advanced: false, match: (p) => p.block === "tuner" },
  // firmware 1.5: the looper's settings (its page has them too; looper.cmd is an action, not shown)
  { id: "looper", title: "Looper", advanced: false, match: (p) => p.block === "looper" },
  {
    id: "panel",
    title: "Panel map",
    advanced: true,
    match: (p) => /^panel\.(press|led_inv|sw_map\d+|kn_map\d+|led_map\d+|led_red\d+)$/.test(p.key),
  },
  {
    id: "calibration",
    title: "Input calibration",
    advanced: true,
    match: (p) => /^panel\.(ex_min\d+|ex_max\d+)$/.test(p.key) || p.block === "in" || p.block === "nam_set",
  },
  { id: "diagnostics", title: "Diagnostics", advanced: true, match: (p) => p.block === "sys_diag" },
];

export function settingsSections(schema: Schema): SettingsSection[] {
  const sections: SettingsSection[] = RULES.map((r) => ({ id: r.id, title: r.title, advanced: r.advanced, params: [] }));
  const other: SettingsSection = { id: "other", title: "Other", advanced: true, params: [] };
  for (const p of schema.params.slice(schema.nPreset)) {
    const k = RULES.findIndex((r) => r.match(p));
    (k >= 0 ? sections[k] : other).params.push(p);
  }
  RULES.forEach((r, k) => {
    if (r.order) sections[k].params.sort((a, b) => r.order!.indexOf(a.key) - r.order!.indexOf(b.key));
  });
  return [...sections, other].filter((x) => x.params.length);
}

/** A footswitch's name from its setting's name: "Stomp does 0" -> "0", "Hybrid toggles 6" -> "6". */
export const switchLabel = (p: SchemaParam) => /(\S+)$/.exec(p.name)?.[1] ?? p.name;

/** The footswitches by pedal: how many presets a bank has, what each mode's switches do, which
 * printed switch takes each entry of the Stomp and Hybrid lists (null: the 12's own labels, from the
 * settings' names; an empty Hybrid list: no Hybrid mode), and how the mode and the tuner are
 * reached. The 12: ten switches and two arrows. The 6, from firmware 1.3.1 (amplifire-nam
 * docs/firmware.md): its 3 and 6 are the arrows, its 1, 2, 4 and 5 the four footswitches, banks of
 * four; before 1.3.1 a 6 ran the 12's layout on the switches it has. The 3 (the original
 * three-switch AmpliFIRE, firmware 1.4.2: the first it runs): three footswitches, each acting when
 * let go, banks of three ("Bank 00", presets 1-3, to "Bank 42", 127 and 128); 1 and 2 pressed
 * together are the down arrow, 2 and 3 the up arrow; FS 1 held is the next mode, FS 3 held the
 * tuner; Presets and Stomp only (a stored Hybrid acts as Presets). */
export interface SwitchLayout {
  bank: number;
  notes: Record<string, string>;
  stomp: string[] | null;
  hybrid: string[] | null;
  hybridTitle: string;
  hold: string;
  /** The printed switches as they sit, the upper row first ("up" and "down": the 12's arrows), and
   * which of them are the arrows. */
  rows: string[][];
  arrows: { up: string; down: string };
  /** The Looper mode (firmware 1.5): the switches the looper takes, by printed label (the others
   * do their Stomp list's entries, the arrows step through the presets). */
  looper: Record<string, "loop" | "stop" | "undo" | "clear">;
}
const LAYOUT_12: SwitchLayout = {
  bank: 10,
  notes: {
    presets: "1-9 and 0 load the bank's presets. The arrows change the bank.",
    stomp: "Each switch does what is set in the Stomp list. The arrows step through the presets.",
    hybrid: "1-5 load the bank's first five presets; 6-9 and 0 do what is set in the Hybrid list.",
    looper: "1 LOOP: each press does the next step (record, play, overdub, play); hold it 1 s to undo, or to clear when stopped. 2 STOP; hold it 1 s and let go on the beat to start from the top, overdubbing. 3 UNDO / REDO, 4 CLEAR (held). 5-9 and 0 do what is set in the Stomp list. The arrows step through the presets.",
  },
  stomp: null,
  hybrid: null,
  hybridTitle: "Hybrid list (6-9, 0)",
  hold: "On the pedal: hold the up arrow for the next mode, the down arrow for the tuner.",
  rows: [["6", "7", "8", "9", "0", "up"], ["1", "2", "3", "4", "5", "down"]],
  arrows: { up: "up", down: "down" },
  looper: { "1": "loop", "2": "stop", "3": "undo", "4": "clear" },
};
const LAYOUT_6: SwitchLayout = {
  bank: 4,
  notes: {
    presets: "1, 2, 4 and 5 load the bank's four presets. 3 (down) and 6 (up) change the bank.",
    stomp: "1, 2, 4 and 5 do the first four entries of the Stomp list. 3 and 6 step through the presets.",
    hybrid: "1 and 2 load the bank's first two presets and, pressed again, the other two (or the preset's own B); 4 and 5 do the first two entries of the Hybrid list.",
    looper: "1 LOOP: each press does the next step (record, play, overdub, play); hold it 1 s to undo, or to clear when stopped. 2 STOP; hold it 1 s and let go on the beat to start from the top, overdubbing. 4 UNDO / REDO, 5 CLEAR (held). 3 and 6 step through the presets.",
  },
  stomp: ["1", "2", "4", "5"],
  hybrid: ["4", "5"],
  hybridTitle: "Hybrid list (4, 5)",
  hold: "On the pedal: hold 6 for the next mode, 3 for the tuner.",
  rows: [["4", "5", "6"], ["1", "2", "3"]],
  arrows: { up: "6", down: "3" },
  looper: { "1": "loop", "2": "stop", "4": "undo", "5": "clear" },
};
const LAYOUT_3: SwitchLayout = {
  bank: 3,
  notes: {
    presets: "1, 2 and 3 load the bank's three presets (the loaded one, pressed again, its B). 1+2 together (down) and 2+3 (up) change the bank.",
    stomp: "1, 2 and 3 do the first three entries of the Stomp list. 1+2 together (back) and 2+3 (forward) step through the stored presets.",
    hybrid: "The AmpliFIRE 3 has no Hybrid mode: set to Hybrid, it acts as in Presets.",
    looper: "1 LOOP and 2 STOP act as you press them (hold 2 to clear); 3 goes to the next preset when let go, and held leaves the Looper mode while the loop plays on.",
  },
  stomp: ["1", "2", "3"],
  hybrid: [],
  hybridTitle: "Hybrid list",
  hold: "On the pedal: each switch acts when let go. Hold 1 for the next mode, 3 for the tuner.",
  rows: [["1", "2", "3"]],
  // (in the Looper mode 3 steps to the next preset and, held, to the next mode: shown as the up arrow)
  arrows: { up: "3", down: "" },
  looper: { "1": "loop", "2": "stop" },
};
/** The layout of this pedal: `model` the controller's model byte (hardware.ts: 2 is the 6, 0 the
 * 3), `firmware` what the NAM firmware reports (none: not known, taken as current). */
export function switchLayout(model: number | null | undefined, firmware?: readonly number[] | null): SwitchLayout {
  if (model === MODEL_AF3) return LAYOUT_3;
  const [a, b, c] = firmware ?? [1, 3, 1];
  const has6 = a > 1 || (a === 1 && (b > 3 || (b === 3 && c >= 1)));
  return model === MODEL_AF6 && has6 ? LAYOUT_6 : LAYOUT_12;
}

/** The footswitch lists: what each switch does and what it toggles, in Stomp mode (1-9, 0) and
 * in Hybrid mode (6-9, 0), each a row of (function, target). */
export function switchLists(schema: Schema): { stomp: [SchemaParam, SchemaParam | undefined][]; hybrid: [SchemaParam, SchemaParam | undefined][] } {
  const list = (fn: string, par: string) => {
    const out: [SchemaParam, SchemaParam | undefined][] = [];
    for (let i = 0; schema.param(`panel.${fn}${i}`); i++) out.push([schema.param(`panel.${fn}${i}`)!, schema.param(`panel.${par}${i}`)]);
    return out;
  };
  return { stomp: list("fs_fn", "fs_par"), hybrid: list("hy_fn", "hy_par") };
}

/** The expression pedals' settings as a table: a row per kind (label, then pedal 1's and pedal
 * 2's setting), in the player's words. Settings of the section no row takes are left over. */
const EXPRESSION_ROWS: [string, string][] = [
  ["ex_scope", "Assignment"],
  ["gx_par", "Global target"],
  ["gx_heel", "Global heel"],
  ["gx_toe", "Global toe"],
  ["gx_curve", "Global curve"],
  ["ex_dead", "Heel zone"],
];

export function expressionTable(schema: Schema, section: SettingsSection): { rows: { label: string; params: SchemaParam[] }[]; rest: SchemaParam[] } {
  const rows: { label: string; params: SchemaParam[] }[] = [];
  const used = new Set<string>();
  for (const [stem, label] of EXPRESSION_ROWS) {
    const params: SchemaParam[] = [];
    for (let i = 0; schema.param(`panel.${stem}${i}`); i++) params.push(schema.param(`panel.${stem}${i}`)!);
    if (!params.length) continue;
    params.forEach((p) => used.add(p.key));
    rows.push({ label, params });
  }
  return { rows, rest: section.params.filter((p) => !used.has(p.key)) };
}
