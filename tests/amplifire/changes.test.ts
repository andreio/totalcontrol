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
