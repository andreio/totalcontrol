// (The released firmware's schema, 1.2.0's 0xc656c633: on the development branch fx-1.3 the shipped one is 1.3's.)
// "Start on" (firmware 1.1.2, schema 0x920b634d): the preset the pedal starts on, the fixed Start
// preset or the last one used (written by the pedal into the stored settings once he has stayed
// on a stored preset for a few seconds, and so started on as stored). Setup shows it beside the
// Start preset as one two-way choice; a schema without it has Setup as before.
//
//   node --test tests/amplifire/startup.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { FakePedal, VirtualTransport } from "../../src/amplifire/fakePedal.ts";
import { parseRecord } from "../../src/amplifire/protocol.ts";
import { Schema } from "../../src/amplifire/schema.ts";
import { Session } from "../../src/amplifire/session.ts";
import { settingsSections } from "../../src/amplifire/settings.ts";
import { START_LAST_TEXT, startOf } from "../../src/amplifire/startup.ts";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const schema = Schema.parse(read("../../src/amplifire/schemas/schema-c656c633.json"));
const before = Schema.parse(read("../../src/amplifire/schemas/schema-a21dcbde.json"));

const until = async (ok: () => boolean, what: string) => {
  for (let i = 0; i < 400 && !ok(); i++) await new Promise((r) => setTimeout(r, 5));
  assert.ok(ok(), what);
};

test("the setting: Start on, Start preset or Last used, behind Load limits; the settings after it one place on", () => {
  assert.equal(schema.hash, 0xc656c633);
  const st = startOf(schema)!;
  assert.deepEqual([st.last.key, st.last.index, st.last.name, st.last.values, st.last.default], ["sys.start_last", 350, "Start on", ["Start preset", "Last used"], 0]);
  assert.deepEqual([st.fixed, st.lastUsed], [0, 1]);
  assert.deepEqual([st.start.key, st.start.index, st.start.min, st.start.max], ["sys.start", 348, 0, 127]);
  assert.equal(schema.param("sys.limits")!.index, 349);
  assert.ok(st.last.index >= schema.nPreset, "a setting, the same in every preset");
  for (const p of before.params) {
    const q = schema.param(p.key)!;
    assert.equal(q.index, p.index + (p.index >= 350 ? 1 : 0), p.key);
    assert.equal(q.id16, p.id16, p.key);
  }
  // Setup: in the System section with the Start preset
  const system = settingsSections(schema).find((x) => x.id === "system")!;
  assert.ok(system.params.includes(st.start) && system.params.includes(st.last));
  // 1.1.1's schema has no such setting: Setup as before
  assert.equal(startOf(before), null);
  assert.ok(settingsSections(before).find((x) => x.id === "system")!.params.some((p) => p.key === "sys.start"));
});

test("what the last one used means, in one line", () => {
  assert.match(START_LAST_TEXT, /^The last one used: /);
  assert.match(START_LAST_TEXT, /as it is stored/);
  assert.match(START_LAST_TEXT, /a few seconds/);
});

test("the choice and the start preset on the pedal, stored with the settings", async () => {
  const fake = new FakePedal(schema);
  const s = new Session(schema);
  await s.connect(new VirtualTransport(fake));
  try {
    await until(() => s.getView().phase === "connected", "connected");
    const st = startOf(schema)!;
    assert.equal(s.values[st.last.index], st.fixed, "Start preset by default");
    s.setParam(st.start.index, 4);
    s.setParam(st.last.index, st.lastUsed);
    await until(() => fake.values[st.last.index] === 1 && fake.values[st.start.index] === 4, "on the pedal");
    await s.storeSettings();
    const rec = parseRecord(schema, fake.settings)!;
    assert.equal(rec.values.get(st.last.id16 & 0xffff), 1);
    assert.equal(rec.values.get(st.start.id16 & 0xffff), 4);
    // back to the fixed one
    s.setParam(st.last.index, st.fixed);
    await until(() => fake.values[st.last.index] === 0, "Start preset again");
  } finally {
    await s.disconnect();
  }
});
