// The load limits switch (src/amplifire/limits.ts): the setting found or not, Off by its
// value or, once the firmware names it, by the POLL flag; the counters of samples late and
// of the amp DSP lost, from the diagnostics table today and from the meter words once bound;
// the warning's words.
//
//   node --test tests/amplifire/limits.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import type { Dsp2 } from "../../src/amplifire/diag.ts";
import { summarize } from "../../src/amplifire/diag.ts";
import {
  BIND,
  BRAKE_TEXT,
  CLEARING_PAGES,
  EARLIER_MS,
  EVENT_BITS,
  Happenings,
  LATCHED,
  NOW_MS,
  SinceConnect,
  diagSettings,
  earlierText,
  fadeOf,
  LIMITS_PARAM,
  alarmText,
  ampGone,
  ampLateCount,
  brakeCount,
  lateCount,
  lateNow,
  limitsOff,
  limitsParam,
  lostCount,
  offRaw,
  onRaw,
} from "../../src/amplifire/limits.ts";
import { Schema, type SchemaJson, type SchemaParam } from "../../src/amplifire/schema.ts";
import { FakePedal, VirtualTransport } from "../../src/amplifire/fakePedal.ts";
import { Session } from "../../src/amplifire/session.ts";

const text = readFileSync(new URL("../../src/amplifire/schema.json", import.meta.url), "utf8");
const json = () => JSON.parse(text) as SchemaJson;

/** The repository's schema with the setting (since step 5 it has it: sys.limits, a switch in
 * the sys block, On by default; an older one gets it added the same way) as `kind`, and the
 * POLL flag limits_off only if `flag`. */
function withLimits(kind: "switch" | "enum" = "switch", flag = ""): Schema {
  const j = json();
  let p = j.params.find((x) => x.key === LIMITS_PARAM);
  if (!p) {
    const sys = j.params.find((x) => x.key === "sys.start")!;
    p = { ...sys, index: j.params.length, key: LIMITS_PARAM, id: "limits", keyname: LIMITS_PARAM, name: "Load limits", short: "Limits", unit: "" };
    j.params.push(p);
  }
  Object.assign(p, { type: kind, min: 0, max: 1, default: kind === "switch" ? 1 : 0, values: kind === "switch" ? [] : ["On", "Off"] });
  delete j.protocol.flag.limits_off;
  if (flag) j.protocol.flag[flag] = 8192;
  return new Schema(j);
}

/** The repository's schema as a pedal from before step 5: no sys.limits, no flag. */
function withoutLimits(): Schema {
  const j = json();
  const p = j.params.find((x) => x.key === LIMITS_PARAM);
  if (p) p.key = p.keyname = "sys.hidden"; // (its index stays: only the name goes)
  delete j.protocol.flag.limits_off;
  return new Schema(j);
}

const values = (s: Schema, raw: number) => {
  const v = Int16Array.from(s.params, (p) => p.default);
  v[s.param(LIMITS_PARAM)!.index] = raw;
  return v;
};

test("the pedal's schema (fix7) has the setting and its flag; one from before step 5 neither", () => {
  const real = new Schema(json());
  const p = limitsParam(real)!;
  assert.deepEqual(
    { key: p.key, block: p.block, type: p.type, default: p.default, name: p.name },
    { key: "sys.limits", block: "sys", type: "switch", default: 1, name: "Load limits" }
  );
  const sys = real.block("sys")!;
  assert.ok(real.blockParams(sys).includes(p), "in the sys block: Setup > System lists it too");
  assert.equal(real.proto.flag.limits_off, 8192);
  const old = withoutLimits();
  assert.equal(limitsParam(old), undefined);
  assert.equal(limitsOff(old, Int16Array.from(old.params, (x) => x.default), new Set()), null);
});

test("Off by the setting's value where there is no flag: a switch (0 is Off) or an enum with On and Off", () => {
  const s = withLimits();
  const p = limitsParam(s)!;
  assert.equal(p.key, "sys.limits");
  assert.deepEqual([offRaw(p), onRaw(p)], [0, 1]);
  assert.equal(limitsOff(s, values(s, 1), new Set()), false, "On by default");
  assert.equal(limitsOff(s, values(s, 0), new Set()), true);
  const e = withLimits("enum");
  assert.deepEqual([offRaw(limitsParam(e)!), onRaw(limitsParam(e)!)], [1, 0]);
  assert.equal(limitsOff(e, values(e, 1), new Set()), true);
});

test("the POLL flag limits_off says it, where the pedal's schema has the flag", () => {
  assert.equal(BIND.offFlag, "limits_off");
  // the pedal's own schema: its flag decides, whatever the value on screen says meanwhile
  const real = new Schema(json());
  assert.equal(limitsOff(real, values(real, 1), new Set(["limits_off"])), true);
  assert.equal(limitsOff(real, values(real, 0), new Set()), false);
  const s = withLimits("switch", "limits_off");
  assert.equal(limitsOff(s, values(s, 1), new Set(["limits_off"])), true, "the flag, whatever the value on screen");
  assert.equal(limitsOff(s, values(s, 0), new Set()), false);
  // a pedal whose schema lacks the flag: the value
  const old = withLimits();
  assert.equal(limitsOff(old, values(old, 0), new Set(["limits_off"])), true);
  assert.equal(limitsOff(old, values(old, 1), new Set()), false);
});

const dsp2: Dsp2 = { link: "DSP 2 is there", ups: 2, late: 7, amp: "the model", resultsLate: 3, framesDropped: 1 };

test("the counts: the meter words late, d2_ups and brake where the pedal has them, the table's otherwise", () => {
  assert.deepEqual([BIND.lateMeter, BIND.lostMeter, BIND.brakeMeter], ["late", "d2_ups", "brake"]);
  const today = summarize({ spare0: 0x80000, dsp2: 1 });
  assert.equal(lateCount(today, dsp2), 7, "LINK_V_LATE through the table");
  assert.equal(lostCount(today, dsp2), 2, "DSP 2 came up twice: lost once");
  assert.equal(lateCount(today, null), null);
  assert.equal(brakeCount(today), null);
  const next = summarize({ spare0: 0x80000, dsp2: 1, late: 41, d2_ups: 5, brake: 3 });
  assert.equal(lateCount(next, dsp2), 41);
  assert.equal(lostCount(next, null), 5);
  assert.equal(brakeCount(next), 3);
  assert.equal(ampLateCount(dsp2), 4);
  assert.equal(ampLateCount({ ...dsp2, resultsLate: undefined }), null);
});

test("the flags dsp2_away and late; the link's state where there are none", () => {
  assert.equal(ampGone(summarize({ spare0: 0x80000, dsp2: 2 })), true);
  assert.equal(ampGone(summarize({ spare0: 0x80000, dsp2: 1 })), false);
  assert.equal(ampGone(summarize({ dsp2: 2 })), false, "not the main program: word 7 is not its");
  assert.equal(ampGone(summarize({ spare0: 0x80000, dsp2: 1 }), new Set(["dsp2_away"])), true);
  assert.equal(lateNow(new Set(["late"])), true);
  assert.equal(lateNow(new Set(["edited"])), false);
  assert.match(BRAKE_TEXT, /brake stepped a block down/);
});

test("the warning's words", () => {
  assert.equal(alarmText({ late: false, lost: false }, true), "");
  assert.match(alarmText({ late: true, lost: false }, true), /late: the sound breaks\. Switch a block off, or the load limits back on\./);
  assert.equal(alarmText({ late: true, lost: false }, false), "Samples are reaching the amp DSP late: the sound breaks.");
  assert.match(alarmText({ late: false, lost: true }, null), /^The amp DSP was lost/);
});

test("now and earlier: a count that moved is now for 5 s, earlier for 30 s, then gone by itself", () => {
  const h = new Happenings();
  h.count("late", 0, 100);
  assert.equal(h.now("late", 0), false, "the first read is no event");
  h.count("late", 1000, 100);
  assert.equal(h.was("late", 1000), null);
  h.count("late", 2000, 105); // it moved: happening now
  assert.equal(h.now("late", 2000 + NOW_MS), true);
  assert.equal(h.was("late", 2000 + NOW_MS), null, "now is not earlier");
  const was = h.was("late", 2000 + NOW_MS + 1)!;
  assert.deepEqual(was, { ago: NOW_MS + 1, before: false });
  assert.match(earlierText("late", was), /^Samples reached the amp DSP late 5 s ago\.$/);
  assert.equal(fadeOf(was), 1);
  assert.ok(fadeOf({ ago: EARLIER_MS - 1000, before: false }) < 0.25, "fading in its last seconds");
  assert.equal(h.was("late", 2000 + EARLIER_MS + 1), null, "gone by itself, no click");
  // a flag the same
  h.event("late", 50000);
  assert.equal(h.now("late", 50000), true);
});

test("the pedal's latched warnings: a bit that rises is an event; one there at connecting was before", () => {
  const h = new Happenings();
  const bit = (k: number) => 1 << k;
  // connected with 59,846 late words long ago: the display says LATE
  h.latched(bit(LATCHED.late) | bit(8), 0);
  assert.equal(h.now("late", 0), false, "not happening now");
  const before = h.was("late", 1000)!;
  assert.equal(before.before, true);
  assert.match(earlierText("late", before), /before the editor connected/);
  assert.equal(h.was("late", EARLIER_MS + 1), null, "it goes by itself too");
  // the same bit read again: nothing new; the clip bit rising: an event now
  h.latched(bit(LATCHED.late) | bit(8), 40000);
  assert.equal(h.was("late", 40000), null);
  h.latched(bit(LATCHED.late) | bit(LATCHED.clip), 41000);
  assert.equal(h.now("clip", 41000), true);
  const events = [LATCHED.lost, LATCHED.ampLate, LATCHED.late, LATCHED.clip, LATCHED.wait, LATCHED.guard, LATCHED.brake];
  assert.deepEqual([...EVENT_BITS].sort((x, y) => x - y), events.sort((x, y) => x - y));
  // DRIVE GUARD and BRAKE (bits 13, 14: in the table's word, not in meter word 11) rise the same way
  h.latched(bit(LATCHED.late) | bit(LATCHED.clip) | bit(LATCHED.guard), 42000);
  assert.equal(h.now("guard", 42000), true);
  assert.match(earlierText("guard", h.was("guard", 48000)!), /^The drive's output guard silenced the drive 6 s ago\.$/);
  assert.ok(!EVENT_BITS.includes(8), "a block kept off is a condition, listed while the pedal reports it");
  h.reset();
  assert.equal(h.was("clip", 41001), null);
});

test("the counts since the editor connected", () => {
  const c = new SinceConnect();
  assert.equal(c.get("late"), null);
  c.see("late", 59846);
  c.see("late", null);
  assert.equal(c.get("late"), 0);
  c.see("late", 59850);
  assert.equal(c.get("late"), 4);
  c.see("late", 2); // the pedal started again
  assert.equal(c.get("late"), 0);
  c.clips += 3;
  c.reset();
  assert.deepEqual([c.get("late"), c.clips], [null, 0]);
});

/** A session on the stand-in pedal, the SETs it sends logged: [index, value]. */
async function connected(page: number) {
  const s = new Schema(json());
  const fake = new FakePedal(s);
  const set = diagSettings(s)!;
  fake.values[set.page.index] = page;
  const sets: [number, number][] = [];
  const handle = fake.handle.bind(fake);
  fake.handle = (r: Uint8Array) => {
    if (r[0] === s.proto.frame.request && r[3] === s.proto.op.set) sets.push([r[4] | (r[5] << 8), (r[6] | (r[7] << 8)) << 16 >> 16]);
    return handle(r);
  };
  const session = new Session(s);
  await session.connect(new VirtualTransport(fake));
  return { session, sets, set };
}

test("the clears: the SETs tools/afdiag.py sends, and only when asked", async () => {
  // a diagnostics page shown: it is taken off first, then the action of no page
  const a = await connected(7);
  assert.equal(a.session.getView().phase, "connected");
  await new Promise((r) => setTimeout(r, 120)); // the loop runs a while: nothing of this is sent by itself
  assert.deepEqual(a.sets, []);
  await a.session.clearWarnings();
  assert.deepEqual(a.sets, [[a.set.page.index, 0], [a.set.act.index, 1]]);
  await a.session.disconnect();
  // no page, or the System page: their action clears; the page is left alone
  for (const page of CLEARING_PAGES) {
    const b = await connected(page);
    await b.session.clearWarnings();
    assert.deepEqual(b.sets, [[b.set.act.index, 1]]);
    await b.session.disconnect();
  }
  // the worst figures: the Load page's action, then the page as it was
  const c = await connected(3);
  await c.session.clearWorst();
  assert.deepEqual(c.sets, [[c.set.page.index, c.set.load], [c.set.act.index, 1], [c.set.page.index, 3]]);
  assert.equal(c.set.page.values[c.set.load], "Load");
  await c.session.disconnect();
});
