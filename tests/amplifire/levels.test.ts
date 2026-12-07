// "Match levels" (src/amplifire/levels.ts, levelRun.ts): how loud each preset comes out, from the
// peak meters the pedal already has, read as fast as the link gives them while a preset is
// measured; each preset's level worked out and stored when applied, and undone. The stand-in
// pedal plays a made-up guitar (fakePlayer.ts) through presets of known gain and crest: a clean
// one (high crest), saturated ones (low crest), and what spoils a match (the output at full
// scale, the outputs silent, LEVEL moved, the playing harder or softer than on the first).
//
//   node --test tests/amplifire/levels.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { FakePedal, VirtualTransport } from "../../src/amplifire/fakePedal.ts";
import { FakeGuitar, playedPeaks, trueLevel, type Amp } from "../../src/amplifire/fakePlayer.ts";
import { Bins, CLAIM, MAX_READ_MS, Take, gated, matchPlan, median } from "../../src/amplifire/levels.ts";
import { LevelRun, lastApplied, undoLast, type RunStep } from "../../src/amplifire/levelRun.ts";
import { parseRecord } from "../../src/amplifire/protocol.ts";
import { Schema } from "../../src/amplifire/schema.ts";
import { Session } from "../../src/amplifire/session.ts";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const schema = Schema.parse(read("../../src/amplifire/schema.json"));
const P = (k: string) => schema.param(k)!;
const LEVEL = P("out.level");
const M16 = 0xffff;

const until = async (ok: () => boolean, what: string, tries = 400) => {
  for (let i = 0; i < tries && !ok(); i++) await new Promise((r) => setTimeout(r, 5));
  assert.ok(ok(), what);
};

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

// ------------------------------------------------------------------ the measurement alone

test("reads at uneven times count for the time each covers; a stalled one is left out", () => {
  // a steady signal: every read the same peak, however the reads fall
  const r = rng(3);
  const steady = new Take(0);
  let t = -20;
  steady.push({ t, outL: 0.25, outR: 0.25, inLo: 0.1 });
  while (t < 8000) {
    t += 6 + 30 * r();
    steady.push({ t, outL: 0.25, outR: 0.25, inLo: 0.1 });
  }
  const res = steady.result();
  assert.ok(Math.abs(res.raw! - 20 * Math.log10(0.25)) < 1e-9, "the level of a steady signal, whatever the reads' spacing");
  assert.ok(Math.abs(res.crest!) < 1e-9);
  assert.ok(Math.abs(res.input! - 20 * Math.log10(0.1)) < 1e-9);

  // loud for 10 ms, quiet for 15, in turn: by time (0.406), not by the number of reads (0.505)
  const b = new Bins(0);
  let at = 0;
  while (at < 2000) {
    b.add(at, at + 10, 1);
    b.add(at + 10, at + 25, 0.01);
    at += 25;
  }
  const byTime = (10 * 1 + 15 * 0.01) / 25;
  for (const m of b.means()) assert.ok(Math.abs(m! - byTime) < 1e-9, `${m} against ${byTime}`);

  // a read that covers a stall is not spread over it: its bins do not count
  const s = new Bins(0);
  s.add(0, 50, 1);
  s.add(50, 50 + MAX_READ_MS + 80, 1);
  s.add(250, 300, 1);
  assert.deepEqual(
    s.means().map((x) => x !== null),
    [true, false, true]
  );
});

test("the gates: silence leaves no level, the quiet tail below the relative gate is left out", () => {
  assert.equal(gated([0, 0, 0, 0, 0]).level, null);
  const loud = Array(40).fill(0.01);
  const tail = Array(40).fill(0.00001); // 30 dB down: under the relative gate
  const g = gated([...loud, ...tail]);
  // the 37 blocks of the loud part and the 3 reaching into it; those of the tail alone, 30 dB down, not
  const kept = 37 * 0.01 + (3 * 0.01 + 1e-5) / 4 + (2 * 0.01 + 2e-5) / 4 + (0.01 + 3e-5) / 4;
  assert.equal(g.kept, 40);
  assert.ok(Math.abs(g.level! - 10 * Math.log10(kept / 40)) < 1e-9, `${g.level}`);
});

test("the plan: the median of those not leads, leads above it, a reference, the level's range", () => {
  const rows = [
    { preset: 0, name: "a", lead: false, measured: -20, before: 0 },
    { preset: 1, name: "b", lead: false, measured: -24, before: 0 },
    { preset: 2, name: "c", lead: false, measured: -17, before: -30 },
    { preset: 3, name: "d", lead: true, measured: -30, before: 50 },
  ];
  const range = { min: LEVEL.min, max: LEVEL.max, step: LEVEL.step };
  const p = matchPlan(rows, { offset: 2, ...range });
  assert.equal(p.target, -20);
  assert.equal(median([3, 1, 2, 10]), 2.5);
  assert.deepEqual(
    p.rows.map((r) => [r.after, r.change, r.short]),
    [
      [0, 0, 0],
      [40, 4, 0],
      [-60, -3, 0],
      // a lead 12 dB short of target + 2: out.level stops at +10 dB
      [100, 5, 7],
    ]
  );
  const byRef = matchPlan(rows, { offset: 2, reference: 1, ...range });
  assert.equal(byRef.target, -24);
  const byLead = matchPlan(rows, { offset: 2, reference: 3, ...range });
  assert.equal(byLead.target, -32, "a lead as the reference: the others 2 dB below it");
});

test("the meter method on the stand-in guitar: clean and saturated presets within the claim", (t) => {
  // the presets' known sound: true level (gated RMS) against what the reads of their peaks give,
  // reads every 21 ms with jitter, as the run reads them
  const amps: Amp[] = [
    { gainDb: 0, drive: 0 },
    { gainDb: -6, drive: 3 },
    { gainDb: -18, drive: 25 },
    { gainDb: -10, drive: 8 },
  ];
  const off = amps.map((amp) => {
    const g = new FakeGuitar(7);
    const out = { levelDb: 0, knob: 5, muted: false };
    const take = new Take(0);
    const r = rng(11);
    let t = -21;
    take.push({ t, outL: 0, outR: 0, inLo: 0 });
    while (t < 8000) {
      const t1 = t + 8 + 26 * r();
      const pk = playedPeaks(g, t, t1, amp, out);
      take.push({ t: t1, outL: pk.outL, outR: pk.outR, inLo: pk.inLo, clip: pk.clip });
      t = t1;
    }
    const res = take.result();
    return { measured: res.level!, truth: trueLevel(new FakeGuitar(7), amp, out, 8), crest: res.crest! };
  });
  const d = off.map((x) => x.measured - x.truth);
  const spread = Math.max(...d) - Math.min(...d);
  t.diagnostic(`measured less true: ${d.map((x) => x.toFixed(2)).join(", ")} dB (crests ${off.map((x) => x.crest.toFixed(1)).join(", ")} dB): ${spread.toFixed(2)} dB apart`);
  assert.ok(off[0].crest > off[2].crest + 6, "the clean preset's crest well above the saturated one's");
  assert.ok(spread <= 1.5, `measured less true, across the presets: ${d.map((x) => x.toFixed(2)).join(", ")}`);
});

// ------------------------------------------------------------------ a run on the stand-in pedal

/** The presets: a clean one (high crest), one on the edge, a saturated lead (low crest), a
 * louder clean one, a crunch; each with a level setting of its own. */
const AMPS: Record<number, Amp> = {
  0: { gainDb: 0, drive: 0 },
  1: { gainDb: -6, drive: 3 },
  2: { gainDb: -18, drive: 25 },
  3: { gainDb: 4, drive: 0 },
  4: { gainDb: -10, drive: 8 },
};
const LEVELS = [0, 30, -20, -50, 10];

async function rig(opts: { latency?: number; jitter?: boolean; amps?: Record<number, Amp>; setup?: (fake: FakePedal) => void } = {}) {
  const fake = new FakePedal(schema);
  const model = P("nam.model");
  for (let k = 0; k < 5; k++) {
    const values = new Map<number, number>();
    for (const p of schema.params.slice(0, schema.nPreset)) values.set(p.id16 & M16, p.default);
    values.set(model.id16 & M16, k);
    values.set(LEVEL.id16 & M16, LEVELS[k]);
    values.set(P("posteq.b1_gain").id16 & M16, 5 * k);
    fake.putPreset(k, `Preset ${k + 1}`, values);
  }
  fake.pedalLoad(1);
  fake.events = [];
  fake.player = { guitar: new FakeGuitar(7), amps: opts.amps ?? AMPS, fromLoad: true };
  opts.setup?.(fake);
  const s = new Session(schema);
  const t = new VirtualTransport(fake);
  t.latencyMs = opts.jitter ? 8 : (opts.latency ?? 21);
  if (opts.jitter) {
    const r = rng(5);
    t.fault = () => ({ delayMs: 26 * r() });
  }
  await s.connect(t);
  await until(() => !!s.getView().presets && s.getView().phase === "connected", "connected, the presets listed");
  return { fake, s, t };
}

/** The stored records' values. */
const record = (fake: FakePedal, k: number) => parseRecord(schema, fake.presets[k])!;

/** Runs a match to its end, answering each question with `answer` (by default: take it). */
async function runToEnd(run: LevelRun, answer: (step: Extract<RunStep, { kind: "ask" }>) => "again" | "take" | "skip" | "stop" = () => "take") {
  const asked: Extract<RunStep, { kind: "ask" }>[] = [];
  const off = run.subscribe(() => {
    const st = run.step;
    if (st.kind === "ask" && !asked.includes(st)) {
      asked.push(st);
      setTimeout(() => run.reply(answer(st)), 0);
    }
  });
  await run.start();
  off();
  return asked;
}

/** METERS requests on the wire over `ms` of the page's time. */
async function metersOver(t: VirtualTransport, ms: number) {
  const op = schema.proto.op.meters;
  const n0 = t.written.filter((r) => r[3] === op).length;
  await new Promise((r) => setTimeout(r, ms));
  return t.written.filter((r) => r[3] === op).length - n0;
}

const stage = (raw: number) => ({ levelDb: raw * LEVEL.step, knob: 5, muted: false });

test("a run: matched within the claim, the lead above the rest; reads at the link's pace, the usual pace after", async (t) => {
  for (const jitter of [false, true]) {
    const { fake, s, t: tr } = await rig({ jitter });
    try {
      const run = new LevelRun(s, { presets: [0, 1, 2, 3, 4], leads: [2] });
      let sawListening = false;
      run.subscribe(() => (sawListening ||= s.listening));
      // the meters on screen keep their own pace meanwhile (the reads between held together)
      let reads = 0;
      let shown = 0;
      const offReads = s.onMeterRead(() => reads++);
      const offShown = s.subscribeMeters(() => shown++);
      const asked = await runToEnd(run);
      offReads();
      offShown();
      assert.equal(asked.length, 0, "the same playing on each: nothing to ask");
      assert.ok(sawListening, "METERS read back to back while a preset was measured");
      assert.ok(reads > 1500 && shown < reads / 10, `${reads} reads, the meters shown ${shown} times`);
      assert.equal(run.step.kind, "done");
      const st = run.step as Extract<RunStep, { kind: "done" }>;
      assert.ok(st.notes.includes(CLAIM));
      for (const r of run.results) assert.ok(r.pace > 15 && r.pace < 28, `the reads' pace ${r.pace} ms (${jitter ? "jittered" : "steady"})`);
      // what each comes out at after the plan, the true level of the stand-in's sound
      const after = st.plan.map((r) => ({ lead: r.lead, before: trueLevel(new FakeGuitar(7), AMPS[r.preset], stage(r.before), 30), after: trueLevel(new FakeGuitar(7), AMPS[r.preset], stage(r.after), 30) }));
      const rest = after.filter((x) => !x.lead).map((x) => x.after);
      const mid = rest.reduce((a, b) => a + b, 0) / rest.length;
      const worst = Math.max(...rest.map((x) => Math.abs(x - mid)));
      const lead = after.find((x) => x.lead)!.after - mid;
      const was = after.filter((x) => !x.lead).map((x) => x.before);
      t.diagnostic(
        `${jitter ? "reads 8 to 34 ms apart" : "reads 21 ms apart"}: before, the presets ${(Math.max(...was) - Math.min(...was)).toFixed(1)} dB apart; after, worst ${worst.toFixed(2)} dB off the middle, the lead ${lead.toFixed(2)} dB above it`
      );
      assert.ok(worst <= 1.5, `within the claim: ${rest.map((x) => x.toFixed(2)).join(", ")}`);
      assert.ok(Math.abs(lead - 2) <= 1.5, `the lead 2 dB above: ${lead.toFixed(2)}`);
      // the usual pace back by itself: METERS every 100 ms, not back to back
      assert.equal(s.listening, false);
      const n = await metersOver(tr, 400);
      assert.ok(n >= 2 && n <= 7, `${n} reads of METERS in 400 ms after the run`);
      void fake;
    } finally {
      await s.disconnect();
    }
  }
});

test("apply: each preset's level stored, its other values as they were; what was on screen put back; undo", async () => {
  const { fake, s } = await rig();
  try {
    // preset 2 current, edited and not stored: its own level moved by +1 dB, a gain, its name
    assert.equal(s.getView().preset, 1);
    s.setParam(LEVEL.index, LEVELS[1] + 10);
    s.setParam(P("posteq.b1_gain").index, 33);
    await s.renameCurrent("Edited");
    await until(() => fake.values[P("posteq.b1_gain").index] === 33 && fake.values[LEVEL.index] === LEVELS[1] + 10, "the edits on the pedal");
    const before = [0, 1, 2, 3, 4].map((k) => record(fake, k));
    const run = new LevelRun(s, { presets: [0, 1, 2, 3, 4], leads: [2] });
    await runToEnd(run);
    const done = run.step as Extract<RunStep, { kind: "done" }>;
    // measured and put back: nothing stored yet, what was on screen as it was
    for (let k = 0; k < 5; k++) assert.deepEqual(record(fake, k), before[k], `preset ${k + 1} not stored by the run alone`);
    assert.equal(s.getView().preset, 1);
    assert.equal(s.values[LEVEL.index], LEVELS[1] + 10);
    assert.equal(s.values[P("posteq.b1_gain").index], 33);
    assert.equal(s.getView().presetName.trim(), "Edited");

    await run.apply();
    assert.equal(run.step.kind, "applied");
    const plan = new Map(done.plan.map((r) => [r.preset, r]));
    for (let k = 0; k < 5; k++) {
      const rec = record(fake, k);
      const want = plan.get(k)!.after;
      assert.equal(rec.values.get(LEVEL.id16 & M16), want, `preset ${k + 1}'s level`);
      for (const [id, v] of before[k].values) if (id !== (LEVEL.id16 & M16)) assert.equal(rec.values.get(id), v, `preset ${k + 1}: ${schema.paramById(id)?.key} untouched`);
      assert.equal(rec.name, before[k].name);
    }
    // the preset on screen: its new level with his own +1 dB on top, his other edits, his name
    assert.equal(s.getView().preset, 1);
    assert.equal(s.values[LEVEL.index], plan.get(1)!.after + 10);
    assert.equal(s.values[P("posteq.b1_gain").index], 33);
    assert.equal(s.getView().presetName.trim(), "Edited");
    await until(() => fake.values[LEVEL.index] === plan.get(1)!.after + 10 && s.getView().flags.has("edited"), "on the pedal too, not stored");

    // undo: the old levels stored again, the rest untouched, what is on screen put back
    assert.equal(lastApplied(s)!.rows.length, done.plan.filter((r) => r.after !== r.before).length);
    const undone = await undoLast(s);
    assert.ok(undone && undone.notes.length === 0, JSON.stringify(undone));
    for (let k = 0; k < 5; k++) assert.deepEqual(record(fake, k).values, before[k].values, `preset ${k + 1} as before the match`);
    assert.equal(s.getView().preset, 1);
    assert.equal(s.values[LEVEL.index], LEVELS[1] + 10);
    assert.equal(s.values[P("posteq.b1_gain").index], 33);
    assert.equal(lastApplied(s), null, "one undo: the last applied match");
  } finally {
    await s.disconnect();
  }
});

test("played softer than on the first preset: it asks; played again, or taken as it is", async () => {
  for (const answer of ["again", "take"] as const) {
    const { fake, s } = await rig();
    try {
      const run = new LevelRun(s, { presets: [0, 1, 3] });
      let soft = false;
      run.subscribe(() => {
        // the second preset played 4.4 dB softer, the first time only
        if (run.step.kind === "loading" && run.step.i === 1 && !soft) {
          soft = true;
          fake.player!.guitar = new FakeGuitar(7, 0.6);
        }
      });
      const asked = await runToEnd(run, (st) => {
        fake.player!.guitar = new FakeGuitar(7);
        return st.why === "input" ? answer : "stop";
      });
      assert.equal(asked.length, 1);
      assert.equal(asked[0].why, "input");
      assert.match(asked[0].text, /You played this preset 4\.\d dB softer than the first/);
      assert.equal(run.step.kind, "done");
      assert.equal(run.results.length, 3);
      const second = run.results[1];
      if (answer === "again") {
        assert.ok(Math.abs(second.take.input! - run.results[0].take.input!) < 0.5, "played again as on the first");
        assert.deepEqual(second.notes, []);
      } else {
        assert.ok(second.take.input! < run.results[0].take.input! - 4);
        assert.deepEqual(second.notes, ["Played harder or softer than the first preset."]);
      }
    } finally {
      await s.disconnect();
    }
  }
});

test("the output at full scale: it asks, and says it reads too quiet when taken", async () => {
  const { s } = await rig({ amps: { ...AMPS, 3: { gainDb: 20, drive: 0 } } });
  try {
    const run = new LevelRun(s, { presets: [0, 3] });
    const asked = await runToEnd(run, () => "take");
    assert.deepEqual(
      asked.map((a) => a.why),
      ["clipped"]
    );
    assert.ok(asked[0].take.clipped, "said while he plays too (the take's own flag)");
    assert.match(asked[0].text, /full scale/);
    assert.match(run.results[1].notes[0], /reads too quiet/);
  } finally {
    await s.disconnect();
  }
});

test("the outputs silent: LEVEL at zero, the tuner's mute; nothing comes out to measure", async () => {
  for (const [why, setup] of [
    ["LEVEL is at zero", (f: FakePedal) => (f.values[P("out_set.level").index] = 0)],
    ["the tuner is on and mutes the outputs", (f: FakePedal) => (f.values[P("tuner.on").index] = 1)],
  ] as const) {
    const { fake, s } = await rig({ setup });
    try {
      const before = record(fake, 0);
      const run = new LevelRun(s, { presets: [0] });
      const asked = await runToEnd(run, () => "stop");
      assert.equal(asked[0].why, "silent");
      assert.ok(asked[0].text.includes(`nothing comes out: ${why}`), asked[0].text);
      assert.equal(run.step.kind, "stopped");
      assert.deepEqual(record(fake, 0), before);
      assert.equal(s.getView().preset, 1, "the preset on screen before put back");
    } finally {
      await s.disconnect();
    }
  }
});

test("no sound for a while: it asks; a skipped preset is left out", async () => {
  const { fake, s } = await rig();
  try {
    fake.player!.guitar = new FakeGuitar(7, 0);
    const run = new LevelRun(s, { presets: [0, 1] });
    const asked = await runToEnd(run, () => {
      fake.player!.guitar = new FakeGuitar(7);
      return "skip";
    });
    assert.equal(asked[0].why, "none");
    assert.match(asked[0].text, /No sound came for 20 s/);
    assert.deepEqual(
      run.results.map((r) => r.preset),
      [1]
    );
  } finally {
    await s.disconnect();
  }
});

test("LEVEL moved on the pedal during a run: said, as the presets no longer compare", async () => {
  const { fake, s } = await rig();
  try {
    // the second preset waits for sound while LEVEL is turned on the pedal (the editor hears of it
    // by its slow POLL while METERS is read back to back)
    const run = new LevelRun(s, { presets: [0, 1, 3], giveUp: 1e9 });
    let turned = false;
    run.subscribe(() => {
      if (run.step.kind === "listening" && run.step.i === 1 && !turned) {
        turned = true;
        fake.player!.guitar = new FakeGuitar(7, 0);
        fake.turn(P("out_set.level").index, 40);
      }
    });
    const going = runToEnd(run);
    await until(() => run.notes.some((n) => n.startsWith("LEVEL moved while preset 2")), "LEVEL's move seen", 600);
    fake.player!.guitar = new FakeGuitar(7);
    await going;
    const done = run.step as Extract<RunStep, { kind: "done" }>;
    assert.ok(done.notes.some((n) => /^LEVEL moved while preset 2 was measured: .* Run the match again\.$/.test(n)), done.notes.join(" | "));
  } finally {
    await s.disconnect();
  }
});

test("a stop changes nothing; a lost connection ends the run; the usual pace back after either", async () => {
  {
    const { fake, s, t } = await rig();
    try {
      const before = [0, 1, 3].map((k) => record(fake, k));
      const run = new LevelRun(s, { presets: [0, 1, 3] });
      let reads = 0;
      s.onMeterRead(() => run.step.kind === "listening" && run.step.i === 1 && ++reads === 150 && run.stop());
      await run.start();
      assert.equal(reads, 150, "stopped three seconds into the second preset");
      assert.equal(run.step.kind, "stopped");
      assert.equal((run.step as Extract<RunStep, { kind: "stopped" }>).why, "Stopped: nothing was stored.");
      assert.deepEqual([0, 1, 3].map((k) => record(fake, k)), before);
      assert.equal(s.getView().preset, 1);
      assert.equal(s.listening, false);
      const n = await metersOver(t, 400);
      assert.ok(n >= 2 && n <= 7, `${n} reads of METERS in 400 ms after a stop`);
    } finally {
      await s.disconnect();
    }
  }
  {
    const { s, t } = await rig();
    try {
      const run = new LevelRun(s, { presets: [0, 1, 3] });
      let reads = 0;
      s.onMeterRead(() => run.step.kind === "listening" && run.step.i === 1 && ++reads === 150 && t.onGone?.("The pedal was unplugged."));
      await run.start();
      assert.equal(run.step.kind, "stopped");
      assert.match((run.step as Extract<RunStep, { kind: "stopped" }>).why, /^The pedal went away during the run: nothing was stored\./);
      assert.equal(s.getView().phase, "lost");
      assert.equal(s.listening, false);
      const n = await metersOver(t, 300);
      assert.equal(n, 0, "nothing read of a pedal that went away");
    } finally {
      await s.disconnect();
    }
  }
});
