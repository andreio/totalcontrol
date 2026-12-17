import type { Schema, SchemaBlock } from "../../amplifire/schema.ts";

type Case = "stomp" | "compact" | "round" | "wah" | "rack" | "console" | "wood" | "tape" | "cabinet" | "guitar" | "head";
type Cap = "fluted" | "ivory" | "silver" | "bakelite" | "console" | "brass";
type Emblem = "wing" | "crown" | "teeth" | "triangle" | "rays" | "wave" | "phase" | "reels" | "spring" | "space" | "patch" | "pickup" | "vents" | "drop";

function face(id: string, chassis: Case, title: string, legend: string, paint: string, ink: string, accent: string, cap: Cap, emblem: Emblem) {
  return { id, chassis, title, legend, paint, ink, accent, cap, emblem };
}

export type Hardware = ReturnType<typeof face>;
const light = "#fff5dc";
const dark = "#211f1c";

// Look up names, not enum ordinals: a pedal with an older schema may offer a different subset.
const drives: Record<string, Hardware> = {
  Klon: face("klon", "stomp", "Klon", "Overdrive", "#c99c55", "#382215", "#75341f", "bakelite", "wing"),
  TubeScreamer: face("ts", "compact", "Tube Screamer", "Overdrive", "#419e4c", "#101d13", "#fff2ce", "fluted", "wave"),
  "King of Tone": face("kot", "stomp", "King of Tone", "Overdrive", "#593465", "#ffe3a1", "#e8ae51", "brass", "crown"),
  RAT: face("rat", "stomp", "RAT", "Distortion", "#242425", "#faf7e4", "#f5edc9", "fluted", "teeth"),
  "DS-1": face("ds1", "compact", "Distortion", "DS-1", "#f37a29", dark, "#70290e", "fluted", "rays"),
  "SD-1": face("sd1", "compact", "Overdrive", "SD-1", "#f4c337", dark, "#854411", "fluted", "wave"),
  "Big Muff": face("muff", "stomp", "Big Muff", "Sustain • Fuzz", "#d1cfc6", dark, "#a3251f", "bakelite", "triangle"),
  "Fuzz Face": face("fuzz", "round", "Fuzz Face", "Silicon", "#396d94", light, "#c8dbeb", "fluted", "rays"),
  "Fuzz Face Ge": face("fuzz-ge", "round", "Fuzz Face", "Germanium", "#a7332c", light, "#f3b47d", "ivory", "rays"),
  Rangemaster: face("range", "stomp", "Rangemaster", "Treble booster", "#c4c8bb", "#202825", "#8e3023", "bakelite", "rays"),
  "Distortion+": face("distplus", "stomp", "Distortion +", "Hard clipping", "#eab64a", dark, "#6f3719", "fluted", "phase"),
  "FZ-1": face("fz1", "stomp", "Fuzz Tone", "FZ-1", "#3b362e", "#f7d596", "#df8755", "silver", "rays"),
};

const wahs: Record<string, Hardware> = {
  "Cry Baby": face("cry", "wah", "Cry Baby", "Wah • Wah", "#343433", light, "#ebd29f", "silver", "vents"),
  "Vox V847": face("v847", "wah", "V847", "Vox • Wah", "#39312b", "#f2d995", "#cca969", "ivory", "vents"),
  Jen: face("jen", "wah", "Jen", "Wah • Wah", "#4e5962", light, "#f9b066", "silver", "vents"),
  Colorsound: face("color", "wah", "Colorsound", "Wah • Wah", "#d66c33", dark, "#612917", "fluted", "wave"),
  Dallas: face("dallas", "wah", "Dallas", "Wah • Wah", "#5c3b31", light, "#efc07c", "brass", "vents"),
  Foxx: face("foxx", "wah", "Foxx", "Wah • Wah", "#693b72", light, "#f7bc79", "ivory", "wave"),
};

const compressors: Record<string, Hardware> = {
  Dyna: face("dyna", "stomp", "Dyna", "Compressor", "#b63430", light, "#ffc985", "fluted", "phase"),
  Opto: face("opto", "rack", "Opto", "Leveling amplifier", "#d9d3bf", "#2d302f", "#8b392c", "bakelite", "vents"),
  VCA: face("vca", "rack", "VCA", "Compressor", "#363b41", "#f3f1e9", "#78d7ae", "console", "vents"),
  FET: face("fet", "rack", "FET", "Peak limiter", "#202326", light, "#a6cbee", "silver", "vents"),
};

const delays: Record<string, Hardware> = {
  Digital: face("digital", "rack", "Digital Delay", "Digital memory", "#303640", light, "#86e5cf", "silver", "vents"),
  Analog: face("analog", "compact", "Analog Delay", "Bucket brigade", "#89344a", light, "#f7c6ae", "ivory", "wave"),
  Tape: face("tape", "tape", "Tape Echo", "Magnetic delay", "#244b41", "#f5ecd5", "#efba64", "ivory", "reels"),
  "Ping-pong": face("ping", "rack", "Ping Pong", "Stereo delay", "#36485e", light, "#a8dffa", "silver", "patch"),
  "Multi-tap": face("multi", "rack", "Multi Tap", "Programmable delay", "#272937", light, "#f1a058", "console", "space"),
  Reverse: face("reverse", "rack", "Reverse", "Reverse delay", "#514459", light, "#eeb2ca", "ivory", "phase"),
  Doubler: face("double", "rack", "Doubler", "Double tracking", "#364753", light, "#9ddadf", "silver", "wave"),
};

const reverbs: Record<string, Hardware> = {
  Plate: face("plate", "rack", "Plate", "Plate reverb", "#9ba5a5", "#17242a", "#7e241f", "bakelite", "rays"),
  Hall: face("hall", "rack", "Concert Hall", "Digital reverb", "#304665", light, "#95e4fc", "ivory", "space"),
  Room: face("room", "rack", "Room", "Early / Late", "#493d45", light, "#f4b778", "console", "space"),
  Spring: face("spring", "wood", "Spring", "Reverb tank", "#653e29", light, "#f4c069", "ivory", "spring"),
};

const blocks: Record<string, Hardware> = {
  drop: face("drop", "stomp", "Drop", "Polyphonic drop tune", "#a3242a", light, "#ffd38f", "silver", "drop"),
  gate: face("gate", "rack", "Noise Gate", "Dynamics", "#363f43", light, "#91e9bd", "console", "vents"),
  chorus: face("chorus", "stomp", "Chorus", "Clean", "#284e78", light, "#addaff", "silver", "wave"),
  flanger: face("dual", "compact", "Flanger", "Dual", "#9469a1", "#171222", "#431651", "fluted", "phase"),
  mod: face("tremolo", "stomp", "Tremolo", "Amplitude", "#194c43", light, "#f8c876", "ivory", "wave"),
  preeq: face("pre", "console", "Pre EQ", "Input equalizer", "#384656", light, "#90d7f8", "console", "vents"),
  posteq: face("post", "console", "Post EQ", "Output equalizer", "#343735", light, "#fac17d", "console", "vents"),
  nam: face("capture", "head", "NAM", "Amp capture", "#6c3028", light, "#efbe81", "brass", "vents"),
  cab: face("cab", "cabinet", "Cabinet", "Speaker response", "#39332d", light, "#dfbd83", "brass", "vents"),
  loop: face("loop", "rack", "FX Loop", "Send / Return", "#37403e", light, "#e7ae70", "silver", "patch"),
  room: face("ir", "rack", "Room IR", "Impulse response", "#284649", light, "#8ae6cf", "silver", "space"),
  tri: face("tri", "rack", "Tri Chorus", "Three voices", "#30333a", light, "#f1ba77", "ivory", "wave"),
  dbl: delays.Doubler,
  exp: face("exp", "console", "Expression", "Control matrix", "#333d43", light, "#95dcbc", "console", "patch"),
  gtr: face("guitar", "guitar", "Guitar", "Volume", "#673524", light, "#fac672", "brass", "pickup"),
  out: face("out", "console", "Output", "Master section", "#35383a", light, "#9addd2", "silver", "vents"),
};

const variants: Record<string, Record<string, Hardware>> = {
  drive: drives, wah: wahs, comp: compressors, delay: delays, reverb: reverbs,
  chorus: { "CE-2": face("ce2", "compact", "Chorus", "CE-2", "#88cfe2", "#152e43", "#154868", "fluted", "wave") },
  flanger: {
    Intense: face("intense", "stomp", "Flanger", "Intense", "#363333", light, "#ffac61", "ivory", "phase"),
    Mistress: face("mistress", "stomp", "Mistress", "Flanger", "#c6c8c3", "#163c33", "#087049", "bakelite", "wave"),
  },
  mod: {
    Harmonic: face("harmonic", "wood", "Harmonic", "Vibrato", "#70452e", light, "#f2cd93", "ivory", "wave"),
    Phaser: face("phaser", "stomp", "Phase", "Phaser", "#ef822a", dark, "#66331b", "fluted", "phase"),
    "Uni-Vibe": face("vibe", "stomp", "Uni-Vibe", "Chorus / Vibrato", "#2c2927", light, "#df9859", "silver", "phase"),
  },
  tri: { Rotary: face("rotary", "wood", "Rotary", "Horn / Drum", "#483126", light, "#ecc17c", "bakelite", "vents") },
  dbl: { MicroPitch: face("pitch", "rack", "MicroPitch", "Dual pitch shift", "#24272a", light, "#feae54", "console", "patch") },
};

const details: Record<string, string[]> = {
  muff: ["drive_muff.type"], kot: ["drive_kot.mode"], rat: ["drive_rat.diode"], ts: ["drive_ts.diode"],
  fz1: ["drive_fz1.curve"], tremolo: ["mod.shape"], phaser: ["mod.stages"],
  loop: ["loop.pos"], cab: ["cab.mode"], guitar: ["gtr.pickup"], multi: ["delay.pattern"],
  pitch: ["dbl.source"], double: ["dbl.voices"], tri: ["tri.mode"], rotary: ["tri.rt_speed"],
};

export function hardwareFor(block: SchemaBlock, model?: string): Hardware {
  const variant = model && variants[block.id]?.[model];
  return variant || blocks[block.id] || face(block.id, "rack", model || block.name, block.name, "#343c3e", light, "#eac28b", "silver", "vents");
}

export function panelFor(schema: Schema, block: SchemaBlock, values: ArrayLike<number>) {
  const choice = (key: string) => {
    const p = schema.param(key);
    return p?.values[values[p.index]];
  };
  const panel = hardwareFor(block, block.mode ? choice(block.mode) : undefined);
  const selectors = panel.chassis === "wah" ? ["wah.mode", "wah.voice"] : details[panel.id] ?? [];
  const value = selectors.map(choice).filter(Boolean).join(" · ");
  const detail = value && (panel.id === "phaser" ? `${value} stages` : panel.id === "double" ? `${value} ${value === "One" ? "voice" : "voices"}` : value);
  return { panel, detail };
}
