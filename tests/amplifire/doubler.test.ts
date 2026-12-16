// The delay's seventh mode, the Doubler (amplifire-nam schema/blocks/delay.toml, docs/notes/
// fx-doubler.md, 2026-12-05), in the merged schema (0xde24022c) and 1.2.0's (0xc656c633, kept), and the schema
// the tests made with delay.toml's names before it (tests/amplifire/preview.mjs, part "doubler")
// held to it. What the block editor shows in that mode (the schema's `when` rules, followed
// through: Tempo hangs on Sync), and where the picture puts the guitar and its doubles. Firmware 1.3
// (the shipped schema on this branch, in development): the Doubler a block of its own with Detune.
//
//   node --test tests/amplifire/doubler.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { buildChain, layoutParams } from "../../src/amplifire/chain.ts";
import { BLOCK_KEYS, MICROPITCH, SECOND_MAX_MS, SECOND_RULE, SLAPBACK_MS, doublerLayout, offsetTop, secondOffset } from "../../src/amplifire/doubler.ts";
import { DEV_FIRMWARE } from "../../src/amplifire/devFirmware.ts";
import { startDemo } from "../../src/amplifire/demo.ts";
import { NAM_VERSION } from "../../src/amplifire/firmwareManifest.ts";
import { parseRecord } from "../../src/amplifire/protocol.ts";
import { FakePedal, VirtualTransport } from "../../src/amplifire/fakePedal.ts";
import { Marks } from "../../src/amplifire/marks.ts";
import { Schema } from "../../src/amplifire/schema.ts";
import { Session } from "../../src/amplifire/session.ts";
import { previewSchema } from "./preview.mjs";

const text = readFileSync(new URL("../../src/amplifire/schemas/schema-c656c633.json", import.meta.url), "utf8");
const schema = new Schema(JSON.parse(text));
const marks = new Marks(schema);
const delay = schema.block("delay")!;
const mode = schema.param("delay.mode")!;

/** The delay's parameters the editor shows with these values set (by id), and how. */
function shown(set: Record<string, number | string>) {
  const v = Int16Array.from(schema.params, (p) => p.default);
  for (const [id, x] of Object.entries(set)) {
    const p = schema.param(`delay.${id}`)!;
    v[p.index] = typeof x === "string" ? p.values.indexOf(x) : x;
  }
  const unit = buildChain(marks).units.find((u) => u.block.id === "delay")!;
  const skip = new Set([unit.on!.index, unit.chooser!.index]);
  const live = schema.blockParams(delay).filter((p) => marks.live(p, v));
  const layout = layoutParams(marks, live, skip);
  const ids = (ps: { id: string }[]) => ps.map((p) => p.id).sort();
  return {
    all: ids(live.filter((p) => !skip.has(p.index))),
    main: ids(layout.main),
    choices: ids(layout.choices),
    fine: ids(layout.fine.flatMap((g) => (g.kind === "single" ? [g.param] : g.kind === "family" ? g.params : g.arrays.flatMap((a) => a.params)))),
    quality: ids(marks.quality([delay]).filter((p) => marks.live(p, v))),
  };
}

test("the made schema (the Room's first image with the Doubler added) is the merged image's (0xde24022c), parameter for parameter", () => {
  const room1 = readFileSync(new URL("../../src/amplifire/schemas/schema-4413ad68.json", import.meta.url), "utf8");
  const made = new Schema(JSON.parse(previewSchema(room1, ["doubler", "rename"])));
  const merged = new Schema(JSON.parse(readFileSync(new URL("../../src/amplifire/schemas/schema-de24022c.json", import.meta.url), "utf8")));
  const fields = (s: Schema) => s.params.map((p) => [p.key, p.index, p.id16, p.type, p.min, p.max, p.step, p.default, p.tier ?? "", p.when ? `${p.when.param}@${p.when.index}:${p.when.values}` : "-", p.values.join("|")].join(" "));
  assert.deepEqual(fields(made), fields(merged));
  assert.deepEqual(made.blocks.map((b) => [b.id, b.first, b.count]), merged.blocks.map((b) => [b.id, b.first, b.count]));
  assert.equal(made.proto.op.big_rename, merged.proto.op.big_rename);
  // The current schema retains 1.1.1's longer Offset: 110 ms instead of the merged image's 80.
  const delay = (x: Schema) => fields(x).filter((f) => f.startsWith("delay."));
  const offset = (x: Schema) => delay(x).find((f) => f.startsWith("delay.d_offset "))!;
  assert.deepEqual(delay(schema).filter((f) => f !== offset(schema)), delay(merged).filter((f) => f !== offset(merged)));
  assert.equal(offset(schema), offset(merged).replace(" 10 80 1 25 ", " 10 110 1 25 "));
  assert.notEqual(offset(schema), offset(merged));
});

test("the schema with the Doubler: its seventh mode and six parameters, every index in its place", () => {
  assert.ok(schema.hash === 0xc656c633, "1.2.0's schema (kept for its pedals)");
  assert.deepEqual(mode.values, ["Digital", "Analog", "Tape", "Ping-pong", "Multi-tap", "Reverse", "Doubler"]);
  assert.ok(schema.params.every((p, i) => p.index === i));
  assert.deepEqual(schema.blockParams(delay).slice(-6).map((p) => [p.id, p.name]), [
    ["d_voices", "Doubles"],
    ["d_offset", "Offset"],
    ["d_second", "Second offset"],
    ["d_loose", "Looseness"],
    ["d_rate", "Drift rate"],
    ["d_level", "Doubles' level"],
  ]);
  assert.equal(buildChain(marks).units.find((u) => u.block.id === "delay")!.chooser?.key, "delay.mode", "the mode chosen on the chain: Doubler among them");
  for (const b of schema.blocks) for (const p of schema.blockParams(b)) assert.equal(p.block, b.id, `${p.key} in its block's range`);
});

test("the Doubler's page: its own parameters alone; Time, Sync, Tempo, Feedback, Mix, the modulation and Hold hidden", () => {
  const d = shown({ mode: "Doubler", sync: "1/4" }); // Sync set in another mode: Tempo hangs on it
  assert.deepEqual(d.all, ["d_level", "d_loose", "d_offset", "d_rate", "d_second", "d_voices", "hicut", "locut", "spread", "trails"]);
  assert.deepEqual(d.main, ["d_level", "d_loose", "d_offset"], "as knobs");
  assert.deepEqual(d.choices, ["d_voices"], "Doubles: One or Two");
  assert.deepEqual(d.fine, ["d_rate", "d_second", "hicut", "locut", "spread", "trails"]);
  assert.deepEqual(d.quality, [], "no quality setting in this mode");
  // the other modes: none of the Doubler's; Tempo while Sync is a note
  const digital = shown({ mode: "Digital", sync: "1/4" });
  assert.ok(["time", "sync", "tempo", "fbk", "mix", "mod_rate", "mod_depth", "hold"].every((id) => digital.all.includes(id)));
  assert.ok(digital.all.every((id) => !id.startsWith("d_")));
  assert.ok(!shown({ mode: "Digital", sync: "Off" }).all.includes("tempo"));
});

test("where the picture puts the guitar and the doubles", () => {
  // one double: the guitar left, the double right, landing within +-25 % at looseness 50
  const one = doublerLayout({ two: false, offset: 25, second: 35, loose: 0.5, level: 1, spread: 1 });
  assert.deepEqual(
    one.marks.map((m) => [m.lane, m.t, m.double, m.range]),
    [
      ["L", 0, false, undefined],
      ["R", 25, true, [18.75, 31.25]],
    ]
  );
  // two: the guitar on both sides as it is, the first double right, the second 35 % later left
  const two = doublerLayout({ two: true, offset: 25, second: 35, loose: 0, level: 0.5, spread: 1 });
  assert.deepEqual(
    two.marks.map((m) => [m.lane, m.t, m.a, m.range]),
    [
      ["L", 0, 1, undefined],
      ["R", 0, 1, undefined],
      ["R", 25, 0.5, [25, 25]],
      ["L", 33.75, 0.5, [33.75, 33.75]],
    ],
    "looseness 0: a fixed copy, no stretch"
  );
  // spread below 100: each side also has (1 - spread) of the other's
  const half = doublerLayout({ two: false, offset: 25, second: 35, loose: 0, level: 1, spread: 0.5 });
  assert.deepEqual(half.marks.filter((m) => m.a === 0.5).map((m) => [m.lane, m.t]), [["R", 0], ["L", 25]]);
  // the second double held to 80 ms, never before the first (the firmware's fx_dbl_par_a); a
  // note's offset drawn within +-50 % x looseness of the nominal, with no ceiling
  const far = doublerLayout({ two: true, offset: 70, second: 120, loose: 1, level: 1, spread: 1, maxOffset: 110 });
  assert.equal(far.off2, SECOND_MAX_MS);
  assert.deepEqual(far.marks.filter((m) => m.range).map((m) => m.range), [
    [35, 105],
    [40, 120],
  ]);
  assert.ok(far.span >= 120);
  // 1.1.1: an Offset above 80 ms, both doubles at it
  const long = doublerLayout({ two: true, offset: 110, second: 35, loose: 0.5, level: 1, spread: 1, maxOffset: 110 });
  assert.deepEqual([long.off1, long.off2], [110, 110]);
  assert.deepEqual([secondOffset(25, 35), secondOffset(60, 35), secondOffset(80, 0), secondOffset(95, 35), secondOffset(100, 0)], [33.75, 80, 80, 95, 100]);
  // the Offset held to its schema's top (80 on 1.1.0 and before, 110 on 1.1.1)
  assert.equal(doublerLayout({ two: false, offset: 110, second: 0, loose: 0, level: 1, spread: 1, maxOffset: 80 }).off1, 80);
  assert.equal(doublerLayout({ two: false, offset: 110, second: 0, loose: 0, level: 1, spread: 1 }).off1, 80);
});

test("the stand-in pedal of that schema: the mode and its parameters set and read back", async () => {
  const fake = new FakePedal(schema);
  const s = new Session(schema);
  await s.connect(new VirtualTransport(fake));
  try {
    s.setParam(mode.index, 6);
    s.setParam(schema.param("delay.d_voices")!.index, 1);
    s.setParam(schema.param("delay.d_offset")!.index, 30);
    for (let i = 0; i < 100 && fake.values[schema.param("delay.d_offset")!.index] !== 30; i++) await new Promise((r) => setTimeout(r, 5));
    assert.deepEqual([fake.values[mode.index], fake.values[schema.param("delay.d_voices")!.index], fake.values[schema.param("delay.d_offset")!.index]], [6, 1, 30]);
    assert.equal(schema.param("delay.d_rate")!.default * schema.param("delay.d_rate")!.step, 0.5);
  } finally {
    await s.disconnect();
  }
});

test("firmware 1.1.1: the Offset to 110 ms; the Second offset's rule said under it, the slapback past 60 ms", () => {
  const off = schema.param("delay.d_offset")!;
  assert.deepEqual([off.min, off.max, off.default, off.unit], [10, 110, 25, "ms"]);
  const kept = new Schema(JSON.parse(readFileSync(new URL("../../src/amplifire/schemas/schema-3601c24c.json", import.meta.url), "utf8")));
  assert.equal(kept.hash, 0x3601c24c);
  assert.equal(kept.param("delay.d_offset")!.max, 80, "1.1.0 (kept): to 80 ms");
  assert.equal(SECOND_RULE, "At most 80 ms, and never before the first double: with an Offset above 80 ms both sit at the Offset.");
  assert.equal(SLAPBACK_MS, 60);
  // the Second offset is shown in the Doubler's fine tuning, where its line goes
  assert.ok(shown({ mode: "Doubler" }).fine.includes("d_second"));
});

test("firmware 1.3: the Doubler a block of its own beside the delay, its six kept by their stored ids, Detune 0-50 ct; its page, its picture, the demo", () => {
  const dev = Schema.parse(readFileSync(new URL("../../src/amplifire/schemas/schema-15ec129a.json", import.meta.url), "utf8"));
  assert.equal(dev.hash, 0x15ec129a, "archived firmware 1.3.1");
  const dbl = dev.block("dbl")!;
  assert.deepEqual(dev.blockParams(dbl).map((p) => p.id), ["on", "voices", "offset", "second", "loose", "rate", "detune", "level", "spread", "locut", "hicut"]);
  for (const id of ["voices", "offset", "second", "loose", "rate", "level"]) assert.equal(dev.param(`dbl.${id}`)!.id16, schema.param(`delay.d_${id}`)!.id16, `${id}: 1.2.0's stored id`);
  const det = dev.param("dbl.detune")!;
  assert.deepEqual([det.min, det.max, det.step, det.unit, det.default], [0, 50, 1, "ct", 0]);
  assert.equal(dev.param("dbl.offset")!.max, 110);
  for (const key of Object.values(BLOCK_KEYS)) assert.ok(dev.param(key), key);
  // on the chain between the tri chorus and the delay, stereo, its switch in the header
  const dm = new Marks(dev);
  const units = buildChain(dm).units;
  const at = (id: string) => units.findIndex((u) => u.block.id === id);
  assert.ok(at("tri") < at("dbl") && at("dbl") < at("delay"));
  const unit = units[at("dbl")];
  assert.equal(unit.on?.key, "dbl.on");
  assert.ok(unit.stereo);
  // its page: Detune among the large knobs
  const v = Int16Array.from(dev.params, (p) => p.default);
  const layout = layoutParams(dm, dev.blockParams(dbl).filter((p) => dm.live(p, v)), new Set([unit.on!.index]));
  assert.deepEqual(layout.main.map((p) => p.id).sort(), ["detune", "level", "loose", "offset"]);
  assert.deepEqual(layout.choices.map((p) => p.id), ["voices"]);
  // the picture: the first double sharp, the second flat; the Offset played at 98 ms while detuned
  assert.deepEqual([offsetTop(110, 9), offsetTop(110, 0), offsetTop(undefined, 0)], [98, 110, 80]);
  const micro = doublerLayout({ two: true, offset: 15, second: 50, loose: 0, level: 1, spread: 1, maxOffset: offsetTop(110, 9), detune: 9 });
  assert.deepEqual(micro.marks.filter((m) => m.cents).map((m) => [m.lane, m.t, m.cents]), [["R", 15, 9], ["L", 22.5, -9]]);
  assert.equal(doublerLayout({ two: false, offset: 110, second: 0, loose: 0, level: 1, spread: 1, maxOffset: offsetTop(110, 9), detune: 9 }).off1, 98);
  assert.equal(doublerLayout({ two: false, offset: 110, second: 0, loose: 0, level: 1, spread: 1, maxOffset: offsetTop(110, 0) }).off1, 110);
  // the Micropitch button's values, each within its parameter's range
  for (const [key, x] of Object.entries(MICROPITCH)) {
    const p = dev.param(key)!;
    assert.ok(x / p.step >= p.min && x / p.step <= p.max, key);
  }
  // The 1.3.1 demo preset uses the classic Doubler detuned.
  const demo = startDemo(dev);
  try {
    assert.deepEqual(demo.pedal.opts.firmware, NAM_VERSION.split(".").map(Number));
    const rec = demo.pedal.presets.map((w) => parseRecord(dev, w)).find((r) => r?.name.trim() === "Micro Double")!;
    assert.deepEqual(["dbl.on", "dbl.voices", "dbl.detune"].map((k) => rec.values.get(dev.param(k)!.id16 & 0xffff)), [1, 1, 9]);
  } finally {
    demo.stop();
  }
});

test("the current demo defaults to classic Doubler and switches to the two independent pitch voices", () => {
  const current = Schema.parse(readFileSync(new URL("../../src/amplifire/schema.json", import.meta.url), "utf8"));
  const marks = new Marks(current);
  const unit = buildChain(marks).units.find((u) => u.block.id === "dbl")!;
  const mode = unit.chooser!;
  const demo = startDemo(current);
  try {
    assert.deepEqual(demo.pedal.opts.firmware, (DEV_FIRMWARE?.version ?? NAM_VERSION).split(".").map(Number));
    const values = Int16Array.from(current.params, (p) => p.default);
    const visible = (key: string) => marks.live(current.param(`dbl.${key}`)!, values);
    assert.equal(mode.values[values[mode.index]], "Doubler");
    assert.ok(visible("detune") && !visible("pitch_a"));
    values[mode.index] = mode.values.indexOf("MicroPitch");
    assert.ok(!visible("detune") && !visible("voices"));
    for (const key of ["pitch_a", "pitch_b", "delay_a", "delay_b", "mix", "balance", "feedback", "source", "depth"]) {
      assert.ok(visible(key), key);
    }
    for (const old of schema.blockParams(schema.block("delay")!).filter((p) => p.id.startsWith("d_"))) {
      assert.equal(current.param(`dbl.${old.id.slice(2)}`)!.id16, old.id16);
    }
  } finally {
    demo.stop();
  }
});
