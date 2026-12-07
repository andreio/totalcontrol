// The guitar in front of the drive (src/amplifire/chain.ts ChainInput) and the expression
// pedals' targets (expression.ts): which drive models take the guitar and whether the one in
// use does, the guitar's volume offered first for an expression pedal, and which assignment
// is in force for a pedal (the preset's or the global one).
//
//   node --test tests/amplifire/guitar.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { buildChain, inputState, inputUsers } from "../../src/amplifire/chain.ts";
import { expressionRefs, isExpressionRef, pedals, pedalTarget, suggestedTargets } from "../../src/amplifire/expression.ts";
import { Marks } from "../../src/amplifire/marks.ts";
import { Schema, type SchemaJson } from "../../src/amplifire/schema.ts";

const text = readFileSync(new URL("../../src/amplifire/schema.json", import.meta.url), "utf8");
const schema = new Schema(JSON.parse(text) as SchemaJson);
const values = (set: Record<string, number | string>) => {
  const v = Int16Array.from(schema.params, (p) => p.default);
  for (const [k, x] of Object.entries(set)) {
    const p = schema.param(k)!;
    v[p.index] = typeof x === "string" ? p.values.indexOf(x) : x;
  }
  return v;
};

test("the drive models that take the guitar: by a choice of their own named Guitar", () => {
  const users = inputUsers(schema, schema.block("drive")!, schema.block("gtr")!);
  assert.deepEqual(
    users.map((u) => [u.part.name, u.param.key, u.param.values[u.value]]),
    [
      ["Fuzz Face", "drive_fuzzface.source", "Guitar"],
      ["Rangemaster", "drive_range.source", "Guitar"],
      ["Fuzz Face Ge", "drive_fuzzge.source", "Guitar"],
    ]
  );
  assert.deepEqual(inputUsers(schema, schema.block("delay")!, schema.block("gtr")!), [], "no other block takes it");
});

test("whether the guitar is heard: the model in use takes it and its Source says Guitar", () => {
  const drive = buildChain(new Marks(schema)).units.find((u) => u.block.id === "drive")!;
  const input = drive.input!;
  assert.equal(input.block.id, "gtr");
  assert.equal(inputState(input, values({ "drive.model": "TubeScreamer" })).state, "unused");
  const off = inputState(input, values({ "drive.model": "Rangemaster", "drive_range.source": "None" }));
  assert.equal(off.state, "off");
  assert.equal(off.user?.part.id, "drive_range");
  assert.equal(inputState(input, values({ "drive.model": "Rangemaster", "drive_range.source": "Guitar" })).state, "used");
  // another model's Source does not count
  assert.equal(inputState(input, values({ "drive.model": "Klon", "drive_range.source": "Guitar" })).state, "unused");
  assert.equal(inputState(input, values({ "drive.model": "Fuzz Face Ge", "drive_fuzzge.source": "Guitar" })).state, "used");
});

test("the expression pedals' assignments, and what is offered first", () => {
  assert.deepEqual(expressionRefs(schema).map((p) => p.key), ["exp.par0", "exp.par1", "panel.gx_par0", "panel.gx_par1"]);
  assert.equal(isExpressionRef(schema.param("panel.kn_par0")!), false, "a knob's target is no pedal's");
  assert.deepEqual(suggestedTargets(schema).map((p) => p.key), ["wah.pos", "gtr.volume"]);
  assert.deepEqual(pedals(schema), [0, 1]);
});

test("the assignment in force: the preset's, or the global one while the scope says Global", () => {
  const preset = pedalTarget(schema, 0, values({ "panel.ex_scope0": "Preset" }))!;
  assert.equal(preset.ref.key, "exp.par0");
  assert.equal(preset.global, false);
  const global = pedalTarget(schema, 1, values({ "panel.ex_scope1": "Global" }))!;
  assert.equal(global.ref.key, "panel.gx_par1");
  assert.equal(global.global, true);
  assert.equal(pedalTarget(schema, 2, values({})), undefined);
  // the guitar's volume as a ref value, and back
  const vol = schema.param("gtr.volume")!;
  assert.equal(schema.unref(schema.ref(vol)), vol);
});
