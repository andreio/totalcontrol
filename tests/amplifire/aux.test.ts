// (The released firmware's schema, 1.2.0's 0xc656c633: on the development branch fx-1.3 the shipped one is 1.3's.)
// The AUX input's level on firmware 1.1.0 (schema 0x3601c24c): -40 to +40 dB, so that a
// microphone can come in at the AUX jacks. Beside its slider (on the Output page's Outputs and in
// Setup, the same control) Line (0 dB) and Mic (+30 dB), lit when the level stands exactly
// there; above +12 dB a line: no microphone preamp, the gain is after the converter. A pedal on
// 1.0.0 (0xa8aba9ca: the level stops at +12 dB) has the control as it was, without them.
//
//   node --test tests/amplifire/aux.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { AUX_NOTE, auxChoices, auxLit, auxNote, isAuxLevel } from "../../src/amplifire/auxLevel.ts";
import { FakePedal, VirtualTransport } from "../../src/amplifire/fakePedal.ts";
import { Schema } from "../../src/amplifire/schema.ts";
import { Session } from "../../src/amplifire/session.ts";
import { settingsSections } from "../../src/amplifire/settings.ts";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const schema = Schema.parse(read("../../src/amplifire/schemas/schema-c656c633.json"));
const before = Schema.parse(read("../../src/amplifire/schemas/schema-a8aba9ca.json"));
const aux = schema.param("out_set.aux_lvl")!;
const old = before.param("out_set.aux_lvl")!;

const until = async (ok: () => boolean, what: string) => {
  for (let i = 0; i < 400 && !ok(); i++) await new Promise((r) => setTimeout(r, 5));
  assert.ok(ok(), what);
};

test("the level's range: -40 to +40 dB on 1.1.0, to +12 dB on 1.0.0; a setting, in Setup's Outputs and the Output page's", () => {
  assert.equal(schema.hash, 0xc656c633);
  const range = (p: typeof aux) => [p.name, p.unit, p.min * p.step, p.max * p.step, p.default, p.step];
  assert.deepEqual(range(aux), ["AUX level", "dB", -40, 40, 0, 0.1]);
  assert.deepEqual(range(old), ["AUX level", "dB", -40, 12, 0, 0.1]);
  assert.ok(aux.index >= schema.nPreset, "the same in every preset");
  const outputs = settingsSections(schema).find((x) => x.id === "outputs")!;
  assert.ok(outputs.params.includes(aux), "in Setup's Outputs");
  assert.ok(schema.partsOf(schema.block("out")!).some((b) => schema.blockParams(b).includes(aux)), "on the Output page, among the pedal settings");
});

test("Line and Mic: their values, lit only exactly there; none where the range stops at +12 dB", () => {
  assert.deepEqual(auxChoices(aux), [
    { label: "Line", raw: 0 },
    { label: "Mic", raw: 300 },
  ]);
  assert.deepEqual(auxChoices(old), [], "1.0.0: the control as it was");
  assert.deepEqual(auxChoices(schema.param("out_set.send_lvl")!), [], "the other levels have none");
  assert.ok(isAuxLevel(aux) && !isAuxLevel(schema.param("out_set.main")!));
  assert.deepEqual(
    [0, 300, 1, -1, 299, 301, 150, 400, -400].map((raw) => auxLit(aux, raw)),
    ["Line", "Mic", null, null, null, null, null, null, null]
  );
  assert.equal(auxLit(old, 0), null);
});

test("the note: only while the level is above +12 dB", () => {
  assert.deepEqual(
    [-400, 0, 119, 120, 121, 185, 300, 400].map((raw) => auxNote(aux, raw)),
    [null, null, null, null, AUX_NOTE, AUX_NOTE, AUX_NOTE, AUX_NOTE]
  );
  assert.match(AUX_NOTE, /no microphone preamp/);
  assert.match(AUX_NOTE, /after the converter/);
  assert.match(AUX_NOTE, /hiss/);
  assert.match(AUX_NOTE, /clip/);
  assert.equal(auxNote(old, old.max), null, "1.0.0's top, +12 dB: no note");
  assert.equal(auxNote(schema.param("out_set.main")!, 60), null);
});

test("the two choices set the level on the pedal; a setting, kept through a preset load", async () => {
  const fake = new FakePedal(schema);
  const s = new Session(schema);
  await s.connect(new VirtualTransport(fake));
  try {
    await until(() => s.getView().phase === "connected", "connected");
    const [line, mic] = auxChoices(aux);
    s.setParam(aux.index, mic.raw);
    await until(() => fake.values[aux.index] === 300, "Mic: +30 dB on the pedal");
    assert.equal(auxLit(aux, s.values[aux.index]), "Mic");
    assert.equal(auxNote(aux, s.values[aux.index]), AUX_NOTE);
    // a level between: nothing lit, the note while above +12 dB
    s.setParam(aux.index, 185);
    await until(() => fake.values[aux.index] === 185, "+18.5 dB on the pedal");
    assert.equal(auxLit(aux, s.values[aux.index]), null);
    // the top of the new range reaches the pedal; beyond it is held there
    s.setParam(aux.index, 999);
    assert.equal(s.values[aux.index], 400);
    await until(() => fake.values[aux.index] === 400, "+40 dB on the pedal");
    s.setParam(aux.index, line.raw);
    await until(() => fake.values[aux.index] === 0, "Line: 0 dB on the pedal");
    assert.equal(auxLit(aux, s.values[aux.index]), "Line");
    assert.equal(auxNote(aux, s.values[aux.index]), null);
    // a setting: a preset loaded leaves it
    s.setParam(aux.index, mic.raw);
    await until(() => fake.values[aux.index] === 300, "Mic again");
    await s.loadPreset(0);
    assert.equal(s.values[aux.index], 300);
  } finally {
    await s.disconnect();
  }
});
