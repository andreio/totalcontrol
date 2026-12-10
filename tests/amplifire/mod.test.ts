// The Mod block (firmware 1.3, in development: the shipped schema on the branch fx-1.3; amplifire-nam
// schema/blocks/mod.toml, docs/notes/fx-mod.md): on the chain between the drive and the pre-EQ, mono;
// in each of its four modes the controls that do something, grouped as that effect's player looks for
// them (src/amplifire/mod.ts): Cell speed in the Tremolo with Photocell alone, the Harmonic's shapes
// without the two it plays as Sine. Schemas without the block: nothing of it.
//
//   node --test tests/amplifire/mod.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { buildChain, layoutParams } from "../../src/amplifire/chain.ts";
import { startDemo } from "../../src/amplifire/demo.ts";
import { Marks } from "../../src/amplifire/marks.ts";
import { MOD_GROUPS, SHAPE_NOTES, TYPICAL_RATE_HZ, modAlso, modGroups, modLine, modRateFollow, shapeOptions } from "../../src/amplifire/mod.ts";
import { parseRecord } from "../../src/amplifire/protocol.ts";
import { Schema } from "../../src/amplifire/schema.ts";

const read = (path: string) => Schema.parse(readFileSync(new URL(path, import.meta.url), "utf8"));
const dev = read("../../src/amplifire/schema.json");
const released = read("../../src/amplifire/schemas/schema-c656c633.json");
const marks = new Marks(dev);
const mod = dev.block("mod")!;

/** The values with these set by name (an enum) or raw. */
function at(set: Record<string, string | number>) {
  const v = Int16Array.from(dev.params, (p) => p.default);
  for (const [k, x] of Object.entries(set)) {
    const p = dev.param(`mod.${k}`)!;
    v[p.index] = typeof x === "string" ? p.values.indexOf(x) : x;
  }
  return v;
}
/** What the block editor shows beside the header (on, mode), by id. */
function shown(v: Int16Array) {
  const unit = buildChain(marks).units.find((u) => u.block.id === "mod")!;
  const layout = layoutParams(marks, dev.blockParams(mod).filter((p) => marks.live(p, v)), new Set([unit.on!.index, unit.chooser!.index]));
  return [...layout.main, ...layout.choices].map((p) => p.id).sort();
}

test("the block: on the chain between the drive and the pre-EQ, mono, its mode chosen in the header", () => {
  const units = buildChain(marks).units;
  const i = (id: string) => units.findIndex((u) => u.block.id === id);
  assert.ok(i("drive") < i("mod") && i("mod") < i("preeq"));
  const unit = units[i("mod")];
  assert.equal(unit.stereo, false);
  assert.equal(unit.chooser?.key, "mod.mode");
  assert.deepEqual(unit.chooser?.values, ["Tremolo", "Harmonic", "Phaser", "Uni-Vibe"]);
});

test("each mode: the controls that do something, each in one of its groups", () => {
  const want: Record<string, string[]> = {
    Tremolo: ["depth", "level", "place", "rate", "shape"],
    Harmonic: ["depth", "level", "place", "rate", "shape", "xover"],
    Phaser: ["depth", "fbk", "level", "manual", "mix", "place", "rate", "stages"],
    "Uni-Vibe": ["depth", "level", "manual", "mix", "place", "rate"],
  };
  for (const [mode, ids] of Object.entries(want)) {
    const v = at({ mode });
    assert.deepEqual(shown(v), ids, mode);
    const grouped = modGroups(dev, v)!.flatMap((g) => g.keys).filter((k) => ids.includes(k.slice(4)));
    assert.deepEqual(grouped.map((k) => k.slice(4)).sort(), ids, `${mode}: every one in a group, once`);
  }
  assert.deepEqual(Object.keys(MOD_GROUPS), dev.param("mod.mode")!.values, "a group list for every mode");
  // Cell speed: the Tremolo with Photocell alone (the Harmonic plays the Photocell as a sine)
  assert.ok(shown(at({ mode: "Tremolo", shape: "Photocell" })).includes("cell"));
  assert.ok(!shown(at({ mode: "Tremolo", shape: "Opto" })).includes("cell"));
  assert.ok(!shown(at({ mode: "Harmonic", shape: "Photocell" })).includes("cell"));
});

test("the Harmonic's shapes: Sine, Triangle, Square; Opto or Photocell chosen shows as Sine", () => {
  const shape = dev.param("mod.shape")!;
  assert.deepEqual(shapeOptions(dev, shape, at({ mode: "Tremolo", shape: "Photocell" })), { options: [0, 1, 2, 3, 4], checked: 4 }, "the Tremolo: all five, as buttons");
  assert.equal(shapeOptions(dev, shape, at({ mode: "Phaser" })), null);
  // the Photocell said to be the Fender tremolo (the owner looked for that), the Opto what it is
  const notes = [MOD_GROUPS.Tremolo.find((g) => g.keys.includes("mod.shape"))!.note].flat();
  assert.deepEqual(notes, SHAPE_NOTES);
  assert.match(notes[0]!, /^Photocell: the blackface Fender amp tremolo/);
  assert.match(notes[1]!, /^Opto: /);
  assert.ok(MOD_GROUPS.Harmonic.every((g) => !g.note || ![g.note].flat().some((n) => /Photocell|Opto/.test(n))), "not in the Harmonic, which plays them as Sine");
  assert.deepEqual(shapeOptions(dev, shape, at({ mode: "Harmonic", shape: "Square" })), { options: [0, 1, 2], checked: 2 });
  assert.deepEqual(shapeOptions(dev, shape, at({ mode: "Harmonic", shape: "Photocell" })), { options: [0, 1, 2], checked: 0 });
  assert.equal(modLine(dev, at({ mode: "Phaser", stages: "4" })), "4-stage phaser: the Phase 90's circuit");
  assert.equal(modLine(dev, at({ mode: "Uni-Vibe", mix: 100 })), "Uni-Vibe, Vibrato");
});

test("schemas without the block: nothing of it; the demo's two presets on the development schema only", () => {
  assert.equal(released.block("mod"), undefined);
  for (const p of released.params) assert.equal(modAlso(released, p), null);
  const demo = startDemo(dev);
  try {
    const rec = (name: string) => demo.pedal.presets.map((w) => parseRecord(dev, w)).find((r) => r?.name.trim() === name)!;
    const get = (r: ReturnType<typeof rec>, k: string) => r.values.get(dev.param(k)!.id16 & 0xffff);
    const trem = rec("Photo Trem");
    assert.deepEqual(["mod.on", "mod.mode", "mod.shape"].map((k) => get(trem, k)), [1, 0, 4]);
    const phase = rec("Slow Phase");
    assert.deepEqual(["mod.on", "mod.mode", "mod.stages"].map((k) => get(phase, k)), [1, 2, 0]);
  } finally {
    demo.stop();
  }
  const old = startDemo(released);
  try {
    assert.ok(!old.pedal.presets.some((w) => ["Photo Trem", "Slow Phase"].includes(parseRecord(released, w)?.name.trim() ?? "")));
  } finally {
    old.stop();
  }
});

test("Rate follows the mode while it holds the typical one: 4 Hz Tremolo and Harmonic, 1 Hz Phaser and Uni-Vibe; one he set is left alone", () => {
  const mode = dev.param("mod.mode")!;
  const rate = dev.param("mod.rate")!;
  assert.equal(rate.default * rate.step, 4);
  assert.deepEqual(TYPICAL_RATE_HZ, { Phaser: 1, "Uni-Vibe": 1 });
  const go = (from: string, to: string, hz: number) => modRateFollow(dev, mode, mode.values.indexOf(to), at({ mode: from, rate: Math.round(hz / rate.step) }));
  assert.deepEqual(go("Tremolo", "Phaser", 4), [{ index: rate.index, raw: 100 }]);
  assert.deepEqual(go("Uni-Vibe", "Harmonic", 1), [{ index: rate.index, raw: 400 }]);
  assert.deepEqual(go("Phaser", "Tremolo", 1), [{ index: rate.index, raw: 400 }]);
  assert.deepEqual(go("Tremolo", "Harmonic", 4), [], "the same typical rate");
  assert.deepEqual(go("Phaser", "Uni-Vibe", 1), [], "the same typical rate");
  assert.deepEqual(go("Tremolo", "Phaser", 6.5), [], "a Rate he set, into the Phaser");
  assert.deepEqual(go("Phaser", "Tremolo", 0.6), [], "a Rate he set, out of the Phaser");
  assert.deepEqual(go("Harmonic", "Uni-Vibe", 1), [], "1 Hz is not the Harmonic's typical: he set it");
  assert.deepEqual(modRateFollow(dev, rate, 100, at({ mode: "Tremolo" })), [], "another parameter");
  assert.deepEqual(modRateFollow(released, released.param("tri.mode")!, 1, Int16Array.from(released.params, (p) => p.default)), [], "1.2.0: no Mod block");
});
