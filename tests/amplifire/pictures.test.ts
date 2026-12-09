// The numbers the moving pictures are drawn from: the rotary's rotors (src/amplifire/rotary.ts: speeds,
// the drum's ratios, the ramps on their time constants times Ramp time, Stop coasting to a halt;
// amplifire-nam docs/notes/fx-rotary.md 3) and the reverb's shape (src/amplifire/reverbShape.ts: each
// engine's decay through the notes' measured points, the early reflections, the Spring's loop and
// reflections, the level; docs/notes/fx-reverb.md, fx-reverb-b.md), on the development schema and
// 1.2.0's.
//
//   node --test tests/amplifire/pictures.test.ts
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";

import { ROTOR_TAU, rotorStep, rotorTargets } from "../../src/amplifire/rotary.ts";
import { plateScale, reverbShape, tailDb, throughMeasured } from "../../src/amplifire/reverbShape.ts";
import { Schema } from "../../src/amplifire/schema.ts";

const read = (path: string) => Schema.parse(readFileSync(new URL(path, import.meta.url), "utf8"));
const dev = read("../../src/amplifire/schema.json");
const released = read("../../src/amplifire/schemas/schema-c656c633.json");
const near = (a: number, b: number, tol = 1e-6) => assert.ok(Math.abs(a - b) <= tol, `${a} against ${b}`);

/** The schema's defaults with these set, in each parameter's unit (an enum by its value's name). */
function at(schema: Schema, set: Record<string, number | string>) {
  const v = Int16Array.from(schema.params, (p) => p.default);
  for (const [k, x] of Object.entries(set)) {
    const p = schema.param(k)!;
    v[p.index] = typeof x === "string" ? p.values.indexOf(x) : Math.round(x / p.step);
  }
  return v;
}

test("the rotors: Slow and Fast, the drum at 40/48 and 342/400 of the horn; Stop: 0", () => {
  const slow = rotorTargets(0, 0.8, 6.67);
  near(slow.horn, 0.8);
  near(slow.drum, 0.8 * (40 / 48));
  const fast = rotorTargets(1, 0.8, 6.67);
  near(fast.drum, 6.67 * (342 / 400));
  assert.deepEqual(rotorTargets(2, 0.8, 6.67), { horn: 0, drum: 0 });
  assert.deepEqual(ROTOR_TAU, { horn: { up: 0.3, down: 0.33 }, drum: { up: 1.83, down: 1.6 } });
});

test("the ramps: 63 % of a change in the time constant up or down, times Ramp time, step by step as at once", () => {
  // (frames of about 1/60 s, as many as fill the time exactly)
  const run = (v: number, target: number, seconds: number, tau: { up: number; down: number }, ramp: number) => {
    const n = Math.max(1, Math.round(seconds * 60));
    for (let k = 0; k < n; k++) v = rotorStep(v, target, seconds / n, tau, ramp);
    return v;
  };
  // the horn up from Slow to Fast in 0.30 s; the drum in 1.83 s; at Ramp time 200 % twice as long
  near(run(0.8, 6.67, 0.3, ROTOR_TAU.horn, 1), 0.8 + (6.67 - 0.8) * (1 - Math.exp(-1)), 1e-3);
  near(run(0.667, 5.70, 1.83, ROTOR_TAU.drum, 1), 0.667 + (5.70 - 0.667) * (1 - Math.exp(-1)), 1e-3);
  near(run(0.8, 6.67, 0.6, ROTOR_TAU.horn, 2), 0.8 + (6.67 - 0.8) * (1 - Math.exp(-1)), 1e-3);
  // down: the slowing-down constants (horn 0.33 s, drum 1.60 s)
  near(run(6.67, 0.8, 0.33, ROTOR_TAU.horn, 1), 0.8 + (6.67 - 0.8) * Math.exp(-1), 1e-3);
  near(run(5.7, 0.667, 1.6, ROTOR_TAU.drum, 1), 0.667 + (5.7 - 0.667) * Math.exp(-1), 1e-3);
  // Stop: they coast to a halt, the snap within 0.05 rpm ending it
  assert.equal(run(6.67, 0, 10, ROTOR_TAU.horn, 1), 0);
  assert.ok(run(5.7, 0, 2, ROTOR_TAU.drum, 1) > 0.5, "the drum still turning 2 s after Stop");
});

test("the Plate: the measured times at Size 50, scaled by the tank's length; frozen or at 100 % no decay; past 75 % only a floor", () => {
  const sh = (set: Record<string, number | string>) => reverbShape(dev, at(dev, { "reverb.engine": "Plate", ...set }))!;
  near(sh({ "reverb_plate.decay": 50, "reverb_plate.size": 50 }).tail.rt!, 5.0);
  near(sh({ "reverb_plate.decay": 25, "reverb_plate.size": 50 }).tail.rt!, 2.0);
  near(sh({ "reverb_plate.decay": 30, "reverb_plate.size": 50 }).tail.rt!, 2 * 2.5 ** 0.2, 1e-9);
  near(sh({ "reverb_plate.decay": 50, "reverb_plate.size": 100 }).tail.rt!, 5.0 * (4.0 / 1.0075), 1e-9);
  near(plateScale(50), 1);
  const long = sh({ "reverb_plate.decay": 80, "reverb_plate.size": 50 }).tail;
  assert.equal(long.rt, null);
  near(long.atLeast!, 10.7);
  assert.equal(sh({ "reverb_plate.decay": 100 }).tail.rt, null);
  assert.equal(sh({ "reverb_plate.decay": 100 }).tail.atLeast, undefined);
  assert.equal(sh({ "reverb_plate.decay": 40, "reverb_plate.freeze": 1 }).tail.rt, null);
  assert.ok(sh({}).notes.includes("damping 8.0 kHz"), "the damping named, not drawn");
  assert.equal(sh({}).early.length, 0, "no early reflections of its own");
});

test("the Spring: the five measured times, its round trip and reflections by Size", () => {
  const sh = (d: number, s: number) => reverbShape(dev, at(dev, { "reverb.engine": "Spring", "reverb.predelay": 0, "reverb_spring.decay": d, "reverb_spring.size": s }))!;
  near(sh(50, 100).tail.rt!, 4.0);
  near(sh(0, 100).tail.rt!, 1.3);
  near(sh(100, 100).tail.rt!, 10.6);
  near(sh(50, 0).tail.rt!, 0.46);
  near(sh(50, 50).tail.rt!, 1.07);
  const s50 = sh(50, 50).spring!;
  near(s50.loop, 0.0912, 1e-9);
  s50.reflections.forEach((t, i) => near(t, [0.035, 0.085, 0.115, 0.145][i], 1e-9));
  assert.ok(sh(50, 50).notes.some((n) => n.startsWith("top cut")));
});

test("the Hall and the Room: the measured decays, the early reflections by size, the Hall's bands nominal", () => {
  const hall = reverbShape(dev, at(dev, { "reverb.engine": "Hall", "reverb.predelay": 10, "reverb_hall.decay": 1.3, "reverb_hall.size": 24 }))!;
  near(hall.tail.rt!, 1.32);
  assert.ok(hall.tail.measured);
  near(hall.early[0].t, 0.01 + 0.0199 * 2.4, 1e-9);
  near(hall.early[5].t, 0.01 + 0.0796 * 2.4, 1e-9);
  near(hall.early[0].db, hall.levelDb + 20 * Math.log10(1.02 * 0.5), 1e-9);
  near(hall.bands[0].rt, 1.32 * 1.3, 1e-9);
  near(hall.bands[1].rt, 1.32 * 0.5, 1e-9);
  near(reverbShape(dev, at(dev, { "reverb.engine": "Hall", "reverb_hall.decay": 3.0 }))!.tail.rt!, 3.06);
  const room = (set: number) => reverbShape(dev, at(dev, { "reverb.engine": "Room", "reverb_room.decay": set }))!.tail;
  near(room(3.0).rt!, 2.62);
  near(room(0.4).rt!, 0.74);
  assert.equal(room(0.2).measured, false, "below the measured points: their ratio, said as rough");
  near(throughMeasured([[1, 2], [4, 8]], 2, true).y, 4, 1e-9);
});

test("the shell: Level 50 % is 12 dB down; the pre-delay is the gap; the tail falls 60 dB in its time", () => {
  const sh = reverbShape(dev, at(dev, { "reverb.engine": "Hall", "reverb.level": 50, "reverb.predelay": 120, "reverb_hall.decay": 3.0 }))!;
  near(sh.levelDb, 40 * Math.log10(0.5), 1e-9);
  near(sh.predelay, 0.12);
  near(sh.tail.start, 0.12);
  near(tailDb(sh.tail, 0.12 + sh.tail.rt!), sh.tail.db - 60, 1e-9);
  assert.equal(tailDb(sh.tail, 0.05), -120, "nothing before the pre-delay");
});

test("every schema with the reverb block draws it; 1.2.0's as the development one", () => {
  const dir = new URL("../../src/amplifire/schemas/", import.meta.url);
  for (const f of readdirSync(dir).filter((n) => n.endsWith(".json"))) {
    const old = read(`../../src/amplifire/schemas/${f}`);
    const e = old.param("reverb.engine");
    if (!e) continue;
    for (const name of e.values) {
      const sh = reverbShape(old, at(old, { "reverb.engine": name }))!;
      assert.ok(sh.span > 0 && Number.isFinite(sh.span), `${f} ${name}`);
    }
  }
  for (const name of released.param("reverb.engine")!.values) {
    assert.deepEqual(reverbShape(released, at(released, { "reverb.engine": name })), reverbShape(dev, at(dev, { "reverb.engine": name })), name);
  }
});
