// The rotary speaker (firmware 1.3, in development: the shipped schema on the branch fx-1.3): the tri
// chorus's fifth mode, Rotary, with its seven rt_ parameters (amplifire-nam schema/blocks/tri.toml,
// docs/notes/fx-rotary.md). In that mode the block editor shows the rotary's controls, grouped, with
// the tri chorus's Mix and Stereo, and hides the tri's own (src/amplifire/rotary.ts); in the other
// four modes, and on the schemas of 1.2.0 and before, everything is as it was.
//
//   node --test tests/amplifire/rotary.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { buildChain, layoutParams } from "../../src/amplifire/chain.ts";
import { startDemo } from "../../src/amplifire/demo.ts";
import { Marks } from "../../src/amplifire/marks.ts";
import { parseRecord } from "../../src/amplifire/protocol.ts";
import { ROTARY_GROUPS, ROTARY_SHARED, isRotary, rotaryMixFollow, rotaryMode, rotaryWhen, rotorSpeeds } from "../../src/amplifire/rotary.ts";
import { Schema } from "../../src/amplifire/schema.ts";

const read = (path: string) => Schema.parse(readFileSync(new URL(path, import.meta.url), "utf8"));
const dev = read("../../src/amplifire/schema.json");
const released = read("../../src/amplifire/schemas/schema-c656c633.json");
const RT = ["rt_speed", "rt_slow", "rt_fast", "rt_ramp", "rt_bal", "rt_depth", "rt_drive"];

/** The tri chorus's parameters the editor shows with tri.mode at `mode` (by name), by id: the
 * header's (switch, mode), the large ones, the choices beside them, the fine tuning. */
function shown(schema: Schema, mode: string) {
  const marks = new Marks(schema);
  const tri = schema.block("tri")!;
  const v = Int16Array.from(schema.params, (p) => p.default);
  const m = schema.param("tri.mode")!;
  v[m.index] = m.values.indexOf(mode);
  const unit = buildChain(marks).units.find((u) => u.block.id === "tri")!;
  const skip = new Set([unit.on!.index, unit.chooser!.index]);
  const live = schema.blockParams(tri).filter((p) => marks.live(p, v));
  const layout = layoutParams(marks, live, skip);
  const ids = (ps: { id: string }[]) => ps.map((p) => p.id).sort();
  return {
    rotary: isRotary(schema, v),
    live: ids(live),
    main: ids(layout.main),
    choices: ids(layout.choices),
    fine: ids(layout.fine.flatMap((g) => (g.kind === "single" ? [g.param] : g.kind === "family" ? g.params : g.arrays.flatMap((a) => a.params)))),
  };
}

test("the schema: Rotary tri.mode's fifth value, its seven parameters shown in that mode alone", () => {
  assert.deepEqual(dev.param("tri.mode")!.values, ["Static", "Preset", "Manual", "Both", "Rotary"]);
  assert.deepEqual(rotaryMode(dev)?.value, 4);
  for (const id of RT) assert.deepEqual(dev.param(`tri.${id}`)!.when?.values, [4], id);
  assert.deepEqual(dev.param("tri.rt_speed")!.values, ["Slow", "Fast", "Stop"]);
});

test("Rotary: the rotary's controls in their groups with Mix and Stereo; the tri chorus's own hidden, no fine tuning", () => {
  const r = shown(dev, "Rotary");
  assert.ok(r.rotary);
  assert.deepEqual(r.live, ["mix", "mode", "on", "stereo", ...RT].sort());
  assert.deepEqual(r.main, ["mix", "rt_bal", "rt_depth", "rt_drive", "rt_fast", "rt_ramp", "rt_slow"]);
  assert.deepEqual(r.choices, ["rt_speed", "stereo"]);
  assert.deepEqual(r.fine, []);
  // the groups name exactly what is shown beside the header
  const grouped = ROTARY_GROUPS.flatMap((g) => g.keys.map((k) => k.slice("tri.".length))).sort();
  assert.deepEqual(grouped, [...r.main, ...r.choices].sort());
  assert.deepEqual(ROTARY_GROUPS.map((g) => g.label), ["Speed", "Rotors", "Drive", "Mix"]);
  assert.deepEqual(ROTARY_SHARED, ["tri.on", "tri.mode", "tri.mix", "tri.stereo"]);
});

test("the other four modes: as on 1.2.0, the rotary's parameters hidden", () => {
  for (const mode of ["Static", "Preset", "Manual", "Both"]) {
    const now = shown(dev, mode);
    const before = shown(released, mode);
    assert.equal(now.rotary, false);
    assert.deepEqual(now, { ...before, rotary: false }, mode);
    assert.ok(now.live.every((id) => !id.startsWith("rt_")));
  }
});

test("schemas of 1.2.0 and before: no Rotary, every parameter's condition its own", () => {
  for (const path of ["schema-c656c633", "schema-920b634d", "schema-a8aba9ca", "schema-d085bcd0"]) {
    const old = read(`../../src/amplifire/schemas/${path}.json`);
    assert.equal(rotaryMode(old), null, path);
    const marks = new Marks(old);
    for (const p of old.params) {
      assert.equal(rotaryWhen(old, p), null);
      assert.deepEqual(marks.param(p).when, p.when ?? null, `${path} ${p.key}`);
    }
  }
});

test("the rotors' speeds the headline says; the demo's rotary preset, on the development schema only", () => {
  const slow = rotorSpeeds(0, 0.8, 6.67)!;
  assert.deepEqual([slow.horn, +slow.drum.toFixed(3)], [0.8, 0.667]);
  const fast = rotorSpeeds(1, 0.8, 6.67)!;
  assert.deepEqual([fast.horn, +fast.drum.toFixed(2)], [6.67, 5.7]);
  assert.equal(rotorSpeeds(2, 0.8, 6.67), null);
  const demo = startDemo(dev);
  try {
    const rec = demo.pedal.presets.map((w) => parseRecord(dev, w)).find((x) => x?.name.trim() === "Rotary Drive")!;
    const get = (k: string) => rec.values.get(dev.param(k)!.id16 & 0xffff);
    assert.deepEqual([get("tri.on"), get("tri.mode"), get("tri.mix"), get("tri.rt_speed"), get("cab.on")], [1, 4, 100, 0, 0]);
  } finally {
    demo.stop();
  }
  const old = startDemo(released);
  try {
    assert.ok(!old.pedal.presets.some((w) => parseRecord(released, w)?.name.trim() === "Rotary Drive"));
  } finally {
    old.stop();
  }
});

test("Mix follows the mode while untouched: 50 to 100 into Rotary, 100 to 50 out of it; one he set is left alone", () => {
  const mode = dev.param("tri.mode")!;
  const mix = dev.param("tri.mix")!;
  const v = (m: string, x: number) => {
    const out = Int16Array.from(dev.params, (p) => p.default);
    out[mode.index] = mode.values.indexOf(m);
    out[mix.index] = x;
    return out;
  };
  const go = (from: string, to: string, x: number) => rotaryMixFollow(dev, mode, mode.values.indexOf(to), v(from, x));
  assert.equal(mix.default, 50);
  assert.deepEqual(go("Preset", "Rotary", 50), [{ index: mix.index, raw: 100 }]);
  assert.deepEqual(go("Rotary", "Manual", 100), [{ index: mix.index, raw: 50 }]);
  assert.deepEqual(go("Preset", "Rotary", 70), [], "a Mix he set, into Rotary");
  assert.deepEqual(go("Rotary", "Both", 80), [], "a Mix he set, out of Rotary");
  assert.deepEqual(go("Static", "Manual", 50), [], "between the tri chorus's own modes");
  assert.deepEqual(go("Rotary", "Rotary", 50), [], "no change of mode");
  assert.deepEqual(rotaryMixFollow(dev, mix, 100, v("Preset", 50)), [], "another parameter");
  // 1.2.0's schema: no Rotary, nothing follows
  const rm = released.param("tri.mode")!;
  const rv = Int16Array.from(released.params, (p) => p.default);
  for (let i = 0; i < rm.values.length; i++) assert.deepEqual(rotaryMixFollow(released, rm, i, rv), []);
});
