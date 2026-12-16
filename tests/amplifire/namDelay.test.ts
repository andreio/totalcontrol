// SPDX-License-Identifier: GPL-3.0-or-later
// How late a NAM capture's sound comes (src/amplifire/namLatency.ts), on small synthetic models
// made here.
//
//   node --test tests/amplifire/namDelay.test.ts          (from the app's root; Node 24)
import { test } from "node:test"
import assert from "node:assert/strict"
import { FULL, HEAD_TAPS, LITE, split, weightCount } from "../../src/amplifire/namModel.ts"
import { A2Run, builtInDelay, delayKind, measureNamTiming, minPhase } from "../../src/amplifire/namLatency.ts"

/** A small random number generator, the same every run. */
function lcg(seed: number) {
  let st = seed >>> 0
  return () => {
    st = (Math.imul(st, 1664525) + 1013904223) >>> 0
    return st / 4294967296 - 0.5
  }
}

/** An A2 model of random weights whose head leaves its newest `quiet` taps empty. */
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
