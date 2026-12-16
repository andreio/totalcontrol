// "Changed" on a block's page and on its tile in the chain: what differs from the preset as
// stored. A pedal setting shown on a block's page (the Outputs on the Output page, the Amp
// settings on the Amp page) is no part of a preset: moving it does not mark the block changed,
// nor the preset edited, and "Revert block" leaves it alone. A preset value moved marks the block
// as before, and Revert block clears it.
//
//   node --test tests/amplifire/changes.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { FakePedal, VirtualTransport } from "../../src/amplifire/fakePedal.ts";
import { CIRCUITS, circuitRouting } from "../../src/amplifire/circuit.ts";
import { Schema } from "../../src/amplifire/schema.ts";
import { Session } from "../../src/amplifire/session.ts";
import { blockChanged, revertValues } from "../../src/editor/amplifire/changes.ts";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const schema = Schema.parse(read("../../src/amplifire/schema.json"));
const M16 = 0xffff;

const until = async (ok: () => boolean, what: string) => {
  for (let i = 0; i < 400 && !ok(); i++) await new Promise((r) => setTimeout(r, 5));
  assert.ok(ok(), what);
};

test("opening an empty Library slot keeps the live sound and sends nothing until Save", async () => {
  const fake = new FakePedal(schema);
  const gain = schema.param("nam.gain")!;
  fake.putPreset(0, "First", new Map([[gain.id16 & M16, 12]]));
  fake.pedalLoad(0);
  fake.events = [];
  const original = fake.presets[0].slice();
  const transport = new VirtualTransport(fake);
  const s = new Session(schema);
  await s.connect(transport);
  try {
    await until(() => !!s.getView().presets, "preset list available");
    s.setParam(gain.index, 24);
    const before = transport.written.length;
    for (let i = 0; i < 30; i++) s.selectPreset(6);
    assert.equal(transport.written.length, before);
    assert.equal(s.getView().emptyTarget, 6);
    assert.equal(s.values[gain.index], 24);
    await until(() => fake.values[gain.index] === 24 && s.getView().flags.has("edited"), "edit sent and polled");
    assert.equal(s.getView().emptyTarget, 6);
    assert.equal(fake.preset, 0);
    assert.equal(fake.name.trim(), "First");
    assert.equal(s.getView().presets![6].state, "empty");
    await s.storePreset(6, "Seventh");
    assert.equal(s.getView().emptyTarget, null);
    assert.equal(fake.preset, 6);
    assert.equal(s.getView().stored?.name.trim(), "Seventh");
    assert.equal(s.getView().stored?.values.get(gain.id16 & M16), 24);
    assert.deepEqual(fake.presets[0], original);
    assert.equal(s.getView().phase, "connected");
  } finally {
    await s.disconnect();
  }
});

test("an empty destination follows real preset changes and cannot silently overwrite a newly occupied slot", async () => {
  const fake = new FakePedal(schema);
  fake.putPreset(0, "First", new Map());
  fake.putPreset(1, "Second", new Map());
  fake.pedalLoad(0);
  fake.events = [];
  const s = new Session(schema);
  await s.connect(new VirtualTransport(fake));
  try {
    await until(() => !!s.getView().presets, "preset list available");
    s.selectPreset(6);
    s.selectPreset(7);
    assert.equal(s.getView().emptyTarget, 7);
    fake.pedalLoad(1);
    await until(() => s.getView().preset === 1 && s.getView().stored?.name.trim() === "Second", "hardware load");
    assert.equal(s.getView().emptyTarget, null);
    s.selectPreset(7);
    fake.putPreset(7, "Occupied", new Map());
    const other = fake.presets[7].slice();
    await s.storePreset(7, "Do not save");
    assert.deepEqual(fake.presets[7], other);
    assert.equal(fake.name.trim(), "Second");
    assert.match(s.getView().notice!.text, /no longer empty/i);
    assert.equal(s.getView().emptyTarget, null);
    s.selectPreset(6);
    await s.selectPreset(0);
    assert.equal(s.getView().preset, 0);
    assert.equal(s.getView().emptyTarget, null);
    assert.equal(s.getView().phase, "connected");
  } finally {
    await s.disconnect();
  }
});

test("changing a jack leaves only the controls in that signal path active", () => {
  const [plexi, super40, ac30] = [CIRCUITS[1]!, CIRCUITS[2]!, CIRCUITS[3]!];
  for (const sensitivity of [0, 1]) {
    assert.deepEqual(circuitRouting(plexi, sensitivity).idle, ["normal"]);
    assert.deepEqual(circuitRouting(plexi, sensitivity + 2).idle, ["volume"]);
    assert.deepEqual(circuitRouting(super40, sensitivity).idle, []);
    assert.deepEqual(circuitRouting(super40, sensitivity + 2).idle, ["mid"]);
    assert.deepEqual(circuitRouting(ac30, sensitivity).idle, []);
    assert.deepEqual(circuitRouting(ac30, sensitivity + 2).idle, ["bass", "treble"]);
  }
  assert.deepEqual(circuitRouting(plexi, 4).idle, []);
});

test("circuit preset with empty model bank: save, external knob, revert and recall after a legacy preset", async (t) => {
  const engine = schema.param("nam.engine");
  if (!engine) return t.skip("NAM-only schema");
  const fake = new FakePedal(schema);
  const amp = schema.block("nam")!;
  const volume = schema.param("nam.px_volume")!;
  const model = schema.param("nam.model")!;
  const ir = schema.param("cab.ir")!;
  fake.putPreset(0, "Older", new Map([[model.id16 & M16, 2]]));
  fake.pedalLoad(0);
  fake.events = [];
  const s = new Session(schema);
  await s.connect(new VirtualTransport(fake));
  try {
    await until(() => s.editable && !!s.getView().stored, "preset read");
    assert.equal(s.values[engine.index], 0);
    s.setParam(engine.index, 1);
    s.setParam(volume.index, 67);
    s.setParam(ir.index, 4);
    await s.storePreset(1, "Circuit");
    assert.equal(fake.values[volume.index], 67);
    assert.equal(fake.values[model.index], 2);
    fake.turn(volume.index, 35);
    await until(() => s.values[volume.index] === 35, "external knob read back");
    const back = revertValues(schema, amp, s.values, s.getView().stored!);
    assert.deepEqual(back, [{ index: volume.index, raw: 67 }]);
    for (const { index, raw } of back) s.setParam(index, raw);
    await until(() => fake.values[volume.index] === 67, "reverted on pedal");
    await s.loadPreset(0);
    assert.equal(s.values[engine.index], 0);
    assert.equal(s.values[volume.index], volume.default);
    fake.pedalLoad(1);
    await until(() => s.values[engine.index] === 1, "external preset recall");
    assert.equal(s.values[volume.index], 67);
    assert.equal(s.values[ir.index], 4);
    assert.equal(s.values[model.index], 2);
  } finally {
    await s.disconnect();
  }
});

test("a pedal setting on a block's page does not change the block; a preset value does, and Revert block clears it", async () => {
  const fake = new FakePedal(schema);
  const values = new Map<number, number>();
  for (const p of schema.params.slice(0, schema.nPreset)) values.set(p.id16 & M16, p.default);
  fake.putPreset(0, "Stored", values);
  fake.pedalLoad(0);
  fake.events = [];
  const s = new Session(schema);
  await s.connect(new VirtualTransport(fake));
  try {
    await until(() => s.getView().phase === "connected" && !!s.getView().stored, "connected, the stored preset read");
    const out = schema.block("out")!;
    const amp = schema.block("nam")!;
    const changed = (b: typeof out) => blockChanged(schema, b, s.values, s.getView().stored);
    assert.equal(changed(out), false);
    assert.equal(changed(amp), false);
    assert.equal(s.getView().flags.has("edited"), false);

    // settings shown on the two pages: AUX level and LEVEL (Outputs), Input 0 dBFS (Amp settings)
    const settings = ["out_set.aux_lvl", "out_set.level", "nam_set.in_dbu"].map((k) => schema.param(k)!);
    for (const p of settings) {
      assert.ok(p.index >= schema.nPreset, `${p.key}: a setting`);
      s.setParam(p.index, p.default === p.max ? p.min : p.max);
    }
    await until(() => settings.every((p) => fake.values[p.index] === s.values[p.index]), "the settings on the pedal");
    await new Promise((r) => setTimeout(r, 150)); // (a POLL or two: the pedal's flags read again)
    assert.equal(changed(out), false, "the Output block not changed by its pedal settings");
    assert.equal(changed(amp), false, "the Amp block not changed by its pedal settings");
    assert.equal(s.getView().flags.has("edited"), false, "the preset not marked edited by them");
    assert.deepEqual(revertValues(schema, out, s.values, s.getView().stored!), [], "Revert block leaves the settings alone");

    // a preset value: changed as before; Revert block puts it back and clears the mark
    const level = schema.param("out.level")!;
    s.setParam(level.index, -60);
    assert.equal(changed(out), true);
    await until(() => s.getView().flags.has("edited"), "the preset marked edited by the pedal");
    const back = revertValues(schema, out, s.values, s.getView().stored!);
    assert.deepEqual(back, [{ index: level.index, raw: level.default }]);
    for (const { index, raw } of back) s.setParam(index, raw);
    assert.equal(changed(out), false, "reverted");
    await until(() => fake.values[level.index] === level.default, "reverted on the pedal");
    // the settings stay where they were moved
    for (const p of settings) assert.equal(s.values[p.index], p.default === p.max ? p.min : p.max, p.key);
  } finally {
    await s.disconnect();
  }
});
