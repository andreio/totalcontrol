import { toRaw, units, type Schema } from "./schema.ts";

export type RackBlock = "delay" | "reverb" | "dbl";
type Settings = Record<string, string | number | boolean>;
type Program = { name: string; description: string; settings: Settings };

// Specify values in faceplate units, not indices in a particular firmware.
// Preserve the player's tempo, trails, quality choices and inactive engines.
const delay = (name: string, description: string, settings: Settings): Program => ({
  name, description,
  settings: {
    "delay.hold": false, "delay.sync": "Off", "delay.clip": "Clean",
    "delay.mod_rate": .32, "delay.mod_depth": 0, "delay.spread": 100,
    ...Object.fromEntries(Object.entries(settings).map(([key, value]) => [`delay.${key}`, value])),
    "delay.on": true,
  },
});

const reverb = (
  name: string, description: string, engine: "Hall" | "Room" | "Plate",
  predelay: number, level: number, locut: number, hicut: number, settings: Settings,
): Program => ({
  name, description,
  settings: {
    "reverb.predelay": predelay, "reverb.level": level, "reverb.locut": locut, "reverb.hicut": hicut,
    ...Object.fromEntries(Object.entries(settings).map(([key, value]) => [`reverb_${engine.toLowerCase()}.${key}`, value])),
    "reverb.engine": engine, "reverb.on": true,
  },
});

const pitch = (name: string, description: string, settings: Settings): Program => ({
  name, description,
  settings: {
    "dbl.pitch_a": 9, "dbl.pitch_b": -9, "dbl.delay_a": 10, "dbl.delay_b": 25,
    "dbl.mix": 32, "dbl.balance": 0, "dbl.feedback": 0, "dbl.spread": 100,
    "dbl.source": "Sine", "dbl.depth": 0, "dbl.rate": .5, "dbl.locut": 100, "dbl.hicut": 8000,
    ...Object.fromEntries(Object.entries(settings).map(([key, value]) => [`dbl.${key}`, value])),
    "dbl.mode": "MicroPitch", "dbl.on": true,
  },
});

const programs: Record<RackBlock, Program[]> = {
  dbl: [
    pitch("Classic ±9", "Sharp on the left, flat on the right. Short fixed offsets for wide chords.", {}),
    pitch("Glass Chorus", "Unequal intervals with a slow sweep and a little feedback.", {
      pitch_a: 6, pitch_b: -11, delay_a: 16, delay_b: 29, depth: 23, rate: .27, feedback: 12, mix: 36,
    }),
    pitch("Double Slap", "A drifting pair of short slapbacks, tucked behind the dry note.", {
      pitch_a: 4, pitch_b: -6, delay_a: 76, delay_b: 112, source: "Drift", depth: 27, rate: .74,
      mix: 24, spread: 80, hicut: 5100,
    }),
    pitch("Falling Echo", "Two descending voices with longer delays. Dig in for more pitch movement.", {
      pitch_a: -8, pitch_b: -17, delay_a: 225, delay_b: 338, source: "Envelope", depth: 34, feedback: 37,
      mix: 26, locut: 170, hicut: 4800,
    }),
  ],
  delay: [
    delay("Circular Delay", "Left, right, centre. Feedback softens with each trip around the 888 ms loop.", {
      time: 888, fbk: 30, mix: 24, locut: 20, hicut: 20000, diffusion: 42, pattern: "Circular", mode: "Multi-tap",
    }),
    delay("Pan Delay", "Equal echoes at 376 ms right and 768 ms left. The pair repeats together.", {
      time: 768, fbk: 31, mix: 28, locut: 20, hicut: 20000, pattern: "Pan", mode: "Multi-tap",
    }),
    delay("Dotted Glass", "Dotted eighths against the quarter note, locked to your tempo.", {
      time: 500, sync: "1/4", fbk: 29, mix: 25, locut: 180, hicut: 7200, pattern: "Dotted 8th", mode: "Multi-tap",
    }),
    delay("Wide Cascade", "Eight echoes fan out across the stereo field over two beats.", {
      time: 1000, sync: "1/2", fbk: 20, mix: 18, locut: 210, hicut: 4800,
      pattern: "Eighths", mode: "Multi-tap", mod_rate: .24, mod_depth: 2,
    }),
    delay("Silk Echo", "Softly detuned, uneven stereo repeats behind a lead line.", {
      time: 340, ratio: 125, xfeed: 12, fbk: 31, mix: 24, locut: 150, hicut: 4600,
      glide: "Crossfade", mode: "Digital", mod_rate: .41, mod_depth: 5, spread: 86,
    }),
    delay("Night Shuttle", "Dark, alternating echoes at dotted eighths. Follows your tempo.", {
      time: 375, sync: "1/8D", ratio: 100, fbk: 49, mix: 24, locut: 190, hicut: 3600,
      glide: "Crossfade", mode: "Ping-pong", mod_rate: .21, mod_depth: 3,
    }),
  ],
  reverb: [
    reverb("Concert Hall", "A clear attack followed by a wide, gently moving tail.", "Hall", 32, 46, 145, 8000, {
      size: 34, decay: 2.8, lowx: 420, lowm: 1.2, highx: 5600, highm: .55, diffuse: 86,
      early: 34, late: 96, send: 32, width: 118, spin: .8, wander: 18, mod: 21,
    }),
    reverb("Dark Cathedral", "Long, warm low mids and a top end that fades early.", "Hall", 55, 43, 180, 5200, {
      size: 54, decay: 6.4, lowx: 350, lowm: 1.15, highx: 3600, highm: .35, diffuse: 94,
      early: 22, late: 100, send: 40, width: 124, spin: .4, wander: 26, mod: 25,
    }),
    reverb("Bloom Hall", "A slow entrance and a bright, modulated wash for swells.", "Hall", 84, 51, 240, 9300, {
      size: 46, decay: 4.8, lowx: 500, lowm: .85, highx: 6100, highm: .8, diffuse: 98,
      early: 12, late: 100, send: 18, width: 138, spin: 1.2, wander: 32, mod: 36,
    }),
    reverb("Silver Plate", "A dense, bright plate with a little movement for single notes.", "Plate", 21, 44, 170, 9100, {
      freeze: false, size: 48, decay: 31, diffusion: 95, locut: 65, hicut: 7400,
      in_locut: 90, in_hicut: 12500, in_diff: true, mod_speed: 12, mod_depth: 3.4, mod_shape: 50,
    }),
    reverb("Velvet Plate", "A darker plate with a longer, softer tail.", "Plate", 39, 42, 190, 5900, {
      freeze: false, size: 54, decay: 39, diffusion: 100, locut: 85, hicut: 4300,
      in_locut: 125, in_hicut: 7800, in_diff: true, mod_speed: 9, mod_depth: 5.2, mod_shape: 43,
    }),
    reverb("Live Chamber", "Close reflections with a short stereo tail for rhythm guitar.", "Room", 14, 47, 125, 7300, {
      size: 17, decay: 1.5, diffuse: 82, edamp: 8800, ldamp: 5600, boost: 34,
      boostf: 390, early: 68, late: 81, send: 42, width: 115, spin: .7, wander: 28,
    }),
    reverb("Studio Ambience", "A small room with early reflections up front and very little tail.", "Room", 4, 45, 160, 8500, {
      size: 9, decay: .5, diffuse: 65, edamp: 10500, ldamp: 6200, boost: 18,
      boostf: 300, early: 92, late: 35, send: 14, width: 105, spin: .3, wander: 9,
    }),
  ],
};

export function rackPrograms(schema: Schema, block: RackBlock) {
  return programs[block].flatMap(({ name, description, settings }) => {
    const edits: { index: number; raw: number }[] = [];
    for (const [key, value] of Object.entries(settings)) {
      const p = schema.param(key);
      // An older pedal must never receive a partial program or an unknown enum.
      if (!p || p.index >= schema.nPreset) return [];
      const raw = typeof value === "string" ? p.values.indexOf(value) : toRaw(p, Number(value));
      if (raw < p.min || raw > p.max || (typeof value !== "string" && Math.abs(units(p, raw) - Number(value)) > 1e-6)) return [];
      edits.push({ index: p.index, raw });
    }
    return [{ name, description, edits }];
  });
}

export type DelayTap = { lane: "L" | "R"; t: number; a: number };

// Nominal timing and equal-power panning from ref/fx_delay/gen_tab.py.
const patterns: Record<string, [number, number, number][]> = {
  Circular: [[292 / 888, 10 ** (-3 / 20), -1], [584 / 888, 1, 1], [1, 1, 0]],
  Pan: [[376 / 768, 1, 1], [1, 1, -1]],
  "Dotted 8th": [[.75, 1, -.5], [1, .8, .5]],
  Eighths: Array.from({ length: 8 }, (_, i) => [(i + 1) / 8, 1 - .07 * i, (-1) ** (i + 1) * (.3 + .1 * i)]),
};

export function rackTaps(pattern: string, time: number, mix: number, feedback: number, spread: number): DelayTap[] | null {
  const row = patterns[pattern];
  if (!row) return null;
  const taps: DelayTap[] = [];
  for (let lap = 0; lap < 39 && mix * feedback ** lap >= .015; lap++) {
    for (const [fraction, level, pan] of row) {
      const t = (lap + fraction) * time;
      const gain = mix * level * feedback ** lap;
      const l = gain * Math.sqrt((1 - pan) / 2);
      const r = gain * Math.sqrt((1 + pan) / 2);
      const mid = (l + r) / 2;
      if (l || spread < 1) taps.push({ lane: "L", t, a: mid + spread * (l - mid) });
      if (r || spread < 1) taps.push({ lane: "R", t, a: mid + spread * (r - mid) });
    }
  }
  return taps;
}
