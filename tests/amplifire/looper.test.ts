// The looper of firmware 1.5 (src/amplifire/looper.ts; amplifire-nam docs/notes/looper.md,
// docs/protocol.md LOOPER): its two words as the protocol lays them out, its settings and the time
// each gives, which changes clear the loop, what the one-button control and the other switches do
// in each state, the view between readings, the stand-in pedal's looper (the one-button control's
// hold and a bounce included; firmware 1.5.1: no double press), and the session: LOOPER asked only while a view shows it, ten
// times a second while the looper is on, the commands sent in order, the settings flag a command
// raises neither shown nor stored, and an older pedal (no request, a refusal, no engine on DSP 2)
// not broken.
//
//   node --test tests/amplifire/looper.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { Pedal } from "../../src/amplifire/client.ts";
import { FakePedal, VirtualTransport } from "../../src/amplifire/fakePedal.ts";
import {
  LOOP_PAIRS,
  LoopMachine,
  LooperDisplay,
  NO_LOOPER,
  clearsLoop,
  clockText,
  commandRaw,
  decodeLooper,
  encodeLooper,
  geometryOf,
  loopLamp,
  loopSeconds,
  looperOf,
  oneButton,
  secondsText,
  stateText,
  transportOf,
  undoLamp,
  type LooperReading,
} from "../../src/amplifire/looper.ts";
import { Schema } from "../../src/amplifire/schema.ts";
import { NOT_KEPT_SETTINGS, Session } from "../../src/amplifire/session.ts";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const schema = Schema.parse(read("../../src/amplifire/schema.json"));
/** Firmware 1.4.1's schema: no looper. */
const OLDER = Schema.parse(read("../../src/amplifire/schemas/schema-7fe22a19.json"));
const lp = looperOf(schema)!;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const until = async (ok: () => boolean, what: string, tries = 600) => {
  for (let i = 0; i < tries && !ok(); i++) await sleep(5);
  assert.ok(ok(), what);
};
const reading = (patch: Partial<LooperReading>): LooperReading => ({ ...NO_LOOPER, engine: true, ...patch });

test("the two words: the mark, commands taken, the configuration, the flags, the state; length and position in 10 ms", () => {
  // as docs/protocol.md lays them out: playing, on, full rate, an undo offered, 5 commands taken
  const w = ((0x4c << 24) | (5 << 16) | (1 << 11) | (1 << 8) | (1 << 4) | 2) >>> 0;
  const r = decodeLooper(w, ((567 << 16) | 1234) >>> 0);
  assert.deepEqual(
    [r.engine, r.state, r.on, r.fullRate, r.first, r.mono, r.undo, r.undone, r.held, r.full, r.bad, r.wait, r.taken, r.length, r.position],
    [true, "playing", true, true, false, false, true, false, false, false, false, false, 5, 12.34, 5.67]
  );
  const flags = decodeLooper(((0x4c << 24) | (1 << 12) | (1 << 10) | (1 << 9) | (1 << 7) | (1 << 6) | (1 << 5) | (1 << 3) | 4) >>> 0, 0);
  assert.deepEqual([flags.wait, flags.first, flags.mono, flags.bad, flags.full, flags.undone, flags.held, flags.state], [true, true, true, true, true, true, true, "stopped"]);
  // DSP 2 without the engine (an older image, or none): the whole word 0
  assert.equal(decodeLooper(0, 0).engine, false);
  assert.equal(decodeLooper(0x00000002, 0x00010001).engine, false, "no mark, no engine");
  // and back
  for (const x of [r, flags]) assert.deepEqual(decodeLooper(...encodeLooper(x)), x);
  assert.deepEqual(encodeLooper(NO_LOOPER), [0, 0]);
});

test("the settings: the schema's, the time each rate and channel count gives, what clears the loop", () => {
  assert.deepEqual([lp.on.key, lp.pos.key, lp.rate.key, lp.mono.key, lp.level?.key, lp.comp?.key, lp.cmd.key], [
    "looper.on", "looper.pos", "looper.rate", "looper.mono", "looper.level", "looper.comp", "looper.cmd",
  ]);
  assert.equal(lp.request, true);
  assert.deepEqual(["Press", "Release", "Rec/Dub", "Play", "Stop", "Undo/Redo", "Clear"].map((c) => commandRaw(lp, c as never)), [1, 2, 3, 4, 5, 6, 7]);
  assert.ok(NOT_KEPT_SETTINGS.includes("looper.cmd"), "a command stores nothing");
  assert.equal(looperOf(OLDER), null, "1.4.1 has no looper");
  // docs/notes/looper.md: half 79.9 s stereo, 159.7 s mono; full 39.9 s, 79.9 s
  assert.equal(LOOP_PAIRS, 1916672);
  const t = (fullRate: boolean, mono: boolean) => Math.round(loopSeconds({ fullRate, mono }) * 10) / 10;
  assert.deepEqual([t(false, false), t(false, true), t(true, false), t(true, true)], [79.9, 159.7, 39.9, 79.9]);
  assert.deepEqual([secondsText(loopSeconds({ fullRate: false, mono: false })), secondsText(loopSeconds({ fullRate: true, mono: false }))], ["80 s", "39.9 s"]);
  assert.deepEqual([clockText(7.46), clockText(72.4), clockText(0)], ["7.4", "1:12", "0.0"]);
  // the defaults: Last, half rate, stereo
  const v = Int16Array.from(schema.params, (p) => p.default);
  assert.deepEqual(geometryOf(lp, v), { first: false, fullRate: false, mono: false });
  const raw = (p: typeof lp.pos, name: string) => p.values.indexOf(name);
  assert.ok(clearsLoop(lp, v, lp.rate.index, raw(lp.rate, "Full")), "the rate");
  assert.ok(clearsLoop(lp, v, lp.mono.index, raw(lp.mono, "Mono")), "the channels");
  assert.ok(clearsLoop(lp, v, lp.pos.index, raw(lp.pos, "First")), "the place (First is mono)");
  assert.ok(!clearsLoop(lp, v, lp.on.index, 1) && !clearsLoop(lp, v, lp.level!.index, 20), "on, the level: no");
  assert.ok(!clearsLoop(lp, v, lp.rate.index, raw(lp.rate, "Half")), "the same value: no");
  // at First the channels are mono whatever is set: changing them changes nothing
  v[lp.pos.index] = raw(lp.pos, "First");
  assert.deepEqual(geometryOf(lp, v), { first: true, fullRate: false, mono: true });
  assert.ok(!clearsLoop(lp, v, lp.mono.index, raw(lp.mono, "Mono")));
  v[lp.mono.index] = raw(lp.mono, "Mono");
  assert.ok(clearsLoop(lp, v, lp.pos.index, raw(lp.pos, "Last")), "First to Last, even in mono: the place is part of it");
});

test("the controls by state: the one-button control's next action, the switches that can act, the lights", () => {
  assert.deepEqual(oneButton(reading({ state: "empty" })), { press: "Record", hold: null });
  assert.deepEqual(oneButton(reading({ state: "recording" })), { press: "Play", hold: null });
  assert.deepEqual(oneButton(reading({ state: "playing" })), { press: "Overdub", hold: null });
  assert.deepEqual(oneButton(reading({ state: "playing", undo: true })).hold, "Undo");
  assert.deepEqual(oneButton(reading({ state: "playing", undone: true })).hold, "Redo");
  assert.deepEqual(oneButton(reading({ state: "overdubbing" })), { press: "Play", hold: "Undo" });
  assert.deepEqual(oneButton(reading({ state: "stopped" })), { press: "Play", hold: "Clear" });
  const t = (patch: Partial<LooperReading>) => transportOf(reading(patch));
  assert.deepEqual(t({ state: "empty" }), { stop: false, undo: null, clear: false, clearAsks: false });
  assert.deepEqual(t({ state: "recording" }), { stop: true, undo: null, clear: true, clearAsks: true });
  assert.deepEqual(t({ state: "playing" }), { stop: true, undo: null, clear: true, clearAsks: true });
  assert.deepEqual(t({ state: "playing", undo: true }).undo, "Undo");
  assert.deepEqual(t({ state: "playing", undone: true }).undo, "Redo");
  assert.deepEqual(t({ state: "overdubbing" }).undo, "Undo", "an overdub can always be taken back");
  assert.deepEqual(t({ state: "stopped", undo: true }), { stop: false, undo: "Undo", clear: true, clearAsks: false });
  // the LOOP light: red recording, red and yellow overdubbing or a provisional press, yellow playing, a blink stopped
  assert.deepEqual(
    [reading({ state: "empty" }), reading({ state: "recording" }), reading({ state: "playing" }), reading({ state: "playing", held: true }), reading({ state: "overdubbing" }), reading({ state: "stopped" })].map(loopLamp),
    ["dark", "red", "yellow", "both", "both", "blink"]
  );
  assert.deepEqual([undoLamp(reading({ undo: true })), undoLamp(reading({ undone: true })), undoLamp(reading({}))], ["yellow", "red", "dark"]);
  assert.equal(stateText(reading({ state: "playing", held: true })), "Overdubbing", "a provisional press shows as an overdub, as on the pedal");
});

test("between readings: the position goes round by the clock, a recording's length grows to the memory's end", () => {
  const d = new LooperDisplay();
  d.reply(reading({ state: "playing", length: 4, position: 1 }), 0);
  d.advance(500);
  assert.ok(Math.abs(d.position - 1.5) < 1e-9);
  d.advance(3500);
  assert.ok(Math.abs(d.position - 0.5) < 1e-9, "round the loop");
  // a reading near: pulled halfway; one far: taken
  d.reply(reading({ state: "playing", length: 4, position: 0.6 }), 3500);
  assert.ok(Math.abs(d.position - 0.55) < 1e-9);
  d.reply(reading({ state: "playing", length: 4, position: 3 }), 3500);
  assert.equal(d.position, 3);
  // across the loop's end: 3.95 against 0.05 is 0.1 apart, not 3.9
  d.reply(reading({ state: "playing", length: 4, position: 3.95 }), 3500);
  d.reply(reading({ state: "playing", length: 4, position: 0.05 }), 3500);
  assert.ok(Math.abs(d.position - 0) < 1e-9 || Math.abs(d.position - 4) < 1e-9);
  const r = new LooperDisplay();
  r.cap = 10;
  r.reply(reading({ state: "recording", length: 9.5 }), 0);
  r.advance(300);
  assert.ok(Math.abs(r.length - 9.8) < 1e-9);
  r.advance(1000);
  assert.equal(r.length, 10, "stops at the memory's end");
  r.reply(reading({ state: "stopped", length: 10, position: 0 }), 1000);
  r.advance(2000);
  assert.equal(r.position, 0, "stopped: it stands");
});

test("the stand-in's looper: record, play, overdub, undo and redo, stop, clear; the hold, a quick second press, a bounce", () => {
  const m = new LoopMachine();
  const g = { first: false, fullRate: false, mono: false };
  m.configure(true, g, 0);
  const at = (t: number) => m.reading(t);
  const tap = (t: number) => {
    m.command("Press", t);
    m.command("Release", t + 80);
  };
  tap(0);
  assert.equal(at(100).state, "recording");
  tap(3000);
  assert.deepEqual([at(3100).state, at(3100).length], ["playing", 3]);
  assert.ok(Math.abs(at(4000).position - 1) < 1e-9, "the position by the clock");
  // a press in Playing is provisional until let go (its bounce past): then the overdub
  m.command("Press", 4000);
  assert.deepEqual([at(4100).state, at(4100).held], ["playing", true]);
  m.command("Release", 4100);
  assert.deepEqual([at(4500).state, at(4500).held], ["overdubbing", false]);
  tap(5000);
  assert.deepEqual([at(5500).state, at(5500).undo, at(5500).undone], ["playing", true, false], "an undo offered");
  m.command("Undo/Redo", 6000);
  assert.deepEqual([at(6000).undo, at(6000).undone], [false, true]);
  // held 1 s in Playing: redo
  m.command("Press", 7000);
  m.command("Release", 8100);
  assert.deepEqual([at(8200).state, at(8200).undone, at(8200).undo], ["playing", false, true]);
  // a quick second press is the next step, no stop (firmware 1.5.1): the overdub, then playing again
  tap(9000);
  assert.equal(at(9150).state, "overdubbing");
  tap(9300);
  assert.equal(at(9400).state, "playing");
  // a bounce, a second press within 0.1 s: the same press, one overdub
  m.command("Press", 9500);
  m.command("Release", 9520);
  m.command("Press", 9550);
  m.command("Release", 9600);
  assert.equal(at(9700).state, "overdubbing");
  tap(9800);
  m.command("Stop", 9900);
  assert.equal(at(9950).state, "stopped");
  // stopped: a press plays from the start; held 1 s, it clears (the press taken back)
  tap(10000);
  assert.deepEqual([at(10500).state, Math.round(at(10500).position * 10) / 10], ["playing", 0.5]);
  m.command("Stop", 11000);
  m.command("Press", 12000);
  m.command("Release", 13100);
  assert.equal(at(13200).state, "empty");
  // a recording that reaches the memory's end becomes the loop there, FULL
  m.configure(true, { first: false, fullRate: true, mono: false }, 14000);
  m.command("Rec/Dub", 14000);
  const end = 14000 + loopSeconds({ fullRate: true, mono: false }) * 1000;
  const r = at(end + 100);
  assert.deepEqual([r.state, r.full, Math.round(r.length)], ["playing", true, 40]);
  // a change of geometry clears it; switched off, it stops
  m.configure(true, { first: true, fullRate: true, mono: true }, end + 200);
  assert.equal(at(end + 300).state, "empty");
  m.command("Rec/Dub", end + 400);
  m.command("Rec/Dub", end + 2400);
  assert.equal(at(end + 2500).state, "playing");
  m.configure(false, { first: true, fullRate: true, mono: true }, end + 3000);
  assert.deepEqual([at(end + 3100).state, at(end + 3100).length], ["stopped", 2]);
  // a recording too short is no loop; Clear empties it
  m.command("Clear", end + 4000);
  m.command("Rec/Dub", end + 4100);
  m.command("Rec/Dub", end + 4200);
  assert.equal(at(end + 4300).state, "empty");
});

/** A session on a stand-in pedal, its LOOPER requests and settings stores counted. */
async function rig(fake = new FakePedal(schema), sch = schema) {
  const t = new VirtualTransport(fake);
  const stores = { n: 0 };
  const f = fake as unknown as { storeRecord: (k: number) => number };
  const orig = f.storeRecord.bind(fake);
  f.storeRecord = (k: number) => {
    if (k === sch.proto.record.settings) stores.n++;
    return orig(k);
  };
  const s = new Session(sch);
  s.settingsSaveMs = 100;
  await s.connect(t);
  await until(() => s.getView().phase === "connected" && !!s.getView().presets, "connected");
  const asked = () => t.written.filter((r) => r[0] === sch.proto.frame.request && r[3] === sch.proto.op.looper).length;
  return { fake, t, s, stores, asked };
}

test("the session: LOOPER while a view shows it, ten a second while on; the commands in order; no store for them", async () => {
  const { fake, t, s, stores, asked } = await rig();
  try {
    await sleep(300);
    assert.equal(asked(), 0, "nobody shows it: not asked");
    let seen = 0;
    const off = s.subscribeLooper(() => seen++);
    await until(() => s.getLooper() !== null, "a reading");
    assert.deepEqual([s.getLooper()!.reading.engine, s.getLooper()!.reading.state, s.getLooper()!.reading.on], [true, "empty", false]);
    // off: once a second
    const a0 = asked();
    await sleep(500);
    assert.ok(asked() - a0 <= 1, `off: ${asked() - a0} in 0.5 s`);
    s.setParam(lp.on.index, 1);
    await until(() => fake.loop!.on, "on");
    await until(() => stores.n === 1, "the looper's On is a setting: stored");
    const a1 = asked();
    await sleep(1000);
    const n = asked() - a1;
    assert.ok(n >= 6 && n <= 13, `on: ${n} LOOPER a second`);
    // the big button: Press and Release, both sent, in order
    s.looperCommand("Press");
    s.looperCommand("Release");
    await until(() => s.getLooper()?.reading.state === "recording", "recording");
    await t.sleep(2500);
    s.looperCommand("Press");
    s.looperCommand("Release");
    await until(() => s.getLooper()?.reading.state === "playing", "playing");
    // (the stand-in's clock moves 2.5 ms with every exchange besides the 2.5 s)
    assert.ok(Math.abs(s.getLooper()!.reading.length - 2.55) < 0.2, `the loop's length ${s.getLooper()!.reading.length}`);
    s.looperCommand("Stop");
    await until(() => s.getLooper()?.reading.state === "stopped", "stopped");
    // the pedal marks its settings changed for a command (as for any setting): nothing to store,
    // and the editor does not say it is saving
    assert.equal(fake.settingsChanged, true);
    await sleep(400);
    assert.equal(stores.n, 1, "no store for a command");
    assert.equal(s.getView().flags.has("settings"), false, "the flag a command raised is not shown");
    assert.equal(s.values[lp.cmd.index], 0, "the command is None again");
    // a real setting after it: stored, and its flag shown until then
    s.setParam(lp.level!.index, -60);
    await until(() => stores.n === 2, "the level stored");
    off();
    await sleep(200);
    const a2 = asked();
    await sleep(400);
    assert.equal(asked(), a2, "nobody shows it any more: not asked");
    assert.ok(seen > 5);
  } finally {
    await s.disconnect();
  }
});

test("an older pedal: no request in its schema, a refusal, no engine on DSP 2: nothing breaks", async () => {
  // 1.4.1's schema: no looper, nothing asked
  {
    const old = new Session(OLDER);
    assert.equal(old.looperParams, null);
    assert.equal(old.looperReported, false);
  }
  // a firmware that refuses the request (bad_op): asked once, then not again; the session lives on
  {
    const fake = new FakePedal(schema);
    (fake as unknown as { loop: null }).loop = null;
    const { s, asked } = await rig(fake);
    try {
      const off = s.subscribeLooper(() => {});
      await until(() => !s.looperReported, "refused");
      await sleep(300);
      assert.equal(asked(), 1);
      assert.equal(s.getLooper(), null);
      assert.equal(s.getView().phase, "connected");
      off();
    } finally {
      await s.disconnect();
    }
  }
  // DSP 2 without the engine: the words are 0, the reading says so
  {
    const { s } = await rig(new FakePedal(schema, { noLooperEngine: true }));
    try {
      const off = s.subscribeLooper(() => {});
      await until(() => s.getLooper() !== null, "a reading");
      assert.equal(s.getLooper()!.reading.engine, false);
      off();
    } finally {
      await s.disconnect();
    }
  }
  // the client alone, on a pedal of 1.4.1: the request is not in its schema
  const p = new Pedal(new VirtualTransport(new FakePedal(OLDER)), OLDER);
  await assert.rejects(p.looper(), /no request "looper"/);
});
