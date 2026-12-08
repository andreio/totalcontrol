// The Room IR's responses (src/amplifire/roomprep.ts) against amplifire-nam's tools/mkrevir.py
// --room, the frozen delivery of 2026-12-05 (build/img-room/tools): made-up room responses written
// as WAV and AIFF files to a temp directory, both implementations run on each, and compared: what
// each step did (onset, cut, fade, decay at the cut, the level), the .rir file word for word.
// And the synthetic room against build/img-room/rir/synthetic.rir, read where it lies.
//
//   node --test tests/amplifire/roomprep.test.ts            (from the app root)
//
// The tolerance, and why: the TypeScript and the Python do the same arithmetic in the same order
// (exact sums where Python's are exact), but JavaScript's sin, cos, exp and pow are not the C
// library's, and may differ in their last bit. A tap's float32 can then differ by one unit in its
// last place (rarely: the double must lie within a part in 1e15 of a float32 rounding boundary),
// and with it the SHA-256 of the taps, so the pair's number. Held: every word bit for bit but such
// taps, which are at most 1 ulp off; the pair's number the same whenever all taps are. The decay
// figures (Python's plain sum, rounded to 0.1 dB) within 0.1 dB.
//
// The Python side is tests/amplifire/roomprep_ref.py; it needs python3 and the frozen tools in
// $AMPLIFIRE_ROOM (default ~/projects/amplifire-nam/build/img-room/tools). Without them those tests
// are skipped. No recording of anybody's is used: the responses are made here.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { availableParallelism, homedir, tmpdir } from "node:os";
import { join } from "node:path";
import {
  fromAudio,
  level,
  pairId,
  readAudio,
  roomFile,
  roomRead,
  sha256,
  synthetic,
  type RoomInfo,
} from "../../src/amplifire/roomprep.ts";
import { decodeSummary, summarizeRoom, summaryWords, SUM_WORDS } from "../../src/amplifire/roomSummary.ts";
import { ROOM_TAPS, SIDE_WORDS, sideTaps } from "../../src/amplifire/room.ts";

const HERE = import.meta.dirname;
const REF = join(HERE, "roomprep_ref.py");
const TOOLS = process.env.AMPLIFIRE_ROOM || join(homedir(), "projects/amplifire-nam/build/img-room/tools");
const SYNTHETIC_RIR = join(TOOLS, "../rir/synthetic.rir");

function pythonMissing(): string | false {
  if (!existsSync(join(TOOLS, "mkrevir.py"))) return `no ${join(TOOLS, "mkrevir.py")} (set AMPLIFIRE_ROOM to the frozen tools)`;
  const r = spawnSync("python3", ["-B", "-c", "import sys; sys.exit(sys.version_info < (3, 8))"]);
  if (r.error || r.status !== 0) return "no python3 (3.8 or later) on the PATH";
  return false;
}
const SKIP = pythonMissing();
if (SKIP) console.log(`roomprep: comparisons with the Python skipped: ${SKIP}`);

const DIR = mkdtempSync(join(tmpdir(), "roomprep-test-"));
process.on("exit", () => rmSync(DIR, { recursive: true, force: true }));

// ---------------------------------------------------------------- made-up rooms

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

/** A room-like response: silence before the sound, a direct sound, a few reflections, a
 * darkening noise tail that falls 60 dB in `rt60` seconds; each channel its own noise. */
function room(rate: number, seconds: number, channels: number, o: { seed: number; predelayMs?: number; rt60?: number }): Float64Array[] {
  const n = Math.round(seconds * rate);
  const at = Math.round(((o.predelayMs ?? 0) * rate) / 1000);
  return Array.from({ length: channels }, (_, c) => {
    const r = mulberry32(o.seed + 101 * c);
    const h = new Float64Array(n);
    if (at < n) h[at] = 0.8;
    for (let k = 0; k < 8; k++) {
      const i = at + Math.round((0.003 + 0.04 * r()) * rate);
      if (i < n) h[i] += (r() < 0.5 ? -1 : 1) * (0.2 + 0.3 * r());
    }
    let lp = 0;
    const a = 1 - Math.exp((-2 * Math.PI * 3000) / rate);
    for (let i = at; i < n; i++) {
      const t = (i - at) / rate;
      lp += a * (r() * 2 - 1 - lp);
      h[i] += 0.25 * lp * Math.pow(10, (-3 * t) / (o.rt60 ?? 0.5)) * (1 - Math.exp(-t / 0.01));
    }
    let peak = 0;
    for (const v of h) peak = Math.max(peak, Math.abs(v));
    return peak ? h.map((v) => (0.9 * v) / peak) : h;
  });
}

type Fmt = "pcm16" | "pcm24" | "f32";

function wavBytes(ch: Float64Array[], rate: number, fmt: Fmt): Uint8Array {
  const width = fmt === "pcm16" ? 2 : fmt === "pcm24" ? 3 : 4;
  const n = ch[0].length;
  const nch = ch.length;
  const data = new Uint8Array(n * nch * width);
  const dv = new DataView(data.buffer);
  for (let i = 0; i < n; i++)
    for (let c = 0; c < nch; c++) {
      const o = (i * nch + c) * width;
      const x = ch[c][i];
      if (fmt === "f32") dv.setFloat32(o, x, true);
      else if (fmt === "pcm16") dv.setInt16(o, Math.max(-32768, Math.min(32767, Math.round(x * 32767))), true);
      else {
        const v = Math.max(-8388608, Math.min(8388607, Math.round(x * 8388607)));
        data[o] = v & 0xff;
        data[o + 1] = (v >> 8) & 0xff;
        data[o + 2] = (v >> 16) & 0xff;
      }
    }
  const head = new Uint8Array(44);
  const hv = new DataView(head.buffer);
  head.set([..."RIFF"].map((c) => c.charCodeAt(0)), 0);
  hv.setUint32(4, 36 + data.length, true);
  head.set([..."WAVEfmt "].map((c) => c.charCodeAt(0)), 8);
  hv.setUint32(16, 16, true);
  hv.setUint16(20, fmt === "f32" ? 3 : 1, true);
  hv.setUint16(22, nch, true);
  hv.setUint32(24, rate, true);
  hv.setUint32(28, rate * nch * width, true);
  hv.setUint16(32, nch * width, true);
  hv.setUint16(34, 8 * width, true);
  head.set([..."data"].map((c) => c.charCodeAt(0)), 36);
  hv.setUint32(40, data.length, true);
  const out = new Uint8Array(44 + data.length);
  out.set(head);
  out.set(data, 44);
  return out;
}

/** The 80-bit extended number of a whole sample rate. */
function ext80(rate: number): Uint8Array {
  const e = Math.floor(Math.log2(rate));
  const out = new Uint8Array(10);
  const exp = 16383 + e;
  out[0] = (exp >> 8) & 0x7f;
  out[1] = exp & 0xff;
  let m = BigInt(rate) << BigInt(63 - e);
  for (let i = 9; i >= 2; i--) {
    out[i] = Number(m & 0xffn);
    m >>= 8n;
  }
  return out;
}

type AiffKind = "pcm16" | "pcm8" | "pcm24" | "sowt" | "fl32";

function aiffBytes(ch: Float64Array[], rate: number, kind: AiffKind): Uint8Array {
  const aifc = kind === "sowt" || kind === "fl32";
  const width = kind === "pcm8" ? 1 : kind === "pcm24" ? 3 : kind === "fl32" ? 4 : 2;
  const n = ch[0].length;
  const nch = ch.length;
  const body = new Uint8Array(n * nch * width);
  const dv = new DataView(body.buffer);
  for (let i = 0; i < n; i++)
    for (let c = 0; c < nch; c++) {
      const o = (i * nch + c) * width;
      const x = ch[c][i];
      if (kind === "fl32") dv.setFloat32(o, x, false);
      else if (kind === "pcm8") dv.setInt8(o, Math.max(-128, Math.min(127, Math.round(x * 127))));
      else if (kind === "pcm24") {
        const v = Math.max(-8388608, Math.min(8388607, Math.round(x * 8388607)));
        body[o] = (v >> 16) & 0xff;
        body[o + 1] = (v >> 8) & 0xff;
        body[o + 2] = v & 0xff;
      } else dv.setInt16(o, Math.max(-32768, Math.min(32767, Math.round(x * 32767))), kind !== "sowt");
    }
  const commLen = aifc ? 24 : 18;
  const comm = new Uint8Array(commLen);
  const cv = new DataView(comm.buffer);
  cv.setInt16(0, nch, false);
  cv.setUint32(2, n, false);
  cv.setInt16(6, 8 * width, false);
  comm.set(ext80(rate), 8);
  if (aifc) {
    comm.set([...(kind === "sowt" ? "sowt" : "fl32")].map((c) => c.charCodeAt(0)), 18);
    // an empty compression name (a Pascal string: its length 0, padded)
  }
  const chunks: [string, Uint8Array][] = [["COMM", comm], ["SSND", (() => {
    const s = new Uint8Array(8 + body.length);
    s.set(body, 8);
    return s;
  })()]];
  if (aifc) chunks.unshift(["FVER", Uint8Array.of(0xa2, 0x80, 0x51, 0x40)]);
  const size = 4 + chunks.reduce((t, [, d]) => t + 8 + d.length + (d.length & 1), 0);
  const out = new Uint8Array(8 + size);
  const ov = new DataView(out.buffer);
  out.set([..."FORM"].map((c) => c.charCodeAt(0)), 0);
  ov.setUint32(4, size, false);
  out.set([...(aifc ? "AIFC" : "AIFF")].map((c) => c.charCodeAt(0)), 8);
  let off = 12;
  for (const [id, d] of chunks) {
    out.set([...id].map((c) => c.charCodeAt(0)), off);
    ov.setUint32(off + 4, d.length, false);
    out.set(d, off + 8);
    off += 8 + d.length + (d.length & 1);
  }
  return out;
}

interface Job {
  id: string;
  file: string;
  bytes: Uint8Array;
  /** mkrevir's synthetic room, no file. */
  synthetic?: boolean;
}

const JOBS: Job[] = [
  // longer than kept: faded; a little silence before the sound: the onset cut
  { id: "wav 48k stereo 24-bit, 1.2 s, 6 ms before the sound", file: "hall48.wav", bytes: wavBytes(room(48000, 1.2, 2, { seed: 1, predelayMs: 6, rt60: 0.9 }), 48000, "pcm24") },
  // shorter than kept: no fade; 44.1 kHz; mono: both sides the same
  { id: "wav 44.1k mono 16-bit, 0.4 s", file: "small44.wav", bytes: wavBytes(room(44100, 0.4, 1, { seed: 2, rt60: 0.25 }), 44100, "pcm16") },
  { id: "wav 96k stereo float, 0.8 s", file: "plate96.wav", bytes: wavBytes(room(96000, 0.8, 2, { seed: 3, rt60: 0.6 }), 96000, "f32") },
  // already at 24 kHz: not resampled
  { id: "wav 24k stereo 16-bit, 0.9 s", file: "room24.wav", bytes: wavBytes(room(24000, 0.9, 2, { seed: 4, predelayMs: 2, rt60: 0.7 }), 24000, "pcm16") },
  { id: "aiff 48k stereo 16-bit, 0.7 s", file: "booth.aiff", bytes: aiffBytes(room(48000, 0.7, 2, { seed: 5, rt60: 0.4 }), 48000, "pcm16") },
  { id: "aiff-c sowt 44.1k mono, 1.0 s", file: "church.aifc", bytes: aiffBytes(room(44100, 1.0, 1, { seed: 6, rt60: 1.6 }), 44100, "sowt") },
  { id: "aiff-c fl32 48k stereo, 0.5 s", file: "studio.aif", bytes: aiffBytes(room(48000, 0.5, 2, { seed: 7, rt60: 0.3 }), 48000, "fl32") },
  { id: "aiff 48k mono 8-bit, 0.3 s", file: "tiny.aif", bytes: aiffBytes(room(48000, 0.3, 1, { seed: 8, rt60: 0.2 }), 48000, "pcm8") },
  { id: "aiff 48k stereo 24-bit, 0.75 s", file: "deep.aif", bytes: aiffBytes(room(48000, 0.75, 2, { seed: 9, predelayMs: 1, rt60: 0.5 }), 48000, "pcm24") },
  { id: "silence", file: "silence.wav", bytes: wavBytes([new Float64Array(4800)], 48000, "pcm16") },
  { id: "not audio", file: "notes.wav", bytes: new TextEncoder().encode("these are words, not a WAV file at all") },
  { id: "the synthetic room", file: "Synthetic", bytes: new Uint8Array(0), synthetic: true },
];
for (const j of JOBS) if (!j.synthetic) writeFileSync(join(DIR, j.file), j.bytes);

/** What the TypeScript makes of a job: the .rir file's words and the info, or the error. */
function tsRun(j: Job): { words: Uint32Array; info: RoomInfo; pair: number; summary: [Uint32Array, Uint32Array] } | { error: string } {
  try {
    const f = j.synthetic ? synthetic() : fromAudio(readAudio(j.bytes), j.file);
    const x = level(f.left, f.right, f.info);
    // (the frozen mkrevir writes format 1: the sides alone)
    const bytes = roomFile(x, nameOf(j.file), 1);
    return { words: new Uint32Array(bytes.buffer, bytes.byteOffset, bytes.length / 4), info: x.info, pair: x.pair, summary: summaryWords(x.left, x.right, x.info) };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

const nameOf = (file: string) => file.replace(/\.[^.]*$/, "").slice(0, 12);

// ---------------------------------------------------------------- running the Python

type PyResult = { error: string } | { info: RoomInfo & { pair: number }; words: number[]; summary: [number[], number[]] };

function runPython(jobs: Job[], part: number): Promise<Record<string, PyResult>> {
  const spec = join(DIR, `jobs-${part}.json`);
  writeFileSync(spec, JSON.stringify({ jobs: jobs.map((j) => ({ id: j.id, file: j.synthetic ? null : join(DIR, j.file), name: nameOf(j.file) })) }));
  return new Promise((resolve, reject) => {
    const p = spawn("python3", ["-B", REF, spec], { cwd: DIR, env: { ...process.env, AMPLIFIRE_ROOM: TOOLS } });
    let out = "";
    let err = "";
    p.stdout.on("data", (b: Buffer) => (out += b));
    p.stderr.on("data", (b: Buffer) => (err += b));
    p.on("error", reject);
    p.on("close", (code) => {
      if (code !== 0) return reject(new Error(`roomprep_ref.py exited with ${code}: ${err}`));
      resolve(JSON.parse(out).results as Record<string, PyResult>);
    });
  });
}

let refPromise: Promise<Record<string, PyResult>> | null = null;
function reference(): Promise<Record<string, PyResult>> {
  if (refPromise === null) {
    const k = Math.max(1, Math.min(availableParallelism(), JOBS.length));
    const parts: Job[][] = Array.from({ length: k }, () => []);
    JOBS.forEach((j, i) => parts[i % k].push(j));
    refPromise = Promise.all(parts.map((p, i) => runPython(p, i))).then((rs) => Object.assign({}, ...rs));
  }
  return refPromise;
}

/** Distance between two float32 bit patterns in units in the last place. */
function ulps(a: number, b: number): number {
  const ordered = (w: number) => (w & 0x80000000 ? -(w & 0x7fffffff) : w);
  return Math.abs(ordered(a) - ordered(b));
}

/** The words of two .rir files compared: the file's header and the sides' headers but the pair
 * word bit for bit; the taps bit for bit or at most 1 ulp. Returns the taps that differ. */
function compareRir(js: ArrayLike<number>, py: ArrayLike<number>, where: string): number {
  assert.equal(js.length, py.length, `${where}: words`);
  assert.deepEqual(Array.from(js).slice(0, 16), Array.from(py).slice(0, 16), `${where}: the file's header and the name`);
  let differ = 0;
  for (const side of [0, 1]) {
    const at = 16 + side * SIDE_WORDS;
    for (let i = 0; i < 8; i++) if (i !== 2) assert.equal(js[at + i], py[at + i], `${where}: side ${side} header word ${i}`);
    for (let i = at + 8; i < at + SIDE_WORDS; i++) {
      if (js[i] === py[i]) continue;
      differ++;
      assert.ok(ulps(js[i], py[i]) <= 1, `${where}: side ${side} tap ${SIDE_WORDS - 1 - (i - at)} differs by ${ulps(js[i], py[i])} ulp`);
    }
  }
  if (!differ) assert.equal(js[18], py[18], `${where}: the pair's number, every tap the same`);
  assert.equal(js[18], js[16 + SIDE_WORDS + 2], `${where}: one pair number in both sides`);
  return differ;
}

// ---------------------------------------------------------------- tests

test("SHA-256: the standard's examples", () => {
  const hex = (b: Uint8Array) => Array.from(b, (v) => v.toString(16).padStart(2, "0")).join("");
  const enc = (s: string) => new TextEncoder().encode(s);
  assert.equal(hex(sha256(enc(""))), "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
  assert.equal(hex(sha256(enc("abc"))), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  assert.equal(hex(sha256(enc("abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq"))), "248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1");
  assert.equal(hex(sha256(new Uint8Array(1000).fill(0x61))), "41edece42d63e8d9bf515a9ba6932e1c20cbc9f5a5d134645adb5db1b9737ea3");
  assert.equal(pairId(Uint8Array.of(0, 0, 0, 0, 9)), 1, "never 0");
  assert.equal(pairId(Uint8Array.of(0x22, 0x3a, 0x33, 0x9b)), 0x9b333a22, "low byte first");
});

test("the synthetic room against build/img-room/rir/synthetic.rir, word for word", { skip: !existsSync(SYNTHETIC_RIR) && `no ${SYNTHETIC_RIR}` }, (t) => {
  const file = readFileSync(SYNTHETIC_RIR);
  const ref = roomRead(file);
  assert.equal(ref.name, "Synthetic   ");
  assert.equal(ref.pair, 0x9b333a22);
  const s = synthetic();
  const x = level(s.left, s.right, s.info);
  const mine = roomFile(x, "Synthetic", 1);
  const w = new Uint32Array(mine.buffer, mine.byteOffset, mine.length / 4);
  const fw = new Uint32Array(file.buffer.slice(file.byteOffset, file.byteOffset + file.length));
  const differ = compareRir(w, fw, "synthetic");
  t.diagnostic(`synthetic room: ${differ} of ${2 * ROOM_TAPS} taps differ (at most 1 ulp); pair ${x.pair.toString(16)} against ${ref.pair.toString(16)}`);
  // the file read back and written again: the same bytes
  const again = roomFile({ left: sideTaps(ref.left), right: sideTaps(ref.right), pair: ref.pair, info: x.info }, ref.name.trim(), 1);
  assert.deepEqual(Buffer.from(again), file);
  assert.equal(ref.format, 1);
  assert.deepEqual(ref.summaries, [new Uint32Array(0), new Uint32Array(0)], "format 1: no summaries");
});

test("the .rir file: format 2 carries the summaries behind the sides; both formats read; what is none refused", () => {
  const s = synthetic();
  const x = level(s.left, s.right, s.info);
  const two = roomFile(x, "Two");
  assert.equal(two.length, 4 * (16 + 2 * 15880 + 2 * 89));
  const r = roomRead(two);
  assert.deepEqual([r.format, r.name, r.pair], [2, "Two         ", x.pair]);
  assert.deepEqual(r.summaries, summaryWords(x.left, x.right, x.info));
  assert.deepEqual(decodeSummary(...r.summaries), summarizeRoom(x.left, x.right, x.info));
  assert.equal(r.left.length, 15880, "the side alone; its summary apart");
  const one = roomRead(roomFile(x, "One", 1));
  assert.deepEqual([one.format, one.left, one.right], [1, r.left, r.right]);
  // what is none: as mkrevir.room_read says it
  const fmt = /not a \.rir file of a format this knows/;
  assert.throws(() => roomRead(new Uint8Array(100)), fmt);
  assert.throws(() => roomRead(new Uint8Array(8)), fmt);
  const word = (bytes: Uint8Array, i: number, v: number) => {
    const b = bytes.slice();
    new DataView(b.buffer).setUint32(4 * i, v, true);
    return b;
  };
  assert.throws(() => roomRead(word(two, 1, 3)), fmt, "format 3");
  assert.throws(() => roomRead(word(roomFile(x, "One", 1), 3, 89)), fmt, "format 1 with summary words");
  assert.throws(() => roomRead(word(two, 3, 257)), fmt, "more than 256 words a side");
  assert.throws(() => roomRead(two.subarray(0, two.length - 4)), /not a \.rir file: \d+ bytes, not \d+/);
  assert.throws(() => roomRead(word(two, 16 + 1, 1)), /a side's header is wrong/, "the left side says it is the right one");
  assert.throws(() => roomFile(x, "naïve"), /printable ASCII/);
});

/** The firmware tree's mkrevir.py (read only; ~/projects/amplifire-nam/tools, or $AMPLIFIRE_NEXT;
 * until 2026-12-08 a frozen staging tree in its build/, which a cleanup removed): its .rir file of format 2 for the synthetic
 * room, or why there is none. Nothing is written there (-B, sys.dont_write_bytecode). */
function liveRir(): Buffer | string {
  const tools = process.env.AMPLIFIRE_NEXT || join(homedir(), "projects/amplifire-nam/tools");
  if (!existsSync(join(tools, "mkrevir.py"))) return `no ${join(tools, "mkrevir.py")}`;
  const out = join(DIR, "live.rir");
  const code =
    "import sys; sys.dont_write_bytecode = True; sys.path.insert(0, sys.argv[1]); import mkrevir, roomlay\n" +
    "if 'summary' not in mkrevir.room_file.__code__.co_varnames: sys.exit(3)\n" +
    "l, r, i = mkrevir.responses(None, roomlay.TAPS, mkrevir.FADE, 0.0, multiple=1)\n" +
    "open(sys.argv[2], 'wb').write(mkrevir.room_file(l, r, i, 'Synthetic'))";
  const r = spawnSync("python3", ["-B", "-c", code, tools, out], { cwd: DIR });
  if (r.status === 3) return "its mkrevir.py writes no format 2";
  if (r.status !== 0) return `its mkrevir.py did not run: ${String(r.stderr).trim().split("\n").pop()}`;
  return readFileSync(out);
}
const LIVE = SKIP ? null : liveRir();
if (typeof LIVE === "string") console.log(`roomprep: the merged image's mkrevir.py (format 2) skipped: ${LIVE}`);

test("format 2 as the merged image's mkrevir.py writes it: the same file", { skip: (SKIP || typeof LIVE === "string") && `${SKIP || LIVE}` }, (t) => {
  const file = LIVE as Buffer;
  const ref = roomRead(file);
  assert.equal(ref.format, 2);
  const s = synthetic();
  const x = level(s.left, s.right, s.info);
  const mine = roomFile(x, "Synthetic");
  assert.equal(mine.length, file.length);
  const w = new Uint32Array(mine.buffer, mine.byteOffset, mine.length / 4);
  const fw = new Uint32Array(file.buffer.slice(file.byteOffset, file.byteOffset + file.length));
  const n = 16 + 2 * 15880;
  assert.deepEqual(Array.from(w.subarray(0, n)), Array.from(fw.subarray(0, n)), "the header, the name, both sides");
  const steps = compareSummary([w.slice(n, n + 89), w.slice(n + 89)], [Array.from(fw.slice(n, n + 89)), Array.from(fw.slice(n + 89))], "format 2");
  t.diagnostic(`the merged image's mkrevir.py, format 2: the sides bit for bit, ${steps} summary values a step off`);
});

/** Two sides' summary words against the Python's: the integers the same, every quantised value
 * within one step. Returns how many are a step off. */
function compareSummary(js: Uint32Array[], py: number[][], where: string): number {
  let off = 0;
  const near = (a: number, b: number, what: string) => {
    assert.ok(Math.abs(a - b) <= 1, `${where}: ${what} ${a}, Python ${b}`);
    if (a !== b) off++;
  };
  const s16 = (v: number) => ((v & 0xffff) ^ 0x8000) - 0x8000;
  const s8 = (v: number) => ((v & 0xff) ^ 0x80) - 0x80;
  const byte = (w: ArrayLike<number>, i: number, k: number) => (w[i + (k >> 2)] >>> (8 * (k & 3))) & 0xff;
  for (const side of [0, 1]) {
    const a = js[side];
    const b = py[side];
    assert.equal(a.length, SUM_WORDS);
    assert.equal(b.length, SUM_WORDS);
    assert.deepEqual(Array.from(a.subarray(0, 7)), b.slice(0, 7), `${where}: side ${side} words 0-6`);
    for (const k of [7, 8]) {
      near(s16(a[k]), s16(b[k]), `side ${side} word ${k} low`);
      near(s16(a[k] >>> 16), s16(b[k] >>> 16), `side ${side} word ${k} high`);
    }
    near(a[9] & 0xffff, b[9] & 0xffff, `side ${side} decay time`);
    assert.equal(a[9] >>> 16, b[9] >>> 16);
    for (let k = 0; k < 132; k++) near(byte(a, 10, k), byte(b, 10, k), `side ${side} envelope ${k}`);
    for (let k = 0; k < 56; k++) near(s8(byte(a, 43, k)), s8(byte(b, 43, k)), `side ${side} band ${k}`);
    for (let k = 0; k < 128; k++) near(s8(byte(a, 57, k)), s8(byte(b, 57, k)), `side ${side} thumbnail ${k}`);
  }
  return off;
}

test("prepareRoom as mkrevir.py --room", { skip: SKIP }, async (t) => {
  const ref = await reference();
  let differ = 0;
  let taps = 0;
  let steps = 0;
  let values = 0;
  for (const j of JOBS) {
    await t.test(j.id, () => {
      const py = ref[j.id];
      const js = tsRun(j);
      if ("error" in py) {
        assert.ok("error" in js, `the Python refused: ${py.error}`);
        assert.equal((js as { error: string }).error, py.error);
        return;
      }
      assert.ok(!("error" in js), `the TypeScript refused: ${"error" in js ? js.error : ""}`);
      const { info, words, pair, summary } = js as { words: Uint32Array; info: RoomInfo; pair: number; summary: [Uint32Array, Uint32Array] };
      const p = py.info;
      for (const k of ["source", "format", "rate", "frames", "seconds", "onset", "cut_before", "ramp", "kept_seconds", "longer_than_kept", "fade_taps", "fade_seconds", "taps", "fs", "gain_db"] as const)
        assert.deepEqual(info[k], p[k], k);
      assert.deepEqual(info.resample, p.resample);
      for (const k of ["decay_at_cut_db", "decay_at_fade_start_db"].filter((k) => k in p) as ("decay_at_cut_db" | "decay_at_fade_start_db")[])
        assert.ok(Math.abs(info[k]! - p[k]!) <= 0.1 + 1e-9, `${k} ${info[k]}, Python ${p[k]}`);
      // the summary words: room_summary.py, the function for mkrevir.py, against summaryWords
      steps += compareSummary(summary, py.summary, j.id);
      values += 2 * (5 + 132 + 53 + 128);
      assert.ok(decodeSummary(...summary), "the summary reads back");
      assert.ok(Math.abs(info.level_factor - p.level_factor) <= 1e-12 * p.level_factor, `level ${info.level_factor}, Python ${p.level_factor}`);
      for (const k of ["energy", "peak", "sum_abs"] as const)
        for (const i of [0, 1]) assert.ok(Math.abs(info[k][i] - p[k][i]) <= 1e-6 * Math.abs(p[k][i]), `${k}[${i}] ${info[k][i]}, Python ${p[k][i]}`);
      const d = compareRir(words, py.words, j.id);
      if (!d) {
        assert.equal(info.sha256, p.sha256);
        assert.equal(pair, p.pair);
      }
      differ += d;
      taps += 2 * ROOM_TAPS;
    });
  }
  t.diagnostic(`taps not bit for bit the Python's: ${differ} of ${taps}, each 1 ulp`);
  t.diagnostic(`summary values a step off the Python's: ${steps} of ${values}`);
});

test("reading: WAV and AIFF, mono doubled, what is not read", () => {
  const st = readAudio(aiffBytes(room(48000, 0.05, 2, { seed: 11 }), 48000, "pcm24"));
  assert.equal(st.description, "AIFF, 48000 Hz, 24-bit PCM, 2 channels");
  assert.equal(st.channels, 2);
  const mono = readAudio(wavBytes(room(44100, 0.05, 1, { seed: 12 }), 44100, "pcm16"));
  assert.equal(mono.description, "WAV, 44100 Hz, 16-bit PCM, 1 channel");
  assert.deepEqual(Array.from(mono.chans[0]), Array.from(mono.chans[1]), "mono: both sides the same");
  assert.equal(readAudio(aiffBytes(room(44100, 0.05, 1, { seed: 13 }), 44100, "sowt")).description, "AIFF-C, 44100 Hz, 16-bit PCM, 1 channel");
  assert.throws(() => readAudio(new Uint8Array(20)), /neither a WAV \(RIFF\) nor an AIFF \(FORM\) file/);
});

test("what is shown of a response: its decay time and where it ends", () => {
  const s = synthetic();
  const x = level(s.left, s.right, s.info);
  const sum = summarizeRoom(x.left, x.right);
  assert.equal(sum.seconds, ROOM_TAPS / 24000);
  assert.equal(sum.env[0].length, Math.floor(ROOM_TAPS / 120));
  // the synthetic room: its dark part falls 60 dB in 0.38 s, its top in 0.2 s
  for (const r of sum.rt60) assert.ok(r !== null && r > 0.2 && r < 0.45, `decay time ${r}`);
  for (const r of sum.ring) assert.ok(r > 0.15 && r < 0.55, `it has died away before its end: heard for ${r} s`);
  assert.equal(Math.max(...sum.env[0]), 0, "the loudest stretch is 0 dB");
  // a long hall cut to the 0.661 s: heard to its end, its decay time longer than what is kept
  const long = room(24000, 2, 2, { seed: 14, rt60: 3 });
  const f = fromAudio({ chans: [long[0], long[1]], rate: 24000, channels: 2, description: "" }, "long");
  const cut = summarizeRoom(f.left, f.right);
  assert.ok(cut.ring[0] > sum.seconds - 0.03, `heard to its end: ${cut.ring[0]} s`);
  assert.equal(f.info.fade_taps, 3968, "faded over the last quarter");
});
