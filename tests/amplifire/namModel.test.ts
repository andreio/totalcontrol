// SPDX-License-Identifier: GPL-3.0-or-later
// src/amplifire/namModel.ts against what it is a port of, amplifire-nam's tools/nam_model.py
// (run through nam_ref.py next to this): NeuralAmpModelerCore's example models, and variants
// of them made here (levels missing, a name past ASCII, 44100 Hz, NaN and overflowing weights,
// odd metadata, and small documents that take every turn of what()). For each file: what()'s
// text, every model's words word for word (at the pedal's input level and two others), its
// gains, describe() of the words, and the lines main() prints; then describe() on damaged words.
//
//   node --test tests/amplifire/namModel.test.ts          (from the app's root; Node 24)
//
// AMPLIFIRE_NAM: the amplifire-nam checkout (default ~/projects/amplifire-nam). It skips, and
// says why, without it, its example models (build/ext/NeuralAmpModelerCore/example_models) or
// python3.
import { after, before, describe, test } from "node:test"
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { homedir, tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import {
  DILATION,
  FULL,
  HEAD_TAPS,
  KERNEL,
  LITE,
  MAGIC,
  NamError,
  analyseNam,
  checkWord,
  describeModelWords,
  loadNam,
  modelGains,
  modelWords,
  parseNamJson,
  split,
  weightCount,
  whatNam,
} from "../../src/amplifire/namModel.ts"
import { measureNamTiming } from "../../src/amplifire/namLatency.ts"

const HERE = dirname(fileURLToPath(import.meta.url))
const REF = join(HERE, "nam_ref.py")
const NAM_ROOT = process.env.AMPLIFIRE_NAM || join(homedir(), "projects", "amplifire-nam")
const EXAMPLES = join(NAM_ROOT, "build", "ext", "NeuralAmpModelerCore", "example_models")
const ENV = { ...process.env, AMPLIFIRE_NAM: NAM_ROOT }
const IN_DBU = [6.5, -3.25] // besides the pedal's own

// ------------------------------------------------------------------ what nam_ref.py says
interface RefDescribe {
  namerror?: string
  error?: string
  channels?: number
  words?: number
  gain_in?: string
  gain_out?: string
  name?: string
  input_level_dbu?: string | null
  loudness?: string | null
}
interface RefWords {
  in_dbu: string
  namerror?: string
  error?: string
  words?: number[]
  gains?: [string, string]
  describe?: RefDescribe
}
interface RefModel {
  load_namerror?: string
  load_error?: string
  name?: string
  channels?: number
  weights?: number
  words?: RefWords[]
}
interface RefFile {
  name: string
  json_error?: string
  what?: { text: string; found: number[] }
  what_error?: string
  models: Record<string, RefModel>
  main: string
  main_error: string | null
}
interface Ref {
  files: RefFile[]
  describe: RefDescribe[]
}

function whyNot(): string | false {
  if (!existsSync(EXAMPLES)) return `no example models at ${EXAMPLES} (build amplifire-nam, or set AMPLIFIRE_NAM)`
  const r = spawnSync("python3", ["-B", REF, "--check"], { encoding: "utf8", env: ENV })
  if (r.error) return `no python3 (${r.error.message})`
  if (r.status !== 0) return `nam_ref.py cannot run: ${r.stderr.trim()}`
  return false
}

/** a float from the hex of its 64 bits */
function f64(hex: string | null | undefined): number | null {
  if (hex === null || hex === undefined) return null
  const v = new DataView(new ArrayBuffer(8))
  v.setBigUint64(0, BigInt("0x" + hex))
  return v.getFloat64(0)
}

function sameNumber(js: number | null, py: string | null | undefined, what: string): void {
  const p = f64(py)
  assert.ok(js === null ? p === null : p !== null && Object.is(js, p), `${what}: ${js} here, ${p} in Python`)
}

function sameDescribe(words: ArrayLike<number>, py: RefDescribe | undefined, what: string): void {
  assert.ok(py, `${what}: nothing from Python`)
  if (py.namerror !== undefined || py.error !== undefined) {
    assert.ok(py.namerror !== undefined, `${what}: Python raised ${py.error}`)
    assert.throws(() => describeModelWords(words), (e) => e instanceof NamError && e.message === py.namerror, what)
    return
  }
  const d = describeModelWords(words)
  assert.equal(d.channels, py.channels, `${what}: channels`)
  assert.equal(d.words, py.words, `${what}: words`)
  assert.equal(d.name, py.name, `${what}: name`)
  sameNumber(d.gainIn, py.gain_in, `${what}: gain in`)
  sameNumber(d.gainOut, py.gain_out, `${what}: gain out`)
  sameNumber(d.inputLevelDbu, py.input_level_dbu, `${what}: input level`)
  sameNumber(d.loudness, py.loudness, `${what}: loudness`)
}

function sameWords(js: Uint32Array, py: number[], what: string): void {
  assert.equal(js.length, py.length, `${what}: the number of words`)
  const i = py.findIndex((w, k) => js[k] !== w)
  assert.equal(i, -1, `${what}: word ${i} is ${js[i]?.toString(16)} here, ${py[i]?.toString(16)} in Python`)
}

/** throws a NamError with exactly this text */
function nam(message: string) {
  return (e: unknown): boolean => {
    assert.ok(e instanceof NamError, `not a NamError: ${String(e)}`)
    assert.equal(e.message, message)
    return true
  }
}

/** Everything nam_ref.py says about one file, here. */
function compare(py: RefFile, text: string): void {
  const name = py.name
  const a = analyseNam(text, name)
  const printed = a.lines.map((l) => l + "\n").join("")
  if (py.json_error !== undefined) {
    // only the start: the JSON error's own text is not Python's
    assert.throws(() => parseNamJson(text), SyntaxError)
    assert.ok(py.main.startsWith(`${name}: not a .nam file (`), py.main)
    assert.equal(a.lines.length, 1)
    assert.ok(a.lines[0].startsWith(`${name}: not a .nam file (`), a.lines[0])
    assert.equal(a.usable, false)
    assert.deepEqual(a.problems, a.lines)
    return
  }
  const doc = parseNamJson(text)
  if (py.what_error !== undefined) {
    assert.throws(() => whatNam(doc), nam(`unexpected contents (${py.what_error})`))
  } else {
    assert.ok(py.what)
    assert.deepEqual(whatNam(doc), py.what)
  }

  for (const [cs, pm] of Object.entries(py.models)) {
    const c = Number(cs)
    const what = `${name} (${c} channels)`
    if (pm.load_namerror !== undefined) {
      assert.throws(() => loadNam(doc, name, c), nam(pm.load_namerror))
      continue
    }
    if (pm.load_error !== undefined) {
      assert.throws(() => loadNam(doc, name, c), nam(`${name}: unexpected contents (${pm.load_error})`))
      continue
    }
    const m = loadNam(doc, name, c)
    assert.equal(m.name, pm.name, `${what}: name`)
    assert.equal(m.channels, pm.channels)
    assert.equal(m.weights.length, pm.weights)
    for (const pw of pm.words ?? []) {
      const dbu = f64(pw.in_dbu) ?? NaN
      const at = `${what} at ${dbu} dBu`
      if (pw.namerror !== undefined) {
        assert.throws(() => modelWords(m, dbu), nam(pw.namerror), at)
        continue
      }
      if (pw.error !== undefined) {
        assert.throws(() => modelWords(m, dbu), nam(`unexpected contents (${pw.error})`), at)
        continue
      }
      assert.ok(pw.words && pw.gains)
      const words = modelWords(m, dbu)
      sameWords(words, pw.words, at)
      const g = modelGains(m, dbu)
      sameNumber(g.gainIn, pw.gains[0], `${at}: gain in`)
      sameNumber(g.gainOut, pw.gains[1], `${at}: gain out`)
      sameDescribe(words, pw.describe, `${at}: describe`)
    }
  }

  if (py.main_error === null) {
    assert.equal(printed, py.main)
  } else {
    // main() stopped with a traceback: what it printed until then, then the reason here
    assert.ok(printed.startsWith(py.main), `${printed} after\n${py.main}`)
    assert.ok(printed.includes(`unexpected contents (${py.main_error})`), `${printed} without ${py.main_error}`)
  }
  const usable = /^ {2}A2-(Full|Lite): usable;/
  if (py.main_error === null) assert.equal(a.models.length, py.main.split("\n").filter((l) => usable.test(l)).length)
  assert.equal(a.usable, a.models.length > 0)
  if (py.what_error !== undefined) assert.deepEqual(a.problems, a.lines)
  else assert.deepEqual(a.problems, a.lines.slice(1).filter((l) => !usable.test(l)).map((l) => l.slice(2)))
}

// ------------------------------------------------------------------ the files
interface Model {
  metadata?: Record<string, unknown> | unknown
  config: { layers: Record<string, unknown>[]; head_scale?: number; [k: string]: unknown }
  weights: unknown[]
  sample_rate?: unknown
  [k: string]: unknown
}
interface Container {
  metadata: Record<string, unknown>
  sample_rate?: unknown
  config: { submodels: { model: Model }[] }
  [k: string]: unknown
}

// JSON.stringify cannot write these; a placeholder string is swapped for them
const RAW: Record<string, string> = {
  "@NAN": "NaN",
  "@INF": "Infinity",
  "@-INF": "-Infinity",
  "@1E400": "1e400",
  "@44100.0": "44100.0",
  "@8.0": "8.0",
  "@3.0": "3.0",
  "@5.0": "5.0",
  "@KS": `[${KERNEL.map((k) => k.toFixed(1)).join(", ")}]`,
  "@ZERO": '"0"',
}
function json(x: unknown): string {
  let s = JSON.stringify(x)
  for (const [k, v] of Object.entries(RAW)) s = s.split(JSON.stringify(k)).join(v)
  return s
}

function a2Variants(a2text: string): [string, string][] {
  const A2 = JSON.parse(a2text) as Container
  const a2 = (): Container => structuredClone(A2)
  const full = (d: Container): Model => d.config.submodels[1].model
  const lite = (): Model => structuredClone(A2.config.submodels[0].model)
  const out: [string, string][] = []
  const add = (name: string, x: unknown) => out.push([name, json(x)])

  let d = a2()
  for (const md of [d.metadata, ...d.config.submodels.map((s) => s.model.metadata as Record<string, unknown>)]) {
    delete md.input_level_dbu
    delete md.loudness
  }
  add("v-A2-nolevels.nam", d)
  d = a2()
  d.metadata.name = "Ámp 🎸 Ωmega Überdrive"
  add("v-A2-name.nam", d)
  d = a2()
  for (const s of d.config.submodels) s.model.sample_rate = 44100
  add("v-A2-44100.nam", d)
  d = a2()
  for (const s of d.config.submodels) delete s.model.sample_rate
  d.sample_rate = "@44100.0"
  add("v-A2-44100f.nam", d)
  d = a2()
  Object.assign(full(d).weights, { 100: "@NAN", 101: "@INF", 102: "@-INF", 103: 1e-50, 104: 3.40282356e38, 105: 1e-45, 106: -0 })
  d.config.submodels[0].model.weights[7] = "@1E400"
  add("v-A2-nan.nam", d)
  d = a2()
  full(d).weights[5] = 1e39
  add("v-A2-overflow.nam", d)
  d = a2()
  full(d).config.layers[0].channels = "@8.0"
  add("v-A2-chfloat.nam", d)

  const L = (name: string, f: (m: Model) => void = () => {}) => {
    const m = lite()
    f(m)
    add(name, m)
  }
  const meta = (m: Model) => m.metadata as Record<string, unknown>
  L("v-lite.nam")
  L("v-lite.v2.nam")
  L("v-lite-pairs.nam", (m) => (m.metadata = [["name", "Pairs"], ["input_level_dbu", 10], "lx"]))
  L("v-lite-pairs-long.nam", (m) => (m.metadata = [[1, 2, 3]]))
  L("v-lite-pairs-int.nam", (m) => (m.metadata = [5]))
  L("v-lite-pairs-unhashable.nam", (m) => (m.metadata = [[[1], 2]]))
  L("v-lite-meta-str.nam", (m) => (m.metadata = "abc"))
  L("v-lite-meta-int.nam", (m) => (m.metadata = 7))
  L("v-lite-meta-proto.nam", (m) => (m.metadata = JSON.parse('{"__proto__": {"name": "evil"}, "name": "Proto"}')))
  L("v-lite-lvl-str.nam", (m) => (meta(m).input_level_dbu = "14"))
  L("v-lite-lvl-f32.nam", (m) => (meta(m).input_level_dbu = -6000))
  L("v-lite-lvl-pow.nam", (m) => (meta(m).input_level_dbu = -7000))
  L("v-lite-lvl-bool.nam", (m) => Object.assign(meta(m), { input_level_dbu: true, loudness: 1e6 }))
  L("v-lite-lvl-nan.nam", (m) => (meta(m).input_level_dbu = "@NAN"))
  L("v-lite-loud-zero.nam", (m) => Object.assign(meta(m), { input_level_dbu: 0, loudness: -18.005 }))
  L("v-lite-weights-str.nam", (m) => Object.assign(m.weights, { 3: " 1_0.25 ", 4: "-iNF", 5: true, 6: " 1e-3　", 7: "+.5E1" }))
  L("v-lite-weight-bad.nam", (m) => (m.weights[3] = "abc"))
  L("v-lite-weight-null.nam", (m) => (m.weights[3] = null))
  L("v-lite-name-float.nam", (m) => {
    meta(m).name = "@5.0"
    m.sample_rate = 0
  })
  L("v-lite-name-list.nam", (m) => (meta(m).name = ["a", 1, null, "a long, long name"]))
  L("v-lite-name-zoe.nam", (m) => (meta(m).name = "Zoë"))
  L("v-lite-rate-str.nam", (m) => (m.sample_rate = "48000"))
  L("v-lite-rate-nan.nam", (m) => (m.sample_rate = "@NAN"))
  L("v-lite-rate-true.nam", (m) => (m.sample_rate = true))
  L("v-lite-rate-near.nam", (m) => (m.sample_rate = 48000.5))
  L("v-lite-ch-float.nam", (m) => (m.config.layers[0].channels = "@3.0"))
  L("v-lite-headscale.nam", (m) => (m.config.head_scale = 0.5))
  L("v-lite-loose.nam", (m) => {
    const a = m.config.layers[0]
    Object.assign(a, {
      kernel_sizes: "@KS",
      activation: { type: "LeakyReLU" },
      head: { kernel_size: 16, out_channels: true, bias: 1 },
      input_size: true,
      secondary_activation: [null, 0, false, "", []],
      gating_mode: ["none"],
      layer1x1: { active: 1, groups: 1.0 },
      film: { active: 0 },
    })
  })
  out.push(["v-lite-twice.nam", json({ architecture: "SlimmableContainer", config: { submodels: [{ model: lite() }, { model: lite() }] } })])
  return out
}

/** Small documents for every turn of what(): A2-shaped with no channels, and the rest. */
function whatVariants(): [string, string][] {
  const layer = () => ({
    kernel_sizes: [...KERNEL],
    dilations: [...DILATION],
    activation: { type: "LeakyReLU", negative_slope: 0.01 },
    head: { kernel_size: 16, out_channels: 1, bias: true },
    channels: 0,
    input_size: 1,
    condition_size: 1,
    layer1x1: { active: true },
  })
  const model = (l: Record<string, unknown>, more: Record<string, unknown> = {}) => ({
    architecture: "WaveNet",
    config: { layers: [l], head: null, head_scale: 0.5 },
    weights: [0.5, 0.5],
    ...more,
  })
  const shape: [string, unknown][] = [
    ["zero", model(layer())],
    ["act-str", model({ ...layer(), activation: "LeakyReLU" })],
    ["act-slope-str", model({ ...layer(), activation: [{ type: "LeakyReLU", negative_slope: "x" }] })],
    ["act-slope-nan", model({ ...layer(), activation: [{ type: "LeakyReLU", negative_slope: "@NAN" }] })],
    ["act-other", model({ ...layer(), activation: [{ type: "LeakyReLU", negative_slope: 0.02 }] })],
    ["head-list", model({ ...layer(), head: [1] })],
    ["head-empty", model({ ...layer(), head: {} })],
    ["head-zero", model({ ...layer(), head: 0 })],
    ["head-no-bias", model({ ...layer(), head: { kernel_size: 16.0, out_channels: 1, bias: false } })],
    ["no-channels", model({ ...layer(), channels: undefined })],
    ["options", model({ ...layer(), head1x1: { active: true }, film: { active: 1 }, off: { active: false } })],
    ["options-order", model({ ...layer(), b: { active: true }, "@ZERO": { active: true } })], // "0" after "b"
    ["gating-str", model({ ...layer(), gating_mode: "none" })],
    ["gating-null", model({ ...layer(), gating_mode: null })],
    ["secondary", model({ ...layer(), secondary_activation: [null, "Tanh"] })],
    ["layer1x1-null", model({ ...layer(), layer1x1: null })],
    ["layer1x1-groups", model({ ...layer(), layer1x1: { active: true, groups: 2 } })],
    ["bottleneck-float", model({ ...layer(), bottleneck: 0.0 })],
    ["bottleneck-other", model({ ...layer(), bottleneck: 4 })],
    ["groups", model({ ...layer(), groups_input: 2 })],
    ["config-head", model(layer(), { config: { layers: [layer()], head: {}, head_scale: 0.5 } })],
    ["ch-str", model({ ...layer(), channels: "8" })],
    ["ch-list", model({ ...layer(), channels: [8] })],
    ["ch-null", model({ ...layer(), channels: null })],
    ["ch-dict", model({ ...layer(), channels: {} })],
    ["ch-half", model({ ...layer(), channels: 2.5 })],
    ["ch-true", model({ ...layer(), channels: true })],
    ["ch-nan", model({ ...layer(), channels: "@NAN" })],
    ["ch-nan-bottleneck", model({ ...layer(), channels: "@NAN", bottleneck: "@NAN" })],
    ["ch-three", model({ ...layer(), channels: 3 })],
    ["weights-str", model(layer(), { weights: "ab" })],
    ["weights-dict", model(layer(), { weights: { a: 1, b: 2 } })],
    ["weights-one", model(layer(), { weights: [0.5] })],
    ["weights-none", model(layer(), { weights: undefined })],
    ["headscale-str", model(layer(), { config: { layers: [layer()], head: null, head_scale: "x" } })],
    ["headscale-off", model(layer(), { config: { layers: [layer()], head: null, head_scale: 0.25 } })],
    ["ks-floats", model({ ...layer(), kernel_sizes: "@KS" })],
  ]
  const raw: [string, string][] = [
    ["no-config", '{"architecture": "WaveNet"}'],
    ["config-list", '{"architecture": "WaveNet", "config": []}'],
    ["config-str", '{"architecture": "WaveNet", "config": "x"}'],
    ["config-int", '{"architecture": "WaveNet", "config": 5}'],
    ["layers-int", '{"architecture": "WaveNet", "config": {"layers": 5}}'],
    ["layers-many", '{"architecture": "WaveNet", "config": {"layers": [{"channels": 4.0}, {"channels": "x\\u00e9\'"}, {}, {"channels": [1, null, true, 1e-5, "a\\"b\'"]}]}}'],
    ["layers-none", '{"architecture": "WaveNet", "config": {"layers": []}}'],
    ["layers-dict1", '{"architecture": "WaveNet", "config": {"layers": {"a": 1}}}'],
    ["layers-dict2", '{"architecture": "WaveNet", "config": {"layers": {"a": 1, "b": 2}}}'],
    ["layers-str2", '{"architecture": "WaveNet", "config": {"layers": "ab"}}'],
    ["layers-str1", '{"architecture": "WaveNet", "config": {"layers": "a"}}'],
    ["layers-list", '{"architecture": "WaveNet", "config": {"layers": [[1]]}}'],
    [
      "kernels-repr",
      '{"architecture": "WaveNet", "config": {"layers": [{"kernel_sizes": [6.0, 3, -0.0, -0, 1e16, 1.5e300, NaN, -Infinity, 0.0001, 0.00001, 123456789.125, 1e22, 1234567890123456.0, 1e-7, "\\u0007\\ud800\\u00a0\\u200b\\u00ad\\u0085 \\t\\n\\r\\\\", "it\'s", {"k": [true, false, null]}], "dilations": {"x": 1, "y": 2}}]}}',
    ],
    ["kernel-str", '{"architecture": "WaveNet", "config": {"layers": [{"kernel_size": "abc"}]}}'],
    ["dilations-null", '{"architecture": "WaveNet", "config": {"layers": [{"kernel_size": 6, "dilations": null}]}}'],
    ["dilations-str", '{"architecture": "WaveNet", "config": {"layers": [{"kernel_size": 6, "dilations": "ab\\ud83c\\udfb8"}]}}'],
    ["container-mixed", '{"architecture": "SlimmableContainer", "config": {"submodels": [{"model": {"architecture": "LSTM"}}, {"max_value": 1}, {"model": {"architecture": ["x"]}}]}}'],
    ["container-empty", '{"architecture": "SlimmableContainer"}'],
    ["container-int", '{"architecture": "SlimmableContainer", "config": {"submodels": [5]}}'],
    ["container-null", '{"architecture": "SlimmableContainer", "config": {"submodels": null}}'],
    ["container-config-list", '{"architecture": "SlimmableContainer", "config": []}'],
    ["container-model-list", '{"architecture": "SlimmableContainer", "config": {"submodels": [{"model": [1]}]}}'],
    ["container-keys", '{"architecture": "SlimmableContainer", "config": {"submodels": {"model": 1}}}'],
    ["top-list", "[]"],
    ["top-int", "  5 "],
    ["top-nan", "[NaN]"],
    ["arch-dict", '{"architecture": {"b": 1, "1": [1.5, "q", {"__proto__": null}], "0": -0.0}}'],
    ["arch-twice", '{"architecture": "LSTM", "architecture": "GRU"}'],
    ["arch-none", "{}"],
    ["arch-inf", '{"architecture": 1e400}'],
    ["arch-ints", '{"architecture": [-0, 0, 7, -12, 100000000000000000000]}'],
    ["arch-escapes", '{"architecture": "tab\\there \\u00e9 \\ud83c\\udfb8"}'],
    ["bad-open", "{"],
    ["bad-empty", ""],
    ["bad-bom", '﻿{"architecture": "LSTM"}'],
    ["bad-comma", "[1,]"],
    ["bad-colon", '{"a" 1}'],
    ["bad-point", "[1.]"],
    ["bad-zero", "01"],
    ["bad-escape", '["\\x"]'],
    ["bad-null", "nul"],
    ["bad-control", '["a\tb"]'],
    ["bad-extra", "{} {}"],
  ]
  return [
    ...shape.map(([n, x]): [string, string] => [`v-shape-${n}.nam`, json(x)]),
    ...raw.map(([n, t]): [string, string] => [`v-doc-${n}.nam`, t]),
  ]
}

/** Words for describe(): a 14-word "model" and damaged ones. */
function describeCases(): number[][] {
  const base = [MAGIC, 3, 14, 0x3fc00000, 0x3f000000, 0x41324520, 0xc3a91f20, 0x1c1d2020, 0x41600000, 0xc1c00000, 3, 0, 0x3c23d70a]
  const checked = (ws: number[]) => [...ws, checkWord(ws)]
  const set = (changes: Record<number, number>) => {
    const ws = [...base]
    for (const [k, v] of Object.entries(changes)) ws[Number(k)] = v
    return ws
  }
  const broken = checked(base)
  broken[broken.length - 1] ^= 1
  return [
    checked(base),
    checked(set({ 10: 1 })),
    checked(set({ 10: 2 })),
    checked(set({ 10: 0 })),
    checked(set({ 10: 0xfffffffc })),
    checked(set({ 5: 0x20202020, 6: 0x20202020, 7: 0x20202020 })),
    checked(set({ 3: 0x7fc00000, 4: 0xff800000, 8: 0x00000001, 9: 0x80000000 })),
    checked(set({ 7: 0x7f090a0d })),
    checked(set({ 5: 0xffffffff, 6: 0x80000000, 7: 0x0000007f })),
    broken,
    checked(set({ 2: 15 })),
    checked([...set({ 2: 15 }), 0x12345678]),
    checked(base.slice(0, 12)),
    checked(set({ 0: 0 })),
    [],
  ]
}

// ------------------------------------------------------------------ the tests
test("A2-Full: a delayed, inverted tap has the same onset and peak, without a bias transient", () => {
  const weights = new Float64Array(weightCount(FULL))
  const { layers, head, hbias, scale } = split(FULL)
  // Rechannel input to the last channel; read it one 17-sample dilation in the past.
  const layer = layers[3]
  weights[FULL - 1] = 1
  weights[layer.conv + FULL * layer.k - 2] = 1
  weights[layer.bias] = 3
  weights[head + HEAD_TAPS - 1] = -1
  weights[hbias] = 4
  weights[scale] = 1
  const { initial, onset, peak, response } = measureNamTiming({ weights, channels: FULL, gainIn: 2, gainOut: 0.5 })
  assert.equal(initial, 17)
  assert.equal(onset, 17)
  assert.equal(peak, 17)
  assert.equal(response[17], -0.5)
  assert.equal(response.filter(Boolean).length, 1)
})

test("A2-Lite: an early response with a late peak is not a delayed start", () => {
  const weights = new Float64Array(weightCount(LITE))
  const { layers, head, scale } = split(LITE)
  weights[layers[0].mixin] = 1
  weights[head + HEAD_TAPS - 1] = 0.04 // below 5%
  weights[head + HEAD_TAPS - 2] = 0.06
  weights[head] = -1
  weights[scale] = 1
  const { initial, onset, peak } = measureNamTiming({ weights, channels: LITE, gainIn: 1, gainOut: 1 })
  assert.equal(initial, 0)
  assert.equal(onset, 1)
  assert.equal(peak, 15)
})

test("an unmeasurable model produces no response times", () => {
  const weights = new Float64Array(weightCount(LITE))
  const probe = { weights, channels: LITE, gainIn: 1, gainOut: 1 }
  assert.throws(() => measureNamTiming(probe), /too quiet/)
  weights[0] = NaN
  assert.throws(() => measureNamTiming(probe), /invalid response/)
})

const skip = whyNot()
if (skip) console.log(`# namModel: skipped: ${skip}`)

describe("namModel.ts against nam_model.py", { skip }, () => {
  const texts = new Map<string, { path: string; text: string }>()
  let tmp = ""
  let ref: Ref = { files: [], describe: [] }
  const refs = new Map<string, RefFile>()
  const DESCRIBE = skip ? [] : describeCases()

  if (!skip) {
    tmp = mkdtempSync(join(tmpdir(), "nam-model-test-"))
    for (const f of readdirSync(EXAMPLES).filter((f) => f.endsWith(".nam")).sort()) {
      texts.set(f, { path: join(EXAMPLES, f), text: readFileSync(join(EXAMPLES, f), "utf8") })
    }
    const a2 = texts.get("A2.nam")
    assert.ok(a2, "no A2.nam among the example models")
    for (const [name, text] of [...a2Variants(a2.text), ...whatVariants()]) {
      assert.ok(!texts.has(name), name)
      texts.set(name, { path: join(tmp, name), text })
      writeFileSync(join(tmp, name), text)
    }
  }

  before(() => {
    writeFileSync(join(tmp, "describe.json"), JSON.stringify(DESCRIBE))
    const args = [...IN_DBU.flatMap((x) => ["--in-dbu", String(x)]), "--describe", join(tmp, "describe.json")]
    const r = spawnSync("python3", ["-B", REF, ...args, ...[...texts.values()].map((t) => t.path)], {
      encoding: "utf8",
      env: ENV,
      maxBuffer: 1 << 28,
    })
    assert.equal(r.status, 0, `nam_ref.py: ${r.stderr}`)
    ref = JSON.parse(r.stdout) as Ref
    for (const f of ref.files) refs.set(f.name, f)
  })
  after(() => {
    if (tmp) rmSync(tmp, { recursive: true, force: true })
  })

  for (const [name, { text }] of texts) {
    test(name, () => {
      const py = refs.get(name)
      assert.ok(py, `nam_ref.py said nothing about ${name}`)
      compare(py, text)
    })
  }

  test("the reference is what it should be", () => {
    // what the comparisons above stand on, so that an empty or wrong reference cannot pass them
    const a2 = refs.get("A2.nam")
    assert.ok(a2?.what)
    assert.deepEqual(a2.what, { text: "SlimmableContainer of A2-Lite, A2-Full", found: [LITE, FULL] })
    assert.equal(a2.models[FULL].words?.[0].words?.length, 12088)
    assert.equal(a2.models[LITE].words?.[0].words?.length, 1886)
    assert.equal(ref.describe.length, DESCRIBE.length)
    const lines = (n: string) => analyseNam(texts.get(n)?.text ?? "", n).lines
    assert.deepEqual(lines("A2.nam"), a2.main.trimEnd().split("\n"))
    const nolevels = analyseNam(texts.get("v-A2-nolevels.nam")?.text ?? "", "v-A2-nolevels.nam")
    assert.equal(nolevels.models.length, 2)
    for (const m of nolevels.models) {
      assert.deepEqual([m.inputLevelDbu, m.loudness, m.gainIn, m.gainOut], [null, null, 1, 1])
    }
    const w = modelWords(loadNam(parseNamJson(texts.get("v-A2-nolevels.nam")?.text ?? ""), "v-A2-nolevels.nam", FULL))
    assert.deepEqual([w[3], w[4], w[8], w[9], w[10]], [0x3f800000, 0x3f800000, 0, 0, 0])
    const named = loadNam(parseNamJson(texts.get("v-A2-name.nam")?.text ?? ""), "v-A2-name.nam", LITE)
    assert.equal(describeModelWords(modelWords(named)).name, "?mp ? ?mega")
    assert.deepEqual(analyseNam(texts.get("v-A2-44100.nam")?.text ?? "", "v-A2-44100.nam").problems, [
      "v-A2-44100.nam: made for 44100 Hz; the pedal runs at 48000",
      "v-A2-44100.nam: made for 44100 Hz; the pedal runs at 48000",
    ])
    assert.match(lines("v-A2-44100f.nam")[1], /made for 44100\.0 Hz/)
    assert.equal(lines("v-shape-options-order.nam")[0], "v-shape-options-order.nam: WaveNet, not A2: options the kernels do not have (b, 0)")
  })

  test("another input level", () => {
    const a2 = loadNam(parseNamJson(texts.get("A2.nam")?.text ?? ""), "A2.nam", FULL)
    const at12 = modelWords(a2)
    const at6 = modelWords(a2, 6.5)
    assert.notEqual(at12[3], at6[3]) // the input gain
    assert.deepEqual([...at12.subarray(4, -1)], [...at6.subarray(4, -1)])
    const py = refs.get("A2.nam")?.models[FULL].words?.find((w) => f64(w.in_dbu) === 6.5)
    assert.ok(py?.words)
    sameWords(at6, py.words, "A2-Full at 6.5 dBu")
  })

  test("describe(): damaged and odd words", () => {
    assert.equal(ref.describe.length, DESCRIBE.length)
    DESCRIBE.forEach((ws, i) => sameDescribe(ws, ref.describe[i], `case ${i}`))
    assert.throws(() => describeModelWords(DESCRIBE[9]), nam("a damaged model: its length or its check word is wrong"))
    assert.throws(() => describeModelWords(DESCRIBE[10]), nam("a damaged model: its length or its check word is wrong"))
    assert.throws(() => describeModelWords([]), nam("not a model in this format"))
  })

  test("modelWords() takes little time", (t) => {
    const m = loadNam(parseNamJson(texts.get("A2.nam")?.text ?? ""), "A2.nam", FULL)
    let t0 = performance.now()
    modelWords(m)
    const first = performance.now() - t0
    t0 = performance.now()
    for (let i = 0; i < 20; i++) modelWords(m)
    const then = (performance.now() - t0) / 20
    t.diagnostic(`modelWords(A2-Full): ${first.toFixed(2)} ms the first time, then ${then.toFixed(2)} ms`)
    assert.ok(then < 50, `${then} ms`)
  })
})
