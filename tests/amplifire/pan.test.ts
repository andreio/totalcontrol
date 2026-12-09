// (The released firmware's schema, 1.2.0's 0xc656c633: on the development branch fx-1.3 the shipped one is 1.3's.)
// The preset's two pans (firmware 1.1.0, schema 0x3601c24c): the guitar (with the tri chorus and
// the delay) and what the reverb and the Room add, -100 left to +100 right, behind out.level in
// block `out`; shown on the Output block's page beside the preset level, and as a small mark on
// the Output block while either is off the centre. A pedal still on 1.0.0 (0xa8aba9ca, kept) is
// edited with its own schema, which has no pans: nothing is shown for them.
//
//   node --test tests/amplifire/pan.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { layoutParams } from "../../src/amplifire/chain.ts";
import { startDemo } from "../../src/amplifire/demo.ts";
import { FakePedal, VirtualTransport } from "../../src/amplifire/fakePedal.ts";
import { FakeGuitar, playedPeaks } from "../../src/amplifire/fakePlayer.ts";
import { Marks } from "../../src/amplifire/marks.ts";
import { PAN_HELP, PAN_KEYS, PAN_MOVES, isPan, panGains, panState, panText, pansOf, parsePan, snapPan } from "../../src/amplifire/pan.ts";
import { parseRecord } from "../../src/amplifire/protocol.ts";
import { Schema } from "../../src/amplifire/schema.ts";
import { Session } from "../../src/amplifire/session.ts";
import { NAM_VERSION } from "../../src/amplifire/firmwareManifest.ts";
import { DEV_FIRMWARE } from "../../src/amplifire/devFirmware.ts";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const schema = Schema.parse(read("../../src/amplifire/schemas/schema-c656c633.json"));
const before = Schema.parse(read("../../src/amplifire/schemas/schema-a8aba9ca.json"));
const M16 = 0xffff;

const until = async (ok: () => boolean, what: string) => {
  for (let i = 0; i < 400 && !ok(); i++) await new Promise((r) => setTimeout(r, 5));
  assert.ok(ok(), what);
};

test("the schema: the two pans behind the preset level; everything after them two places on, by the same ids", () => {
  assert.equal(schema.hash, 0xc656c633);
  assert.equal(before.hash, 0xa8aba9ca);
  const pans = pansOf(schema)!;
  const show = (p: typeof pans.guitar) => [p.key, p.index, p.name, p.short, p.min, p.max, p.step, p.default, p.type, p.block];
  assert.deepEqual(show(pans.guitar), ["out.pan", 315, "Guitar pan", "Gtr pan", -100, 100, 1, 0, "value", "out"]);
  assert.deepEqual(show(pans.reverb), ["out.rev_pan", 316, "Reverb pan", "Rev pan", -100, 100, 1, 0, "value", "out"]);
  assert.equal(schema.param("out.level")!.index, 314);
  assert.ok(pans.reverb.index < schema.nPreset, "stored in each preset");
  assert.deepEqual(schema.blockParams(schema.block("out")!).map((p) => p.key), ["out.level", "out.pan", "out.rev_pan"]);
  // the rest as it was, two places on behind out.level in 1.1.0's schema (the pans' own; 1.1.2 later
  // put "Start on" behind sys.limits, startup.test.ts): the stored records go by the ids
  const pans110 = Schema.parse(read("../../src/amplifire/schemas/schema-3601c24c.json"));
  assert.equal(pans110.params.length, before.params.length + 2);
  for (const p of before.params) {
    const q = pans110.param(p.key)!;
    assert.equal(q.index, p.index + (p.index > 314 ? 2 : 0), p.key);
    assert.equal(q.id16, p.id16, p.key);
    assert.equal(schema.param(p.key)!.id16, p.id16, `${p.key} in the shipped schema`);
  }
  assert.deepEqual([pans110.param("out.pan")!.index, pans110.param("out.rev_pan")!.index], [315, 316]);
});

test("a pan said and typed as the pedal says it; a drag rests on the centre; the balance law", () => {
  assert.deepEqual([-100, -40, -1, 0, 1, 40, 100].map(panText), ["L 100", "L 40", "L 1", "C", "R 1", "R 40", "R 100"]);
  for (let raw = -100; raw <= 100; raw++) assert.equal(parsePan(panText(raw)), raw, panText(raw));
  assert.deepEqual(["c", "Centre", "center", " l 40 ", "R40", "r 100", "-25", "+25", "25", "0"].map(parsePan), [0, 0, 0, -40, 40, 100, -25, 25, 25, 0]);
  for (const bad of ["", "L", "x", "L -4", "R 101", "-101", "L 4.5", "LR 4"]) assert.equal(parsePan(bad), undefined, bad);
  assert.deepEqual([-4, -3, -1, 0, 2, 3, 4].map(snapPan), [-4, 0, 0, 0, 0, 0, 4]);
  // the near side at full level, the far side falling straight to silence at the end
  assert.deepEqual(panGains(0), [1, 1]);
  assert.deepEqual(panGains(-100), [1, 0]);
  assert.deepEqual(panGains(100), [0, 1]);
  assert.deepEqual(panGains(40), [0.6, 1]);
  assert.deepEqual(panGains(-25), [1, 0.75]);
  // what each moves, and what he asked for as the example
  assert.equal(PAN_MOVES[PAN_KEYS.guitar], "the guitar, tri chorus and delay");
  assert.equal(PAN_MOVES[PAN_KEYS.reverb], "what the reverb and the Room add");
  assert.match(PAN_HELP, /^Guitar L 100 and Reverb R 100: the guitar and its echo on the left, the plate on the right\.$/);
});

test("the Output block's page: the pans beside the preset level; none on 1.0.0's schema, and no mark", () => {
  const main = (s: Schema) => layoutParams(new Marks(s), s.blockParams(s.block("out")!)).main.map((p) => p.key);
  assert.deepEqual(main(schema), ["out.level", "out.pan", "out.rev_pan"]);
  assert.deepEqual(main(schema).filter((k) => isPan(schema.param(k)!)), ["out.pan", "out.rev_pan"]);
  assert.deepEqual(main(before), ["out.level"], "nothing shown for a parameter its schema does not have");
  assert.equal(pansOf(before), null);
  for (const kept of ["4413ad68", "d085bcd0", "de24022c", "f16697aa"]) assert.equal(pansOf(Schema.parse(read(`../../src/amplifire/schemas/schema-${kept}.json`))), null, kept);
  // the mark on the Output block: quiet while both are at the centre
  const v = Int16Array.from(schema.params, (p) => p.default);
  assert.equal(panState(schema, v), null);
  v[315] = -100;
  assert.deepEqual(panState(schema, v), { guitar: -100, reverb: 0 });
  v[315] = 0;
  v[316] = 40;
  assert.deepEqual(panState(schema, v), { guitar: 0, reverb: 40 });
  assert.equal(panState(before, Int16Array.from(before.params, (p) => p.default)), null);
});

/** A stand-in pedal of `s` with two presets, connected. */
async function rig(s: Schema = schema) {
  const fake = new FakePedal(s);
  for (const k of [0, 1]) {
    const values = new Map<number, number>();
    for (const p of s.params.slice(0, s.nPreset)) values.set(p.id16 & M16, p.default);
    values.set(s.param("posteq.b1_gain")!.id16 & M16, 10 * (k + 1));
    fake.putPreset(k, `Preset ${k + 1}`, values);
  }
  fake.pedalLoad(0);
  fake.events = [];
  const session = new Session(s);
  await session.connect(new VirtualTransport(fake));
  await until(() => session.getView().phase === "connected" && !!session.getView().presets, "connected");
  return { fake, session };
}

test("the stand-in pedal holds the two pans; Centre puts one back; the guitar's pan moves its output", async () => {
  const { fake, session: s } = await rig();
  try {
    const { guitar, reverb } = pansOf(schema)!;
    assert.deepEqual([fake.values[guitar.index], fake.values[reverb.index]], [0, 0]);
    s.setParam(guitar.index, -100);
    s.setParam(reverb.index, 100);
    await until(() => fake.values[guitar.index] === -100 && fake.values[reverb.index] === 100, "both on the pedal");
    assert.deepEqual(panState(schema, s.values), { guitar: -100, reverb: 100 });
    // out of range: held to the ends
    s.setParam(reverb.index, 250);
    assert.equal(s.values[reverb.index], 100);
    // Centre (and a double-click: the default is the centre)
    assert.equal(reverb.default, 0);
    s.setParam(reverb.index, 0);
    s.setParam(guitar.index, guitar.default);
    await until(() => fake.values[guitar.index] === 0 && fake.values[reverb.index] === 0, "back at the centre on the pedal");
    assert.equal(panState(schema, s.values), null, "the mark goes");
  } finally {
    await s.disconnect();
  }
  // what the stand-in's output meters show: the guitar on one side (it has no reverb to pan)
  const g = new FakeGuitar(7);
  const amp = { gainDb: 0, drive: 0 };
  const at = (pan: number) => playedPeaks(g, 0, 3000, amp, { levelDb: 0, knob: 5, muted: false, pan });
  const c = at(0);
  assert.ok(c.outL > 0.1 && c.outL === c.outR);
  assert.deepEqual([at(-100).outL, at(-100).outR], [c.outL, 0]);
  assert.deepEqual([at(100).outL, at(100).outR], [0, c.outR]);
  assert.ok(Math.abs(at(40).outL - 0.6 * c.outL) < 1e-12 && at(40).outR === c.outR);
});

test("a preset round trip with the pans; a 1.0.0 record on 1.1.0, and the other way, by the ids", async () => {
  const { fake, session: s } = await rig();
  const { guitar, reverb } = pansOf(schema)!;
  try {
    // panned and stored in preset 1, preset 2 loaded (centred), preset 1 again
    s.setParam(guitar.index, -100);
    s.setParam(reverb.index, 60);
    await s.storePreset(0);
    const rec = parseRecord(schema, fake.presets[0])!;
    assert.deepEqual([rec.values.get(guitar.id16 & M16), rec.values.get(reverb.id16 & M16)], [-100, 60]);
    await s.loadPreset(1);
    assert.deepEqual([s.values[guitar.index], s.values[reverb.index]], [0, 0]);
    assert.equal(s.values[schema.param("posteq.b1_gain")!.index], 20);
    await s.loadPreset(0);
    assert.deepEqual([s.values[guitar.index], s.values[reverb.index]], [-100, 60]);
    assert.equal(s.values[schema.param("posteq.b1_gain")!.index], 10);
    assert.equal(s.getView().flags.has("edited"), false);
  } finally {
    await s.disconnect();
  }
  // a record stored by 1.0.0 (no pans in it): on 1.1.0 at the centre, the rest by its ids in place
  const oldValues = new Map<number, number>();
  for (const p of before.params.slice(0, before.nPreset)) oldValues.set(p.id16 & M16, p.default);
  oldValues.set(before.param("delay.time")!.id16 & M16, 380);
  oldValues.set(before.param("out.level")!.id16 & M16, -35);
  const now = new FakePedal(schema);
  now.putPreset(3, "From 1.0.0", oldValues);
  now.pedalLoad(3);
  assert.deepEqual([now.values[guitar.index], now.values[reverb.index]], [0, 0]);
  assert.equal(now.values[schema.param("delay.time")!.index], 380);
  assert.equal(now.values[schema.param("out.level")!.index], -35);
  // a 1.1.0 record on a pedal still on 1.0.0: loaded, the pans not there to set
  const old = new FakePedal(before);
  old.presets[3].set(fake.presets[0]);
  old.pedalLoad(3);
  assert.equal(old.preset, 3);
  assert.equal(old.values[before.param("posteq.b1_gain")!.index], 10);
  assert.equal(old.values.length, before.params.length);
});

test("a pedal on 1.0.0 edited with its own schema, no pans; the demo pedal on the offered firmware with a preset panned as he asked", async () => {
  const { session: s } = await rig(before);
  try {
    assert.equal(s.getView().hello?.schemaHash, 0xa8aba9ca);
    assert.equal(s.values.length, 503);
    assert.equal(s.schema.param("out.pan"), undefined);
  } finally {
    await s.disconnect();
  }
  const demo = startDemo(schema);
  try {
    // the firmware whose schema it runs: the one offered, or the one in development where the
    // shipped schema is its (a development branch: devFirmware.ts) (1.1.0 brought the pans)
    const runs = DEV_FIRMWARE && DEV_FIRMWARE.hash === schema.hash ? DEV_FIRMWARE.version : NAM_VERSION;
    assert.deepEqual(demo.pedal.opts.firmware, runs.split(".").map(Number), "the firmware of the schema it runs");
    const k = demo.pedal.presets.findIndex((w) => parseRecord(schema, w)?.name.trim() === "Room Plate");
    const rec = parseRecord(schema, demo.pedal.presets[k])!;
    const { guitar, reverb } = pansOf(schema)!;
    assert.deepEqual([rec.values.get(guitar.id16 & M16), rec.values.get(reverb.id16 & M16)], [-100, 100]);
    const others = demo.pedal.presets.map((w) => parseRecord(schema, w)).filter((r) => r && r.name.trim() !== "Room Plate");
    assert.ok(others.length >= 10 && others.every((r) => !r!.values.get(guitar.id16 & M16) && !r!.values.get(reverb.id16 & M16)), "the other presets centred");
  } finally {
    demo.stop();
  }
  const old = startDemo(before);
  try {
    assert.deepEqual(old.pedal.opts.firmware, [1, 0, 0]);
  } finally {
    old.stop();
  }
});
