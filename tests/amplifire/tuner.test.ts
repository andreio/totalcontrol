// The tuner of the firmware's next image (src/amplifire/tuner.ts, client.ts tuner()): its word
// decoded as tools/afctl.py tuner_decode does, a schema with and without it (the provisional
// schema of the tuner's integration too, when it is on this computer), what the view shows
// between readings (the strobe following the pedal's phase, the number held, the needle eased,
// in tune with hysteresis), and the request TUNER on the stand-in pedal.
//
//   node --test tests/amplifire/tuner.test.ts
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";

import { Pedal } from "../../src/amplifire/client.ts";
import { FakePedal, VirtualTransport } from "../../src/amplifire/fakePedal.ts";
import { Schema, type SchemaBlock, type SchemaJson, type SchemaParam } from "../../src/amplifire/schema.ts";
import {
  NUMBER_HOLD_MS,
  TunerDisplay,
  centsText,
  decodeTuner,
  encodeTuner,
  needleShare,
  tunerOf,
  type TunerReading,
} from "../../src/amplifire/tuner.ts";

const text = readFileSync(new URL("../../src/amplifire/schema.json", import.meta.url), "utf8");
const json = () => JSON.parse(text) as SchemaJson;
/** The tuner integration's schema (hash 0xae9f0ef9), while it is only in its working copy. */
const PROVISIONAL = new URL("../../../amplifire-nam/build/tuner-int/tree/build/gen/schema.json", import.meta.url);

/** The repository's schema with the tuner (since the tuner landed it has it: as
 * schema/blocks/tuner.toml; an older one gets it added the same way), read by the request
 * (op 29) and the meter word (13) as `by` says. */
function withTuner(by: ("request" | "meter")[] = ["request", "meter"]): Schema {
  const j = json();
  if (!j.blocks.some((b) => b.id === "tuner")) {
    const base = j.params.find((p) => p.key === "sys.start")!;
    const first = j.params.length;
    const param = (id: string, extra: Partial<SchemaParam>): SchemaParam => ({
      ...base,
      block: "tuner",
      id,
      key: `tuner.${id}`,
      keyname: `tuner.${id}`,
      index: j.params.length,
      values: [],
      unit: "",
      ...extra,
    });
    j.params.push(param("on", { name: "On", type: "switch", min: 0, max: 1, default: 0 }));
    j.params.push(param("out", { name: "Outputs", type: "enum", min: 0, max: 1, default: 0, values: ["Mute", "Thru"] }));
    j.params.push(param("ref", { name: "Reference", type: "value", min: 4300, max: 4500, default: 4400, step: 0.1, decimals: 1, unit: "Hz" }));
    j.params.push(param("mains", { name: "Mains", type: "enum", min: 0, max: 1, default: 0, values: ["50 Hz", "60 Hz"] }));
    const sys = j.blocks.find((b) => b.id === "sys")!;
    const block: SchemaBlock = { ...sys, index: j.blocks.length, id: "tuner", name: "Tuner", short: "Tuner", of: "tuner", first, count: 4 };
    j.blocks.push(block);
  }
  j.protocol.op.tuner = 29;
  j.protocol.meter.tuner = 13;
  if (!by.includes("request")) delete j.protocol.op.tuner;
  if (!by.includes("meter")) delete j.protocol.meter.tuner;
  return new Schema(j);
}

/** The repository's schema as a pedal from before the tuner had it: no block, no parameters
 * (the last ones; the looper's after them came later still, firmware 1.5), no request, no meter
 * word. */
function withoutTuner(): Schema {
  const j = json();
  const b = j.blocks.find((x) => x.id === "tuner");
  if (b) {
    const later = j.blocks.filter((x) => x.first >= b.first + b.count);
    assert.deepEqual(later.map((x) => x.id), j.blocks.some((x) => x.id === "looper") ? ["looper"] : [], "the tuner's parameters are the last but the looper's");
    j.params = j.params.slice(0, b.first);
    j.blocks = j.blocks.filter((x) => x.id !== "tuner" && !later.includes(x));
    delete j.protocol.op.looper;
  }
  delete j.protocol.op.tuner;
  delete j.protocol.meter.tuner;
  return new Schema(j);
}

test("the word: state, note, tenths of a cent (two's complement), the strobe's phase", () => {
  const r = decodeTuner(encodeTuner(3, 45, -31, 0.25), 109.8);
  assert.deepEqual(
    { state: r.state, note: r.note, name: r.name, octave: r.octave, tenths: r.tenths, phase: r.phase, hz: r.hz },
    { state: 3, note: 45, name: "A", octave: 2, tenths: -31, phase: 0.25, hz: 109.8 }
  );
  // by hand, as docs/protocol.md lays it out: E4 (64), not locked, +50.0 cents, phase 0
  const w = 2 | (64 << 2) | (500 << 9);
  assert.deepEqual([decodeTuner(w).state, decodeTuner(w).name, decodeTuner(w).octave, decodeTuner(w).tenths], [2, "E", 4, 500]);
  assert.equal(decodeTuner(3 | (46 << 2) | ((-500 & 0x7ff) << 9)).tenths, -500);
  assert.equal(decodeTuner(3 | (46 << 2)).name, "A#");
  assert.equal(decodeTuner(3 | (22 << 2)).octave, 0, "A#0, the lowest");
  assert.equal(decodeTuner(3 | (96 << 2)).name + decodeTuner(3 | (96 << 2)).octave, "C7", "the highest");
  assert.equal(decodeTuner((4095 << 20) >>> 0).phase, 4095 / 4096);
  const off = decodeTuner(0);
  assert.deepEqual([off.state, off.note, off.name, off.octave], [0, 0, "", null]);
  assert.equal(decodeTuner(0, NaN).hz, 0);
});

test("a schema with the tuner and one without: the view only for the first", () => {
  assert.equal(tunerOf(withoutTuner()), null, "a pedal from before the tuner");
  // the pedal's schema (fix7, 0xd085bcd0) has it: the block, the request, the meter word
  const real = tunerOf(new Schema(json()))!;
  assert.equal(real.by, "request");
  assert.deepEqual([real.ref!.min, real.ref!.max, real.ref!.default, real.ref!.step], [4300, 4500, 4400, 0.1]);
  assert.deepEqual([real.out!.values, real.mains!.values], [["Mute", "Thru"], ["50 Hz", "60 Hz"]]);
  const t = tunerOf(withTuner())!;
  assert.equal(t.by, "request");
  assert.deepEqual([t.on.key, t.out?.key, t.ref?.key, t.mains?.key], ["tuner.on", "tuner.out", "tuner.ref", "tuner.mains"]);
  assert.equal(tunerOf(withTuner(["meter"]))!.by, "meter", "the meter word alone will do");
  assert.equal(tunerOf(withTuner([])), null, "the block without a way to read it");
});

test("the provisional schema of the tuner's integration", { skip: !existsSync(PROVISIONAL) && "not on this computer" }, () => {
  const s = Schema.parse(readFileSync(PROVISIONAL, "utf8"));
  assert.equal(s.hash, 0xae9f0ef9);
  assert.equal(s.params.length, 455);
  assert.equal(s.blocks.length, 39);
  const t = tunerOf(s)!;
  assert.equal(t.by, "request");
  assert.deepEqual([t.ref!.min, t.ref!.max, t.ref!.default, t.ref!.step], [4300, 4500, 4400, 0.1]);
  assert.deepEqual(t.mains!.values, ["50 Hz", "60 Hz"]);
  assert.deepEqual(t.out!.values, ["Mute", "Thru"]);
});

const reading = (state: 0 | 1 | 2 | 3, note: number, tenths: number, phase: number): TunerReading =>
  decodeTuner(encodeTuner(state, note, tenths, phase), 110);

test("the strobe: moves by itself while locked, follows the pedal's phase halfway, jumps when far", () => {
  // (phases in 1/4096 of a turn, as the word carries them)
  const near = (a: number, b: number, what?: string) => assert.ok(Math.abs(a - b) < 1e-6, `${what ?? ""} ${a} against ${b}`);
  const d = new TunerDisplay();
  d.reply(reading(3, 45, 40, 0.125), 0); // 4 cents sharp
  near(d.phase, 0.125, "a new note: the pedal's phase");
  d.advance(1000); // 0.25 turn a second for each cent: one turn
  near(d.phase, 0.125);
  d.advance(1500);
  near(d.phase, 0.625);
  d.reply(reading(3, 45, 40, 0.75), 1500); // 0.125 ahead: halfway
  near(d.phase, 0.6875);
  d.reply(reading(3, 45, 40, 0.0625), 1500); // across the turn, 0.375 ahead: more than a quarter, taken
  near(d.phase, 0.0625);
  d.reply(reading(2, 45, 40, 0.5), 1500);
  d.advance(2500);
  near(d.phase, 0.0625, "not locked: it stands");
  d.reply(reading(3, 45, 40, 0.25), 2500);
  near(d.phase, 0.25, "locked again: the pedal's phase");
});

test("the number: held 200 ms, at once for a new note; the needle eased; in tune with hysteresis", () => {
  const d = new TunerDisplay();
  d.reply(reading(3, 45, -31, 0), 0);
  assert.equal(d.number, -31);
  assert.equal(d.needle, -31, "a new note: the needle there at once");
  d.reply(reading(3, 45, -20, 0), 40);
  assert.equal(d.number, -31, "held");
  d.reply(reading(3, 45, -12, 0), NUMBER_HOLD_MS);
  assert.equal(d.number, -12);
  d.reply(reading(3, 50, 8, 0), NUMBER_HOLD_MS + 40);
  assert.equal(d.number, 8, "a new note: at once");
  // the needle: 63 % of the way in one time constant (120 ms)
  const e = new TunerDisplay();
  e.reply(reading(3, 45, 0, 0), 0);
  e.reply(reading(3, 45, 100, 0), 0);
  e.advance(120);
  assert.ok(Math.abs(e.needle - 100 * (1 - Math.exp(-1))) < 1e-6);
  // in tune under half a cent, out again from 0.7 cent
  const f = new TunerDisplay();
  const tune = (tenths: number, at: number) => (f.reply(reading(3, 45, tenths, 0), at), f.inTune);
  assert.equal(tune(4, 0), true);
  assert.equal(tune(6, 40), true, "within the hysteresis");
  assert.equal(tune(7, 80), false);
  assert.equal(tune(6, 120), false, "back under 0.7 is not enough: under 0.5");
  assert.equal(tune(-4, 160), true);
  f.reply(reading(2, 45, 0, 0), 200);
  assert.equal(f.inTune, false, "not locked is never in tune");
});

test("the needle's scale and the cents as text", () => {
  assert.equal(needleShare(0), 0.5);
  assert.equal(needleShare(500), 1);
  assert.equal(needleShare(-900), 0);
  assert.ok(Math.abs(needleShare(5) - 0.55) < 1e-9, "half a cent: a tenth of the way to the end");
  assert.ok(needleShare(-50) < 0.5);
  assert.equal(centsText(-31, true), "−3.1");
  assert.equal(centsText(2, true), "+0.2");
  assert.equal(centsText(0, true), "0.0");
  assert.equal(centsText(-36, false), "−4", "not locked: whole cents");
});

test("TUNER on the stand-in pedal: zeros while the tuner is off, the reading while it is on", async () => {
  const s = withTuner();
  const fake = new FakePedal(s);
  const p = new Pedal(new VirtualTransport(fake), s);
  fake.tuner = { word: encodeTuner(3, 45, -31, 0.5), hz: 109.8 };
  assert.deepEqual(await p.tuner(), { word: 0, hz: 0 });
  fake.values[s.param("tuner.on")!.index] = 1;
  const r = await p.tuner();
  const d = decodeTuner(r.word, r.hz);
  assert.deepEqual([d.state, d.name, d.octave, d.tenths, d.phase], [3, "A", 2, -31, 0.5]);
  assert.ok(Math.abs(d.hz - 109.8) < 1e-4);
  // a pedal without the request: the client says so, nothing is sent
  const before = withoutTuner();
  const old = new Pedal(new VirtualTransport(new FakePedal(before)), before);
  await assert.rejects(old.tuner(), /no request "tuner"/);
});
