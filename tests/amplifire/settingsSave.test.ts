// The pedal's settings save themselves: a setting changed through the editor (any control) or on
// the pedal (its own "settings" flag, a knob or footswitch gesture) is stored about two seconds
// after the last change, once for a run of changes, never while a transfer or a level match holds
// the link (it waits for them). Settings the firmware does not keep over a restart (the tuner's
// On, the diagnostics' page and action) and preset values store nothing.
//
//   node --test tests/amplifire/settingsSave.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { FakePedal, VirtualTransport } from "../../src/amplifire/fakePedal.ts";
import { buildRecord, parseRecord } from "../../src/amplifire/protocol.ts";
import { Schema } from "../../src/amplifire/schema.ts";
import { NOT_KEPT_SETTINGS, SETTINGS_SAVE_MS, Session } from "../../src/amplifire/session.ts";
import { startOf } from "../../src/amplifire/startup.ts";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const schema = Schema.parse(read("../../src/amplifire/schema.json"));
const P = (k: string) => schema.param(k)!;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const until = async (ok: () => boolean, what: string, tries = 600) => {
  for (let i = 0; i < tries && !ok(); i++) await sleep(5);
  assert.ok(ok(), what);
};

/** A session on a stand-in pedal, the settings' stores counted. */
async function rig(saveMs = 150) {
  const fake = new FakePedal(schema);
  const values = new Map<number, number>();
  for (const p of schema.params.slice(0, schema.nPreset)) values.set(p.id16 & 0xffff, p.default);
  fake.putPreset(0, "One", values);
  fake.pedalLoad(0);
  fake.events = [];
  const stores = { n: 0 };
  const f = fake as unknown as { storeRecord: (k: number) => number };
  const orig = f.storeRecord.bind(fake);
  f.storeRecord = (k: number) => {
    if (k === schema.proto.record.settings) stores.n++;
    return orig(k);
  };
  const s = new Session(schema);
  s.settingsSaveMs = saveMs;
  await s.connect(new VirtualTransport(fake));
  await until(() => s.getView().phase === "connected" && !!s.getView().presets, "connected");
  return { fake, s, stores };
}
const storedValue = (fake: FakePedal, key: string) => parseRecord(schema, fake.settings)?.values.get(P(key).id16 & 0xffff);

test("a setting changed is stored once, about two seconds after the change; the state said", async () => {
  assert.equal(SETTINGS_SAVE_MS, 2000);
  const { fake, s, stores } = await rig(SETTINGS_SAVE_MS);
  try {
    assert.equal(s.getView().settingsSave, "saved");
    s.setParam(P("out_set.aux_lvl").index, 300);
    assert.equal(s.getView().settingsSave, "waiting");
    await sleep(1200);
    assert.equal(stores.n, 0, "not before the wait");
    await until(() => stores.n === 1, "stored after it");
    assert.equal(storedValue(fake, "out_set.aux_lvl"), 300);
    await until(() => s.getView().settingsSave === "saved" && !s.getView().flags.has("settings"), "said saved");
    await sleep(300);
    assert.equal(stores.n, 1, "once");
  } finally {
    await s.disconnect();
  }
});

test("five changes in a row are stored once, the last value", async () => {
  const { fake, s, stores } = await rig(300);
  try {
    for (const v of [10, 20, 30, 40, 50]) {
      s.setParam(P("out_set.level").index, v);
      await sleep(60);
    }
    await until(() => stores.n === 1, "stored");
    await sleep(500);
    assert.equal(stores.n, 1);
    assert.equal(storedValue(fake, "out_set.level"), 50);
  } finally {
    await s.disconnect();
  }
});

test("an expression pedal's calibration is stored", async () => {
  const { fake, s, stores } = await rig();
  try {
    await s.exprCalibrate(0, 100, 900);
    await until(() => stores.n === 1, "stored");
    assert.equal(storedValue(fake, "panel.ex_min0"), s.values[P("panel.ex_min0").index]);
    assert.equal(storedValue(fake, "panel.ex_max0"), s.values[P("panel.ex_max0").index]);
    assert.ok(s.values[P("panel.ex_min0").index] > 0);
  } finally {
    await s.disconnect();
  }
});

test("a change during a transfer, or while a level match holds the link, is stored after it", async () => {
  const { fake, s, stores } = await rig();
  try {
    const job = s.job("A transfer", null, async () => {
      s.setParam(P("out_set.main").index, -30);
      await sleep(700);
    });
    await sleep(450);
    assert.equal(stores.n, 0, "not while the transfer runs");
    await job;
    await until(() => stores.n === 1, "stored after the transfer");
    assert.equal(storedValue(fake, "out_set.main"), -30);
    const release = s.holdSettings();
    s.setParam(P("out_set.main").index, -40);
    await sleep(450);
    assert.equal(stores.n, 1, "not while held");
    release();
    await until(() => stores.n === 2, "stored after the hold");
    assert.equal(storedValue(fake, "out_set.main"), -40);
  } finally {
    await s.disconnect();
  }
});

test("a setting changed on the pedal (its own flag) is stored; the tuner's On and the diagnostics' page are not", async () => {
  const { fake, s, stores } = await rig();
  try {
    fake.turn(P("out_set.aux").index, 1);
    await until(() => stores.n === 1, "stored after the pedal's own change");
    assert.equal(storedValue(fake, "out_set.aux"), 1);
    // (and the looper's command, firmware 1.5: an action; tests/amplifire/looper.test.ts)
    assert.deepEqual(NOT_KEPT_SETTINGS, ["sys_diag.page", "sys_diag.act", "tuner.on", "looper.cmd"]);
    fake.turn(P("tuner.on").index, 1);
    s.setParam(P("sys_diag.page").index, 2);
    s.setParam(P("tuner.on").index, 0);
    await sleep(600);
    assert.equal(stores.n, 1, "what the firmware does not keep stores nothing");
  } finally {
    await s.disconnect();
  }
});

test("a preset value changed stores no settings", async () => {
  const { s, stores } = await rig();
  try {
    s.setParam(P("out.level").index, -50);
    s.setParam(P("delay.mode").index, 2);
    await sleep(600);
    assert.equal(stores.n, 0);
    assert.equal(s.getView().settingsSave, "saved");
  } finally {
    await s.disconnect();
  }
});

test("a change waiting is stored before the editor lets go of the pedal", async () => {
  const { fake, s, stores } = await rig(5000);
  s.setParam(P("out_set.phones").index, -60);
  await sleep(100);
  await s.disconnect();
  assert.equal(stores.n, 1);
  assert.equal(storedValue(fake, "out_set.phones"), -60);
});

test("with Start on: Last used, the preset the pedal remembered is kept by the settings' own store", async () => {
  const { fake, s, stores } = await rig();
  try {
    const st = startOf(schema)!;
    s.setParam(st.last.index, st.lastUsed);
    await until(() => stores.n === 1, "stored");
    // the pedal remembers preset 8 in its stored settings alone (as the firmware does)
    const rec = parseRecord(schema, fake.settings)!;
    rec.values.set(st.start.id16 & 0xffff, 7);
    fake.settings.set(buildRecord(schema, rec));
    assert.equal(s.values[st.start.index], 0, "the settings in use still say the older");
    s.setParam(P("out_set.aux_lvl").index, 120);
    await until(() => stores.n === 2, "stored again");
    assert.equal(storedValue(fake, "sys.start"), 7, "the remembered preset kept");
    assert.equal(s.values[st.start.index], 7);
    assert.equal(storedValue(fake, "out_set.aux_lvl"), 120);
  } finally {
    await s.disconnect();
  }
});
