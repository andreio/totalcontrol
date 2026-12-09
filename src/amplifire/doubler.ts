// The Doubler as its picture shows it: no repeats, the guitar and one or two doubles a few tens of
// milliseconds behind it. Until firmware 1.2.0 the delay's seventh mode (amplifire-nam
// schema/blocks/delay.toml, docs/notes/fx-doubler.md, 2026-12-05): d_voices (Doubles: One, Two),
// d_offset (Offset, ms), d_second (Second offset, % later than the first), d_loose (Looseness),
// d_rate (Drift rate), d_level (Doubles' level), and the delay's own spread. From firmware 1.3 a
// block of its own, `dbl` (docs/notes/fx-dbl.md), beside any delay mode: the same six under the same
// stored ids (the block's key is "delay"), its own on, spread and cuts, and Detune, the micropitch:
// the first double that many cents sharp, the second as many flat (one double: sharp).

import type { Schema, SchemaParam } from "./schema.ts";

/** The Offset's top where the schema says none: 80 ms until firmware 1.1.1, which takes it to 110. */
export const OFFSET_MAX_MS = 80;
/** Firmware 1.3: the Offset is held to this while Detune is above 0 (fx_dbl.asm fx_dbl_par_a: the
 * line's room for the detuned read points), whatever the parameter says (up to 110). */
export const DETUNE_OFFSET_MAX_MS = 98;
/** The second double's nominal offset is held to this (and never put before the first). */
export const SECOND_MAX_MS = 80;
/** Past this a double is heard as a slapback more than as a second guitar. */
export const SLAPBACK_MS = 60;

/** The Second offset, in the delay (1.2.0 and before) and in the Doubler block (1.3). */
export const SECOND_KEYS = ["delay.d_second", "dbl.second"];
/** Said under the Second offset, the firmware's rule for it (fx_delay_dbl.asm, fx_dbl.asm fx_dbl_par_a). */
export const SECOND_RULE = "At most 80 ms, and never before the first double: with an Offset above 80 ms both sit at the Offset.";
export const SLAPBACK_TEXT = "past 60 ms heard as a slapback more than as a second guitar";

/** What the picture is drawn from: the delay's Doubler mode (1.2.0 and before)... */
export const MODE_KEYS = {
  voices: "delay.d_voices",
  offset: "delay.d_offset",
  second: "delay.d_second",
  loose: "delay.d_loose",
  drift: "delay.d_rate",
  level: "delay.d_level",
  spread: "delay.spread",
  detune: "",
};
/** ... and the Doubler block (1.3). */
export const BLOCK_KEYS: typeof MODE_KEYS = {
  voices: "dbl.voices",
  offset: "dbl.offset",
  second: "dbl.second",
  loose: "dbl.loose",
  drift: "dbl.rate",
  level: "dbl.level",
  spread: "dbl.spread",
  detune: "dbl.detune",
};

/** A micropitch to start from (amplifire-nam pedal/notes/handover/effects-1.3-plan.md 8.8): two
 * doubles close behind, fixed, nine cents apart either way. Values in the parameters' units. */
export const MICROPITCH: Record<string, number> = { "dbl.on": 1, "dbl.voices": 1, "dbl.offset": 15, "dbl.second": 50, "dbl.loose": 0, "dbl.detune": 9 };
export const MICROPITCH_TEXT = "Two doubles, Offset 15 ms, Second offset 50 %, Looseness 0, Detune 9 ct";

/** The second double's nominal offset (ms): that many per cent later than the first, 80 ms at
 * most, never before the first (1.1.1: from an Offset of 80 ms on, the first's). Each note's own
 * is drawn round it. */
export const secondOffset = (first: number, secondPct: number) => Math.min(first * (1 + secondPct / 100), Math.max(SECOND_MAX_MS, first));

/** The Offset's top as the firmware plays it: the schema's (80 or 110 ms), 98 while detuned. */
export const offsetTop = (schemaTop: number | undefined, detuneCents = 0) =>
  detuneCents > 0 ? Math.min(DETUNE_OFFSET_MAX_MS, schemaTop ?? OFFSET_MAX_MS) : schemaTop ?? OFFSET_MAX_MS;

/** Where the Doubler's doubles are, from its own parameters (`maxOffset`: the Offset's top as
 * played, offsetTop): one double on the right, the guitar on the left; two doubles, the guitar on
 * both sides and a double on each (the first on the right, the second, that many per cent later, on
 * the left). Each note's double lands within +-50 % of its offset at looseness 100, the stretch
 * shaded; with Spread below 100 each side has (1 - spread) of the other's sound too, drawn smaller.
 * `cents` on a double: its detune (the first sharp, the second flat). */
export function doublerLayout(o: { two: boolean; offset: number; second: number; loose: number; level: number; spread: number; maxOffset?: number; detune?: number }) {
  const off1 = Math.min(o.maxOffset ?? OFFSET_MAX_MS, o.offset);
  const off2 = secondOffset(off1, o.second);
  const c = o.detune ?? 0;
  // (a note's offset is drawn within +-50 % x looseness of the nominal, with no ceiling: the line
  // holds 1.5 times the longest Offset)
  const swing = (ms: number): [number, number] => [ms * (1 - 0.5 * o.loose), ms * (1 + 0.5 * o.loose)];
  const other = 1 - o.spread;
  type Mark = { lane: "L" | "R"; t: number; a: number; double: boolean; range?: [number, number]; cents?: number };
  const marks: Mark[] = [];
  if (o.two) {
    // the guitar as it is, a double added to each side
    for (const lane of ["L", "R"] as const) marks.push({ lane, t: 0, a: 1, double: false });
    marks.push({ lane: "R", t: off1, a: o.level, double: true, range: swing(off1), ...(c ? { cents: c } : {}) });
    marks.push({ lane: "L", t: off2, a: o.level, double: true, range: swing(off2), ...(c ? { cents: -c } : {}) });
    if (other > 0) {
      marks.push({ lane: "L", t: off1, a: o.level * other, double: true });
      marks.push({ lane: "R", t: off2, a: o.level * other, double: true });
    }
  } else {
    // the guitar on the left, its double on the right
    marks.push({ lane: "L", t: 0, a: 1, double: false });
    marks.push({ lane: "R", t: off1, a: o.level, double: true, range: swing(off1), ...(c ? { cents: c } : {}) });
    if (other > 0) {
      marks.push({ lane: "R", t: 0, a: other, double: false });
      marks.push({ lane: "L", t: off1, a: o.level * other, double: true });
    }
  }
  return { off1, off2, marks, span: Math.max(60, Math.ceil(((o.two ? off2 : off1) * (1 + 0.5 * o.loose) * 1.2) / 10) * 10) };
}

// ------------------------------------------------------------------ 1.2.0's Doubler mode on 1.3

/** The delay's mode list on a schema with the Doubler block keeps Doubler as its last value (the
 * pedal shows "Doubler>"): choosing it is a shortcut the firmware converts (fx_dbl.asm fx_dbl_conv_live). Its value,
 * or null where the schema has no Doubler block (the mode is the Doubler itself there). */
export function doublerShortcut(schema: Schema, p: SchemaParam): number | null {
  if (p.key !== "delay.mode" || !schema.block("dbl")) return null;
  const i = p.values.findIndex((v) => /^doubl/i.test(v));
  return i >= 0 ? i : null;
}
export const SHORTCUT_LABEL = "Doubler ›";
export const SHORTCUT_TEXT =
  "Moves the Doubler to its own block: a delay that is on is switched off and the Doubler on, with the delay's spread and cuts. The delay's mode goes back to Digital.";
