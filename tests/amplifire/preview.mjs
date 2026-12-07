// Schemas of the firmware's coming steps, for looking at the pane before a pedal has them: the
// repository's src/amplifire/schema.json with the parts named in AMPLIFIRE_PREVIEW added, as
// served by the screenshot script's own vite server (vite.config.mjs) and nothing else. The
// file itself is never touched: the editor a person is running keeps the pedal's schema.
//
//   AMPLIFIRE_PREVIEW=limits,tuner,account node tests/amplifire/screens.mjs OUT_DIR
//
//   limits   sys.limits, the switch "Load limits" (On), and the POLL flag limits_off
//   tuner    the settings block tuner (schema/blocks/tuner.toml), the request TUNER (29), meter word 13
//   account  the request ACCOUNT (30) with its ten words, the "account" list, the POLL flags
//            dsp2_away and late (the load owner's names, 2026-12-03)
//   doubler  the delay's seventh mode, "Doubler", and its parameters d_voices, d_offset, d_second,
//            d_loose, d_rate, d_level, inserted in the delay block (amplifire-nam
//            schema/blocks/delay.toml, 2026-12-05); time, sync, fbk, mix, mod_rate, mod_depth and
//            hold then shown in the other six modes alone, as that file says
//   rename   the request BIG_RENAME (31, docs/protocol.md "Renaming a large record")
// Any part makes the schema's hash another one (the fake pedal reports it).

import { createHash } from "node:crypto";

/** The parts asked for, from the environment ("" for none). */
export const previewParts = (env = process.env.AMPLIFIRE_PREVIEW ?? "") =>
  env
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);

/** A parameter's 16-bit id: the first two bytes of the SHA-256 of "block.param", low byte first
 * (docs/protocol.md 7). */
function id16(key) {
  const h = createHash("sha256").update(key).digest();
  return h[0] | (h[1] << 8);
}

/** The Doubler as schema/blocks/delay.toml has it: the mode's seventh value, its six parameters
 * behind the delay's last one (every index behind them moved on), and the delay's own repeats'
 * parameters shown in the other modes alone. */
function addDoubler(j) {
  if (j.params.some((p) => p.key === "delay.d_voices")) return; // (a schema that has it: 0xde24022c on)
  const delay = j.blocks.find((b) => b.id === "delay");
  const mode = j.params.find((p) => p.key === "delay.mode");
  const at = delay.first + delay.count;
  const like = (key) => j.params.find((p) => p.key === key);
  const when = { param: "delay.mode", index: mode.index, values: [6] };
  const mk = (id, base, extra) => ({ ...like(base), id, key: `delay.${id}`, keyname: `delay.${id}`, id16: id16(`delay.${id}`), when, knob: "", running: null, ...extra });
  const added = [
    mk("d_voices", "delay.heads", { name: "Doubles", short: "Doubles", lcd: "Doubles", values: ["One", "Two"], values_short: [], parts: [], min: 0, max: 1, default: 0, tier: "main" }),
    mk("d_offset", "delay.time", { name: "Offset", short: "Offset", lcd: "Offset", unit: "ms", min: 10, max: 80, step: 1, default: 25, decimals: 0, taper: "lin", tier: "main" }),
    mk("d_second", "delay.ratio", { name: "Second offset", short: "2nd offset", lcd: "2nd off", unit: "%", min: 0, max: 120, step: 1, default: 35, decimals: 0, taper: "lin", tier: "fine" }),
    mk("d_loose", "delay.fbk", { name: "Looseness", short: "Loose", lcd: "Loose", unit: "%", min: 0, max: 100, step: 1, default: 50, decimals: 0, taper: "lin", tier: "main" }),
    mk("d_rate", "delay.mod_rate", { name: "Drift rate", short: "Drift", lcd: "Drift", unit: "Hz", min: 5, max: 1000, step: 0.01, default: 50, decimals: 2, taper: "log", tier: "fine" }),
    mk("d_level", "delay.mix", { name: "Doubles' level", short: "Dbl level", lcd: "Dbl lev", unit: "%", min: 0, max: 100, step: 1, default: 100, decimals: 0, taper: "lin", tier: "main" }),
  ];
  const n = added.length;
  for (const p of j.params) {
    if (p.index >= at) p.index += n;
    if (p.when && p.when.index >= at) p.when.index += n;
  }
  for (const b of j.blocks) {
    if (b.first >= at) b.first += n;
    if (b.when && b.when.index >= at) b.when.index += n;
  }
  added.forEach((p, i) => (p.index = at + i));
  j.params.splice(at, 0, ...added);
  delay.count += n;
  j.sizes.params += n;
  j.sizes.preset_params += n;
  mode.values = [...mode.values, "Doubler"];
  if (mode.values_short?.length) mode.values_short = [...mode.values_short, "Doubler"];
  mode.max = mode.values.length - 1;
  for (const id of ["time", "sync", "fbk", "mix", "mod_rate", "mod_depth", "hold"]) {
    like(`delay.${id}`).when = { param: "delay.mode", index: mode.index, values: [0, 1, 2, 3, 4, 5] };
  }
}

/** schema.json's text with the parts added. */
export function previewSchema(text, parts) {
  if (!parts.length) return text;
  const j = JSON.parse(text);
  j.hash = (j.hash ^ 0x50524556) >>> 0; // "PREV": not the pedal's
  if (parts.includes("doubler")) addDoubler(j);
  if (parts.includes("rename")) j.protocol.op.big_rename = 31;
  const base = j.params.find((p) => p.key === "sys.start");
  const add = (block, id, extra) =>
    j.params.push({ ...base, block, id, key: `${block}.${id}`, keyname: `${block}.${id}`, index: j.params.length, values: [], unit: "", ...extra });
  if (parts.includes("limits")) {
    add("sys", "limits", { name: "Load limits", short: "Limits", type: "switch", min: 0, max: 1, default: 1 });
    j.protocol.flag.limits_off = 8192;
  }
  if (parts.includes("tuner")) {
    const first = j.params.length;
    add("tuner", "on", { name: "On", type: "switch", min: 0, max: 1, default: 0 });
    add("tuner", "out", { name: "Outputs", type: "enum", min: 0, max: 1, default: 0, values: ["Mute", "Thru"] });
    add("tuner", "ref", { name: "Reference", short: "A4", type: "value", min: 4300, max: 4500, default: 4400, step: 0.1, decimals: 1, unit: "Hz" });
    add("tuner", "mains", { name: "Mains", type: "enum", min: 0, max: 1, default: 0, values: ["50 Hz", "60 Hz"] });
    const sys = j.blocks.find((b) => b.id === "sys");
    j.blocks.push({ ...sys, index: j.blocks.length, id: "tuner", name: "Tuner", short: "Tuner", of: "tuner", first, count: 4 });
    j.protocol.op.tuner = 29;
    j.protocol.meter.tuner = 13;
  }
  if (parts.includes("account")) {
    j.protocol.op.account = 30;
    const words = ["frame_typ", "frame_lim", "pre_need", "pre_lim", "pre_last", "pre_most", "late", "d2_ups", "brake", "kept"];
    j.protocol.account = Object.fromEntries(words.map((n, i) => [n, i]));
    j.account = ["gate", "wah", "comp", "chorus", "flanger", "drive", "preeq", "cab", "posteq", "tri", "delay", "reverb"];
    Object.assign(j.protocol.flag, { dsp2_away: 16384, late: 32768 });
  }
  return JSON.stringify(j);
}
