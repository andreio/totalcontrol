#!/usr/bin/env node
// Makes tests/amplifire/eq_ref.json, what eq.test.ts holds src/amplifire/eq.ts against: the
// responses of the pedal's equalisers for a spread of settings, computed by eq_ref.c from
// the firmware's C twins (~/projects/amplifire-nam/ref, built with the project's own maths,
// as its tests build them), and the amp's tone table read from src/dsp1/fx_nam.asm.
//
//   node tests/amplifire/eq_ref.mjs
//
// Needs cc and the firmware's repository (AMPLIFIRE_NAM, default ~/projects/amplifire-nam).
// Run it again when the firmware's equalisers or their parameters change. The settings are
// drawn with a fixed seed, so the same sources give the same file.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const repo = process.env.AMPLIFIRE_NAM || join(homedir(), "projects", "amplifire-nam");
const ref = join(repo, "ref");
const schema = JSON.parse(readFileSync(join(here, "../../src/amplifire/schema.json"), "utf8"));

const work = mkdtempSync(join(tmpdir(), "eq-ref-"));
const exe = join(work, "eq_ref");
execFileSync("cc", [
  "-std=c99", "-O2", "-ffp-contract=off", "-fno-fast-math", "-DFXLIB_USE_MATH_REF=1",
  "-I", join(ref, "common"), "-I", join(ref, "fx_eq"), "-I", join(ref, "fx_cab"),
  join(here, "eq_ref.c"),
  ...readdirSync(join(ref, "common")).filter((f) => f.endsWith(".c")).sort().map((f) => join(ref, "common", f)),
  "-lm", "-o", exe,
], { stdio: "inherit" });

// 20 Hz to 20 kHz, twelve a decade, and three more up to the Nyquist frequency
const freqs = [];
for (let i = 0; i <= 36; i++) freqs.push(Number((20 * 10 ** (i / 12)).toPrecision(6)));
freqs.push(21000, 22500, 23800);

let seed = 0x2f6e2b1;
const rnd = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32);
const pick = (p) => {
  const r = rnd();
  if (r < 0.12) return p.min;
  if (r < 0.24) return p.max;
  // spread a log parameter over its travel as a knob would
  const x = rnd();
  const v = p.taper === "log" && p.min > 0 ? p.min * (p.max / p.min) ** x : p.min + x * (p.max - p.min);
  return Math.min(p.max, Math.max(p.min, Math.round(v)));
};

const BLOCKS = { preeq: "pre", posteq: "post", cab: "cab" };
const cases = [];
// what a raw value of each parameter used stands for: the test holds the schema to it
const steps = {};
const script = [`f ${freqs.join(" ")}`];
const add = (block, set) => {
  script.push(`eq ${BLOCKS[block]}`);
  for (const [id, raw] of Object.entries(set)) {
    const key = `${block}.${id}`;
    steps[key] = schema.params.find((p) => p.key === key).step;
    script.push(`p ${id} ${raw} ${steps[key]}`);
  }
  script.push("run");
  cases.push({ block, set });
};
for (const block of Object.keys(BLOCKS)) {
  const params = schema.params.filter((p) => p.block === block && /(_(freq|gain|q|slope)|^level)$/.test(p.id));
  const bands = [...new Set(params.map((p) => p.id.split("_")[0]).filter((b) => b !== "level"))];
  add(block, {});
  // every band alone: its ends, and what lies between
  for (const band of bands) {
    const own = params.filter((p) => p.id.startsWith(band + "_"));
    const slope = own.find((p) => p.id.endsWith("_slope"));
    const n = slope ? slope.max * 3 : 14;
    for (let i = 0; i < n; i++) {
      const set = {};
      for (const p of own) set[p.id] = pick(p);
      if (slope) set[slope.id] = 1 + (i % slope.max);
      add(block, set);
    }
  }
  // everything at once
  for (let i = 0; i < 24; i++) {
    const set = {};
    for (const p of params) set[p.id] = pick(p);
    add(block, set);
  }
}

// the amp's tone section: its table in the firmware's source, and the plain designs for it
const asm = readFileSync(join(repo, "src/dsp1/fx_nam.asm"), "utf8");
const TYPES = { FXLIB_EQ_BELL: ["bell", 6], FXLIB_EQ_LS: ["lowshelf", 7], FXLIB_EQ_HS: ["highshelf", 8] };
const table = [...asm.slice(asm.indexOf("fx_nam_ts_b:")).matchAll(/\.float ([-\d.]+), ([-\d.]+), ([-\d.]+), ([-\d.]+), ([-\d.]+), ([-\d.]+)\s*\n\s*\.word (FXLIB_EQ_\w+), P_NAM_(\w+)/g)]
  .slice(0, 4)
  .map((m) => ({ param: `nam.${m[8].toLowerCase()}`, type: TYPES[m[7]][0], freq: Number(m[4]), q: Number(m[5]), qCut: Number(m[6]), db: Number(m[3]) }));
const centre = Number(/\.equ FX_NAM_TS_MID,\s*(\d+)/.exec(asm)[1]);
if (table.length !== 4) throw new Error("fx_nam.asm: the tone table fx_nam_ts_b was not found");
const toneCases = [];
const knobs = table.map((b) => schema.params.find((p) => p.key === b.param));
for (let i = 0; i < 40; i++) {
  const raw = knobs.map((p, k) => (i < 8 ? (k === i >> 1 ? (i & 1 ? p.max : p.min) : centre) : pick(p)));
  raw.forEach((r, k) => {
    const gain = (r - centre) * table[k].db;
    if (gain !== 0) script.push(`svf ${Object.values(TYPES).find((t) => t[0] === table[k].type)[1]} ${table[k].freq} ${gain > 0 ? table[k].q : table[k].qCut} ${gain}`);
  });
  script.push("tone");
  toneCases.push({ raw });
}

const lines = execFileSync(exe, { input: script.join("\n") + "\n", encoding: "utf8", maxBuffer: 1 << 26 }).trim().split("\n");
rmSync(work, { recursive: true, force: true });
if (lines.length !== cases.length + toneCases.length) throw new Error(`${lines.length} responses for ${cases.length + toneCases.length} cases`);
const db = (line) => line.split(" ").slice(1).map(Number);
cases.forEach((c, i) => (c.db = db(lines[i])));
toneCases.forEach((c, i) => (c.db = db(lines[cases.length + i])));

const out = {
  about: "Made by tests/amplifire/eq_ref.mjs from the firmware's C twins (ref/fx_eq, ref/fx_cab, ref/common) and src/dsp1/fx_nam.asm; do not edit.",
  steps,
  freqs,
  cases,
  tone: { centre, table, cases: toneCases },
};
const one = (x) => JSON.stringify(x);
const text =
  `{\n"about": ${one(out.about)},\n"steps": ${one(steps)},\n"freqs": ${one(freqs)},\n"cases": [\n` +
  cases.map(one).join(",\n") +
  `\n],\n"tone": {"centre": ${centre}, "table": ${one(table)}, "cases": [\n` +
  toneCases.map(one).join(",\n") +
  "\n]}\n}\n";
writeFileSync(join(here, "eq_ref.json"), text);
console.log(`${join(here, "eq_ref.json")}: ${cases.length} equaliser settings, ${toneCases.length} of the amp's tone section, ${freqs.length} frequencies`);
