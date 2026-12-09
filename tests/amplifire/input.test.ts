// (The released firmware's schema, 1.2.0's 0xc656c633: on the development branch fx-1.3 the shipped one is 1.3's.)
// The pedal's input since schema 0xa8aba9ca (amplifire-nam schema/blocks/in.toml, 2026-12-06): the
// guitar's trim and the hand-over between its two channels in Setup, "Back to defaults" for them,
// the hand-over marked on the quiet channel's meter, and the red light for real clipping only, on
// this schema (kept for firmware 1.0.0; later schemas, including the shipped 1.2.0, retain them) and on
// the one before (0xde24022c), which has neither the settings nor the clip flag's new meaning.
//
//   node --test tests/amplifire/input.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { FakePedal, VirtualTransport } from "../../src/amplifire/fakePedal.ts";
import {
  CALIBRATION_KEYS,
  INPUT_HELP,
  INPUT_KEYS,
  barShare,
  fromDb6,
  handOver,
  inputClipped,
  inputDefaults,
  inputExplanation,
  inputOf,
  resetInput,
} from "../../src/amplifire/input.ts";
import { Schema } from "../../src/amplifire/schema.ts";
import { Session } from "../../src/amplifire/session.ts";
import { settingsSections } from "../../src/amplifire/settings.ts";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const schema = Schema.parse(read("../../src/amplifire/schemas/schema-c656c633.json"));
const merged = Schema.parse(read("../../src/amplifire/schemas/schema-de24022c.json"));
const p = inputOf(schema)!;

const until = async (ok: () => boolean, what: string) => {
  for (let i = 0; i < 400 && !ok(); i++) await new Promise((r) => setTimeout(r, 5));
  assert.ok(ok(), what);
};

test("the five settings, as the schema has them; a schema before them has none", () => {
  assert.equal(schema.hash, 0xc656c633);
  const show = (k: string) => {
    const x = schema.param(k)!;
    return [x.name, x.unit, x.min * x.step, x.max * x.step, x.default * x.step];
  };
  assert.deepEqual(INPUT_KEYS.map(show), [
    ["Guitar trim", "dB", -12, 12, 0],
    ["Hand-over", "dB", -30, -1, -6],
    ["Hand-over width", "dB", 3, 24, 12],
    ["Hand-over hold", "ms", 5, 200, 30],
    ["Return time", "ms", 20, 1000, 100],
  ]);
  assert.ok(INPUT_KEYS.every((k) => schema.param(k)!.index >= schema.nPreset), "settings, the same in every preset");
  assert.equal(inputOf(merged), null);
  assert.ok(merged.param("in.ratio") && merged.param("in.pol"));
});

test("Setup: an Input section first, the trim first; the calibration stays the hardware's", () => {
  const sections = settingsSections(schema);
  assert.equal(sections[0].id, "input");
  assert.equal(sections[0].title, "Input");
  assert.equal(sections[0].advanced, false);
  assert.deepEqual(sections[0].params.map((x) => x.key), [...INPUT_KEYS]);
  const calibration = sections.find((x) => x.id === "calibration")!;
  assert.equal(calibration.advanced, true);
  for (const k of CALIBRATION_KEYS) assert.ok(calibration.params.some((x) => x.key === k), k);
  // every setting once
  const all = sections.flatMap((x) => x.params.map((y) => y.key));
  assert.equal(all.length, schema.params.length - schema.nPreset);
  assert.equal(new Set(all).size, all.length);
  // the schema before: no Input section, its calibration where it was
  const before = settingsSections(merged);
  assert.equal(before.find((x) => x.id === "input"), undefined);
  assert.deepEqual(before.find((x) => x.id === "calibration")!.params.filter((x) => x.block === "in").map((x) => x.key), [...CALIBRATION_KEYS]);
});

test("what each setting does, and the two channels in a few words", () => {
  for (const k of INPUT_KEYS) assert.ok(INPUT_HELP[k].length > 40, k);
  assert.match(INPUT_HELP["in.trim"], /click under a held note/);
  assert.match(inputExplanation(10), /taken in twice: on a headroom channel, and on a quiet channel 20 dB hotter/);
  assert.match(inputExplanation(10), /later means less of a hiss step.*too late, and the quiet channel's own distortion near its top/);
  assert.match(inputExplanation(8), /18 dB hotter/, "from the pedal's calibration");
});

test("Back to defaults: the five set to the schema's defaults, live; the calibration untouched; nothing stored", async () => {
  const fake = new FakePedal(schema);
  const t = new VirtualTransport(fake);
  const s = new Session(schema);
  await s.connect(t);
  try {
    const ratio = schema.param("in.ratio")!;
    const pol = schema.param("in.pol")!;
    const moved: [number, number][] = [
      ...p.list.map((x) => [x.index, x.default === x.max ? x.min : x.max] as [number, number]),
      [ratio.index, 9500],
      [pol.index, 1],
    ];
    for (const [i, raw] of moved) s.setParam(i, raw);
    await until(() => moved.every(([i, raw]) => fake.values[i] === raw), "all moved on the pedal");
    const stored = fake.settings.slice();
    const from = t.written.length;
    resetInput(s, p);
    for (const [x, raw] of inputDefaults(p)) assert.equal(s.values[x.index], raw, `${x.key} shown at once`);
    await until(() => p.list.every((x) => fake.values[x.index] === x.default), "the five back to their defaults on the pedal");
    const sets = t.written.slice(from).filter((r) => r[3] === schema.proto.op.set);
    assert.deepEqual(sets.map((r) => r[4] | (r[5] << 8)).sort(), p.list.map((x) => x.index).sort(), "one SET each, nothing else set");
    assert.deepEqual([fake.values[ratio.index], fake.values[pol.index]], [9500, 1], "the calibration as it was");
    assert.equal(t.written.slice(from).filter((r) => r[3] === schema.proto.op.store).length, 0, "nothing stored");
    assert.deepEqual(fake.settings, stored);
    assert.ok(s.getView().flags.has("settings") || fake.settingsChanged, "settings changed since stored");
  } finally {
    await s.disconnect();
  }
});

test("the hand-over on the quiet channel's meter: from the settings, 6 dB a factor of two", () => {
  const v = Int16Array.from(schema.params, (x) => x.default);
  // the defaults: -6 dB, 12 dB wide: the blend from 1/8 to 1/2 of the quiet channel's full scale
  assert.deepEqual(handOver(p, v), { from: 0.125, to: 0.5 });
  assert.equal(fromDb6(-6), 0.5);
  // on the bar (-60 dB to the top): 1/2 is 6.02 dB down, 1/8 18.06 dB
  assert.ok(Math.abs(barShare(0.5) - (60 - 6.0206) / 60) < 1e-4);
  assert.ok(Math.abs(barShare(0.125) - (60 - 18.0618) / 60) < 1e-4);
  assert.equal(barShare(1), 1);
  assert.equal(barShare(0), 0);
  // moved: -1 dB at the top of its range, 3 dB wide
  v[p.blend.index] = p.blend.max;
  v[p.width.index] = p.width.min;
  const h = handOver(p, v);
  assert.ok(Math.abs(h.to - Math.pow(2, -1 / 6)) < 1e-12 && Math.abs(h.from - Math.pow(2, -4 / 6)) < 1e-12);
  assert.ok(barShare(h.to) > 0.98, "close to the top");
});

test("the red light: the headroom channel's clipping only, on this firmware and on the one before", async () => {
  // the rule
  assert.equal(inputClipped(true, 1, 0.4), true, "bit 0: the headroom channel clipped");
  assert.equal(inputClipped(true, 0, 0.4), false);
  assert.equal(inputClipped(false, 1, 0.4), false, "before: bit 0 was either channel's: the quiet one at its top is no clipping");
  assert.equal(inputClipped(false, 1, 0.999), true, "before: the headroom channel's own peak");
  assert.equal(inputClipped(false, 0, 1), true);
  // the stand-in pedals and what the session reads from them
  for (const [s, newMeaning] of [[schema, true], [merged, false]] as const) {
    const fake = new FakePedal(s);
    const sess = new Session(s);
    await sess.connect(new VirtualTransport(fake));
    try {
      const read = async () => {
        const before = sess.getMeters()?.frames;
        fake.meterWords[s.proto.meter.frames] = (before ?? 0) + 1;
        await until(() => sess.getMeters()?.frames !== before, "the meters read");
        const m = sess.getMeters()!;
        const lit = inputClipped(!!inputOf(s), m.clipBits, m.inLo);
        fake.meterWords.fill(0, 0, 5); // (the firmware clears the peaks and the flags when read)
        return { lit, bit: (m.clipBits & 1) === 1, quiet: m.inHi };
      };
      fake.playInput(0.3, 1); // ordinary playing: the quiet channel at its top
      const ordinary = await read();
      assert.equal(ordinary.quiet, 1);
      assert.equal(ordinary.bit, !newMeaning, newMeaning ? "the flag stays dark" : "the old flag lit by the quiet channel");
      assert.equal(ordinary.lit, false, "no red light either way");
      fake.playInput(1, 1); // the headroom channel at its full scale: real clipping
      assert.equal((await read()).lit, true);
    } finally {
      await sess.disconnect();
    }
  }
});
