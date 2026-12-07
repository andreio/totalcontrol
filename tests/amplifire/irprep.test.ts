// The TypeScript port of amplifire-nam tools/irprep.py (src/amplifire/irprep.ts) against
// the Python: deterministic WAV files written to a temp directory, both implementations
// run on each with the defaults and with option variations, and compared: read_wav
// samples, report texts string for string, gain, taps, record header, .afcb bytes.
//
//   node --test tests/amplifire/irprep.test.ts            (from the app root)
//
// The Python side is tests/amplifire/irprep_ref.py; it needs python3 and the tools in
// $AMPLIFIRE_NAM (default ~/projects/amplifire-nam). Without them those tests are skipped.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { availableParallelism, homedir, tmpdir } from "node:os";
import { join } from "node:path";
import {
  FS,
  TAPS,
  FLAG_MINPHASE,
  cabFromRecordBody,
  cabRecord,
  describe,
  fftInPlace,
  formatFixed,
  magnitudeDb,
  prepare,
  readAfcb,
  readWav,
  writeAfcb,
} from "../../src/amplifire/irprep.ts";
import type { Cab, PrepareOptions, ReportStep } from "../../src/amplifire/irprep.ts";

const HERE = import.meta.dirname;
const REF = join(HERE, "irprep_ref.py");
const NAM = process.env.AMPLIFIRE_NAM || join(homedir(), "projects/amplifire-nam");

function pythonMissing(): string | false {
  if (!existsSync(join(NAM, "tools/irprep.py")))
    return `no ${join(NAM, "tools/irprep.py")} (set AMPLIFIRE_NAM to the amplifire-nam checkout)`;
  const r = spawnSync("python3", ["-B", "-c", "import sys; sys.exit(sys.version_info < (3, 8))"]);
  if (r.error || r.status !== 0) return "no python3 (3.8 or later) on the PATH";
  return false;
}
const SKIP = pythonMissing();
if (SKIP) console.log(`irprep: comparisons with the Python skipped: ${SKIP}`);

const DIR = mkdtempSync(join(tmpdir(), "irprep-test-"));
process.on("exit", () => rmSync(DIR, { recursive: true, force: true }));

// ---------------------------------------------------------------- test signals

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function gaussian(rand: () => number): () => number {
  return () => {
    const u = 1 - rand();
    const v = rand();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  };
}

type Biquad = [number, number, number, number, number]; // b0 b1 b2 a1 a2, a0 = 1

function rbj(kind: "lp" | "hp" | "peak", fs: number, f0: number, q: number, gainDb = 0): Biquad {
  const w0 = (2 * Math.PI * f0) / fs;
  const cw = Math.cos(w0);
  const alpha = Math.sin(w0) / (2 * q);
  const A = 10 ** (gainDb / 40);
  let b: [number, number, number];
  let a: [number, number, number];
  if (kind === "lp") {
    b = [(1 - cw) / 2, 1 - cw, (1 - cw) / 2];
    a = [1 + alpha, -2 * cw, 1 - alpha];
  } else if (kind === "hp") {
    b = [(1 + cw) / 2, -(1 + cw), (1 + cw) / 2];
    a = [1 + alpha, -2 * cw, 1 - alpha];
  } else {
    b = [1 + alpha * A, -2 * cw, 1 - alpha * A];
    a = [1 + alpha / A, -2 * cw, 1 - alpha / A];
  }
  return [b[0] / a[0], b[1] / a[0], b[2] / a[0], a[1] / a[0], a[2] / a[0]];
}

function filter(x: Float64Array, [b0, b1, b2, a1, a2]: Biquad): Float64Array {
  const y = new Float64Array(x.length);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const v = b0 * x[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1;
    x1 = x[i];
    y2 = y1;
    y1 = v;
    y[i] = v;
  }
  return y;
}

interface CabShape {
  seed: number;
  len: number;
  predelay?: number; // samples of silence before the onset
  preNoiseDb?: number; // a noise floor in the pre-delay, dB re the peak
  decayMs?: number; // envelope of the noise burst
  lowHz?: number; // speaker resonance
  presenceHz?: number;
  lpHz?: number; // where the top falls away
  peak?: number;
  fadeOut?: boolean; // end at zero (a short IR that fits)
}

/** A cabinet-like impulse response: a decaying noise burst through a speaker resonance, a
 * presence peak and a steep fall above a few kHz. Deterministic for a seed. */
function cabinetIR(rate: number, s: CabShape): Float64Array {
  const rand = mulberry32(s.seed);
  const g = gaussian(rand);
  const p = s.predelay ?? 0;
  const tau = ((s.decayMs ?? 4) * rate) / 1000;
  let x = new Float64Array(s.len);
  for (let i = p; i < s.len; i++) x[i] = g() * Math.exp(-(i - p) / tau);
  const chain: Biquad[] = [
    rbj("hp", rate, 60, 0.7),
    rbj("peak", rate, s.lowHz ?? 110, 2, 10),
    rbj("peak", rate, s.presenceHz ?? 2800, 1.5, 6),
    rbj("lp", rate, s.lpHz ?? 5000, 0.8),
    rbj("lp", rate, (s.lpHz ?? 5000) * 1.4, 0.6),
  ];
  for (const c of chain) x = filter(x, c);
  if (s.fadeOut) {
    const n = Math.floor(0.4 * s.len);
    for (let j = 0; j < n; j++) x[s.len - n + j] *= 0.5 * (1 + Math.cos((Math.PI * (j + 1)) / n));
  }
  let m = 0;
  for (const v of x) m = Math.max(m, Math.abs(v));
  const k = (s.peak ?? 0.9) / m;
  for (let i = 0; i < x.length; i++) x[i] *= k;
  if (s.preNoiseDb !== undefined) {
    const lvl = (s.peak ?? 0.9) * 10 ** (s.preNoiseDb / 20);
    for (let i = 0; i < p; i++) x[i] = lvl * g();
  }
  return x;
}

// ---------------------------------------------------------------- WAV files

interface WavSpec {
  rate: number;
  channels: Float64Array[];
  format: "pcm" | "float";
  bits: 8 | 16 | 24 | 32 | 64;
  extensible?: boolean;
  extraChunks?: boolean; // an odd-sized chunk before fmt and a LIST chunk after it
  dataSize?: number; // what the data chunk header claims (default: the truth)
  tag?: number; // a tag to put in place of the right one
}

function chunk(id: string, body: Uint8Array): Uint8Array {
  const out = new Uint8Array(8 + body.length + (body.length & 1));
  for (let i = 0; i < 4; i++) out[i] = id.charCodeAt(i);
  new DataView(out.buffer).setUint32(4, body.length, true);
  out.set(body, 8);
  return out;
}

function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

function wavBytes(w: WavSpec): Uint8Array {
  const nch = w.channels.length;
  const frames = w.channels[0].length;
  const width = w.bits / 8;
  const realTag = w.tag ?? (w.format === "float" ? 3 : 1);
  const fmt = new Uint8Array(w.extensible ? 40 : w.format === "float" ? 18 : 16);
  const fv = new DataView(fmt.buffer);
  fv.setUint16(0, w.extensible ? 0xfffe : realTag, true);
  fv.setUint16(2, nch, true);
  fv.setUint32(4, w.rate, true);
  fv.setUint32(8, w.rate * nch * width, true);
  fv.setUint16(12, nch * width, true);
  fv.setUint16(14, w.bits, true);
  if (fmt.length >= 18) fv.setUint16(16, w.extensible ? 22 : 0, true);
  if (w.extensible) {
    fv.setUint16(18, w.bits, true);
    fv.setUint32(20, nch === 1 ? 4 : 3, true);
    fv.setUint16(24, realTag, true);
    fmt.set([0, 0, 0, 0, 0x10, 0, 0x80, 0, 0, 0xaa, 0, 0x38, 0x9b, 0x71], 26);
  }
  const data = new Uint8Array(frames * nch * width);
  const dv = new DataView(data.buffer);
  for (let i = 0; i < frames; i++) {
    for (let c = 0; c < nch; c++) {
      const v = w.channels[c][i];
      const o = (i * nch + c) * width;
      if (w.format === "float") {
        if (width === 4) dv.setFloat32(o, v, true);
        else dv.setFloat64(o, v, true);
      } else if (width === 1) {
        data[o] = Math.max(0, Math.min(255, Math.round(v * 127) + 128));
      } else if (width === 2) {
        dv.setInt16(o, Math.max(-32768, Math.min(32767, Math.round(v * 32767))), true);
      } else if (width === 3) {
        const q = Math.max(-8388608, Math.min(8388607, Math.round(v * 8388607)));
        data[o] = q & 0xff;
        data[o + 1] = (q >> 8) & 0xff;
        data[o + 2] = (q >> 16) & 0xff;
      } else {
        dv.setInt32(o, Math.max(-2147483648, Math.min(2147483647, Math.round(v * 2147483647))), true);
      }
    }
  }
  const parts: Uint8Array[] = [];
  if (w.extraChunks) parts.push(chunk("junk", new Uint8Array([1, 2, 3, 4, 5])));
  parts.push(chunk("fmt ", fmt));
  if (w.extraChunks) parts.push(chunk("LIST", new TextEncoder().encode("INFOISFT\x06\x00\x00\x00irprep")));
  const dataChunk = chunk("data", data);
  if (w.dataSize !== undefined) new DataView(dataChunk.buffer).setUint32(4, w.dataSize >>> 0, true);
  parts.push(dataChunk.subarray(0, 8 + data.length)); // no pad byte after the data
  const body = concat(parts);
  const head = new Uint8Array(12);
  head.set([0x52, 0x49, 0x46, 0x46], 0); // RIFF
  new DataView(head.buffer).setUint32(4, 4 + body.length, true);
  head.set([0x57, 0x41, 0x56, 0x45], 8); // WAVE
  return concat([head, body]);
}

const FILES: Record<string, Uint8Array> = {
  "cab44_16.wav": wavBytes({
    rate: 44100, format: "pcm", bits: 16,
    channels: [cabinetIR(44100, { seed: 1, len: 8820, predelay: 25 })],
  }),
  "cab48_24st.wav": wavBytes({
    rate: 48000, format: "pcm", bits: 24,
    channels: [
      cabinetIR(48000, { seed: 2, len: 4800, decayMs: 6 }),
      cabinetIR(48000, { seed: 3, len: 4800, predelay: 12, lowHz: 85, presenceHz: 3300, lpHz: 4200, peak: 0.6 }),
    ],
  }),
  "cab96_f32.wav": wavBytes({
    rate: 96000, format: "float", bits: 32,
    channels: [cabinetIR(96000, { seed: 4, len: 9600, predelay: 40, lpHz: 6000 })],
  }),
  "cab88_32.wav": wavBytes({
    rate: 88200, format: "pcm", bits: 32,
    channels: [cabinetIR(88200, { seed: 5, len: 8000, lowHz: 130, decayMs: 3 })],
  }),
  "cab48_ext24.wav": wavBytes({
    rate: 48000, format: "pcm", bits: 24, extensible: true, extraChunks: true,
    channels: [cabinetIR(48000, { seed: 6, len: 3000, decayMs: 2.5 })],
  }),
  "cab44_extf32st.wav": wavBytes({
    rate: 44100, format: "float", bits: 32, extensible: true,
    channels: [
      cabinetIR(44100, { seed: 11, len: 2500 }),
      cabinetIR(44100, { seed: 12, len: 2500, predelay: 30, presenceHz: 2200, peak: 0.4 }),
    ],
  }),
  "predelay48.wav": wavBytes({
    rate: 48000, format: "pcm", bits: 16,
    channels: [cabinetIR(48000, { seed: 7, len: 5000, predelay: 400, preNoiseDb: -52 })],
  }),
  "short48.wav": wavBytes({
    rate: 48000, format: "float", bits: 32,
    channels: [cabinetIR(48000, { seed: 8, len: 360, decayMs: 1.5, fadeOut: true })],
  }),
  "long48.wav": wavBytes({
    rate: 48000, format: "pcm", bits: 16,
    channels: [cabinetIR(48000, { seed: 9, len: 24000, decayMs: 60, lowHz: 75 })],
  }),
  "verylong48.wav": wavBytes({
    rate: 48000, format: "float", bits: 32,
    channels: [cabinetIR(48000, { seed: 10, len: 36000, decayMs: 120, lowHz: 95 })],
  }),
  "pcm8st.wav": wavBytes({
    rate: 22050, format: "pcm", bits: 8,
    channels: [cabinetIR(22050, { seed: 13, len: 2000 }), cabinetIR(22050, { seed: 14, len: 2000, predelay: 5 })],
  }),
  "f64.wav": wavBytes({
    rate: 32000, format: "float", bits: 64,
    channels: [cabinetIR(32000, { seed: 15, len: 3000, predelay: 7 })],
  }),
  "silent.wav": wavBytes({ rate: 48000, format: "pcm", bits: 16, channels: [new Float64Array(100)] }),
  "cutshort.wav": wavBytes({
    rate: 48000, format: "pcm", bits: 16, dataSize: 99999,
    channels: [cabinetIR(48000, { seed: 16, len: 2001 })],
  }),
  "streamed.wav": wavBytes({
    rate: 48000, format: "pcm", bits: 24, dataSize: 0xffffffff,
    channels: [cabinetIR(48000, { seed: 17, len: 1500 })],
  }),
  "adpcm.wav": wavBytes({
    rate: 48000, format: "pcm", bits: 16, tag: 2,
    channels: [cabinetIR(48000, { seed: 18, len: 100 })],
  }),
  "notriff.wav": new TextEncoder().encode("RIFX\x00\x00\x00\x00WAVEfmt this is not a wav file"),
};
for (const [name, bytes] of Object.entries(FILES)) writeFileSync(join(DIR, name), bytes);

// ---------------------------------------------------------------- the jobs

interface ReadJob {
  id: string;
  wav: string;
  channel: number;
}
interface PrepareJob extends ReadJob {
  options: PrepareOptions;
}

const READS: ReadJob[] = [
  ["cab44_16.wav", 0], ["cab48_24st.wav", 0], ["cab48_24st.wav", 1], ["cab48_24st.wav", 2],
  ["cab96_f32.wav", 0], ["cab88_32.wav", 0], ["cab48_ext24.wav", 0], ["cab44_extf32st.wav", 1],
  ["predelay48.wav", 0], ["short48.wav", 0], ["long48.wav", 0], ["verylong48.wav", 0],
  ["pcm8st.wav", 0], ["pcm8st.wav", 1], ["f64.wav", 0], ["silent.wav", 0], ["cutshort.wav", 0],
  ["streamed.wav", 0], ["adpcm.wav", 0], ["notriff.wav", 0],
].map(([wav, channel]) => ({ id: `read ${wav} ch${channel}`, wav: wav as string, channel: channel as number }));

const PREPARES: PrepareJob[] = (
  [
    ["cab44_16.wav", 0, {}],
    ["cab44_16.wav", 0, { minPhase: false }],
    ["cab44_16.wav", 0, { doResample: false }],
    ["cab44_16.wav", 0, { loudness: "energy", trimDb: -3.5 }],
    ["cab48_24st.wav", 0, {}],
    ["cab48_24st.wav", 1, {}],
    ["cab48_24st.wav", 0, { fade: 0 }],
    ["cab48_24st.wav", 1, { taps: 2048 }],
    ["cab96_f32.wav", 0, {}],
    ["cab96_f32.wav", 0, { loudness: "peak", doTrim: false }],
    ["cab88_32.wav", 0, {}],
    ["cab88_32.wav", 0, { loudness: "none", minPhase: false }],
    ["cab48_ext24.wav", 0, {}],
    ["cab44_extf32st.wav", 1, {}],
    ["predelay48.wav", 0, {}],
    ["predelay48.wav", 0, { doTrim: false }],
    ["predelay48.wav", 0, { minPhase: false }],
    ["short48.wav", 0, {}],
    ["short48.wav", 0, { minPhase: false, loudness: "peak" }],
    ["long48.wav", 0, {}],
    ["long48.wav", 0, { taps: 2048, fade: 0.25, trimDb: 1.25 }],
    ["long48.wav", 0, { nfft: 16384 }],
    ["verylong48.wav", 0, {}],
    ["pcm8st.wav", 1, {}],
    ["f64.wav", 0, { trimDb: -0.25 }],
    ["silent.wav", 0, {}],
    ["cutshort.wav", 0, {}],
  ] as [string, number, PrepareOptions][]
).map(([wav, channel, options]) => ({
  id: `${wav} ch${channel} ${JSON.stringify(options)}`,
  wav,
  channel,
  options,
}));

const PY_KEYS: Record<string, string> = {
  taps: "taps", doResample: "do_resample", doTrim: "do_trim", minPhase: "min_phase",
  fade: "fade", loudness: "loudness", trimDb: "trim_db", nfft: "nfft",
};

function pyOptions(o: PrepareOptions): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(o)) out[PY_KEYS[k]] = v;
  return out;
}

const nameOf = (wav: string) => wav.replace(/\.wav$/, "");

// Values for the formatter: ties, signs, zeros, sizes; digits 0..4.
const FORMATS: [number, number, boolean][] = [];
{
  const rand = mulberry32(99);
  const special = [
    0, -0, 0.5, 1.5, 2.5, -0.5, -2.5, 0.125, 0.375, -0.125, 1.005, 2.675, 0.045, -1e-9, 1e-9,
    123456.789, 1e16, 5e-324, 1.7976931348623157e308, 47.98828125, 27.0, -40, 120, 5.8, 1.08843537414966,
    Infinity, -Infinity, NaN,
  ];
  for (const x of special) for (let d = 0; d <= 4; d++) FORMATS.push([x, d, false], [x, d, true]);
  for (let k = -40; k <= 40; k++) for (let d = 0; d <= 3; d++) FORMATS.push([k / 16, d, k % 2 === 0]);
  for (let i = 0; i < 400; i++) {
    const x = (rand() - 0.5) * 10 ** Math.floor(rand() * 8 - 3);
    FORMATS.push([x, Math.floor(rand() * 5), rand() < 0.5]);
  }
}
const numText = (x: number) => (Object.is(x, -0) ? "-0.0" : String(x)); // Python's float() reads these

// ---------------------------------------------------------------- running the Python

interface PyPrepared {
  report: [string, string, Record<string, unknown>][];
  name: string;
  gain: number;
  flags: number;
  taps: number[];
  record: number[];
  afcb: string;
  describe: Record<string, number>;
  seconds: number;
}
type PyResult = { error: string } | { samples: number[]; rate: number; description: string } | PyPrepared | { strings: string[] };

const MARKS: Record<string, number> = { __inf__: Infinity, "__-inf__": -Infinity, __nan__: NaN };

function runPython(jobs: Record<string, unknown>[], part: number): Promise<Record<string, PyResult>> {
  const spec = join(DIR, `jobs-${part}.json`);
  writeFileSync(spec, JSON.stringify({ outdir: DIR, jobs }));
  return new Promise((resolve, reject) => {
    const p = spawn("python3", ["-B", REF, spec], { cwd: DIR, env: { ...process.env, AMPLIFIRE_NAM: NAM } });
    let out = "";
    let err = "";
    p.stdout.on("data", (b: Buffer) => (out += b));
    p.stderr.on("data", (b: Buffer) => (err += b));
    p.on("error", reject);
    p.on("close", (code) => {
      if (code !== 0) return reject(new Error(`irprep_ref.py exited with ${code}: ${err}`));
      const parsed = JSON.parse(out, (_k, v: unknown) => (typeof v === "string" && v in MARKS ? MARKS[v] : v));
      resolve(parsed.results as Record<string, PyResult>);
    });
  });
}

let refPromise: Promise<Record<string, PyResult>> | null = null;

/** All the jobs through the Python, spread over the cores. */
function reference(): Promise<Record<string, PyResult>> {
  if (refPromise === null) {
    const jobs: Record<string, unknown>[] = [
      ...READS.map((j) => ({ id: j.id, kind: "read", wav: join(DIR, j.wav), channel: j.channel })),
      ...PREPARES.map((j) => ({
        id: j.id, kind: "prepare", wav: join(DIR, j.wav), channel: j.channel, name: nameOf(j.wav),
        options: pyOptions(j.options),
      })),
      { id: "format", kind: "format", values: FORMATS.map(([x, d, plus]) => [numText(x), d, plus]) },
    ];
    const k = Math.max(1, Math.min(availableParallelism(), PREPARES.length));
    const parts: Record<string, unknown>[][] = Array.from({ length: k }, () => []);
    // the prepare jobs are the slow ones: deal them out first
    const order = [...jobs.filter((j) => j.kind === "prepare"), ...jobs.filter((j) => j.kind !== "prepare")];
    order.forEach((j, i) => parts[i % k].push(j));
    refPromise = Promise.all(parts.map((p, i) => runPython(p, i))).then((rs) => Object.assign({}, ...rs));
  }
  return refPromise;
}

// ---------------------------------------------------------------- comparing

const worst = {
  tapsRel: 0, tapsAt: "", gainRel: 0, gainAt: "", numAbs: 0, numAt: "",
  tapWordsDiffer: 0, tapWords: 0, dustWords: 0, ulps: 0, ulpsAt: "",
};

/** Distance between two float32 bit patterns in units in the last place (+0 and -0 are 0 apart). */
function ulps(a: number, b: number): number {
  const ordered = (w: number) => (w & 0x80000000 ? -(w & 0x7fffffff) : w);
  return Math.abs(ordered(a) - ordered(b));
}

function close(a: number, b: number, tol: number): boolean {
  if (Number.isNaN(a) || Number.isNaN(b)) return Number.isNaN(a) && Number.isNaN(b);
  if (a === b) return true;
  return Math.abs(a - b) <= tol * Math.max(1, Math.abs(a), Math.abs(b));
}

function compareNumbers(js: Record<string, number | boolean>, py: Record<string, unknown>, where: string): void {
  assert.deepEqual(Object.keys(js), Object.keys(py), `${where}: number keys`);
  for (const [k, v] of Object.entries(js)) {
    const p = py[k];
    if (typeof v === "boolean" || typeof p === "boolean") {
      assert.equal(v, p, `${where}: ${k}`);
      continue;
    }
    assert.equal(typeof p, "number", `${where}: ${k} is ${String(p)} in Python`);
    const pn = p as number;
    assert.ok(close(v, pn, 1e-9), `${where}: ${k} = ${v}, Python ${pn}`);
    if (Number.isFinite(v) && Number.isFinite(pn)) {
      const d = Math.abs(v - pn) / Math.max(1, Math.abs(pn));
      if (d > worst.numAbs) {
        worst.numAbs = d;
        worst.numAt = `${where}: ${k}`;
      }
    }
  }
}

function jsRead(job: ReadJob) {
  return readWav(readFileSync(join(DIR, job.wav)), job.channel);
}

function hex(b: Uint8Array): string {
  return Array.from(b, (v) => v.toString(16).padStart(2, "0")).join("");
}

function fromHex(s: string): Uint8Array {
  const out = new Uint8Array(s.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(s.slice(2 * i, 2 * i + 2), 16);
  return out;
}

// ---------------------------------------------------------------- tests

test("prepare() of a 44.1 kHz half-second cabinet takes well under a second", (t) => {
  const x = cabinetIR(44100, { seed: 21, len: 22050, predelay: 30, decayMs: 25 });
  const t0 = performance.now();
  const first = prepare(x, 44100, "timing");
  const cold = performance.now() - t0;
  const t1 = performance.now();
  prepare(x, 44100, "timing");
  const warm = performance.now() - t1;
  t.diagnostic(`prepare(): ${cold.toFixed(0)} ms the first time (cold caches), ${warm.toFixed(0)} ms after`);
  assert.equal(first.cab.taps.length, TAPS);
  assert.deepEqual(first.stages.map((s) => s.step), ["input", "resample", "onset", "min phase", "truncate"]);
  assert.equal(first.stages[0].h.length, 22050);
  assert.equal(first.stages[1].h.length, 24000);
  assert.ok(cold < 1000, `prepare() took ${cold} ms`);
});

test("formatFixed formats as Python's f-strings", { skip: SKIP }, async () => {
  const ref = (await reference()).format as { strings: string[] };
  const bad: string[] = [];
  FORMATS.forEach(([x, d, plus], i) => {
    const s = formatFixed(x, d, plus);
    if (s !== ref.strings[i]) bad.push(`${numText(x)} ${plus ? "+" : ""}.${d}f: ${s}, Python ${ref.strings[i]}`);
  });
  assert.deepEqual(bad, []);
});

test("readWav reads as read_wav", { skip: SKIP }, async (t) => {
  const ref = await reference();
  for (const job of READS) {
    await t.test(job.id, () => {
      const py = ref[job.id];
      let js: ReturnType<typeof readWav> | null = null;
      let jsError: string | null = null;
      try {
        js = jsRead(job);
      } catch (e) {
        jsError = (e as Error).message;
      }
      if ("error" in py) {
        assert.equal(jsError, py.error);
        return;
      }
      assert.equal(jsError, null);
      const p = py as { samples: number[]; rate: number; description: string };
      assert.equal(js!.rate, p.rate);
      assert.equal(js!.description, p.description);
      assert.equal(js!.samples.length, p.samples.length);
      assert.deepEqual(Array.from(js!.samples), p.samples);
    });
  }
});

test("prepare() as irprep.prepare()", { skip: SKIP }, async (t) => {
  const ref = await reference();
  for (const job of PREPARES) {
    await t.test(job.id, () => {
      const py = ref[job.id];
      const wav = jsRead(job);
      let out: { cab: Cab; report: ReportStep[] } | null = null;
      let jsError: string | null = null;
      try {
        out = prepare(wav.samples, wav.rate, nameOf(job.wav), job.options);
      } catch (e) {
        jsError = (e as Error).message;
      }
      if ("error" in py) {
        assert.equal(jsError, py.error);
        return;
      }
      assert.equal(jsError, null);
      const p = py as PyPrepared;
      const { cab, report } = out!;
      // the report, string for string
      assert.deepEqual(report.map((r) => r.step), p.report.map((r) => r[0]));
      report.forEach((r, i) => assert.equal(r.text, p.report[i][1], `${r.step} text`));
      report.forEach((r, i) => compareNumbers(r.numbers, p.report[i][2], `${job.id} ${r.step}`));
      // the cabinet
      assert.equal(cab.name, p.name);
      assert.equal(cab.flags, p.flags);
      const g = Math.abs(cab.gain - p.gain) / Math.abs(p.gain);
      if (g > worst.gainRel) [worst.gainRel, worst.gainAt] = [g, job.id];
      assert.ok(g <= 1e-6, `gain ${cab.gain}, Python ${p.gain}`);
      assert.equal(cab.taps.length, p.taps.length);
      let peak = 0;
      let diff = 0;
      p.taps.forEach((v, i) => {
        peak = Math.max(peak, Math.abs(v));
        diff = Math.max(diff, Math.abs(cab.taps[i] - v));
      });
      if (diff / peak > worst.tapsRel) [worst.tapsRel, worst.tapsAt] = [diff / peak, job.id];
      assert.ok(diff <= 1e-5 * peak, `taps differ by ${diff} (peak ${peak})`);
      // the record for the DSP: the header word for word
      const rec = cabRecord(cab, cab.taps.length);
      assert.equal(rec.length, p.record.length);
      assert.deepEqual(Array.from(rec.subarray(0, 16)), p.record.slice(0, 16));
      for (let i = 16; i < rec.length; i++) {
        if (rec[i] === p.record[i]) continue;
        worst.tapWordsDiffer += 1;
        if (Math.abs(p.taps[i - 16]) <= 1e-9 * peak) {
          worst.dustWords += 1; // the numerical noise of the cepstrum, under -180 dB
          continue;
        }
        const u = ulps(rec[i], p.record[i]);
        if (u > worst.ulps) [worst.ulps, worst.ulpsAt] = [u, `${job.id} tap ${i - 16}`];
      }
      worst.tapWords += rec.length - 16;
      // describe()
      const d = describe(cab) as unknown as Record<string, number>;
      compareNumbers(d, p.describe, `${job.id} describe`);
    });
  }
  t.diagnostic(
    `worst differences from the Python: taps ${worst.tapsRel.toExponential(2)} x peak (${worst.tapsAt}); ` +
      `gain ${worst.gainRel.toExponential(2)} relative (${worst.gainAt}); report numbers ` +
      `${worst.numAbs.toExponential(2)} (${worst.numAt}); float32 tap words not bit-identical: ` +
      `${worst.tapWordsDiffer} of ${worst.tapWords}, ${worst.dustWords} of them dust under -180 dB of the peak; ` +
      `above it by at most ${worst.ulps} ulp${worst.ulpsAt ? ` (${worst.ulpsAt})` : ""}`,
  );
  const secs = PREPARES.map((j) => ref[j.id]).filter((r): r is PyPrepared => "seconds" in r).map((r) => r.seconds);
  t.diagnostic(`Python prepare(): ${Math.min(...secs).toFixed(1)} to ${Math.max(...secs).toFixed(1)} s a job`);
});

test(".afcb bytes as write_cab writes them", { skip: SKIP }, async () => {
  const ref = await reference();
  for (const job of PREPARES.filter((j) => j.wav === "cab44_16.wav" || j.options.taps === 2048)) {
    const p = ref[job.id] as PyPrepared;
    // the Python's cabinet written by writeAfcb: byte for byte
    const cab: Cab = { name: p.name, gain: p.gain, flags: p.flags, taps: Float32Array.from(p.taps) };
    assert.equal(hex(writeAfcb(cab)), p.afcb, job.id);
    // and the Python's file read by readAfcb
    const back = readAfcb(fromHex(p.afcb));
    assert.equal(back.name, p.name);
    assert.equal(back.gain, Math.fround(p.gain));
    assert.equal(back.flags, p.flags);
    assert.deepEqual(Array.from(back.taps), p.taps);
    // cabRecord of the Python's cabinet: every word
    assert.deepEqual(Array.from(cabRecord(cab, cab.taps.length)), p.record);
  }
});

function sampleCab(): Cab {
  const x = cabinetIR(48000, { seed: 31, len: 3000, predelay: 10 });
  return prepare(x, 48000, "  Round\ttrip  cabinet name ").cab;
}

test("cabFromRecordBody(cabRecord(cab)) gives the cabinet back", () => {
  const cab = sampleCab();
  assert.equal(cab.name, "Round trip c");
  assert.equal(cab.flags, FLAG_MINPHASE);
  const rec = cabRecord(cab);
  assert.equal(rec.length, 16 + TAPS);
  assert.equal(rec[0], TAPS);
  assert.equal(rec[3], 0);
  assert.equal(String.fromCharCode(...rec.subarray(4, 16)), "Round trip c");
  const back = cabFromRecordBody(rec);
  assert.equal(back.name, cab.name);
  assert.equal(back.gain, Math.fround(cab.gain));
  assert.equal(back.flags, cab.flags);
  assert.deepEqual(back.taps, cab.taps);
  // zero-padded to a longer record, refused into a shorter one
  const long = cabRecord(cab, 2048);
  assert.equal(long[0], 2048);
  assert.ok(long.subarray(16 + TAPS).every((w) => w === 0));
  assert.deepEqual(cabFromRecordBody(long).taps.subarray(0, TAPS), cab.taps);
  assert.throws(() => cabRecord(cab, 512), /'Round trip c' has 1024 taps, more than 512/);
  assert.throws(() => cabFromRecordBody(rec.subarray(0, 100)));
  // a short name is padded with spaces and comes back without them
  const named = cabFromRecordBody(cabRecord({ ...cab, name: "4x12" }));
  assert.equal(named.name, "4x12");
});

test("writeAfcb and readAfcb round trip", () => {
  const cab = sampleCab();
  const bytes = writeAfcb(cab);
  assert.equal(bytes.length, 28 + 4 * TAPS);
  assert.equal(String.fromCharCode(...bytes.subarray(0, 4)), "AFCB");
  const back = readAfcb(bytes);
  assert.equal(back.name, cab.name);
  assert.equal(back.gain, Math.fround(cab.gain));
  assert.equal(back.flags, cab.flags);
  assert.deepEqual(back.taps, cab.taps);
  assert.deepEqual(writeAfcb(back), bytes);
  assert.throws(() => readAfcb(bytes.subarray(0, 20)), /too short for a cabinet file/);
  assert.throws(() => readAfcb(bytes.subarray(0, bytes.length - 4)), /not a version-1 cabinet file/);
  assert.throws(() => writeAfcb({ ...cab, taps: new Float32Array(0) }), /bad tap count/);
});

test("fftInPlace against a plain DFT; magnitudeDb", () => {
  const rand = mulberry32(5);
  for (const n of [1, 2, 4, 64, 256]) {
    const re = Float64Array.from({ length: n }, () => rand() - 0.5);
    const im = Float64Array.from({ length: n }, () => rand() - 0.5);
    const [r0, i0] = [re.slice(), im.slice()];
    fftInPlace(re, im);
    for (let k = 0; k < n; k++) {
      let sr = 0;
      let si = 0;
      for (let j = 0; j < n; j++) {
        const a = (-2 * Math.PI * j * k) / n;
        sr += r0[j] * Math.cos(a) - i0[j] * Math.sin(a);
        si += r0[j] * Math.sin(a) + i0[j] * Math.cos(a);
      }
      assert.ok(Math.abs(sr - re[k]) < 1e-12 && Math.abs(si - im[k]) < 1e-12, `n ${n} bin ${k}`);
    }
  }
  assert.throws(() => fftInPlace(new Float64Array(6), new Float64Array(6)), /power of two/);
  const unit = magnitudeDb([1], 1024);
  assert.equal(unit.length, 513);
  assert.ok(unit.every((v) => v === 0));
  const half = magnitudeDb([0.5, 0.5], 8); // 20 log10 |cos(pi k / 8)|, a zero at Nyquist
  assert.ok(Math.abs(half[2] - 20 * Math.log10(Math.cos(Math.PI / 4))) < 1e-12);
  assert.equal(half[4], -300);
  assert.equal(FS, 48000);
});
