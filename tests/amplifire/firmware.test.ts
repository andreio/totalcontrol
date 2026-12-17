// The Firmware section: the flasher (src/amplifire/flash.ts, tools/dsp_flash.py's way in the
// browser) against a stand-in for the pedal's controller, the files checked against the manifest
// before anything is erased, what the pedal runs and what each state offers (firmware.ts), and
// the two builds of the main DSP told apart.
//
//   node --test tests/amplifire/firmware.test.ts
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";

import {
  BITREV,
  CHUNK,
  FlashFailed,
  ImageRefused,
  KERNEL_LEN,
  bitReverse,
  checkImage,
  checkModel,
  recoveryText,
  runFlash,
  sha256Hex,
  type FlashPort,
  type FlashStep,
  type FlashWire,
} from "../../src/amplifire/flash.ts";
import { AF3_BUILD_TEXT, BUILD_TEXT, buildOf, buildsFor, fileById, firmwareState, offers, planFor, stateText, type FirmwareState } from "../../src/amplifire/firmware.ts";
import { FIRMWARE_FILES, NAM_AMP_PROGRAM, NAM_VERSION, type FirmwareFile } from "../../src/amplifire/firmwareManifest.ts";
import { HidTransport, type HidDevice } from "../../src/amplifire/hid.ts";
import { FakePedal, VirtualTransport } from "../../src/amplifire/fakePedal.ts";
import { Schema } from "../../src/amplifire/schema.ts";
import { Session } from "../../src/amplifire/session.ts";
import { BOOT_FLASH_BYTES_AF3, MODEL_AF3, MODEL_AF6, MODEL_AF12, bootFlashBytes, firmwareModelProblem, modelName, storeChip, storeChipText } from "../../src/amplifire/hardware.ts";

// ------------------------------------------------------------------ a stand-in controller

interface ControllerOptions {
  model?: number;
  /** DSP 1's version as the controller reports it; null: DSP 1 silent (B5 refused). */
  dsp?: number[] | null;
  /** Refuse the n-th erase (1-based); or never answer it. */
  refuseErase?: number;
  stallErase?: number;
  /** Refuse the B2 that would write past this byte of a DSP's flash (that DSP: refuseWriteDsp). */
  refuseWriteAt?: number;
  refuseWriteDsp?: 1 | 2;
}

/** The PIC as docs/notes/pic-usb.md has it: B1 erases chip n (its counter to 0), B2 appends at the
 * counter, B3 closes and restarts (the device goes away), B5 says the versions and the model. */
class Controller {
  readonly opts: ControllerOptions;
  readonly flash: Record<1 | 2, number[]> = { 1: [], 2: [] };
  chip: 1 | 2 | null = null;
  erases: number[] = [];
  closes = 0;
  pieces: number[] = [];
  sent: number[] = [];
  gone = false;
  constructor(opts: ControllerOptions = {}) {
    this.opts = opts;
  }
  handle(r: Uint8Array): Uint8Array | null {
    this.sent.push(r[0]);
    const reply = (ack: boolean, cmd: number, extra: number[] = []) => Uint8Array.from([ack ? 0xc0 : 0xc1, 1 + extra.length, cmd, ...extra]);
    switch (r[0]) {
      case 0xb1: {
        assert.deepEqual([...r.subarray(1, 7)], [5, r[2], 0x12, 0x23, 0x34, 0x45], "the erase's magic");
        const n = this.erases.length + 1;
        this.erases.push(r[2] === 1 ? 2 : 1);
        if (this.opts.stallErase === n) return null;
        if (this.opts.refuseErase === n) return reply(false, 0xb1);
        this.chip = r[2] === 1 ? 2 : 1;
        this.flash[this.chip] = [];
        return reply(true, 0xb1);
      }
      case 0xb2: {
        const len = r[1];
        assert.ok(len >= 1 && len <= CHUNK, `a piece of ${len} bytes`);
        const chip = this.chip!;
        if (this.opts.refuseWriteAt !== undefined && chip === (this.opts.refuseWriteDsp ?? chip) && this.flash[chip].length + len > this.opts.refuseWriteAt) return reply(false, 0xb2);
        this.pieces.push(len);
        this.flash[chip].push(...r.subarray(2, 2 + len));
        return reply(true, 0xb2);
      }
      case 0xb3:
        this.closes++;
        this.gone = true;
        return null;
      case 0xb5: {
        if (this.opts.dsp === null) return reply(false, 0xb5);
        const d = this.opts.dsp ?? [6, 2, 0];
        return Uint8Array.from([0xc0, 8, 0xb5, 3, 4, 1, d[0], d[1], d[2], this.opts.model ?? 1]);
      }
      default:
        return null;
    }
  }
}

/** A link to it on a clock of its own (time passes only while a read waits). */
class Wire implements FlashWire {
  private readonly c: Controller;
  private inbox: Uint8Array[] = [];
  private time = 0;
  closed = false;
  constructor(c: Controller) {
    this.c = c;
  }
  async write(r: Uint8Array) {
    if (this.closed || this.c.gone) throw new Error("the pedal is not connected");
    const reply = this.c.handle(r);
    if (reply) this.inbox.push(reply);
  }
  async read(ms: number) {
    const r = this.inbox.shift();
    if (r) return r;
    this.time += ms;
    return null;
  }
  now() {
    return this.time;
  }
  async close() {
    this.closed = true;
  }
}

class Port implements FlashPort {
  readonly c: Controller;
  opens = 0;
  reopens = 0;
  comesBack: boolean;
  constructor(c: Controller, comesBack = true) {
    this.c = c;
    this.comesBack = comesBack;
  }
  async open() {
    assert.ok(!this.c.gone, "opened only while the controller is there");
    this.opens++;
    return new Wire(this.c);
  }
  async reopen() {
    this.reopens++;
    if (!this.comesBack) return false;
    this.c.gone = false; // the controller restarted and enumerated again
    return true;
  }
}

/** An image as the pedal's are: a "kernel" first (here a made-up one, with its own hash). */
const KERNEL = Uint8Array.from({ length: KERNEL_LEN }, (_, i) => (i * 7 + 3) & 255);
function image(n: number, seed: number) {
  const b = new Uint8Array(n);
  b.set(KERNEL);
  for (let i = KERNEL_LEN; i < n; i++) b[i] = (i * seed + (i >> 3)) & 255;
  return b;
}
async function entry(bytes: Uint8Array, over: Partial<FirmwareFile>): Promise<FirmwareFile> {
  return { id: "nam-dsp2", name: "test.ldr", whose: "nam", version: NAM_VERSION, dsp: 2, build: null, size: bytes.length, sha256: await sha256Hex(bytes), ...over };
}
const steps = (amp: Uint8Array, main: Uint8Array): FlashStep[] => [
  { dsp: 2, file: { ...fileById("nam-dsp2"), size: amp.length }, bytes: amp },
  { dsp: 1, file: { ...fileById("nam-dsp1-standard"), size: main.length }, bytes: main },
];

// ------------------------------------------------------------------ the bytes on the wire

test("each byte bit-reversed, in order, in pieces of at most 62; erase first; one close at the end", async () => {
  assert.deepEqual([BITREV[0x01], BITREV[0x80], BITREV[0x12], BITREV[0xf0], BITREV[0xff]], [0x80, 0x01, 0x48, 0x0f, 0xff]);
  const img = image(5000, 13);
  assert.deepEqual(bitReverse(bitReverse(img)), img);
  const c = new Controller();
  const port = new Port(c);
  const seen: string[] = [];
  const out = await runFlash(port, [{ dsp: 1, file: fileById("nam-dsp1-standard"), bytes: img }], {
    progress: (p) => seen.push(`${p.dsp}:${p.stage}`),
  });
  assert.deepEqual(out, { ok: true });
  assert.deepEqual(c.flash[1], [...bitReverse(img)]);
  assert.deepEqual(c.flash[2], []);
  assert.deepEqual(c.erases, [1]);
  assert.ok(c.pieces.every((n) => n <= 62) && c.pieces.slice(0, -1).every((n) => n === 62));
  assert.equal(c.pieces.length, Math.ceil(5000 / 62));
  assert.equal(c.sent[0], 0xb1);
  assert.equal(c.sent[c.sent.length - 1], 0xb3);
  assert.equal(c.closes, 1);
  assert.equal(seen[0], "1:erase");
  assert.ok(seen.includes("1:write"));
});

test("both DSPs in one session (the amp DSP first) with one restart; or one DSP a session, the pedal found again between", async () => {
  const amp = image(3000, 5);
  const main = image(7000, 11);
  const c = new Controller();
  const port = new Port(c);
  const restarts: boolean[] = [];
  assert.deepEqual(await runFlash(port, steps(amp, main), { restarting: (more) => restarts.push(more) }), { ok: true });
  assert.deepEqual(c.erases, [2, 1], "the amp DSP first");
  assert.deepEqual([c.flash[2], c.flash[1]], [[...bitReverse(amp)], [...bitReverse(main)]]);
  assert.deepEqual([c.closes, port.opens, port.reopens, restarts], [1, 1, 0, [false]]);

  const c2 = new Controller();
  const port2 = new Port(c2);
  const restarts2: boolean[] = [];
  assert.deepEqual(await runFlash(port2, steps(amp, main), { oneSession: false, restarting: (more) => restarts2.push(more) }), { ok: true });
  assert.deepEqual([c2.flash[2], c2.flash[1]], [[...bitReverse(amp)], [...bitReverse(main)]]);
  assert.deepEqual([c2.closes, port2.opens, port2.reopens, restarts2], [2, 2, 1, [true, false]]);

  // the pedal does not come back after the first restart: said, with what is left
  const c3 = new Controller();
  const out = await runFlash(new Port(c3, false), steps(amp, main), { oneSession: false });
  assert.equal(out.ok, false);
  if (!out.ok) {
    assert.deepEqual(out.done.map((x) => x.dsp), [2]);
    assert.deepEqual(out.left.map((x) => x.dsp), [1]);
    assert.match(recoveryText(out), /connect again and run it once more/);
  }
});

test("an erase refused: nothing written, the session closed (the DSPs released), the next click said", async () => {
  const c = new Controller({ refuseErase: 1 });
  const out = await runFlash(new Port(c), steps(image(2000, 3), image(2000, 4)));
  assert.equal(out.ok, false);
  if (out.ok) return;
  assert.ok(out.failed instanceof FlashFailed && out.failed.stage === "erase" && out.failed.dsp === 2);
  assert.equal(c.pieces.length, 0, "nothing written");
  assert.equal(c.closes, 1);
  assert.equal(out.closed, true);
  assert.equal(out.fallback, false);
  assert.match(recoveryText(out), /refused to erase the amp DSP.*controller is untouched: connect again and run it once more/);
  // an erase that does not answer within its minute
  const s = new Controller({ stallErase: 1 });
  const stalled = await runFlash(new Port(s), steps(image(2000, 3), image(2000, 4)));
  assert.ok(!stalled.ok && /within a minute/.test(stalled.error));
});

test("a write refused half way: said as partly written; written again whole by running it once more", async () => {
  const amp = image(4000, 7);
  const c = new Controller({ refuseWriteAt: 2000, refuseWriteDsp: 2 });
  const out = await runFlash(new Port(c), steps(amp, image(3000, 9)));
  assert.equal(out.ok, false);
  if (out.ok) return;
  assert.ok(out.failed instanceof FlashFailed && out.failed.stage === "write" && out.failed.at > 0 && out.failed.at <= 2000);
  assert.ok(c.flash[2].length < amp.length && c.flash[2].length > 0);
  assert.deepEqual(c.flash[1], [], "the main DSP not touched");
  assert.equal(c.closes, 1);
  assert.match(recoveryText(out), /only partly written.*controller is untouched: connect again and run it once more/);
  // run again: the failed step on, whole
  const again = new Controller();
  assert.deepEqual(await runFlash(new Port(again), out.left), { ok: true });
  assert.deepEqual(again.flash[2], [...bitReverse(amp)]);
});

test("one session, its second erase refused: closed, said in a sentence, the rest one DSP a session", async () => {
  const amp = image(3000, 5);
  const main = image(4000, 6);
  const c = new Controller({ refuseErase: 2 });
  const port = new Port(c);
  const out = await runFlash(port, steps(amp, main));
  assert.equal(out.ok, false);
  if (out.ok) return;
  assert.equal(out.fallback, true);
  assert.deepEqual(out.done.map((x) => x.dsp), [2]);
  assert.deepEqual(out.left.map((x) => x.dsp), [1]);
  assert.deepEqual(c.flash[2], [...bitReverse(amp)], "the amp DSP written whole");
  assert.equal(c.closes, 1);
  assert.match(recoveryText(out), /pick it in the browser's list once more and the rest is written one DSP at a time/);
  // he picks it again: the rest, one DSP a session
  const c2 = new Controller();
  assert.deepEqual(await runFlash(new Port(c2), out.left, { oneSession: false }), { ok: true });
  assert.deepEqual(c2.flash[1], [...bitReverse(main)]);
});

test("AmpliFIRE 12, 6 and 3 can be written; unidentified models are refused before erase", async () => {
  for (const model of [MODEL_AF12, MODEL_AF6, MODEL_AF3]) {
    const supported = new Controller({ model });
    assert.deepEqual(await runFlash(new Port(supported), steps(image(2000, 3), image(2000, 4)), { check: (w) => checkModel(w, model) }), { ok: true });
  }
  const c = new Controller({ model: 99 });
  const out = await runFlash(new Port(c), steps(image(2000, 3), image(2000, 4)), { check: (w) => checkModel(w, null) });
  assert.ok(!out.ok && /model 99.*not supported.*Nothing was erased/.test(out.error));
  assert.deepEqual(c.sent, [0xb5]);
});

test("AmpliFIRE 3: Standard only (no Fast to choose or switch to), Atomic's own AmpliFIRE 3 image to go back, images of 256 KB at most", async () => {
  assert.equal(firmwareModelProblem(MODEL_AF3), null);
  assert.deepEqual(buildsFor(MODEL_AF3), ["standard"]);
  assert.deepEqual([buildsFor(MODEL_AF12), buildsFor(MODEL_AF6), buildsFor(null)], [["standard", "fast"], ["standard", "fast"], ["standard", "fast"]]);
  assert.match(AF3_BUILD_TEXT, /^Standard: .*400 MHz.*Fast \(425 MHz\) is not offered for the AmpliFIRE 3: its chips have not been tested above that clock/);
  const atomic = firmwareState({ controller: { dsp: [6, 2, 0], model: MODEL_AF3 } });
  assert.deepEqual(atomic, { kind: "atomic", version: "6.2.0", latest: NAM_VERSION });
  assert.match(stateText(atomic), /runs Atomic's own firmware/);
  const labels = (st: FirmwareState) => offers(st, MODEL_AF3).map((o) => `${o.action}${o.deliberate ? "*" : ""}`);
  assert.deepEqual(labels(atomic), ["install"]);
  // whatever build is asked for, Standard is written; going back writes Atomic's AmpliFIRE 3 image, not the 12's and the 6's
  for (const build of ["standard", "fast"] as const) {
    assert.deepEqual(planFor("install", build, atomic, MODEL_AF3).map((f) => f.id), ["nam-dsp2", "nam-dsp1-standard"]);
    assert.deepEqual(planFor("reinstall", build, atomic, MODEL_AF3).map((f) => f.id), ["nam-dsp2", "nam-dsp1-standard"]);
    assert.deepEqual(planFor("switch", build, atomic, MODEL_AF3).map((f) => f.id), ["nam-dsp2", "nam-dsp1-standard"]);
  }
  assert.deepEqual(planFor("atomic", "standard", atomic, MODEL_AF3).map((f) => f.id), ["atomic-dsp2", "atomic-dsp1-af3"]);
  assert.deepEqual(planFor("atomic", "standard", atomic, MODEL_AF12).map((f) => f.id), ["atomic-dsp2", "atomic-dsp1"]);
  assert.deepEqual(planFor("atomic", "standard", atomic, MODEL_AF6).map((f) => f.id), ["atomic-dsp2", "atomic-dsp1"]);
  assert.deepEqual(planFor("install", "fast", atomic, MODEL_AF12).map((f) => f.id), ["nam-dsp2-fast", "nam-dsp1-fast"]);

  // on the NAM firmware: no "Switch to Fast"; a 3 found on Fast (never installed from here) may go back to Standard
  const V3 = NAM_VERSION.split(".").map(Number);
  const std = firmwareState({ controller: { dsp: V3, model: MODEL_AF3 }, firmware: V3, ampProgram: NAM_AMP_PROGRAM, frameCycles: 8333 });
  assert.equal(std.kind === "current" && std.build, "standard");
  assert.deepEqual(labels(std), ["reinstall*", "atomic*"]);
  assert.deepEqual(offers(std, MODEL_AF12).map((o) => o.action), ["switch", "reinstall", "atomic"], "the 12 and the 6 are offered the switch");
  const onFast = firmwareState({ controller: { dsp: V3, model: MODEL_AF3 }, firmware: V3, frameLimit: 8144 });
  assert.deepEqual(labels(onFast), ["switch*", "reinstall*", "atomic*"]);
  assert.match(offers(onFast, MODEL_AF3)[0].label, /Switch to Standard/);
  const older = firmwareState({ controller: { dsp: [1, 4, 1], model: MODEL_AF3 }, firmware: [1, 4, 1], frameCycles: 8333 }, "9.0.0");
  assert.deepEqual(labels(older), ["update", "atomic*"]);
  assert.deepEqual(planFor("update", "fast", older, MODEL_AF3).map((f) => f.id), ["nam-dsp2", "nam-dsp1-standard"]);
  // a silent 3 (its model selected): either firmware written whole, Atomic's with its own image
  const silent = firmwareState({ controller: null, silent: true });
  assert.deepEqual(labels(silent), ["install", "atomic"]);
  assert.deepEqual(planFor("atomic", "standard", silent, MODEL_AF3).map((f) => f.id), ["atomic-dsp2", "atomic-dsp1-af3"]);

  // its boot flash: 256 KB; a larger image refused before anything is erased (the 12 and the 6: 1 MB)
  assert.deepEqual([bootFlashBytes(MODEL_AF3), bootFlashBytes(MODEL_AF12), bootFlashBytes(MODEL_AF6), bootFlashBytes(null)], [1 << 18, 1 << 20, 1 << 20, 1 << 20]);
  const kernelSha = await sha256Hex(KERNEL);
  const fits = image(BOOT_FLASH_BYTES_AF3, 5);
  await checkImage(fits, await entry(fits, {}), kernelSha, MODEL_AF3);
  const big = image(BOOT_FLASH_BYTES_AF3 + 1, 5);
  const bigEntry = await entry(big, {});
  await checkImage(big, bigEntry, kernelSha, MODEL_AF12);
  await checkImage(big, bigEntry, kernelSha);
  await assert.rejects(checkImage(big, bigEntry, kernelSha, MODEL_AF3), (x: unknown) => x instanceof ImageRefused && /262145 bytes, more than the 256 KB the AmpliFIRE 3's DSP holds: nothing was erased/.test((x as Error).message));
  // Atomic's AmpliFIRE 3 image: its own entry, the stock kernel, within the 3's flash
  const af3 = fileById("atomic-dsp1-af3");
  assert.deepEqual([af3.name, af3.whose, af3.dsp, af3.build, af3.size], ["atomic-6.2.0-dsp1-af3.ldr", "atomic", 1, null, 250312]);
  assert.ok(af3.size <= BOOT_FLASH_BYTES_AF3 && fileById("atomic-dsp2").size <= BOOT_FLASH_BYTES_AF3);
  assert.notEqual(af3.sha256, fileById("atomic-dsp1").sha256);

  // written to a 3 whose model the controller tells, or selected for a silent one
  for (const dsp of [[6, 2, 0], null]) {
    const c = new Controller({ model: MODEL_AF3, dsp });
    const todo = planFor("atomic", "standard", atomic, MODEL_AF3).map((file) => ({ dsp: file.dsp, file: { ...file, size: 2000 }, bytes: image(2000, file.dsp) }));
    assert.deepEqual(await runFlash(new Port(c), todo, { check: (w) => checkModel(w, MODEL_AF3) }), { ok: true });
    assert.deepEqual(c.erases, [2, 1]);
  }
});

test("silent-pedal recovery requires a supported model", async () => {
  for (const model of [null, MODEL_AF3, MODEL_AF6, MODEL_AF12, 99]) {
    const c = new Controller({ dsp: null });
    const allowed = model === MODEL_AF12 || model === MODEL_AF6 || model === MODEL_AF3;
    const out = await runFlash(new Port(c), steps(image(2000, 3), image(2000, 4)), { check: (w) => checkModel(w, model) });
    assert.equal(out.ok, allowed, `model ${model}`);
    if (!allowed) assert.deepEqual(c.sent, [0xb5], "recovery cannot bypass the model check");
  }
});

test("a different detected model cannot reuse another pedal's confirmation", async () => {
  for (const [actual, selected] of [[MODEL_AF3, MODEL_AF12], [MODEL_AF6, MODEL_AF3]]) {
    const c = new Controller({ model: actual });
    const out = await runFlash(new Port(c), steps(image(2000, 3), image(2000, 4)), { check: (w) => checkModel(w, selected) });
    assert.ok(!out.ok && /selected for this write.*Nothing was erased/.test(out.error));
    assert.deepEqual(c.sent, [0xb5]);
  }
});

test("reconnecting between DSPs checks the new connection before its erase", async () => {
  const first = new Controller({ model: MODEL_AF12 });
  const second = new Controller({ model: MODEL_AF3 });
  let opened = 0;
  const port: FlashPort = { open: async () => new Wire(opened++ ? second : first), reopen: async () => true };
  const out = await runFlash(port, steps(image(2000, 3), image(2000, 4)), { oneSession: false, check: (w) => checkModel(w, MODEL_AF12) });
  assert.ok(!out.ok);
  if (!out.ok) {
    assert.deepEqual(out.done.map((s) => s.dsp), [2]);
    assert.deepEqual(out.left.map((s) => s.dsp), [1]);
    assert.equal(out.closed, false);
  }
  assert.deepEqual(first.erases, [2]);
  assert.deepEqual(second.sent, [0xb5], "the replacement AmpliFIRE 3 was not erased");
});

test("NAM firmware uses the NAMplifire device name and keeps the model number", () => {
  for (const [model, suffix] of [[MODEL_AF12, 12], [MODEL_AF6, 6], [MODEL_AF3, 3]]) {
    assert.equal(modelName(model), `AmpliFIRE ${suffix}`);
    assert.equal(modelName(model, true), `NAMplifire ${suffix}`);
  }
  assert.equal(modelName(null), "AmpliFIRE");
  assert.equal(modelName(null, true), "NAMplifire");
});

test("the store's chip: the firmware's own named; another maker's chip or an unlisted one asks for its ID; silence said", () => {
  assert.deepEqual(storeChip([0xc2, 0x227e, 0x220c, 0x2200]), { id: "00C2 227E 220C 2200", silent: false, known: true, name: "Macronix MX29GL640E" });
  assert.equal(storeChipText([0xc2, 0x227e, 0x220c, 0x2201]), "Chip ID 00C2 227E 220C 2201: Macronix MX29GL640E.");
  // another 64 Mbit chip (an AmpliFIRE 3's may differ): its maker by the first word, the ID to send in
  const other = storeChip([0x01, 0x227e, 0x220c, 0x2201]);
  assert.deepEqual([other.known, other.name], [false, "made by AMD / Spansion / Cypress"]);
  assert.match(storeChipText([0x01, 0x227e, 0x220c, 0x2201]), /^Chip ID 0001 227E 220C 2201, .*Send this chip ID/);
  assert.match(storeChipText([0xc2, 0x22c9, 0, 0]), /^Chip ID 00C2 22C9 0000 0000, made by Macronix: not a chip this firmware knows yet/);
  assert.match(storeChipText([0x37, 0x1234, 0, 0]), /^Chip ID 0037 1234 0000 0000: not a chip/);
  for (const id of [[0, 0, 0, 0], [0xffff, 0xffff, 0xffff, 0xffff]]) assert.match(storeChipText(id), /^No chip answered/);
});

test("a file checked against the manifest before anything is erased: size, SHA-256, the boot kernel", async () => {
  const kernelSha = await sha256Hex(KERNEL);
  const good = image(9000, 17);
  const e = await entry(good, {});
  await checkImage(good, e, kernelSha);
  const bad = good.slice();
  bad[5000] ^= 1;
  await assert.rejects(checkImage(bad, e, kernelSha), (x: unknown) => x instanceof ImageRefused && /SHA-256 differs.*nothing was erased/.test((x as Error).message));
  await assert.rejects(checkImage(good.subarray(0, 8000), e, kernelSha), /came as 8000 bytes, not the 9000/);
  // the right hash, but not the stock kernel (the real kernel's hash)
  await assert.rejects(checkImage(good, e), (x: unknown) => x instanceof ImageRefused && /stock boot kernel/.test((x as Error).message));
  const tiny = KERNEL.slice();
  await assert.rejects(checkImage(tiny, await entry(tiny, {}), kernelSha), /not a DSP image/);
  const huge = new Uint8Array((1 << 20) + 1);
  huge.set(KERNEL);
  await assert.rejects(checkImage(huge, await entry(huge, {}), kernelSha), /not a DSP image/);
});

test("the manifest: seven files, the two builds of both DSPs, Atomic's AmpliFIRE 3 image; the real files pass where they are", async () => {
  assert.deepEqual(FIRMWARE_FILES.map((f) => f.id).sort(), ["atomic-dsp1", "atomic-dsp1-af3", "atomic-dsp2", "nam-dsp1-fast", "nam-dsp1-standard", "nam-dsp2", "nam-dsp2-fast"]);
  for (const f of FIRMWARE_FILES) {
    assert.match(f.sha256, /^[0-9a-f]{64}$/);
    assert.ok(f.size > KERNEL_LEN && f.size <= 1 << 20);
    assert.equal(f.dsp, /dsp1/.test(f.name) ? 1 : 2);
  }
  assert.equal(fileById("nam-dsp1-standard").build, "standard");
  assert.equal(fileById("nam-dsp1-fast").build, "fast");
  assert.match(fileById("nam-dsp1-fast").name, /-425\.ldr$/);
  assert.match(fileById("nam-dsp1-standard").name, /-400\.ldr$/);
  // (the version is the files': the names say it)
  assert.match(NAM_VERSION, /^\d+\.\d+\.\d+$/);
  for (const f of FIRMWARE_FILES.filter((x) => x.whose === "nam")) assert.ok(f.name.startsWith(`namplifire-${NAM_VERSION}-`), f.name);
  assert.equal(NAM_AMP_PROGRAM, "N 0.7.5");          // (firmware 1.5: the looper's engine on DSP 2)
  // the files themselves, where the copy script put them (not in git)
  const dir = new URL("../../public-namplifire/firmware/", import.meta.url);
  if (!existsSync(dir)) return;
  for (const f of FIRMWARE_FILES) await checkImage(new Uint8Array(readFileSync(new URL(f.name, dir))), f);
});

// ------------------------------------------------------------------ what the pedal runs, what it offers

const actions = (s: FirmwareState) => offers(s).map((o) => `${o.action}${o.deliberate ? "*" : ""}`);
/** The NAM firmware this page offers (the manifest's), and one after it. */
const V = NAM_VERSION.split(".").map(Number);
const NEWER = [V[0], V[1], V[2] + 1];
const latest = NAM_VERSION;

test("the states from the controller's reply and what each offers", () => {
  const atomic = firmwareState({ controller: { dsp: [6, 2, 0], model: 1 } });
  assert.deepEqual(atomic, { kind: "atomic", version: "6.2.0", latest });
  assert.deepEqual(actions(atomic), ["install"]);
  assert.deepEqual(firmwareState({ controller: { dsp: [6, 2, 0], model: 2 } }), atomic);
  assert.deepEqual(firmwareState({ controller: { dsp: [6, 2, 0], model: MODEL_AF3 } }), atomic);
  assert.deepEqual(firmwareState({ controller: { dsp: [6, 2, 0], model: 99 } }), { kind: "unsupported", model: 99 });
  assert.deepEqual(offers(firmwareState({ controller: { dsp: [6, 2, 0], model: 99 } })), []);
  assert.match(stateText({ kind: "unsupported", model: 99 }), /model 99.*does not support.*Nothing will be written/);
  assert.deepEqual(firmwareState({ bootloader: true, controller: null }), { kind: "bootloader" });
  assert.deepEqual(offers({ kind: "bootloader" }), []);
  assert.match(stateText({ kind: "bootloader" }), /own bootloader.*without holding a footswitch/);
  assert.deepEqual(actions(firmwareState({ controller: null, silent: true })), ["install", "atomic"]);
  assert.deepEqual(firmwareState({ controller: null }), { kind: "unknown" });

  // an older NAM firmware: Update; the amp DSP too unless it runs this firmware's program
  const older = firmwareState({ controller: { dsp: [1, 0, 0], model: 1 }, firmware: [1, 0, 0], ampProgram: "N 0.2.0", frameCycles: 8333 });
  assert.deepEqual(older, { kind: "older", version: "1.0.0", ampCurrent: false, build: "standard", latest });
  assert.deepEqual(actions(older), ["update", "atomic*"]);
  assert.deepEqual(planFor("update", "standard", older).map((f) => f.id), ["nam-dsp2", "nam-dsp1-standard"]);
  const olderAmpCurrent = firmwareState({ controller: { dsp: [1, 0, 0], model: 1 }, ampProgram: NAM_AMP_PROGRAM });
  // (the amp DSP's build not known: written, in the build chosen; known and the same: left as it is)
  assert.deepEqual(planFor("update", "fast", olderAmpCurrent).map((f) => f.id), ["nam-dsp2-fast", "nam-dsp1-fast"]);
  const olderAmpCurrentFast = firmwareState({ controller: { dsp: [1, 0, 0], model: 1 }, ampProgram: NAM_AMP_PROGRAM, frameLimit: 8144 });
  assert.deepEqual(planFor("update", "fast", olderAmpCurrentFast).map((f) => f.id), ["nam-dsp1-fast"]);
  assert.deepEqual(planFor("update", "standard", olderAmpCurrentFast).map((f) => f.id), ["nam-dsp2", "nam-dsp1-standard"]);
  const olderAmpUnknown = firmwareState({ controller: { dsp: [1, 0, 0], model: 1 } });
  assert.deepEqual(planFor("update", "standard", olderAmpUnknown).map((f) => f.id), ["nam-dsp2", "nam-dsp1-standard"]);
  assert.match(stateText(olderAmpUnknown), /cannot be told: both DSPs are written/);

  // the version offered: up to date, the build it runs, the switch to the other and the rest behind a deliberate step
  const fast = firmwareState({ controller: { dsp: V, model: 1 }, firmware: V, ampProgram: NAM_AMP_PROGRAM, frameLimit: 8144 });
  assert.deepEqual(fast, { kind: "current", version: NAM_VERSION, ampCurrent: true, build: "fast", latest });
  assert.deepEqual(actions(fast), ["switch*", "reinstall*", "atomic*"]);
  assert.match(offers(fast)[0].label, /Switch to Standard/);
  assert.ok(stateText(fast).includes(`${NAM_VERSION}, Fast (425 MHz): up to date`));
  assert.deepEqual(planFor("switch", "standard", fast).map((f) => f.id), ["nam-dsp2", "nam-dsp1-standard"], "both DSPs (firmware 1.5.0: the amp DSP has the two builds too)");
  const unknownBuild = firmwareState({ controller: { dsp: V, model: 1 }, firmware: V });
  assert.equal(unknownBuild.kind === "current" && unknownBuild.build, null);
  assert.match(stateText(unknownBuild), /build not known/);
  assert.deepEqual(actions(unknownBuild), ["reinstall*", "atomic*"], "no switch while the build is not known");
  assert.deepEqual(actions(firmwareState({ controller: { dsp: NEWER, model: 1 } })), ["reinstall*", "atomic*"]);

  for (const [dsp, offered] of [[[6, 2, 0], ["install"]], [[1, 0, 0], ["update", "atomic"]], [V, ["reinstall", "atomic"]], [NEWER, ["reinstall", "atomic"]]] as const) {
    const state = firmwareState({ controller: { dsp: [...dsp], model: MODEL_AF3 }, frameCycles: 8333 });
    assert.deepEqual(offers(state, MODEL_AF3).map((o) => o.action), offered, "the AmpliFIRE 3: every action but the switch to Fast");
  }

  // what each writes, the amp DSP first
  assert.deepEqual(planFor("install", "standard", atomic).map((f) => f.id), ["nam-dsp2", "nam-dsp1-standard"]);
  assert.deepEqual(planFor("install", "fast", atomic).map((f) => f.id), ["nam-dsp2-fast", "nam-dsp1-fast"]);
  assert.deepEqual(planFor("atomic", "standard", fast).map((f) => f.id), ["atomic-dsp2", "atomic-dsp1"]);
});

test("the two builds told apart by the frame the firmware reports; not guessed", () => {
  assert.equal(buildOf({ frameCycles: 8333 }), "standard");
  assert.equal(buildOf({ frameCycles: 8854 }), "fast");
  assert.equal(buildOf({ frameLimit: 7665 }), "standard");
  assert.equal(buildOf({ frameLimit: 8144 }), "fast");
  assert.equal(buildOf({ frameLimit: 7666 }), null);
  assert.equal(buildOf({ frameCycles: 9000, frameLimit: null }), null);
  assert.equal(buildOf({}), null);
  assert.match(BUILD_TEXT.fast, /above the clock Atomic set.*measured stable on one pedal only.*crackles, freezes or does not start.*install Standard again/);
});

// ------------------------------------------------------------------ the editor's side

test("the session keeps the controller's reply when it refuses the pedal; a silent DSP said", async () => {
  const schema = Schema.parse(readFileSync(new URL("../../src/amplifire/schema.json", import.meta.url), "utf8"));
  const s = new Session(schema);
  await s.connect(new VirtualTransport(new FakePedal(schema, { firmware: [6, 2, 0] })));
  assert.equal(s.getView().phase, "refused");
  assert.deepEqual(s.getView().versions, { system: [3, 4, 1], dsp: [6, 2, 0], model: 1 });
  const st = firmwareState({ controller: s.getView().versions });
  assert.deepEqual(actions(st), ["install"]);
  await s.disconnect();
  const quiet = new Session(schema);
  await quiet.connect(new VirtualTransport(new FakePedal(schema, { silent: true })));
  assert.equal(quiet.getView().dspSilent, true);
  assert.equal(firmwareState({ controller: quiet.getView().versions, silent: quiet.getView().dspSilent }).kind, "silent");
  await quiet.disconnect();
});

test("the editor's transport never sends the update's reports; the Firmware section's does", async () => {
  const sent: number[] = [];
  const device = Object.assign(new EventTarget(), {
    opened: true,
    vendorId: 0x04d8,
    productId: 0x003f,
    productName: "AmpliFire",
    open: async () => {},
    close: async () => {},
    sendReport: async (_id: number, data: BufferSource) => void sent.push(new Uint8Array(data as ArrayBuffer)[0]),
  }) as unknown as HidDevice;
  const plain = await HidTransport.open(device);
  for (const cmd of [0xb1, 0xb2, 0xb3]) await assert.rejects(plain.write(Uint8Array.of(cmd, 0)), /firmware update's/);
  await plain.write(Uint8Array.of(0xb5, 0));
  const update = await HidTransport.open(device, { update: true });
  await update.write(Uint8Array.of(0xb3, 0));
  assert.deepEqual(sent, [0xb5, 0xb3]);
});

// ------------------------------------------------------------------ the version follows the files

test("the version offered follows the files copied in: a 1.1.2 delivery makes 1.1.1 an older NAM, its files the ones fetched", async () => {
  // the states for a page whose files are 1.1.2
  const st = (dsp: number[]) => firmwareState({ controller: { dsp, model: 1 }, firmware: dsp, frameCycles: 8333 }, "1.1.2");
  assert.deepEqual(st([1, 1, 1]), { kind: "older", version: "1.1.1", ampCurrent: null, build: "standard", latest: "1.1.2" });
  assert.deepEqual(offers(st([1, 1, 1])).map((o) => o.label), ["Update to 1.1.2", "Back to Atomic's firmware"]);
  assert.match(stateText(st([1, 1, 1])), /runs NAM firmware 1\.1\.1, Standard\. 1\.1\.2 is here/);
  assert.equal(st([1, 1, 2]).kind, "current");
  assert.match(stateText(st([1, 1, 2])), /1\.1\.2, Standard: up to date/);
  assert.equal(st([1, 0, 0]).kind, "older");
  assert.deepEqual(offers(firmwareState({ controller: { dsp: [6, 2, 0], model: 1 } }, "1.1.2")).map((o) => o.label), ["Install NAM firmware 1.1.2"]);

  // the copy script on a 1.1.2 delivery (the real files under 1.1.2 names: they are only renamed
  // here, in a folder of the test's own): the manifest it writes names them and says 1.1.2
  const real = new URL("../../public-namplifire/firmware/", import.meta.url);
  if (!existsSync(real)) return;
  const { mkdtempSync, copyFileSync, writeFileSync, rmSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { execFileSync } = await import("node:child_process");
  const { fileURLToPath } = await import("node:url");
  const work = mkdtempSync(join(tmpdir(), "fw-112-"));
  try {
    const delivery = join(work, "public-1.1.2");
    const { mkdirSync } = await import("node:fs");
    mkdirSync(delivery);
    const sums: string[] = [];
    for (const f of FIRMWARE_FILES) {
      const name = f.whose === "nam" ? f.name.replace(`namplifire-${NAM_VERSION}-`, "namplifire-1.1.2-") : f.name;
      copyFileSync(fileURLToPath(new URL(f.name, real)), join(delivery, name));
      sums.push(`${f.sha256}  ${name}`);
    }
    writeFileSync(join(delivery, "SHA256SUMS"), sums.join("\n") + "\n");
    const manifest = join(work, "manifest.ts");
    execFileSync(process.execPath, [fileURLToPath(new URL("../../scripts/copy-amplifire-firmware.mjs", import.meta.url)), delivery, "--out", join(work, "out"), "--manifest", manifest], { stdio: "pipe" });
    const m = (await import(manifest)) as typeof import("../../src/amplifire/firmwareManifest.ts");
    assert.equal(m.NAM_VERSION, "1.1.2");
    assert.deepEqual(m.FIRMWARE_FILES.map((f) => f.name).sort(), [
      "atomic-6.2.0-dsp1-af3.ldr",
      "atomic-6.2.0-dsp1.ldr",
      "atomic-6.2.0-dsp2.ldr",
      "namplifire-1.1.2-dsp1-400.ldr",
      "namplifire-1.1.2-dsp1-425.ldr",
      "namplifire-1.1.2-dsp2-425.ldr",
      "namplifire-1.1.2-dsp2.ldr",
    ]);
    assert.ok(m.FIRMWARE_FILES.every((f) => f.whose === "atomic" || f.version === "1.1.2"));
    assert.deepEqual(m.FIRMWARE_FILES.find((f) => f.id === "atomic-dsp1-af3"), fileById("atomic-dsp1-af3"), "the AmpliFIRE 3's image as the manifest has it");
    assert.ok(existsSync(join(work, "out", "public-namplifire", "namplifire-1.1.2-dsp1-400.ldr")), "copied where the page fetches them");
    assert.ok(!existsSync(join(work, "out", "public-namplifire", "SHA256SUMS")), "nothing that lists the files beside them");
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
});
