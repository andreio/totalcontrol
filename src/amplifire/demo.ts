// A pedal to try the pane on without one: the fake pedal (fakePedal.ts) with some presets,
// cabinets and amp models in it, a guitar playing into its meters, and the main program's
// diagnostics table, so every part of the pane has something to show. Nothing here is sent
// anywhere. The names and numbers are made up.

import { RealtimeFakeTransport, FakePedal } from "./fakePedal.ts";
import { FakeGuitar } from "./fakePlayer.ts";
import { pansOf } from "./pan.ts";
import { rotaryMode } from "./rotary.ts";
import { CLIP_FLAG_BITS } from "./rotors.ts";
import { NAM_VERSION } from "./firmwareManifest.ts";
import { DEV_FIRMWARE } from "./devFirmware.ts";
import { cabRecord, prepare } from "./irprep.ts";
import { checkWord, MAGIC as NAM_MAGIC } from "./namModel.ts";
import { buildBig } from "./protocol.ts";
import { DIAG_MAGIC, DIAG_MAP } from "./diag.ts";
import { encodeTuner } from "./tuner.ts";
import { LOOP_BITS, loopOf } from "./loop.ts";
import { ROOM_BITS, roomOf, roomSlots } from "./room.ts";
import { level as levelled, responseSides, synthetic } from "./roomprep.ts";
import type { Schema, SchemaParam } from "./schema.ts";

/** A seeded random number generator: the demo is the same every time. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A cabinet-like impulse response: a few resonances and a falling top, decaying noise. */
function syntheticIr(seed: number, bright: number, length = 2400): Float64Array {
  const r = rng(seed);
  const h = new Float64Array(length);
  let lp = 0;
  const a = 0.25 + 0.5 * bright;
  for (let i = 0; i < length; i++) {
    const env = Math.exp(-i / (180 + 220 * r())) * (i < 3 ? i / 3 : 1);
    lp += a * ((r() * 2 - 1) * env - lp);
    h[i] = lp;
  }
  // resonances: a speaker's low hump and a cone break-up
  for (const [f, d, g] of [
    [110 + 30 * r(), 0.9993, 0.04],
    [2400 + 800 * r(), 0.995, 0.03 * bright],
  ]) {
    for (let i = 0; i < length; i++) h[i] += g * Math.pow(d, i) * Math.sin((2 * Math.PI * f * i) / 48000);
  }
  return h;
}

const f2b = (x: number) => {
  const v = new DataView(new ArrayBuffer(4));
  v.setFloat32(0, x, true);
  return v.getUint32(0, true);
};

/** The words of an amp model's record body as nam_model.py lays them out (weights zero). */
function fakeModel(name: string, channels: number, inDbu: number | null, loudness: number | null): Uint32Array {
  const n = channels === 8 ? 12088 : 1886;
  const w = new Uint32Array(n);
  w[0] = NAM_MAGIC;
  w[1] = channels;
  w[2] = n;
  w[3] = f2b(inDbu === null ? 1 : Math.pow(10, (12 - inDbu) / 20));
  w[4] = f2b(loudness === null ? 1 : Math.pow(10, (-18 - loudness) / 20));
  const text = name.padEnd(12).slice(0, 12);
  for (let k = 0; k < 3; k++) {
    w[5 + k] =
      ((text.charCodeAt(4 * k) << 24) | (text.charCodeAt(4 * k + 1) << 16) | (text.charCodeAt(4 * k + 2) << 8) | text.charCodeAt(4 * k + 3)) >>> 0;
  }
  w[8] = f2b(inDbu ?? 0);
  w[9] = f2b(loudness ?? 0);
  w[10] = (inDbu !== null ? 1 : 0) | (loudness !== null ? 2 : 0);
  w[11] = f2b(0.01);
  w[12] = f2b(0.97);
  w[n - 1] = checkWord(w.subarray(0, n - 1));
  return w;
}

export interface Demo {
  transport: RealtimeFakeTransport;
  pedal: FakePedal;
  stop(): void;
}

/** A quality setting and where the pedal reports what its block runs (marks.ts). */
export interface QualityReport {
  param: SchemaParam;
  meter: string;
  shift: number;
}

/** The firmware whose schema this is, as the demo's pedal reports it: the one in development where
 * the shipped schema is its (devFirmware.ts), else the one the Firmware section offers; 1.0.0
 * before the pans. */
export function demoFirmware(schema: Schema): [number, number, number] {
  const version = DEV_FIRMWARE && DEV_FIRMWARE.hash === schema.hash ? DEV_FIRMWARE.version : NAM_VERSION;
  return pansOf(schema) ? (version.split(".").map(Number) as [number, number, number]) : [1, 0, 0];
}

export function startDemo(schema: Schema, quality: QualityReport[] = []): Demo {
  const pedal = new FakePedal(schema, { firmware: demoFirmware(schema) });
  const set = (key: string, value: number) => {
    const p = schema.param(key);
    if (p) pedal.values[p.index] = Math.min(p.max, Math.max(p.min, Math.round(value / p.step)));
  };
  /** An enum set by its value's name (left as it is where the schema has no such value). */
  const pick = (key: string, name: string) => {
    const p = schema.param(key);
    if (p && p.values.includes(name)) pedal.values[p.index] = p.values.indexOf(name);
  };

  // cabinets
  const cabs: [string, number][] = [
    ["4x12 V30", 0.5],
    ["2x12 Blue", 0.8],
    ["1x12 Open", 0.65],
    ["4x10 Tweed", 0.9],
    ["2x12 Green", 0.4],
  ];
  cabs.forEach(([name, bright], k) => {
    const { cab } = prepare(syntheticIr(11 + k, bright), 48000, name);
    pedal.big.cab[k].set(buildBig(schema, schema.proto.bank.magic_cab, name, cabRecord(cab)));
  });
  const models: [string, number, number | null, number | null][] = [
    ["JCM800 Crunc", 8, 9.5, -14.2],
    ["Twin Clean", 8, 12.0, -19.1],
    ["5150 Lead", 8, 6.8, -12.4],
    ["AC30 Lite", 3, 10.2, -16.0],
    ["Old capture", 8, null, null],
  ];
  models.forEach(([name, ch, lvl, loud], k) => {
    pedal.big.nam[k].set(buildBig(schema, schema.proto.bank.magic_nam, name, fakeModel(name, ch, lvl, loud)));
  });
  // the Room IR's responses, where the schema has the block: mkrevir's synthetic room (made up,
  // no recording) in place 1, the same generator with other numbers in place 2
  const room = roomOf(schema);
  if (room) {
    ([["Synthetic", 0x52564952], ["Synthetic 2", 0x1234567]] as [string, number][]).forEach(([name, seed], r) => {
      const s = synthetic(undefined, seed);
      const sides = responseSides(levelled(s.left, s.right, s.info));
      roomSlots(schema, r).forEach((k, i) => pedal.big.nam[k].set(buildBig(schema, room.magic, name, sides[i])));
    });
  }

  // presets
  const presets: [string, () => void][] = [
    ["Clean Glass", () => { set("comp.on", 1); set("chorus.on", 1); set("reverb.on", 1); set("reverb.engine", 1); set("nam.model", 1); set("cab.ir", 1); }],
    ["Plexi Crunch", () => { set("drive.on", 1); set("drive.model", 1); set("nam.model", 0); set("cab.ir", 0); set("delay.on", 1); set("delay.mode", 1); set("delay.time", 380); set("delay.fbk", 28); set("reverb.on", 1); set("posteq.on", 1); set("posteq.b2_gain", 2.5); set("posteq.b3_gain", -3); set("posteq.b3_freq", 3200); set("posteq.lc_slope", 2); }],
    ["Lead Boost", () => { set("drive.on", 1); set("drive.model", 0); set("nam.model", 2); set("cab.ir", 4); set("delay.on", 1); set("delay.mode", 3); set("delay.time", 450); set("reverb.on", 1); set("gate.on", 1); }],
    ["Tri Wash", () => { set("tri.on", 1); set("tri.mode", 3); set("nam.model", 1); set("cab.ir", 2); set("reverb.on", 1); set("reverb.engine", 0); set("delay.on", 1); set("delay.mode", 2); }],
    ["Tape Slap", () => { set("delay.on", 1); set("delay.mode", 2); set("delay.time", 120); set("delay.fbk", 12); set("nam.model", 0); }],
    ["Fuzz Wall", () => { set("drive.on", 1); set("drive.model", 6); set("gate.on", 1); set("nam.model", 2); set("cab.ir", 0); }],
    ["Spring Surf", () => { set("reverb.on", 1); set("reverb.engine", 3); set("nam.model", 3); set("cab.ir", 3); set("tri.on", 0); }],
    ["Flange Jet", () => { set("flanger.on", 1); set("flanger.mode", 2); set("drive.on", 1); set("drive.model", 3); }],
    // an outside delay in the FX loop, after the amp (the AUX jacks not yet set to FX loop)
    ["Loop Delay", () => { set("loop.on", 1); set("loop.pos", 1); set("loop.mix", 100); set("nam.model", 1); set("cab.ir", 1); set("reverb.on", 1); }],
    // the guitar in front of the drive: the Rangemaster takes it (its Source: Guitar)
    ["Range Boost", () => { set("drive.on", 1); set("drive.model", 8); set("drive_range.source", 1); set("gtr.pickup", 1); set("gtr.cable", 600); set("nam.model", 0); set("cab.ir", 0); }],
    // the Room IR beside the plate (a schema without the block leaves its values out); panned as
    // the owner asked (firmware 1.1.0 on): the guitar on the left, the plate on the right
    ["Room Plate", () => { set("room.on", 1); set("room.ir", 0); set("room.level", 60); set("room.predelay", 12); set("reverb.on", 1); set("reverb.engine", 0); set("nam.model", 1); set("cab.ir", 2); set("out.pan", -100); set("out.rev_pan", 100); }],
    // the Doubler block with Detune (firmware 1.3; a schema without the block leaves its values
    // out): a micropitch beside a short echo
    ["Micro Double", () => { set("dbl.on", 1); set("dbl.voices", 1); set("dbl.offset", 15); set("dbl.second", 50); set("dbl.loose", 0); set("dbl.detune", 9); set("delay.on", 1); set("delay.time", 320); set("delay.fbk", 20); set("delay.mix", 18); set("reverb.on", 1); set("nam.model", 1); set("cab.ir", 1); }],
    // the rotary speaker (firmware 1.3: the tri chorus's Rotary mode; a schema without it has no such
    // preset): the rotary alone (Mix 100), its amplifier driven a little, no cabinet, as for an organ
    ...(rotaryMode(schema)
      ? ([["Rotary Drive", () => { set("tri.on", 1); set("tri.mode", rotaryMode(schema)!.value); set("tri.mix", 100); set("tri.rt_speed", 0); set("tri.rt_drive", 35); set("cab.on", 0); set("nam.model", 1); set("reverb.on", 1); }]] as [string, () => void][])
      : []),
    // the Mod block (firmware 1.3; a schema without it has neither): the blackface Fender's photocell
    // tremolo on a clean amp with spring, behind the amp where the Fender's acts; the Phase 90's circuit,
    // slow, in front of a crunch (a schema without the Position leaves it where it is)
    ...(schema.param("mod.mode")
      ? ([
          ["Photo Trem", () => { set("mod.on", 1); pick("mod.mode", "Tremolo"); pick("mod.shape", "Photocell"); pick("mod.place", "After amp"); set("mod.rate", 5.5); set("mod.depth", 70); set("mod.cell", 4); set("nam.model", 1); set("cab.ir", 3); set("reverb.on", 1); set("reverb.engine", 3); }],
          ["Slow Phase", () => { set("mod.on", 1); pick("mod.mode", "Phaser"); pick("mod.stages", "4"); pick("mod.place", "Before drive"); set("mod.rate", 0.6); set("mod.depth", 50); set("mod.mix", 50); set("drive.on", 1); pick("drive.model", "TubeScreamer"); set("nam.model", 0); set("cab.ir", 0); }],
        ] as [string, () => void][])
      : []),
    // the Drop (firmware 1.5; a schema without it has neither): drop D under a tight crunch, and the
    // octave below beside the dry guitar for a lead
    ...(schema.param("drop.shift")
      ? ([
          ["Drop D Chug", () => { set("drop.on", 1); pick("drop.shift", "-2 semitones"); set("gate.on", 1); set("drive.on", 1); pick("drive.model", "TubeScreamer"); set("nam.model", 2); set("cab.ir", 0); }],
          ["Octave Lead", () => { set("drop.on", 1); pick("drop.shift", "Oct + Dry"); pick("drop.mom", "Momentary"); set("nam.model", 0); set("cab.ir", 4); set("delay.on", 1); set("delay.time", 420); set("reverb.on", 1); }],
        ] as [string, () => void][])
      : []),
  ];
  const nameOf = (bank: "cab" | "nam", key: string) => {
    const p = schema.param(key);
    return p ? pedal.bigName(bank, pedal.values[p.index]) : "";
  };
  presets.forEach(([name, apply], k) => {
    pedal.values = Int16Array.from(schema.params, (p) => p.default);
    set("nam.on", 1);
    set("cab.on", 1);
    apply();
    const values = new Map<number, number>();
    for (const p of schema.params.slice(0, schema.nPreset)) values.set(p.id16, pedal.values[p.index]);
    pedal.putPreset(k + (k > 5 ? 2 : 0), name, values, nameOf("cab", "cab.ir"), nameOf("nam", "nam.model"));
  });
  // a guitar played through the presets (fakePlayer.ts), for "Match levels" and the meters: each
  // amp model a gain and how hard it saturates (the clean one leaves the peaks, the lead squeezes
  // them), so that the presets come out at other levels and with other crests; the same playing
  // from the start on each preset loaded, as when he matches them
  pedal.player = {
    fromLoad: true,
    guitar: new FakeGuitar(7),
    amps: { 0: { gainDb: -4, drive: 4 }, 1: { gainDb: 2, drive: 0 }, 2: { gainDb: -9, drive: 16 }, 3: { gainDb: 0, drive: 1.5 }, 4: { gainDb: -6, drive: 0 } },
  };

  // the stored settings, and preset 2 in use, a little edited
  pedal.values = Int16Array.from(schema.params, (p) => p.default);
  pedal.pedalLoad(1);
  pedal.events = [];
  set("posteq.b1_gain", 1.5);
  pedal.edited = true;

  // the main program's diagnostics table (src/dsp1/main_diag.asm; tools/afdiag.py MAP), with
  // the figures of the first image for the pedal (400 MHz, the 22-sample link: docs/notes/main.md 11)
  const TAB = 0x80000;
  let free = TAB + 0x100;
  const mem = pedal.memory;
  const place = (words: number[]) => {
    const at = free;
    words.forEach((w, i) => mem.set(at + i, w >>> 0));
    free += words.length + 4;
    return at;
  };
  const FREE_PRE = 1260;
  const FREE_POST = 610;
  const ld = place([2150, 2640, 2910, 3350]);
  const entries: Record<string, number> = {
    magic: DIAG_MAGIC,
    version: 0x010000,
    entries: DIAG_MAP.length,
    page: place([0, 0, 0]),
    ld,
    lim_pre: 5072,
    lim_frame: 8333,
    room: place([FREE_PRE, FREE_POST, 0, 21]),
    room_pre: 3688,
    room_post: 4632,
    put_out: place([0]),
    drive_avail: place([780]),
    drive_os: place([2]),
    drive_maxos: place([4]),
    drive_over: place([0]),
    link_state: place([1]),
    link_ups: place([1]),
    link_late: place([0]),
    link_st: place([0, (0x4e << 24) | 0x000300, 6850, 7420, 0, 0, 3, 0, 0, 0, 2, 0, 7600, 0x80000300, f2b(1.19), f2b(0.6)]),
    nam: place([0, 1, 0, 3, 0, 1, 1]),
  };
  DIAG_MAP.forEach((name, i) => mem.set(TAB + i, entries[name] ?? 0));

  // the tuner, if this schema has one: a guitar's strings picked in turn, each a few seconds,
  // coming in flat or sharp and settling near the pitch; a second of no note between them
  const STRINGS = [40, 45, 50, 55, 59, 64];
  const START = [-180, 120, -60, 240, -25, 40]; // tenths of a cent at the pick
  const refParam = schema.param("tuner.ref");
  let phase = 0;
  const tune = (ms: number) => {
    const round = 5000;
    const k = Math.floor(ms / round) % STRINGS.length;
    const into = ms % round;
    const a4 = refParam ? pedal.values[refParam.index] * refParam.step : 440;
    if (into >= 4000) {
      pedal.tuner = { word: encodeTuner(1, 0, 0, phase), hz: 0 };
      return;
    }
    const tenths = START[k] * Math.exp(-into / 900) + 2 + 3 * Math.sin(into / 300);
    phase += (0.25 * (tenths / 10) * 40) / 1000;
    const state = into < 120 ? 2 : 3;
    const hz = a4 * Math.pow(2, (STRINGS[k] - 69 + tenths / 1000) / 12);
    pedal.tuner = { word: encodeTuner(state, STRINGS[k], tenths, phase), hz };
  };

  // the Room IR as the demo's pedal last saw it, and the ticks its response is still on its way
  let roomWas = { on: false, place: -1 };
  let roomSending = 0;

  // a guitar playing: strums every so often, a peak now and then near full scale
  const r = rng(5);
  let level = 0.02;
  let envelope = 0;
  const pickRaw = (id: string) => pedal.values[schema.param(`exp.pick_${id}`)!.index];
  let t = 0;
  let frames = 0;
  const timer = setInterval(() => {
    t += 1;
    // Keep the presentation demo free of artificial clipping and overload events.
    if (r() < 0.06) level = 0.25 + 0.6 * r();
    level *= 0.93;
    const inLo = Math.min(1, level * (0.85 + 0.15 * r()));
    // the quiet channel: in.ratio times hotter (10, 20 dB, by default): at its top in most strums
    const ratio = schema.param("in.ratio");
    const inHi = Math.min(1, inLo * (ratio ? pedal.values[ratio.index] * ratio.step : 10));
    const out = Math.min(0.99, 0.35 + level * 0.8 + 0.05 * Math.sin(t / 9));
    const cost = 5800 + Math.round(220 * r());
    mem.set(ld, 2080 + Math.round(150 * r()));
    mem.set(ld + 2, 2860 + Math.round(120 * r()));
    frames = (frames + 2400) >>> 0;
    const w = pedal.meterWords;
    if (schema.param("exp.pick_on")) {
      const peak = Math.min(1, inLo * 10 ** (pickRaw("sens") / 20));
      const ms = pickRaw(peak > envelope ? "attack" : "release");
      envelope = pickRaw("on") ? peak + (envelope - peak) * Math.exp(-40 / ms) : 0;
      const curve = pickRaw("curve");
      const value = curve === 1 ? envelope ** 2 : curve === 2 ? 1 - (1 - envelope) ** 2 : envelope;
      w[4] = ((w[4] & ~0x3ff0) | (Math.round(value * 1000) << 4)) >>> 0;
    }
    // peaks and the clip flags are kept until read, as the firmware does
    // (the meters' first four words are the player's: METERS makes them)
    if (!pedal.player) {
      pedal.playInput(inLo, inHi);
      w[2] = f2b(out);
      w[3] = f2b(out * 0.97);
    }
    w[5] = cost;
    w[6] = Math.max(w[6], cost + 120);
    w[7] = (1 | (0 << 4) | (0 << 8) | (Math.round(6850 + 400 * r()) << 16)) >>> 0;
    w[8] = frames;
    w[9] = 0;
    w[10] = TAB;
    pedal.expr = [Math.round(511 + 400 * Math.sin(t / 30)), null];
    tune(t * 40);
    // the account's own words, for a schema with the request ACCOUNT (the step after the tuner)
    if (schema.proto.op.account !== undefined) {
      const preLast = mem.get(ld) ?? 2150;
      pedal.account = {
        frame_typ: 6050 + Math.round(60 * r()),
        frame_lim: 7665, // (the Standard build's: firmware.ts BUILD_FIGURES)
        pre_need: 3900,
        pre_lim: 4978,
        pre_last: preLast,
        pre_most: Math.max(pedal.account.pre_most ?? 0, preLast + 300),
        late: mem.get(entries.link_late) ?? 0,
        d2_ups: 1,
        brake: 0,
        kept: 0,
      };
    }
    // the FX loop's report (word 12, bits 20-23) as the pedal makes it from the settings
    const lp = loopOf(schema);
    const qw = schema.proto.meter.quality;
    if (lp && qw !== undefined && qw < w.length) {
      const on = pedal.values[lp.on.index] !== 0;
      const isLoop = lp.aux !== undefined && pedal.values[lp.aux.index] === lp.auxLoop;
      const pos = schema.param("loop.pos");
      const after = pos ? pedal.values[pos.index] === 1 : true;
      const bits = !on ? 0 : (1 << (after ? LOOP_BITS.after : LOOP_BITS.before)) | (isLoop ? 0 : 1 << LOOP_BITS.auxNot);
      w[qw] = ((w[qw] & ~(0xf << 20)) | bits) >>> 0;
    }
    // the Room IR's report (word 12, bits 24-28) as fx_room_flags makes it: no response at the
    // place chosen, on its way for about 0.12 s when switched on or another place is chosen, then
    // it plays
    if (room && qw !== undefined && qw < w.length) {
      const on = pedal.values[room.on.index] !== 0;
      const place = pedal.values[room.ir.index];
      const [ls, rs] = roomSlots(schema, place).map((k) => pedal.big.nam[k]);
      const h = schema.proto.bank.header;
      const whole = ls[0] === room.magic && rs[0] === room.magic && ls[h + 2] === rs[h + 2];
      if (on && whole && (!roomWas.on || place !== roomWas.place)) roomSending = 3;
      roomWas = { on, place };
      const bits = !on ? 0 : !whole ? 1 << ROOM_BITS.empty : roomSending > 0 ? 1 << ROOM_BITS.sending : 1 << ROOM_BITS.plays;
      if (roomSending > 0) roomSending--;
      w[qw] = ((w[qw] & ~(0x1f << 24)) | bits) >>> 0;
    }
    // Free-space figures, without synthetic warning bits. Actual pedal reports are unchanged.
    w[11] = (((FREE_PRE >> 1) << 12) | ((FREE_POST >> 2) << 22)) >>> 0;
    // The demo illustrates the chosen quality (Auto: the best), without fake stepdowns.
    for (const q of quality) {
      const at = schema.proto.meter[q.meter];
      if (at === undefined || at >= w.length) continue;
      const asked = pedal.values[q.param.index] || q.param.max;
      w[at] = ((w[at] & ~(15 << q.shift)) | (asked << q.shift)) >>> 0;
    }
  }, 40);
  const handle = pedal.handle.bind(pedal);
  // what METERS clears when read
  pedal.handle = (report: Uint8Array) => {
    const out = handle(report);
    if (report[0] === schema.proto.frame.request && report[3] === schema.proto.op.meters) {
      const w = pedal.meterWords;
      w[0] = w[1] = w[2] = w[3] = 0;
      w[4] = (w[4] & ~CLIP_FLAG_BITS) >>> 0;
      w[6] = 0;
    }
    return out;
  };
  return { transport: new RealtimeFakeTransport(pedal), pedal, stop: () => clearInterval(timer) };
}
