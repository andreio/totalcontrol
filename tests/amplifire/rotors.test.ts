// The rotary speaker's rotors as the pedal reports them (firmware 1.3 of 2026-12-10: METERS word 4, bits 15-31;
// src/amplifire/rotors.ts) and the picture's follower: the word decoded, the microphones' levels by the firmware's
// convention (angle 0 faces the left microphone), two reads held together, and the follower against a pedal
// simulated here (its rotors' first-order speeds, its frame count, a reply's time on the line and the browser's
// jitter): steady at Slow and Fast, late, missing and wrapping reports, a ramp the editor's model starts late, a stop,
// the reads once a second, the rotary stopping and the reports going stale. Never a jump, never backwards.
//
//   node --test tests/amplifire/rotors.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  CLIP_FLAG_BITS,
  FRAME_RATE,
  MIC_TURNS,
  ROTORS_LIVE,
  RotorsFollower,
  STALE_MS,
  STEER_S,
  decodeRotors,
  micLevels,
  type RotorReport,
} from "../../src/amplifire/rotors.ts";
import { heldTogether } from "../../src/amplifire/session.ts";

const word = (horn: number, drum: number, flags = 0) => ((Math.floor(drum * 256) & 255) << 24 | (Math.floor(horn * 256) & 255) << 16 | ROTORS_LIVE | flags) >>> 0;
const wrap = (x: number) => x - Math.round(x);              // -0.5 .. 0.5 turn
const deg = (turns: number) => Math.abs(wrap(turns)) * 360;

test("METERS word 4: bit 15 and the two angles; without bit 15 nothing", () => {
  assert.equal(decodeRotors(0), null);
  assert.equal(decodeRotors(0x0000000f), null, "the clip flags alone");
  assert.equal(decodeRotors(0xffff7fff), null, "angles without bit 15 are not reported");
  assert.deepEqual(decodeRotors(word(0, 0)), { horn: 0, drum: 0 });
  assert.deepEqual(decodeRotors(0x40c08000 | 0b1011), { horn: 0xc0 / 256, drum: 0x40 / 256 });
  assert.deepEqual(decodeRotors(0xffff8000), { horn: 255 / 256, drum: 255 / 256 });
});

test("the microphones by the firmware's convention: angle 0 faces the left one, half a turn the right one", () => {
  assert.deepEqual(MIC_TURNS, { left: 0, right: 0.5 });
  const at0 = micLevels({ horn: 0, drum: 0 }, 1, 1, 1);
  assert.ok(Math.abs(at0.left - 1) < 1e-12 && Math.abs(at0.right) < 1e-12, "both rotors at 0: left 1, right 0 at Depth 100");
  const half = micLevels({ horn: 0.5, drum: 0.5 }, 0.6, 1, 1);
  assert.ok(Math.abs(half.right - 1) < 1e-12 && Math.abs(half.left - 0.4) < 1e-12, "at half a turn the right, Depth 60: 1 - 0.6 at the back");
  const side = micLevels({ horn: 0.25, drum: 0.25 }, 1, 1, 1);
  assert.ok(Math.abs(side.left - side.right) < 1e-12, "a quarter turn: both the same");
  const drumOnly = micLevels({ horn: 0.5, drum: 0 }, 1, 0.15, 1);
  assert.ok(drumOnly.left > drumOnly.right, "Horn/drum towards the drum: the drum's side wins");
  const none = micLevels({ horn: 0.3, drum: 0.8 }, 0, 1, 1);
  assert.deepEqual(none, { left: 1, right: 1 }, "Depth 0: no swing");
});

test("two reads held together: the clip flags of either, the rotors of the later only", () => {
  const a = { clip: word(0.25, 0.5, 0b0101), out_l: 0.5 };
  const b = { clip: word(0.75, 0.125, 0b0010), out_l: 0.25 };
  const m = heldTogether(a, b);
  assert.equal(m.clip & CLIP_FLAG_BITS, 0b0111);
  assert.deepEqual(decodeRotors(m.clip), { horn: 0.75, drum: 0.125 });
  assert.equal(m.out_l, 0.5);
  const off = heldTogether(a, { clip: 0b1000 });
  assert.equal(decodeRotors(off.clip), null, "the later read without the rotors: none, whatever the earlier had");
  assert.equal(off.clip, 0b1101);
  const pick = heldTogether({ clip: (960 << 4) | 2 }, { clip: (50 << 4) | 1 });
  assert.equal(pick.clip, (50 << 4) | 3, "use the latest picking level, not both readings ORed");
});

/** A pedal's rotor: its speed moves towards its target at a time constant (up, down), its angle is the speed's sum. */
class Rotor {
  angle = 0;
  speed: number;
  target: number;
  private readonly tau: { up: number; down: number };
  constructor(speed: number, target: number, tau: { up: number; down: number }) {
    this.speed = speed;
    this.target = target;
    this.tau = tau;
  }
  run(ms: number) {
    for (let i = 0; i < ms; i++) {
      const t = this.target > this.speed ? this.tau.up : this.tau.down;
      this.speed = this.target + (this.speed - this.target) * Math.exp(-0.001 / t);
      if (Math.abs(this.speed - this.target) < 1e-6) this.speed = this.target;
      this.angle += this.speed * 0.001;
    }
  }
}

const TAU_H = { up: 0.3, down: 0.33 };
const TAU_D = { up: 1.83, down: 1.6 };

interface Run {
  /** the most a drawn angle was off the pedal's (degrees), from `settle` ms (to `until`), horn and drum */
  worst: { horn: number; drum: number };
  /** the drawn angles ever went back (turns) / their fastest (turns/s) beyond the rotor's own */
  back: number;
  over: number;
  live: boolean[];
  last: { horn: number; drum: number; drawn: { horn: number; drum: number } };
}

/**
 * The pedal, the session's reads and the picture's frames, simulated together for `ms`, in 1 ms steps. Each read: sent
 * every `pace` ms (or as `when` says), the pedal takes the angles 3 ms on (and up to 1 ms old, the 48-frame round),
 * the reply comes 18 ms after that and up to `jitter` ms more; frames at 60 Hz. `events(t)` changes the pedal and the
 * editor's model (their targets) at its times.
 */
function simulate(o: {
  ms: number;
  settle: number;
  until?: number;
  horn: Rotor;
  drum: Rotor;
  hint: { horn: Rotor; drum: Rotor };
  pace?: number;
  jitter?: number;
  drop?: (k: number) => boolean;
  frames0?: number;
  events?: (t: number) => void;
  live?: (t: number) => boolean;
  seed?: number;
}): Run {
  const f = new RotorsFollower();
  let seed = o.seed ?? 7;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) >>> 0) / 2 ** 32);
  const pace = o.pace ?? 100;
  const pending: { got: number; r: RotorReport }[] = [];
  const t0 = 12345.6;
  let nextRead = 0, k = 0, nextFrame = 0, lastFrame = 0;
  let prev: { horn: number; drum: number } | null = null;
  const worst = { horn: 0, drum: 0 };
  let back = 0, over = 0;
  const live: boolean[] = [];
  const hist: { horn: number; drum: number }[] = [];
  let drawn = { horn: 0, drum: 0 };
  for (let t = 0; t < o.ms; t++) {
    o.events?.(t);
    o.horn.run(1);
    o.drum.run(1);
    o.hint.horn.run(1);
    o.hint.drum.run(1);
    hist.push({ horn: o.horn.angle, drum: o.drum.angle });
    if (t >= nextRead) {
      nextRead = t + pace;
      const taken = t + 3;
      const isLive = o.live ? o.live(taken) : true;
      if (!(o.drop?.(k++) ?? false)) {
        const age = Math.floor(rnd() * 2);
        pending.push({
          got: taken + 18 + rnd() * (o.jitter ?? 8),
          r: {
            sent: t0 + t,
            got: 0,
            frames: ((o.frames0 ?? 5000000) + taken * (FRAME_RATE / 1000)) >>> 0,
            rotors: isLive ? { horn: 0, drum: 0 } : null,
          },
        });
        const p = pending[pending.length - 1];
        (p as { taken?: number; age?: number }).taken = taken;
        (p as { taken?: number; age?: number }).age = age;
      }
    }
    for (let i = 0; i < pending.length; ) {
      const p = pending[i] as { got: number; r: RotorReport; taken: number; age: number };
      if (p.got <= t) {
        const h = hist[Math.max(0, Math.min(hist.length - 1, p.taken - p.age))];
        if (p.r.rotors) p.r.rotors = { horn: Math.floor((h.horn % 1) * 256) / 256, drum: Math.floor((h.drum % 1) * 256) / 256 };
        p.r.got = t0 + p.got;
        f.report(p.r, { horn: o.hint.horn.speed, drum: o.hint.drum.speed });
        pending.splice(i, 1);
      } else i++;
    }
    if (t >= nextFrame) {
      nextFrame += 1000 / 60;
      const dt = (t - lastFrame) / 1000;
      lastFrame = t;
      drawn = f.step(t0 + t, dt, { horn: o.hint.horn.speed, drum: o.hint.drum.speed });
      const isLive = f.live(t0 + t);
      live.push(isLive);
      if (prev) {
        for (const r of ["horn", "drum"] as const) {
          const d = drawn[r] - prev[r];
          back = Math.min(back, d);
          const own = Math.max(o.horn.speed, o.hint.horn.speed, o.drum.speed, o.hint.drum.speed);
          if (dt > 0) over = Math.max(over, d / dt - own);
        }
      }
      prev = { ...drawn };
      if (t >= o.settle && t < (o.until ?? Infinity) && isLive) {
        worst.horn = Math.max(worst.horn, deg(drawn.horn - o.horn.angle));
        worst.drum = Math.max(worst.drum, deg(drawn.drum - o.drum.angle));
      }
    }
  }
  return { worst, back, over, live, last: { horn: o.horn.angle, drum: o.drum.angle, drawn } };
}

const slowH = 0.8, slowD = 0.8 * 40 / 48, fastH = 6.67, fastD = 6.67 * 342 / 400;
const steady = (h: number, d: number) => ({ horn: new Rotor(h, h, TAU_H), drum: new Rotor(d, d, TAU_D) });

test("steady, Slow and Fast: the drawn rotors on the pedal's within a few degrees, never back, never a jump", () => {
  for (const [name, h, d, lim] of [["Slow", slowH, slowD, 3], ["Fast", fastH, fastD, 10], ["9 Hz", 9, 9 * 0.855, 12]] as const) {
    const p = steady(h, d);
    const r = simulate({ ms: 6000, settle: 1500, ...p, hint: steady(h, d) });
    assert.ok(r.worst.horn < lim && r.worst.drum < lim, `${name}: off by ${r.worst.horn.toFixed(1)} / ${r.worst.drum.toFixed(1)} degrees at most`);
    assert.ok(r.back >= 0, `${name}: never back (${r.back})`);
    assert.ok(r.over < 0.75 / STEER_S, `${name}: at most ${(r.over).toFixed(2)} turn/s faster than the rotors: no jump`);
    assert.ok(r.live.slice(5).every(Boolean), `${name}: live from its first reads on`);
  }
});

test("the editor's model at another speed than the pedal's: the reports win", () => {
  const p = steady(fastH, fastD);
  const r = simulate({ ms: 6000, settle: 2000, ...p, hint: steady(5.2, 4.4) });
  assert.ok(r.worst.horn < 12 && r.worst.drum < 12, `off by ${r.worst.horn.toFixed(1)} / ${r.worst.drum.toFixed(1)} degrees`);
  assert.ok(r.back >= 0);
});

test("late reads (a reply 0.7 s late), missing ones (a third lost) and the reads once a second while a transfer runs", () => {
  const late = simulate({ ms: 6000, settle: 1500, ...steady(fastH, fastD), hint: steady(fastH, fastD), jitter: 8, drop: (k) => k >= 20 && k < 27 });
  assert.ok(late.worst.horn < 12 && late.worst.drum < 12, `0.7 s without reads at Fast: off by ${late.worst.horn.toFixed(1)} / ${late.worst.drum.toFixed(1)}`);
  assert.ok(late.back >= 0 && late.live.every((x, i) => i < 5 || x), "never back, live throughout (the gap below STALE_MS)");
  const lost = simulate({ ms: 6000, settle: 1500, ...steady(fastH, fastD), hint: steady(fastH, fastD), drop: (k) => k % 3 === 1 });
  assert.ok(lost.worst.horn < 12 && lost.worst.drum < 12, `a third of the reads lost: ${lost.worst.horn.toFixed(1)} / ${lost.worst.drum.toFixed(1)}`);
  const busy = simulate({ ms: 9000, settle: 4000, ...steady(fastH, fastD), hint: steady(fastH, fastD), pace: 1000, jitter: 15 });
  assert.ok(busy.worst.horn < 15 && busy.worst.drum < 15, `a read a second at Fast (6.7 turns between): ${busy.worst.horn.toFixed(1)} / ${busy.worst.drum.toFixed(1)}`);
  assert.ok(busy.back >= 0 && busy.over < 0.75 / STEER_S);
  const jittery = simulate({ ms: 6000, settle: 1500, ...steady(fastH, fastD), hint: steady(fastH, fastD), jitter: 40, seed: 99 });
  assert.ok(jittery.worst.horn < 15, `replies up to 40 ms late at random: ${jittery.worst.horn.toFixed(1)}`);
});

test("wrapping: the angles past 255 to 0 every turn, the pedal's frame count past 2^32", () => {
  const r = simulate({ ms: 8000, settle: 1500, ...steady(fastH, fastD), hint: steady(fastH, fastD), frames0: 0x100000000 - 3 * FRAME_RATE });
  assert.ok(r.worst.horn < 10 && r.worst.drum < 10, `across the frame count's wrap: ${r.worst.horn.toFixed(1)} / ${r.worst.drum.toFixed(1)}`);
  assert.ok(r.back >= 0 && r.over < 0.75 / STEER_S);
});

test("a ramp Slow to Fast and back, the editor's model starting 80 ms after the pedal; then Stop", () => {
  const ramp = (settle: number, until: number) => {
    const p = steady(slowH, slowD);
    const hint = steady(slowH, slowD);
    return simulate({
      ms: 16000,
      settle,
      until,
      ...p,
      hint,
      events: (t) => {
        if (t === 2000) [p.horn.target, p.drum.target] = [fastH, fastD];
        if (t === 2080) [hint.horn.target, hint.drum.target] = [fastH, fastD];
        if (t === 9000) [p.horn.target, p.drum.target] = [slowH, slowD];
        if (t === 9080) [hint.horn.target, hint.drum.target] = [slowH, slowD];
      },
    });
  };
  const all = ramp(1500, 16000);
  assert.ok(all.back >= 0, "never back");
  assert.ok(all.over < 0.75 / STEER_S, `no jump (${all.over.toFixed(2)} turn/s over the rotors' own at most)`);
  // while the horn's speed changes by up to 20 Hz a second, a report 100 ms old is behind by up to a seventh of a
  // turn until the next one: so much the picture lags in the horn's first 0.3 s of a ramp, the drum's less
  assert.ok(all.worst.horn < 60 && all.worst.drum < 20, `through both ramps: off by ${all.worst.horn.toFixed(1)} / ${all.worst.drum.toFixed(1)} at most`);
  const up = ramp(3200, 9000);
  assert.ok(up.worst.horn < 10 && up.worst.drum < 12, `from 1.2 s into the ramp up (the drum still on its way): ${up.worst.horn.toFixed(1)} / ${up.worst.drum.toFixed(1)}`);
  const down = ramp(10500, 16000);
  assert.ok(down.worst.horn < 5 && down.worst.drum < 8, `from 1.5 s into the ramp down: ${down.worst.horn.toFixed(1)} / ${down.worst.drum.toFixed(1)}`);
  const s = steady(fastH, fastD);
  const sh = steady(fastH, fastD);
  const stop = simulate({
    ms: 20000,
    settle: 1500,
    ...s,
    hint: sh,
    events: (t) => {
      if (t === 2000) [s.horn.target, s.drum.target] = [0, 0];
      if (t === 2060) [sh.horn.target, sh.drum.target] = [0, 0];
    },
  });
  assert.ok(stop.back >= 0, "coasting to a stop: never back");
  assert.ok(stop.worst.horn < 60 && stop.worst.drum < 20, `while coasting (the same lag as a ramp's): ${stop.worst.horn.toFixed(1)} / ${stop.worst.drum.toFixed(1)}`);
  assert.ok(deg(stop.last.drawn.horn - stop.last.horn) < 3 && deg(stop.last.drawn.drum - stop.last.drum) < 3,
    `stopped: the drawn rotors where the pedal's stand (${deg(stop.last.drawn.horn - stop.last.horn).toFixed(2)}, ${deg(stop.last.drawn.drum - stop.last.drum).toFixed(2)} degrees: the report's 1.4-degree step)`);
});

test("the rotary stops running (bit 15 clear), then the reads stop: not live, the picture goes on at the model's speed", () => {
  const r = simulate({ ms: 6000, settle: 1500, ...steady(fastH, fastD), hint: steady(fastH, fastD), live: (t) => t < 3000 });
  const frameAt = (ms: number) => Math.floor(ms / (1000 / 60));
  assert.ok(r.live[frameAt(2900)] && !r.live[frameAt(3200)], "live until the first read without the rotors");
  assert.ok(r.back >= 0 && r.over < 0.75 / STEER_S, "no jump where it stops following");
  const quiet = simulate({ ms: 3000 + STALE_MS + 1000, settle: 1500, ...steady(slowH, slowD), hint: steady(slowH, slowD), drop: (k) => k >= 30 });
  assert.ok(quiet.live[frameAt(3500)] && !quiet.live[frameAt(3000 + STALE_MS + 600)], "no reads for STALE_MS: no longer live");
  assert.ok(quiet.back >= 0);
});

test("no reports at all (an older firmware, the demo): never live, the model's speed", () => {
  const f = new RotorsFollower();
  f.report({ sent: 0, got: 20, frames: 960, rotors: null }, { horn: slowH, drum: slowD });
  let a = { horn: 0, drum: 0 };
  for (let i = 1; i <= 60; i++) a = f.step(20 + (i * 1000) / 60, 1 / 60, { horn: slowH, drum: slowD });
  assert.equal(f.live(1100), false);
  assert.ok(Math.abs(a.horn - slowH) < 1e-9 && Math.abs(a.drum - slowD) < 1e-9, "a second at the model's speeds");
  assert.equal(f.horn.reported, null);
});
