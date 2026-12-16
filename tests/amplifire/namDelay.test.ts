// SPDX-License-Identifier: GPL-3.0-or-later
// How late a NAM capture's sound comes (src/amplifire/namLatency.ts) and the head re-fit that
// shortens it (src/amplifire/namRefit.ts).
//
// Against the investigation's prototypes (amplifire-nam-15-nam, build/work/silence: nam_delay.py
// and align.py): their figures for some of the owner's captures are in nam_delay_ref.json, made
// by nam_delay_ref.py next to this file, the re-fit's on the editor's own synthetic signals.
// Those captures are not in this repository: that part reads them from NAMS (default
// ~/projects/amplifire-nam-15-nam/build/nams) and skips, saying why, without them. The rest runs
// on small synthetic models made here.
//
//   node --test tests/amplifire/namDelay.test.ts          (from the app's root; Node 24)
import { describe, test } from "node:test"
import assert from "node:assert/strict"
import { existsSync, readFileSync } from "node:fs"
import { homedir } from "node:os"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { decodeHead } from "../../src/amplifire/models.ts"
import { FULL, HEAD_TAPS, LITE, analyseNam, checkWord, describeModelWords, modelWords, split, weightCount } from "../../src/amplifire/namModel.ts"
import { A2Run, builtInDelay, delayKind, measureNamTiming, minPhase } from "../../src/amplifire/namLatency.ts"
import { DMAX, LIMIT_DB, accumulate, markShift, refitNam, shiftOf } from "../../src/amplifire/namRefit.ts"

const HERE = dirname(fileURLToPath(import.meta.url))
const NAMS = process.env.NAMS || join(homedir(), "projects", "amplifire-nam-15-nam", "build", "nams")

/** A small random number generator, the same every run. */
function lcg(seed: number) {
  let st = seed >>> 0
  return () => {
    st = (Math.imul(st, 1664525) + 1013904223) >>> 0
    return st / 4294967296 - 0.5
  }
}

/** An A2 model of random weights whose head leaves its newest `quiet` taps empty: its delay sits
 * in the head, so a head moved by up to `quiet` samples is exact. */
function headDelayed(c: number, quiet: number): Float64Array {
  const r = lcg(12345)
  const w = new Float64Array(weightCount(c))
  const s = split(c)
  for (let i = 0; i < c; i++) w[s.rech + i] = 1 + r()
  for (const la of s.layers) {
    for (let i = 0; i < c * c * la.k; i++) w[la.conv + i] = 0.3 * r()
    for (let i = 0; i < c; i++) {
      w[la.bias + i] = 0.1 * r()
      w[la.mixin + i] = r()
      w[la.b1 + i] = 0.04 * r()
    }
    for (let i = 0; i < c * c; i++) w[la.w1 + i] = 0.6 * r()
  }
  for (let j = 0; j < c; j++) for (let t = 0; t < HEAD_TAPS - quiet; t++) w[s.head + j * HEAD_TAPS + t] = 0.6 * r()
  w[s.hbias] = 0.01
  w[s.scale] = 1
  return w
}

// ------------------------------------------------------------------ the measure
test("a delayed, inverted tap: delay, arrival and peak are the tap's", () => {
  const weights = new Float64Array(weightCount(FULL))
  const { layers, head, hbias, scale } = split(FULL)
  // the input to the last channel, read one 17-sample dilation in the past
  const layer = layers[3]
  weights[FULL - 1] = 1
  weights[layer.conv + FULL * layer.k - 2] = 1
  weights[layer.bias] = 3
  weights[head + HEAD_TAPS - 1] = -1
  weights[hbias] = 4
  weights[scale] = 1
  const { delay, arrival, peak, response } = measureNamTiming({ weights, channels: FULL })
  assert.deepEqual([delay, arrival, peak], [17, 17, 17])
  assert.ok(Math.abs(response[17] + 0.03) < 1e-7, `${response[17]}`)
  assert.equal(response.filter(Boolean).length, 1)
})

test("an early wobble (4 and 6 % of the peak) is not where the sound starts", () => {
  const weights = new Float64Array(weightCount(LITE))
  const { layers, head, scale } = split(LITE)
  weights[layers[0].mixin] = 1
  weights[head + HEAD_TAPS - 1] = 0.04
  weights[head + HEAD_TAPS - 2] = 0.06
  weights[head] = -1
  weights[scale] = 1
  const { delay, arrival, peak, response } = measureNamTiming({ weights, channels: LITE })
  assert.notEqual(response[0], 0) // it moves at once, by little
  assert.deepEqual([delay, arrival, peak], [15, 15, 15])
})

test("an unmeasurable model produces no response times", () => {
  const weights = new Float64Array(weightCount(LITE))
  const probe = { weights, channels: LITE }
  assert.throws(() => measureNamTiming(probe), /too quiet/)
  weights[0] = NaN
  assert.throws(() => measureNamTiming(probe), /invalid response/)
  assert.throws(() => measureNamTiming({ weights: new Float64Array(10), channels: LITE }), /complete A2/)
})

test("the built-in delay of a minimum-phase response, and of it delayed", () => {
  const h = new Float64Array(8192)
  for (let n = 0; n < 400; n++) h[n] = 0.9 ** n * Math.cos(0.3 * n) // poles inside: minimum phase
  const mp = minPhase(h)
  let err = 0
  for (let n = 0; n < 400; n++) err = Math.max(err, Math.abs(mp[n] - h[n]))
  assert.ok(err < 1e-6, `minimum phase of a minimum-phase response: off by ${err}`)
  assert.equal(builtInDelay(h), 0)
  const late = new Float64Array(8192)
  late.set(h.subarray(0, 8192 - 609), 609)
  assert.equal(builtInDelay(late), 609)
})

test("the verdicts: up to 48 samples a microphone, up to 96 long, past that late", () => {
  assert.deepEqual([1, 48, 49, 96, 97, 1312].map(delayKind), ["mic", "mic", "long", "long", "late", "late"])
})

test("the model run in blocks is the model run at once", () => {
  const w = headDelayed(LITE, 0)
  const x = new Float64Array(5000)
  const r = lcg(7)
  for (let n = 0; n < x.length; n++) x[n] = 0.5 * r()
  const whole = new A2Run(LITE, w, 8192).run(x, true)
  const blocks = new A2Run(LITE, w, 300).run(x, true)
  for (let n = 0; n < x.length; n++) assert.ok(Math.abs(whole.y[n] - blocks.y[n]) < 1e-12, `sample ${n}`)
  // silence gives the output at rest
  const quiet = new A2Run(LITE, w).run(new Float64Array(7000)).y
  const rest = new A2Run(LITE, w).rest.y0
  assert.ok(quiet.every((v) => Math.abs(v - rest) < 1e-12))
})

// ------------------------------------------------------------------ the re-fit
test("the normal equations, a lag at a time, are the ones made row by row", () => {
  const c = 3
  const N = 300
  const dmax = 4
  const r = lcg(99)
  const width = N + HEAD_TAPS - 1
  const hp = Float64Array.from({ length: c * width }, () => r())
  const yt = Float64Array.from({ length: N }, () => r())
  const nf = c * HEAD_TAPS + 1
  const A = new Float64Array(nf * nf)
  const B = new Float64Array(nf * (dmax + 1))
  accumulate(hp, yt, c, dmax, A, B)
  const A2 = new Float64Array(nf * nf)
  const B2 = new Float64Array(nf * (dmax + 1))
  const phi = new Float64Array(nf)
  for (let n = 0; n < N - dmax; n++) {
    for (let j = 0; j < c; j++) for (let t = 0; t < HEAD_TAPS; t++) phi[j * HEAD_TAPS + t] = hp[j * width + n + t]
    phi[nf - 1] = 1
    for (let a = 0; a < nf; a++) {
      for (let b = 0; b < nf; b++) A2[a * nf + b] += phi[a] * phi[b]
      for (let d = 0; d <= dmax; d++) B2[a * (dmax + 1) + d] += phi[a] * yt[n + d]
    }
  }
  const worst = (x: Float64Array, y: Float64Array) => x.reduce((m, v, i) => Math.max(m, Math.abs(v - y[i])), 0)
  assert.ok(worst(A, A2) < 1e-11, `A off by ${worst(A, A2)}`)
  assert.ok(worst(B, B2) < 1e-11, `B off by ${worst(B, B2)}`)
})

for (const [c, quiet] of [[LITE, 3], [FULL, 2]] as const) {
  const kind = c === FULL ? "A2-Full" : "A2-Lite"
  test(`${kind} with its delay in the head: moved by ${quiet} exactly, a valid model of the same size`, (t) => {
    const weights = headDelayed(c, quiet)
    const res = refitNam({ channels: c, weights })
    t.diagnostic(`${kind}: shift ${res.shift}, errors ${res.errorDb.map((x) => x.toFixed(1)).join(" ")} dB, ${res.ms.toFixed(0)} ms`)
    assert.ok(res.shift >= quiet, `shift ${res.shift}`)
    for (let d = 1; d <= quiet; d++) assert.ok(res.errorDb[d] < -100, `D=${d}: ${res.errorDb[d]} dB`)
    for (let d = 0; d <= res.shift; d++) assert.ok(res.errorDb[d] <= LIMIT_DB)
    if (res.shift < DMAX) assert.ok(res.errorDb[res.shift + 1] > LIMIT_DB, "the next shift fails, or it would have been taken")
    // only the head and its bias change, and the output at rest stays
    const s = split(c)
    for (let i = 0; i < weights.length; i++) {
      if (i < s.head || i > s.hbias) assert.equal(res.weights[i], weights[i], `weight ${i}`)
    }
    for (let i = s.head; i <= s.hbias; i++) assert.equal(res.weights[i], Math.fround(res.weights[i]), "a float, as the pedal keeps it")
    assert.ok(res.restChange < 1e-9, `the output at rest moved by ${res.restChange}`)
    // the words: as many, valid, and marked
    const model = { channels: c, weights, meta: {}, name: "synthetic", sampleRate: 48000 }
    const before = modelWords(model)
    const after = modelWords({ ...model, weights: res.weights })
    assert.equal(after.length, c === FULL ? 12088 : 1886)
    assert.equal(after.length, before.length)
    const marked = markShift(Uint32Array.from(after), res.shift)
    assert.equal(describeModelWords(marked).words, after.length)
    assert.equal(shiftOf(marked), res.shift)
    assert.equal(decodeHead(marked).shift, res.shift)
    assert.equal(shiftOf(after), 0)
    const differ = [...marked].flatMap((w, i) => (w !== after[i] ? [i] : []))
    assert.deepEqual(differ, [10, after.length - 1], "only word 10 and the check word")
    assert.equal(marked[10] & 3, after[10] & 3, "what the file gives is kept")
    assert.equal(marked[marked.length - 1], checkWord(marked.subarray(0, -1)))
  })
}

test("the mark: bits 2 to 5 of word 10, bits 0 and 1 kept", () => {
  const w = new Uint32Array(20)
  w[10] = 3
  assert.equal(markShift(w, 15)[10], 3 | (15 << 2))
  assert.equal(markShift(w, 0)[10], 3)
  assert.throws(() => markShift(w, 16))
})

// ------------------------------------------------------------------ the owner's captures
interface Fixture {
  dmax: number
  limit_db: number
  captures: {
    file: string
    channels: number
    name: string
    measure: { delay: number; arrival: number; peak: number }
    refit: { shift: number; error_db: number[]; head: number[]; bias: number }
    take_db: number
    proto: { shift: number; error_db: number }
  }[]
}
const REF = JSON.parse(readFileSync(join(HERE, "nam_delay_ref.json"), "utf8")) as Fixture
const skip = existsSync(NAMS) ? false : `no captures at ${NAMS} (set NAMS)`
if (skip) console.log(`# namDelay: the owner's captures skipped: ${skip}`)

describe("against the prototypes, on the owner's captures", { skip }, () => {
  test("the fixture is what it should be", () => {
    assert.equal(REF.dmax, DMAX)
    assert.equal(REF.limit_db, LIMIT_DB)
    assert.ok(REF.captures.length >= 6)
    assert.ok(REF.captures.some((x) => x.refit.shift === 0), "a capture that gains nothing")
    assert.ok(REF.captures.some((x) => delayKind(x.measure.delay) === "late"), "a late capture")
  })
  for (const row of REF.captures) {
    const kind = row.channels === FULL ? "A2-Full" : "A2-Lite"
    test(`${row.name} (${kind})`, (t) => {
      const text = readFileSync(join(NAMS, row.file), "utf8")
      const model = analyseNam(text, row.file).models.find((m) => m.channels === row.channels)
      assert.ok(model, "no such model in the file")
      const probe = { channels: row.channels, weights: model.capture.weights }
      // the measure: nam_delay.py's figures, to the sample
      const m = measureNamTiming(probe)
      assert.deepEqual({ delay: m.delay, arrival: m.arrival, peak: m.peak }, row.measure)
      // the re-fit: align.py's on the same signals
      const res = refitNam(probe)
      t.diagnostic(
        `${row.name} ${kind}: delay ${m.delay}, arrival ${m.arrival}, peak ${m.peak}; shortened by ${res.shift} at ` +
          `${res.errorDb[res.shift].toFixed(1)} dB (prototype on the same signals: ${row.refit.shift} at ` +
          `${row.refit.error_db[row.refit.shift].toFixed(1)} dB; its own fit: ${row.proto.shift} at ${row.proto.error_db} dB; ` +
          `on the owner's playing: ${row.take_db} dB) in ${res.ms.toFixed(0)} ms`,
      )
      assert.equal(res.shift, row.refit.shift)
      for (let d = 0; d < res.errorDb.length; d++) {
        // (D = 0 is the model's own head again: rounding, -150 dB or so)
        if (d > 0) assert.ok(Math.abs(res.errorDb[d] - row.refit.error_db[d]) < 0.05, `D=${d}: ${res.errorDb[d]} here, ${row.refit.error_db[d]} there`)
      }
      if (res.shift > 0) {
        const s = split(row.channels)
        const top = Math.max(...row.refit.head.map(Math.abs))
        const off = row.refit.head.reduce((x, v, i) => Math.max(x, Math.abs(res.weights[s.head + i] - v)), 0)
        assert.ok(off < 1e-5 * top, `the head is off by ${off} (largest weight ${top})`)
        assert.ok(Math.abs(res.weights[s.hbias] - row.refit.bias) < 1e-5 * Math.max(1, Math.abs(row.refit.bias)))
      } else {
        assert.equal(res.weights, probe.weights, "nothing gained: the model as it was")
      }
      // what that choice gives on the owner's playing, and never more than the prototype took
      assert.ok(row.take_db <= LIMIT_DB, `${row.take_db} dB on the take`)
      assert.ok(res.shift <= row.proto.shift)
    })
  }
})
