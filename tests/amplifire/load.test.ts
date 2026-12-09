// (The released firmware's schema, 1.2.0's 0xc656c633: on the development branch fx-1.3 the shipped one is 1.3's.)
// The load account as the pane shows it (src/amplifire/account.ts, diag.ts): the account's
// unit, a bar's figures (measured, booked, the limit, what is free) and its tooltip, the
// typical frame, the counters that tell of late samples, the blocks kept off or put out, the
// quality settings that run below what they ask for, and the diagnostics table read through
// PEEK on the stand-in pedal.
//
//   node --test tests/amplifire/load.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import {
  ACCOUNT_BLOCKS,
  EXTRA_LEVELS,
  Moved,
  Recent,
  accountBlocks,
  accountFigures,
  accountUnit,
  keptBits,
  keptOff,
  PUT_OUT_ORDER,
  levelName,
  loadBar,
  runLines,
  stepsDown,
} from "../../src/amplifire/account.ts";
import { Pedal } from "../../src/amplifire/client.ts";
import { DIAG_MAGIC, DIAG_MAP, Diag, WARNINGS, summarize } from "../../src/amplifire/diag.ts";
import { FakePedal, VirtualTransport } from "../../src/amplifire/fakePedal.ts";
import { Marks } from "../../src/amplifire/marks.ts";
import { Schema, type SchemaJson } from "../../src/amplifire/schema.ts";

const text = readFileSync(new URL("../../src/amplifire/schemas/schema-c656c633.json", import.meta.url), "utf8");
const json = () => JSON.parse(text) as SchemaJson;
const schema = new Schema(json());

test("the account's unit: 1.35 cycles in a plain build, 1 in a calibrated one", () => {
  // tools/mkdsp1.py: MAIN_LIM_PRE = int(deadline / ratio) - 68
  assert.equal(accountUnit(5072, 3688), 1.35); // 400 MHz, the 22-sample link (docs/notes/main.md 11)
  assert.equal(accountUnit(5395, 3928), 1.35); // 425 MHz
  assert.equal(accountUnit(2988, 2145), 1.35); // 400 MHz, the 21-sample link
  assert.equal(accountUnit(5072, 5072 - 68), 1); // calibrated: the account counts cycles
  assert.equal(accountUnit(undefined, 3688), null);
  assert.equal(accountUnit(5072, 0), null);
});

test("a bar: measured, booked, the limit and what is free, in cycles and per cent", () => {
  const unit = accountUnit(5072, 3688);
  const bar = loadBar("Before the amp", {
    hard: 5072,
    hardIs: "the time a sample has to reach the amp DSP",
    typical: 2150,
    worst: 2640,
    worstSpan: "since the pedal started",
    limit: 3688,
    free: 1260,
    unit,
  });
  const near = (a: number | null, b: number) => assert.ok(a !== null && Math.abs(a - b) < 1e-3, `${a} against ${b}`);
  near(bar.typical, 2150 / 5072);
  near(bar.worst, 2640 / 5072);
  near(bar.booked, (2428 * 1.35) / 5072); // the limit less what is free: 2,428 of 3,688
  near(bar.limit, (3688 * 1.35) / 5072);
  near(bar.free, (1260 * 1.35) / 5072);
  assert.equal(bar.over, false);
  assert.equal(bar.worstPast, false);
  assert.equal(bar.used, "42%");
  assert.equal(bar.room, "34% free");
  assert.deepEqual(bar.lines, [
    "Before the amp: against 5,072 cycles, the time a sample has to reach the amp DSP",
    "Measured, a typical frame: 2,150 cycles (42%)",
    "Measured, the worst since the pedal started: 2,640 cycles (52%)",
    "Booked by the load account: 3,278 cycles (65%) (2,428 of its 3,688, counted at 1.35 cycles each)",
    "The load account's limit: 4,979 cycles (98%)",
    "Free for more: 1,701 cycles (34%)",
  ]);
  // a calibrated build: the account's own figures are cycles, said once
  const cal = loadBar("All effects", { hard: 8333, hardIs: "a whole frame", typical: 7000, limit: 6000, free: 500, unit: 1 });
  assert.ok(cal.lines.includes("Booked by the load account: 5,500 cycles (66%)"));
  assert.equal(cal.over, true, "a typical frame past the account's limit");
});

test("a bar: what is held to its ends, and what is not known", () => {
  const b = loadBar("All effects", { hard: 8333, hardIs: "a whole frame", typical: 9000, worst: 9100, limit: 4632, free: -20, unit: 1.35 });
  assert.equal(b.typical, 1);
  assert.equal(b.worstPast, true);
  assert.equal(b.free, 0, "the account says less than nothing is free: nothing is");
  assert.equal(b.room, "0% free");
  // no diagnostics table: measured only, and over at 90 % of the whole
  const m = loadBar("All effects", { hard: 8333, hardIs: "a whole frame", typical: 7600 });
  assert.equal(m.booked, null);
  assert.equal(m.limit, null);
  assert.equal(m.room, "");
  assert.equal(m.over, true);
  assert.ok(m.lines.some((l) => l.includes("not known")));
  // the amp DSP: the account has no part in it
  const amp = loadBar("Amp", { hard: 8333, hardIs: "a whole frame of the amp DSP", typical: 6850, account: false });
  assert.ok(!amp.lines.some((l) => l.includes("load account")));
  // nothing measured yet
  assert.equal(loadBar("x", { hard: 8333, hardIs: "" }).used, "");
});

test("a typical frame: the median of the reads in the window", () => {
  const r = new Recent(1000);
  assert.equal(r.typical(), undefined);
  for (const [at, x] of [[0, 5], [100, 1], [200, 9]] as const) r.push(at, x);
  assert.equal(r.typical(), 5);
  r.push(300, 7);
  assert.equal(r.typical(), 6);
  r.push(1150, 100); // the reads at 0 and 100 are out of the window now: 9, 7, 100
  assert.equal(r.typical(), 9);
  r.clear();
  assert.equal(r.typical(), undefined);
});

test("a counter that moved: shown for a while, then not", () => {
  const m = new Moved(5000);
  m.see(0, 3);
  assert.equal(m.recent(0), false, "the first read is no move");
  m.see(500, 3);
  m.see(600, null);
  assert.equal(m.recent(600), false);
  m.see(1000, 4);
  assert.equal(m.recent(1000), true);
  assert.equal(m.recent(6000), true);
  assert.equal(m.recent(6001), false);
  m.reset();
  m.see(7000, 9);
  assert.equal(m.recent(7000), false, "after a reset the first read is no move again");
});

test("the blocks kept off and put out, by the account's numbers (13 since the FX loop, 14 since the Room IR)", () => {
  assert.equal(ACCOUNT_BLOCKS.length, 14);
  assert.equal(ACCOUNT_BLOCKS[12], "loop");
  assert.equal(ACCOUNT_BLOCKS[13], "room");
  assert.deepEqual(schema.json.account, ACCOUNT_BLOCKS, "the shipped schema's list");
  for (const id of ACCOUNT_BLOCKS) assert.ok(schema.block(id), `${id} is a block of the schema`);
  const k = (id: string) => 1 << ACCOUNT_BLOCKS.indexOf(id);
  const m = keptOff(k("reverb") | k("delay"), k("delay"));
  assert.deepEqual([...m], [["delay", "put out"], ["reverb", "no room"]]);
  assert.equal(keptOff(undefined, undefined).size, 0);
  // the loop's bits: 12 (kept off) and 28 (put out) of the word kept
  assert.deepEqual(keptBits({ kept: (1 << 12) | (1 << 28) }, null, 13), { held: 1 << 12, out: 1 << 12 });
  assert.deepEqual(keptBits({ kept: (1 << 12) | (1 << 28) }, null, 12), { held: 0, out: 0 }, "a twelve-block account has no bit 12");
  assert.deepEqual([...keptOff(1 << 12, 0)], [["loop", "no room"]]);
  assert.match(runLines({ steps: [], kept: "no room" })[0], /kept off: no room/);
  // put out: the order the pedal follows, and that the rest never are (the Room IR last of them)
  assert.deepEqual(PUT_OUT_ORDER, ["reverb", "delay", "tri", "flanger", "chorus", "wah", "comp", "room"]);
  const out = runLines({ steps: [], kept: "put out" })[0];
  assert.match(out, /Reverb, delay, tri chorus, flanger, chorus, wah, compressor and Room IR give way, in that order; the rest never/);
  const before = runLines({ steps: [], kept: "put out" }, ACCOUNT_BLOCKS.slice(0, 13))[0];
  assert.match(before, /Reverb, delay, tri chorus, flanger, chorus, wah and compressor give way/, "a pedal without the Room IR");
  assert.doesNotMatch(out, /after the amp/, "blocks before the amp can be put out too");
});

/** Values with these keys set (raw). */
function values(set: Record<string, number>) {
  const v = Int16Array.from(schema.params, (p) => p.default);
  for (const [k, raw] of Object.entries(set)) v[schema.param(k)!.index] = raw;
  return v;
}
/** The quality word with these settings' four bits. */
function quality(levels: Record<string, number>) {
  let w = 0;
  for (const [k, bits] of Object.entries(levels)) w |= bits << schema.param(k)!.running!.shift;
  return { quality: w >>> 0 };
}

test("what runs below what was asked: the asked value, the level in use", () => {
  const marks = new Marks(schema);
  const drive = schema.block("drive")!;
  const v = values({ "drive.on": 1, "drive.os": 0 });
  // the drive at 2x (level 3), below what Auto asks for
  const steps = stepsDown(marks, drive, v, quality({ "drive.os": 3 | 8 }));
  assert.deepEqual(
    steps.map((s) => [s.param.key, s.askedText, s.runningText]),
    [["drive.os", "Auto", "2x"]]
  );
  assert.match(runLines({ steps, kept: "" })[0], /asked Auto, running 2x\. Stepped down a level for lack of room\.$/);
  // the delay says how it comes back (at its next silence, or when Quality is touched)
  const dv = values({ "delay.on": 1, "delay.mode": 2, "delay.quality": 3 }); // Tape: its Quality applies
  const ds = stepsDown(marks, schema.block("delay")!, dv, quality({ "delay.quality": 2 | 8 }));
  assert.match(runLines({ steps: ds, kept: "" })[0], /asked Best, running High\. Stepped down a level for lack of room\. It comes back at the delay's next silence, or when you touch Quality\./);
  assert.deepEqual(stepsDown(marks, drive, v, quality({ "drive.os": 4 })), [], "4x, as asked");
  assert.deepEqual(stepsDown(marks, drive, v, {}), [], "a pedal that reports nothing");
  // the room reverb's version counts only while the room is the engine in use
  const reverb = schema.block("reverb")!;
  const engine = schema.param("reverb.engine")!;
  const room = engine.values.findIndex((x) => /room/i.test(x));
  const word = quality({ "reverb_room.quality": 1 | 8 });
  assert.deepEqual(stepsDown(marks, reverb, values({ "reverb.engine": room }), word).map((s) => s.runningText), ["Eco"]);
  assert.deepEqual(stepsDown(marks, reverb, values({ "reverb.engine": (room + 1) % engine.values.length }), word), []);
});

test("a running level no value names: the coming '4x, two rounds' of the drive", () => {
  // as a value of drive.os of its own (appended: the stored values keep their meaning) ...
  const j = json();
  const os = j.params.find((p) => p.key === "drive.os")!;
  os.values = [...os.values, "4x, two rounds"];
  os.max = os.values.length - 1;
  const s2 = new Schema(j);
  const marks = new Marks(s2);
  const v = Int16Array.from(s2.params, (p) => p.default);
  v[os.index] = 4; // asked 4x
  const steps = stepsDown(marks, s2.block("drive")!, v, { quality: ((5 | 8) << os.running!.shift) >>> 0 });
  assert.deepEqual(steps.map((s) => [s.askedText, s.runningText]), [["4x", "4x, two rounds"]]);
  // ... or as a level only the running word has
  const p = schema.param("drive.os")!;
  assert.equal(levelName(p, 6), "level 6");
  EXTRA_LEVELS["drive.os"] = { 6: "4x, two rounds" };
  try {
    assert.equal(levelName(p, 6), "4x, two rounds");
    assert.equal(levelName(p, 3), "2x", "a value's own name comes first");
  } finally {
    delete EXTRA_LEVELS["drive.os"];
  }
});

test("meter word 11: the first twelve warnings and the account's free figures", () => {
  const m = summarize({ spare0: 0x80000, spare1: (0xc40 | ((1260 >> 1) << 12) | ((610 >> 2) << 22)) >>> 0 });
  // fifteen since step 5; word 11 has room for twelve, the last three only the table's word has
  assert.equal(WARNINGS.length, 15);
  assert.deepEqual(
    WARNINGS.slice(12).map((w) => w.split(" ").slice(0, 4).join(" ")),
    ["The load account gave", "The drive's output guard", "The load account's brake"]
  );
  assert.deepEqual(m.warnings, [WARNINGS[6], WARNINGS[10], WARNINGS[11]]);
  assert.equal(m.freePre, 1260);
  assert.equal(m.freePost, 608);
});

/** A stand-in pedal with the main program's diagnostics table in its memory, `entries` long. */
function pedalWithTable(entries = DIAG_MAP.length) {
  const fake = new FakePedal(schema);
  const TAB = 0x80000;
  let at = TAB + 0x100;
  const place = (words: number[]) => {
    const a = at;
    words.forEach((w, i) => fake.memory.set(a + i, w >>> 0));
    at += words.length + 2;
    return a;
  };
  const e: Record<string, number> = {
    magic: DIAG_MAGIC,
    version: 0x300,
    entries,
    page: place([0, 0x140, 0x100]),
    ld: place([2150, 2640, 2910, 3350]),
    lim_pre: 5072,
    lim_frame: 8333,
    room: place([1260, 610, 1 << 11, 21]),
    room_pre: 3688,
    room_post: 4632,
    drive_avail: place([780]),
    drive_os: place([2]),
    drive_maxos: place([4]),
    drive_over: place([0]),
    put_out: place([1 << 10]),
  };
  DIAG_MAP.forEach((name, i) => fake.memory.set(TAB + i, e[name] ?? 0));
  fake.meterWords[schema.proto.meter.spare0] = TAB;
  return new Diag(new Pedal(new VirtualTransport(fake), schema));
}

test("the diagnostics table through PEEK: the account, the blocks kept off and put out, the warnings", async () => {
  const load = (await pedalWithTable().load({ cost: 5900, costMax: 6200 }))!;
  assert.equal(load.limPre, 5072);
  assert.equal(load.roomPre, 3688);
  assert.equal(load.roomPost, 4632);
  assert.equal(load.freePre, 1260);
  assert.equal(load.freePost, 610);
  assert.equal(load.pre, 2150);
  assert.equal(load.preWorst, 2640);
  assert.deepEqual([...keptOff(load.keptOff, load.putOut)], [["delay", "put out"], ["reverb", "no room"]]);
  assert.equal(load.warnLatched, 0x140);
  assert.equal(load.warnNow, 0x100);
  // a firmware whose table ends before put_out (43 entries): nothing is read past its end
  const old = (await pedalWithTable(37).load(null))!;
  assert.equal(old.putOut, undefined);
  assert.equal(old.freePre, 1260);
});

/** What diag.ts reads from today's table (400 MHz, the 22-sample link). */
const TABLE = {
  pre: 2150, preWorst: 2640, limPre: 5072, post: 2910, postWorst: 3350, cost: 5900, costMax: 6200, limFrame: 8333,
  freePre: 1260, freePost: 610, roomPre: 3688, roomPost: 4632, keptOff: 1 << 11, putOut: 0,
};

test("the bars' figures: today's table, in the account's unit", () => {
  const f = accountFigures({}, TABLE);
  assert.equal(f.preFrom, "table");
  assert.deepEqual(f.pre, { hard: 5072, limit: 3688, free: 1260, unit: 1.35, worst: 2640 });
  assert.deepEqual(f.frame, { hard: 8333, limit: 4632, free: 610, unit: 1.35 });
  // no table and no words: the frame alone, measured only
  const none = accountFigures({}, null);
  assert.equal(none.pre, null);
  assert.equal(none.preFrom, null);
  assert.deepEqual(none.frame, { hard: 8333, limit: undefined, free: undefined, unit: null });
});

test("the bars' figures: the account's own words first, in cycles (the schema step after the tuner)", () => {
  const words = { frame_typ: 6100, frame_lim: 7666, pre_need: 3900, pre_lim: 5072, pre_last: 2200, pre_most: 2700 };
  const f = accountFigures(words, TABLE);
  assert.equal(f.preFrom, "words");
  assert.deepEqual(f.pre, { hard: 5072, limit: 5072, free: 1172, unit: 1, worst: 2700 });
  assert.deepEqual(f.frame, { hard: 8333, limit: 7666, free: 1566, unit: 1 });
  // the words without the table: the chain needs no PEEK
  const alone = accountFigures(words, null);
  assert.deepEqual(alone.frame, { hard: 8333, limit: 7666, free: 1566, unit: 1 });
  assert.equal(alone.pre?.hard, 5072);
  // drawn: the frame's limit at 92 %, free what lies between the account's typical frame and it
  const bar = loadBar("All effects", { hard: f.frame.hard, hardIs: "a whole frame", typical: 5900, ...f.frame });
  assert.equal(bar.room, "19% free");
  assert.ok(bar.lines.includes("The load account's limit: 7,666 cycles (92%)"));
  assert.ok(!bar.lines.some((l) => l.includes("counted at")), "cycles: no unit to say");
});

test("the blocks kept off: the word kept where the pedal has it, the table's bits otherwise, by the schema's list", () => {
  assert.deepEqual(keptBits({}, TABLE), { held: 1 << 11, out: 0 });
  assert.deepEqual(keptBits({ kept: (1 << 2) | (1 << (16 + 10)) }, TABLE), { held: 1 << 2, out: 1 << 10 });
  assert.deepEqual(keptBits(undefined, null), { held: undefined, out: undefined });
  // the list: the schema's where it has one
  const j = json();
  // the pedal's schema (fix7) has the list, in main.asm's order
  assert.deepEqual(j.account, ACCOUNT_BLOCKS);
  assert.deepEqual(accountBlocks(new Schema(j)), ACCOUNT_BLOCKS);
  // a schema from before step 5 has none: main.asm's order
  const old = json();
  delete old.account;
  assert.deepEqual(accountBlocks(new Schema(old)), ACCOUNT_BLOCKS);
  j.account = ["wah", "gate"];
  const listed = accountBlocks(new Schema(j));
  assert.deepEqual(listed, ["wah", "gate"]);
  assert.deepEqual([...keptOff(1, 2, listed)], [["wah", "no room"], ["gate", "put out"]]);
});

/** The load owner's ACCOUNT (op 30): ten words in this order, named in the schema's [account]. */
const ACCOUNT_ORDER = ["frame_typ", "frame_lim", "pre_need", "pre_lim", "pre_last", "pre_most", "late", "d2_ups", "brake", "kept"];

test("the request ACCOUNT: its words by name, pre_most cleared when read; the bars from it alone", async () => {
  // the pedal's schema (fix7): op 30, the ten words in this order
  const s = schema;
  assert.equal(s.proto.op.account, 30);
  assert.deepEqual(s.proto.account, Object.fromEntries(ACCOUNT_ORDER.map((n, i) => [n, i])));
  const fake = new FakePedal(s);
  const values = [6100, 7666, 3900, 5072, 2200, 2700, 3, 1, 2, (1 << 11) | (1 << (16 + 10))];
  fake.account = Object.fromEntries(ACCOUNT_ORDER.map((n, i) => [n, values[i]]));
  const p = new Pedal(new VirtualTransport(fake), s);
  const w = await p.account();
  assert.deepEqual(ACCOUNT_ORDER.map((n) => w[n]), values);
  assert.equal((await p.account()).pre_most, 0, "cleared when read");
  const f = accountFigures(w, null);
  assert.deepEqual(f.frame, { hard: 8333, limit: 7666, free: 1566, unit: 1 });
  assert.equal(f.preFrom, "words");
  const bits = keptBits(w, null);
  assert.deepEqual([...keptOff(bits.held, bits.out, accountBlocks(s))], [["delay", "put out"], ["reverb", "no room"]]);
  // with the build's deadline from the table: the account's limit (pre_lim) below it
  assert.deepEqual(accountFigures(w, null, { limPre: 5200, limFrame: 8333 }).pre, { hard: 5200, limit: 5072, free: 1172, unit: 1, worst: 2700 });
  // a pedal from before step 5 is asked no such thing: the client refuses before sending
  const j = json();
  delete j.protocol.op.account;
  const before = new Schema(j);
  await assert.rejects(new Pedal(new VirtualTransport(new FakePedal(before)), before).account(), /no request "account"/);
});

test("the figures the pedal (fix7) gave: the bars as the owner sees them", () => {
  // read from the pedal on 2026-12-04 (the coordinator); its table's deadline and frame
  const w = { frame_typ: 7454, frame_lim: 7663, pre_need: 2064, pre_lim: 4978, pre_last: 1636, pre_most: 1636, late: 0, d2_ups: 1, brake: 0, kept: 0 };
  const f = accountFigures(w, null, { limPre: 5072, limFrame: 8333 });
  const pre = loadBar("Before the amp", { hard: f.pre!.hard, hardIs: "", typical: w.pre_last, worst: w.pre_most, ...f.pre! });
  assert.deepEqual([pre.used, pre.room, pre.limitsOff], ["32%", "57% free", false]);
  assert.ok(Math.abs(pre.limit! - 4978 / 5072) < 1e-9, "the account's limit below the deadline");
  const all = loadBar("All effects", { hard: f.frame.hard, hardIs: "", typical: w.frame_typ, ...f.frame });
  assert.deepEqual([all.used, all.room], ["89%", "3% free"]);
  assert.ok(Math.abs(all.limit! - 7663 / 8333) < 1e-9, "0.92 of the frame");
  // the same with the limits off (POLL's limits_off): no booked, no free
  const off = loadBar("All effects", { hard: f.frame.hard, hardIs: "", typical: w.frame_typ, ...f.frame, limitsOff: true });
  assert.deepEqual([off.room, off.booked, off.limit], ["load limits off", null, null]);
});

test("limits lifted (a test build at 60,000) or switched off: no booked, no free, \"load limits off\"", () => {
  // the owner's test build: the account's limits raised to 60,000 in both stretches
  const lifted = { ...TABLE, roomPre: 60000, roomPost: 60000, freePre: 58000, freePost: 55000 };
  const f = accountFigures({}, lifted);
  const pre = loadBar("Before the amp", { hard: f.pre!.hard, hardIs: "the deadline", typical: 3350, worst: 4100, ...f.pre! });
  assert.deepEqual([pre.booked, pre.limit, pre.free], [null, null, null]);
  assert.equal(pre.limitsOff, true);
  assert.equal(pre.used, "66%");
  assert.equal(pre.room, "load limits off");
  assert.ok(pre.lines.some((l) => /limit of 60,000, more than the whole/.test(l)));
  assert.equal(pre.typical! > 0 && pre.worst! > 0, true, "measured typical and worst still drawn");
  const all = loadBar("All effects", { hard: 8333, hardIs: "a whole frame", typical: 7580, ...f.frame });
  assert.equal(all.room, "load limits off");
  assert.equal(all.over, true, "without a limit: over at 90 % of the frame");
  // the pedal says its limits are off (the POLL flag, sys.limits): the same, whatever it reports
  const off = loadBar("All effects", { hard: 8333, hardIs: "a whole frame", typical: 5900, ...accountFigures({}, TABLE).frame, limitsOff: true });
  assert.deepEqual([off.booked, off.limit, off.room, off.limitsOff], [null, null, "load limits off", true]);
  assert.ok(off.lines.some((l) => /load limits are off/.test(l)));
  // a limit above the whole in cycles is no limit either (the account's words)
  const words = loadBar("All effects", { hard: 8333, hardIs: "", typical: 5900, limit: 60000, free: 54000, unit: 1 });
  assert.equal(words.room, "load limits off");
});

test("free on a normal build: what the account would still let in, never past the limit with the measured frame", () => {
  // today's frame: measured 71 % (the pedal's own work included), booked 65 %, the limit 75 %
  const f = accountFigures({}, TABLE).frame;
  const all = loadBar("All effects", { hard: 8333, hardIs: "a whole frame", typical: 5900, ...f });
  assert.equal(all.used, "71%");
  assert.equal(all.room, "4% free", "not the account's 10 %: 71 + 10 would read past its 75 %");
  assert.ok(all.lines.some((l) => /the account itself counts 824 free/.test(l)));
  assert.ok(Math.abs(all.free! - (6253.2 - 5900) / 8333) < 1e-3);
  // before the amp the account's own figure is the smaller: shown as it is
  const pre = loadBar("Before the amp", { hard: 5072, hardIs: "the deadline", typical: 2150, ...accountFigures({}, TABLE).pre! });
  assert.deepEqual([pre.used, pre.room], ["42%", "34%"].map((x, i) => (i ? `${x} free` : x)));
  // whatever the figures, free is never more than what lies between the measured share and the
  // limit's (0 once the measured frame is past the limit)
  for (let typical = 0; typical <= 8333; typical += 97)
    for (let free = -200; free <= 4632; free += 211) {
      const b = loadBar("x", { hard: 8333, hardIs: "", typical, limit: 4632, free, unit: 1.35 });
      const n = (t: string) => Number(t.replace(/%.*/, ""));
      const limit = Math.round((4632 * 1.35 * 100) / 8333);
      assert.ok(n(b.room) <= Math.max(0, limit - n(b.used)), `${typical} ${free}: ${b.used} + ${b.room} against ${limit}%`);
    }
});

test("a running level named by the schema's running.more: the drive's \"4x 2 rounds\" (level 5)", () => {
  // the pedal's own schema (fix7) names it
  const real = schema.param("drive.os")!;
  assert.deepEqual(real.running?.more, ["4x 2 rounds"]);
  assert.equal(levelName(real, 5), "4x 2 rounds");
  const v0 = Int16Array.from(schema.params, (p) => p.default);
  v0[real.index] = 0; // Auto
  const asked = stepsDown(new Marks(schema), schema.block("drive")!, v0, { quality: ((5 | 8) << real.running!.shift) >>> 0 });
  assert.deepEqual(asked.map((x) => `${x.askedText} → ${x.runningText}`), ["Auto → 4x 2 rounds"]);
  const j = json();
  const os = j.params.find((p) => p.key === "drive.os")!;
  os.running = { ...os.running!, more: ["4x 2 rounds"] };
  const s2 = new Schema(j);
  const v = Int16Array.from(s2.params, (p) => p.default);
  v[os.index] = 4; // asked 4x
  const steps = stepsDown(new Marks(s2), s2.block("drive")!, v, { quality: ((5 | 8) << os.running.shift) >>> 0 });
  assert.deepEqual(steps.map((s) => [s.askedText, s.runningText]), [["4x", "4x 2 rounds"]]);
  assert.equal(levelName(s2.param("drive.os")!, 3), "2x", "a value's own name comes first");
  assert.equal(levelName(s2.param("drive.os")!, 6), "level 6", "beyond `more`: the number");
});
