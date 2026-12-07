// src/amplifire/eq.ts (the pane's EQ curves) against the pedal's own equalisers.
//
// eq_ref.json holds, for a spread of settings of the pre-EQ, the post-EQ and the cabinet's
// EQ (every band alone at the ends of its ranges and between, every slope, and everything
// at once) and of the amp's tone section, the response of the cascade the firmware's C
// twins end on, from their 32-bit coefficients (eq_ref.c; eq_ref.mjs makes the file: this
// test needs no compiler). The TypeScript designs the same sections in doubles and must
// give the same curve.
//
// Tolerance: 0.01 dB down to -120 dB (measured: 0.0045 dB at most, 0.00001 dB for the
// typical setting). That is the pedal's own rounding: its 32-bit matched bell of high Q near
// 1 kHz moves by 0.005 dB when the same C code is built with the C library's maths instead
// of the project's. What is measured is printed.
//
//   node --test tests/amplifire/eq.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { AMP_TONE, AMP_TONE_CENTRE, ampToneSections, curveDb, resolveBands, sectionsDb } from "../../src/amplifire/eq.ts";
import { Marks, type Hints } from "../../src/amplifire/marks.ts";
import { Schema } from "../../src/amplifire/schema.ts";

interface Case {
  block: string;
  set: Record<string, number>;
  db: number[];
}
const ref = JSON.parse(readFileSync(new URL("./eq_ref.json", import.meta.url), "utf8")) as {
  steps: Record<string, number>;
  freqs: number[];
  cases: Case[];
  tone: { centre: number; table: typeof AMP_TONE; cases: { raw: number[]; db: number[] }[] };
};
const schema = Schema.parse(readFileSync(new URL("../../src/amplifire/schema.json", import.meta.url), "utf8"));
// the bands are the schema's; a schema from before it had them takes the pane's hints
const hints: Hints | undefined = await import("../../src/amplifire/hints.ts").then(
  (m) => m.HINTS,
  () => undefined
);
const marks = new Marks(schema, hints);

const TOLERANCE = 0.01;

/** Holds a curve to the pedal's; returns the largest difference in dB. */
function compare(got: ArrayLike<number>, want: number[], what: string): number {
  let worst = 0;
  for (let i = 0; i < want.length; i++) {
    if (want[i] < -120) {
      assert.ok(got[i] < -115, `${what} at ${ref.freqs[i]} Hz: ${got[i]} dB, the pedal ${want[i]}`);
      continue;
    }
    const d = Math.abs(got[i] - want[i]);
    worst = Math.max(worst, d);
    assert.ok(d <= TOLERANCE, `${what} at ${ref.freqs[i]} Hz: ${got[i].toFixed(5)} dB, the pedal ${want[i]} dB`);
  }
  return worst;
}

for (const blockId of [...new Set(ref.cases.map((c) => c.block))]) {
  test(`${blockId}: the curve is the pedal's`, () => {
    const block = schema.block(blockId)!;
    const bands = resolveBands(schema, marks.block(block).bands);
    assert.ok(bands.length > 0, `${blockId} has no bands: neither in schema.json nor from hints.ts`);
    let worst = 0;
    const cases = ref.cases.filter((c) => c.block === blockId);
    for (const c of cases) {
      const values = new Int16Array(schema.params.length);
      for (const [id, raw] of Object.entries(c.set)) values[schema.param(`${blockId}.${id}`)!.index] = raw;
      worst = Math.max(worst, compare(curveDb(bands, values, ref.freqs), c.db, `${blockId} ${JSON.stringify(c.set)}`));
    }
    console.log(`${blockId}: ${cases.length} settings, off by ${worst.toFixed(5)} dB at most`);
  });
}

test("the amp's tone section: the firmware's table and its curve", () => {
  assert.deepEqual(AMP_TONE, ref.tone.table, "AMP_TONE is not fx_nam.asm's fx_nam_ts_b");
  assert.equal(AMP_TONE_CENTRE, ref.tone.centre);
  let worst = 0;
  for (const c of ref.tone.cases) worst = Math.max(worst, compare(sectionsDb(ampToneSections(c.raw), ref.freqs), c.db, `tone ${c.raw}`));
  console.log(`tone: ${ref.tone.cases.length} settings, off by ${worst.toFixed(5)} dB at most`);
});

test("a raw value still means what it meant when the reference was made", () => {
  for (const [key, step] of Object.entries(ref.steps)) {
    assert.equal(schema.param(key)?.step, step, `${key}: its step has changed: run node tests/amplifire/eq_ref.mjs`);
  }
});
