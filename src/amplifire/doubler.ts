// The Doubler, the delay's seventh mode (amplifire-nam schema/blocks/delay.toml, docs/notes/
// fx-doubler.md, 2026-12-05), as its picture shows it: no repeats, the guitar and one or two
// doubles a few tens of milliseconds behind it. Its parameters: d_voices (Doubles: One, Two),
// d_offset (Offset, ms), d_second (Second offset, % later than the first), d_loose (Looseness),
// d_rate (Drift rate), d_level (Doubles' level), and the delay's own spread.

/** The Offset's top where the schema says none: 80 ms until firmware 1.1.1, which takes it to 110. */
export const OFFSET_MAX_MS = 80;
/** The second double's nominal offset is held to this (and never put before the first). */
export const SECOND_MAX_MS = 80;
/** Past this a double is heard as a slapback more than as a second guitar. */
export const SLAPBACK_MS = 60;

export const SECOND_KEY = "delay.d_second";
/** Said under the Second offset, the firmware's rule for it (fx_delay_dbl.asm, fx_dbl_par_a). */
export const SECOND_RULE = "At most 80 ms, and never before the first double: with an Offset above 80 ms both sit at the Offset.";
export const SLAPBACK_TEXT = "past 60 ms heard as a slapback more than as a second guitar";

/** The second double's nominal offset (ms): that many per cent later than the first, 80 ms at
 * most, never before the first (1.1.1: from an Offset of 80 ms on, the first's). Each note's own
 * is drawn round it. */
export const secondOffset = (first: number, secondPct: number) => Math.min(first * (1 + secondPct / 100), Math.max(SECOND_MAX_MS, first));

/** Where the Doubler's doubles are, from its own parameters (`maxOffset`: the schema's top of the
 * Offset): one double on the right, the guitar on the left; two doubles, the guitar on both sides
 * and a double on each (the first on the right, the second, that many per cent later, on the left). Each note's double lands within +-50 % of its
 * offset at looseness 100, the stretch shaded; with Spread below 100 each side has (1 - spread) of
 * the other's sound too, drawn smaller. */
export function doublerLayout(o: { two: boolean; offset: number; second: number; loose: number; level: number; spread: number; maxOffset?: number }) {
  const off1 = Math.min(o.maxOffset ?? OFFSET_MAX_MS, o.offset);
  const off2 = secondOffset(off1, o.second);
  // (a note's offset is drawn within +-50 % x looseness of the nominal, with no ceiling: the line
  // holds 1.5 times the longest Offset)
  const swing = (ms: number): [number, number] => [ms * (1 - 0.5 * o.loose), ms * (1 + 0.5 * o.loose)];
  const other = 1 - o.spread;
  type Mark = { lane: "L" | "R"; t: number; a: number; double: boolean; range?: [number, number] };
  const marks: Mark[] = [];
  if (o.two) {
    // the guitar as it is, a double added to each side
    for (const lane of ["L", "R"] as const) marks.push({ lane, t: 0, a: 1, double: false });
    marks.push({ lane: "R", t: off1, a: o.level, double: true, range: swing(off1) });
    marks.push({ lane: "L", t: off2, a: o.level, double: true, range: swing(off2) });
    if (other > 0) {
      marks.push({ lane: "L", t: off1, a: o.level * other, double: true });
      marks.push({ lane: "R", t: off2, a: o.level * other, double: true });
    }
  } else {
    // the guitar on the left, its double on the right
    marks.push({ lane: "L", t: 0, a: 1, double: false });
    marks.push({ lane: "R", t: off1, a: o.level, double: true, range: swing(off1) });
    if (other > 0) {
      marks.push({ lane: "R", t: 0, a: other, double: false });
      marks.push({ lane: "L", t: off1, a: o.level * other, double: true });
    }
  }
  return { off1, off2, marks, span: Math.max(60, Math.ceil(((o.two ? off2 : off1) * (1 + 0.5 * o.loose) * 1.2) / 10) * 10) };
}

