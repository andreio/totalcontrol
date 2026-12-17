// Writing a DSP's firmware, as tools/dsp_flash.py does it (amplifire-nam docs/notes/pic-usb.md),
// over the same HID reports the editor uses. The pedal's controller (its PIC) handles three
// commands itself, whatever the DSPs run:
//
//   B1 05 n 12 23 34 45   holds both DSPs, bulk-erases DSP n's flash (n = 0: the main DSP, DSP 1;
//                         1: the amp DSP, DSP 2); C0 01 B1 when done (up to a minute), C1: refused
//   B2 len data           appends up to 62 bytes at the controller's own counter; C0 01 B2 each
//   B3 00                 closes, releases the DSPs and RESTARTS THE CONTROLLER: no reply; the USB
//                         device goes away and comes back as a new one
//
// Several DSPs in one session work (B1 for the next closes the previous page): both DSPs are
// written between one pair of restarts by default ("one session"); one DSP a session is the
// other way, for a fall-back. Every byte is bit-reversed on the way (the DSP reads its flash
// least significant bit first). Nothing can be read back: nothing can be verified after writing.
// A write that failed or broke off is repaired by writing again: the controller itself is never
// written. Every image starts with the stock boot kernel and fits the pedal's boot flash (1 MiB on
// the 12 and the 6, 256 KiB on the 3: hardware.ts); each file is checked against the manifest and
// the model before anything is erased. No React here.

import type { FirmwareFile } from "./firmwareManifest.ts";
import { bootFlashBytes, firmwareModelProblem, modelName } from "./hardware.ts";

export const ERASE = 0xb1;
export const WRITE = 0xb2;
export const CLOSE = 0xb3;
export const PING = 0xb4;
export const VERSION = 0xb5;
export const ACK = 0xc0;
export const NACK = 0xc1;
export const ERASE_MAGIC = [0x12, 0x23, 0x34, 0x45];
/** Bytes a B2 carries at most (a 64-byte report less its command and length). */
export const CHUNK = 62;
/** The largest boot flash (the 12's and the 6's); the 3's is smaller (hardware.ts bootFlashBytes). */
export const FLASH_SIZE = 1 << 20;
export const KERNEL_LEN = 0x600;
export const KERNEL_SHA256 =
  "dfb754fb9f84a7300f04093a4a9436afb2177bbbc6b178844e62cc775569e766";
/** The bulk erase takes seconds (20 s at most by the flash's sheet); the controller answers
 * nothing meanwhile. */
export const ERASE_TIMEOUT_MS = 60_000;
export const WRITE_TIMEOUT_MS = 5_000;
export const ASK_TIMEOUT_MS = 1_000;
/** The controller in its application (what the editor talks to) and in its own bootloader. */
export const PID_APP = 0x003f;
export const PID_BOOTLOADER = 0x003c;

export const BITREV = Uint8Array.from({ length: 256 }, (_, i) => {
  let r = 0;
  for (let b = 0; b < 8; b++) if (i & (1 << b)) r |= 1 << (7 - b);
  return r;
});

export function bitReverse(image: Uint8Array): Uint8Array {
  const out = new Uint8Array(image.length);
  for (let i = 0; i < image.length; i++) out[i] = BITREV[image[i]];
  return out;
}

export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/** A file is not what the manifest says, or not a DSP image: nothing was erased. */
export class ImageRefused extends Error {}

/** Checks a fetched file against its manifest entry (size, SHA-256) and against what every image
 * is (more than the kernel, at most 1 MiB, the stock boot kernel first), and that it fits the boot
 * flash of `model` (the pedal written: 256 KiB on the 3; null, not known: 1 MiB). Throws
 * ImageRefused. */
export async function checkImage(
  bytes: Uint8Array,
  file: FirmwareFile,
  kernelSha256 = KERNEL_SHA256,
  model: number | null = null,
): Promise<void> {
  if (bytes.length !== file.size) {
    throw new ImageRefused(
      `${file.name} came as ${bytes.length} bytes, not the ${file.size} it should be: nothing was erased. Reload the page and try again.`,
    );
  }
  if (bytes.length <= KERNEL_LEN || bytes.length > FLASH_SIZE)
    throw new ImageRefused(
      `${file.name} is not a DSP image (${bytes.length} bytes): nothing was erased.`,
    );
  const room = bootFlashBytes(model);
  if (bytes.length > room)
    throw new ImageRefused(
      `${file.name} is ${bytes.length} bytes, more than the ${room >> 10} KB the ${modelName(model)}'s DSP holds: nothing was erased.`,
    );
  if ((await sha256Hex(bytes)) !== file.sha256) {
    throw new ImageRefused(
      `${file.name} is not the file it should be (its SHA-256 differs): nothing was erased. Reload the page and try again.`,
    );
  }
  if ((await sha256Hex(bytes.subarray(0, KERNEL_LEN))) !== kernelSha256) {
    throw new ImageRefused(
      `${file.name} does not start with the stock boot kernel: not an image for this pedal. Nothing was erased.`,
    );
  }
}

/** The controller's link, as the flasher uses it. */
export interface FlashWire {
  write(report: Uint8Array): Promise<void>;
  read(timeoutMs: number): Promise<Uint8Array | null>;
  now(): number;
  close(): Promise<void>;
}

/** The controller refused a step, or did not answer in time, or went away. */
export class FlashFailed extends Error {
  readonly stage: "erase" | "write" | "gone";
  readonly dsp: 1 | 2;
  /** Bytes written to that DSP before it failed (a write that broke off half way). */
  readonly at: number;
  constructor(
    stage: "erase" | "write" | "gone",
    dsp: 1 | 2,
    at: number,
    message: string,
  ) {
    super(message);
    this.stage = stage;
    this.dsp = dsp;
    this.at = at;
  }
}

/** The reply to `cmd` (C0 or C1 01 cmd), skipping other reports; null when none came in time. */
async function answer(
  w: FlashWire,
  cmd: number,
  timeoutMs: number,
): Promise<{ ack: boolean; report: Uint8Array } | null> {
  const end = w.now() + timeoutMs;
  for (;;) {
    const left = end - w.now();
    if (left <= 0) return null;
    const r = await w.read(left);
    if (!r) return null;
    if ((r[0] === ACK || r[0] === NACK) && r[1] >= 1 && r[2] === cmd)
      return { ack: r[0] === ACK, report: r };
  }
}

/** What the controller says of the pedal (B5): its model, its own version and DSP 1's; null when
 * DSP 1 has not told it (no firmware answers, or a write broke off) or nothing answers. */
export async function askController(
  w: FlashWire,
): Promise<{ model: number; system: number[]; dsp: number[] } | null> {
  await w.write(Uint8Array.of(VERSION, 0));
  const r = await answer(w, VERSION, ASK_TIMEOUT_MS);
  if (!r || !r.ack || r.report[1] < 8) return null;
  const p = r.report;
  return { system: [p[3], p[4], p[5]], dsp: [p[6], p[7], p[8]], model: p[9] };
}

export type Progress = (p: {
  dsp: 1 | 2;
  stage: "erase" | "write";
  done: number;
  total: number;
}) => void;

const DSP_NAME = { 1: "the main DSP", 2: "the amp DSP" } as const;

/** Erases DSP `dsp`'s flash and writes `image` (the .ldr as it is: bit-reversed here), in
 * pieces of at most 62 bytes. Leaves the session open (B3 is the caller's). */
export async function writeDsp(
  w: FlashWire,
  dsp: 1 | 2,
  image: Uint8Array,
  progress: Progress = () => {},
): Promise<void> {
  const flash = bitReverse(image);
  progress({ dsp, stage: "erase", done: 0, total: flash.length });
  await w.write(Uint8Array.of(ERASE, 5, dsp - 1, ...ERASE_MAGIC));
  const erased = await answer(w, ERASE, ERASE_TIMEOUT_MS);
  if (!erased)
    throw new FlashFailed(
      "erase",
      dsp,
      0,
      `The pedal did not finish erasing ${DSP_NAME[dsp]} within a minute.`,
    );
  if (!erased.ack)
    throw new FlashFailed(
      "erase",
      dsp,
      0,
      `The pedal refused to erase ${DSP_NAME[dsp]}.`,
    );
  for (let pos = 0; pos < flash.length; pos += CHUNK) {
    const part = flash.subarray(pos, pos + CHUNK);
    await w.write(Uint8Array.of(WRITE, part.length, ...part));
    const ok = await answer(w, WRITE, WRITE_TIMEOUT_MS);
    if (!ok)
      throw new FlashFailed(
        "write",
        dsp,
        pos,
        `The pedal stopped answering while ${DSP_NAME[dsp]} was written.`,
      );
    if (!ok.ack)
      throw new FlashFailed(
        "write",
        dsp,
        pos,
        `The pedal refused a piece of ${DSP_NAME[dsp]}'s firmware.`,
      );
    progress({
      dsp,
      stage: "write",
      done: pos + part.length,
      total: flash.length,
    });
  }
}

/** Closes the session: the controller releases the DSPs and restarts (no reply; its USB goes
 * away and comes back). */
export async function closeSession(w: FlashWire): Promise<void> {
  try {
    await w.write(Uint8Array.of(CLOSE, 0));
  } catch {
    // (the device may already be on its way out)
  }
  await w.close();
}

// ------------------------------------------------------------------ a whole write

export interface FlashStep {
  dsp: 1 | 2;
  file: FirmwareFile;
  /** The file as fetched and checked (checkImage). */
  bytes: Uint8Array;
}

/** Where the controller is reached: opened, and found again after it restarted (which may need
 * the person to pick it in the browser's list once more: a page's permission for a device without
 * a serial number does not outlive the device). */
export interface FlashPort {
  open(): Promise<FlashWire>;
  /** After a B3: the controller back and openable; false if it did not come back. */
  reopen(): Promise<boolean>;
}

export type FlashOutcome =
  | { ok: true }
  /** Something failed. `done`: the steps written whole; `left`: the steps still to write (the
   * failed one first); `closed`: the session was closed (B3 sent); `fallback`: one session
   * failed at its second erase, so the rest goes one DSP a session. */
  | {
      ok: false;
      error: string;
      failed: FlashFailed | Error;
      done: FlashStep[];
      left: FlashStep[];
      closed: boolean;
      fallback: boolean;
    };

export interface FlashOptions {
  /** Both DSPs between one pair of restarts (default), or one DSP a session. */
  oneSession?: boolean;
  progress?: Progress;
  /** Told when a session is closed and the controller restarts (the UI: "the pedal restarts"). */
  restarting?: (more: boolean) => void;
  /** Asked on each opened link, before anything is erased: a reason to refuse, or null. */
  check?: (w: FlashWire) => Promise<string | null>;
}

/** Recheck the actual pedal before erasing. A silent pedal needs an explicit supported model.
 * `expectedModel`: detected when the dialog opened, or selected by the user for recovery. */
export async function checkModel(
  w: FlashWire,
  expectedModel: number | null,
): Promise<string | null> {
  const c = await askController(w);
  if (c && expectedModel !== null && c.model !== expectedModel) {
    return `This pedal reports itself as ${modelName(c.model)}, not the ${modelName(expectedModel)} selected for this write. Nothing was erased. Connect the intended pedal and start again.`;
  }
  if (!c && expectedModel === null)
    return "The pedal does not say which model it is (no firmware answers it). Select its model before continuing: nothing was erased.";
  const problem = firmwareModelProblem(c?.model ?? expectedModel);
  return problem ? `${problem} Nothing was erased.` : null;
}

/** Writes the checked files in order (the amp DSP first), checking each connection before erase. */
export async function runFlash(
  port: FlashPort,
  steps: FlashStep[],
  opts: FlashOptions = {},
): Promise<FlashOutcome> {
  const oneSession = opts.oneSession ?? true;
  const done: FlashStep[] = [];
  let w: FlashWire | null = await port.open();
  const refusal = opts.check ? await opts.check(w) : null;
  if (refusal) {
    await w.close();
    return {
      ok: false,
      error: refusal,
      failed: new Error(refusal),
      done,
      left: steps,
      closed: false,
      fallback: false,
    };
  }
  const fail = async (
    e: unknown,
    i: number,
    close: boolean,
    fallback = false,
  ): Promise<FlashOutcome> => {
    const err = e instanceof Error ? e : new Error(String(e));
    if (close && w) {
      // releases the DSPs (held since the erase) and restarts the controller
      await closeSession(w);
      opts.restarting?.(false);
    }
    return {
      ok: false,
      error: err.message,
      failed: err,
      done,
      left: steps.slice(i),
      closed: close,
      fallback,
    };
  };
  for (let i = 0; i < steps.length; i++) {
    const step = steps[i];
    if (!w) {
      if (!(await port.reopen()))
        return {
          ok: false,
          error: "The pedal did not come back after it restarted.",
          failed: new Error("not back"),
          done,
          left: steps.slice(i),
          closed: true,
          fallback: false,
        };
      w = await port.open();
      const refusal = opts.check ? await opts.check(w) : null;
      if (refusal) {
        await w.close();
        return fail(new Error(refusal), i, false);
      }
    }
    try {
      await writeDsp(w, step.dsp, step.bytes, opts.progress);
    } catch (e) {
      // one session, its second erase refused or unanswered: the first DSP is written whole; the
      // session is closed and the rest goes one DSP a session, after the pedal is picked again
      const secondErase =
        oneSession && i > 0 && e instanceof FlashFailed && e.stage === "erase";
      return fail(e, i, true, secondErase);
    }
    done.push(step);
    if (!oneSession || i === steps.length - 1) {
      await closeSession(w);
      w = null;
      opts.restarting?.(i < steps.length - 1);
    }
  }
  return { ok: true };
}

/** What to tell him after a failure: what happened, and the next click. Never a dead end. */
export function recoveryText(o: Extract<FlashOutcome, { ok: false }>): string {
  const firstLeft = o.left[0];
  const which = firstLeft ? DSP_NAME[firstLeft.dsp] : "the firmware";
  if (o.fallback) {
    return `The pedal did not take the second erase in the same session, so it was closed after ${DSP_NAME[o.done[o.done.length - 1].dsp]} was written whole. The pedal restarts: pick it in the browser's list once more and the rest is written one DSP at a time.`;
  }
  if (o.failed instanceof FlashFailed && o.failed.stage === "write") {
    return `${o.error} ${which.charAt(0).toUpperCase() + which.slice(1)} is only partly written, so the pedal will not start properly yet. The pedal's controller is untouched: connect again and run it once more.`;
  }
  return `${o.error} The pedal's controller is untouched: connect again and run it once more.`;
}
