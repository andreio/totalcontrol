// The Firmware section's knowledge (no React): what the pedal runs, told from the controller's
// version reply (B5: DSP 1's version and the model byte) and, where the NAM firmware runs, from
// what the editor reads anyway (HELLO, the diagnostics' DSP 2 program, the frame's figures); what
// can be done from there; and which files each action writes, in which order (the amp DSP first).

import {
  ATOMIC_VERSION,
  FIRMWARE_FILES,
  NAM_AMP_PROGRAM,
  NAM_VERSION,
  type FirmwareFile,
} from "./firmwareManifest.ts";
import { MODEL_AF3, isSupportedModel, modelName } from "./hardware.ts";

/** Atomic's firmware reports DSP version 3 and up; the NAM firmware stays below 3. */
export const ATOMIC_MAJOR = 3;

export type Build = "standard" | "fast";

/** The main DSP's two builds as the firmware reports their frame: the diagnostics table's frame
 * length in cycles, and the load account's limit for a frame. */
export const BUILD_FIGURES: Record<
  Build,
  { frameCycles: number; frameLimit: number; mhz: number }
> = {
  standard: { frameCycles: 8333, frameLimit: 7665, mhz: 400 },
  fast: { frameCycles: 8854, frameLimit: 8144, mhz: 425 },
};

export const BUILD_NAMES: Record<Build, string> = {
  standard: "Standard",
  fast: "Fast (425 MHz)",
};

/** The main DSP's builds offered for a model: Standard only on the AmpliFIRE 3, whose chips nobody
 * has run above the clock Atomic set (Fast is measured stable on one 12 only); both elsewhere, and
 * while the model is not known. */
export const buildsFor = (model: number | null | undefined): Build[] =>
  model === MODEL_AF3 ? ["standard"] : ["standard", "fast"];

/** Which build runs, from whichever figure the editor has; null when neither tells. */
export function buildOf(f: {
  frameCycles?: number | null;
  frameLimit?: number | null;
}): Build | null {
  for (const b of ["standard", "fast"] as Build[]) {
    if (
      f.frameCycles === BUILD_FIGURES[b].frameCycles ||
      f.frameLimit === BUILD_FIGURES[b].frameLimit
    )
      return b;
  }
  return null;
}

/** What is known of the pedal. */
export interface PedalFacts {
  /** The controller is in its own bootloader (USB 04D8:003C). */
  bootloader?: boolean;
  /** The controller's version reply: DSP 1's version and the model byte; null when it refused
   * (DSP 1 silent) or was not asked. */
  controller: { dsp: number[]; model: number } | null;
  /** DSP 1 does not answer the controller: no firmware runs (a write broke off, a bad image). */
  silent?: boolean;
  /** The NAM firmware's own version (HELLO), if read. */
  firmware?: number[] | null;
  /** What the amp DSP's program reports (the diagnostics), e.g. "N 0.3.0"; null: not known. */
  ampProgram?: string | null;
  frameCycles?: number | null;
  frameLimit?: number | null;
}

/** `latest`: the NAM firmware this page has (the manifest's: it follows the files copied in). */
export type FirmwareState =
  | { kind: "unknown" }
  | { kind: "bootloader" }
  | { kind: "unsupported"; model: number }
  | { kind: "silent"; latest: string }
  | { kind: "atomic"; version: string; latest: string }
  | {
      kind: "older";
      version: string;
      ampCurrent: boolean | null;
      build: Build | null;
      latest: string;
    }
  | {
      kind: "current";
      version: string;
      ampCurrent: boolean | null;
      build: Build | null;
      latest: string;
    }
  | { kind: "newer"; version: string; build: Build | null; latest: string };

const cmp = (a: number[], b: number[]) =>
  a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
const parse = (v: string) => v.split(".").map(Number);

export function firmwareState(
  f: PedalFacts,
  latest: string = NAM_VERSION,
): FirmwareState {
  if (f.bootloader) return { kind: "bootloader" };
  if (f.controller && !isSupportedModel(f.controller.model))
    return { kind: "unsupported", model: f.controller.model };
  if (f.silent && !f.controller) return { kind: "silent", latest };
  if (!f.controller) return { kind: "unknown" };
  const dsp = f.controller.dsp;
  if (dsp[0] >= ATOMIC_MAJOR)
    return { kind: "atomic", version: dsp.join("."), latest };
  const v = f.firmware && f.firmware.length === 3 ? f.firmware : dsp;
  const version = v.join(".");
  const build = buildOf(f);
  const ampCurrent = f.ampProgram ? f.ampProgram === NAM_AMP_PROGRAM : null;
  const c = cmp(v, parse(latest));
  if (c < 0) return { kind: "older", version, ampCurrent, build, latest };
  if (c > 0) return { kind: "newer", version, build, latest };
  return { kind: "current", version, ampCurrent, build, latest };
}

export type Action = "install" | "update" | "reinstall" | "switch" | "atomic";

export interface Offer {
  action: Action;
  label: string;
  /** Behind a deliberate step (a pedal already on this firmware). */
  deliberate: boolean;
}

/** What each state offers. */
export function offers(s: FirmwareState, model: number | null = null): Offer[] {
  if (model !== null && !isSupportedModel(model)) return [];
  const atomic: Offer = {
    action: "atomic",
    label: "Back to Atomic's firmware",
    deliberate: true,
  };
  switch (s.kind) {
    case "atomic":
      return [
        {
          action: "install",
          label: `Install NAM firmware ${s.latest}`,
          deliberate: false,
        },
      ];
    case "silent":
      // nothing answers: what was there cannot be told; either can be written whole
      return [
        {
          action: "install",
          label: `Install NAM firmware ${s.latest}`,
          deliberate: false,
        },
        { ...atomic, deliberate: false },
      ];
    case "older":
      return [
        { action: "update", label: `Update to ${s.latest}`, deliberate: false },
        atomic,
      ];
    case "current": {
      const other: Build = s.build === "fast" ? "standard" : "fast";
      return [
        ...(s.build && buildsFor(model).includes(other)
          ? [
              {
                action: "switch" as const,
                label: `Switch to ${BUILD_NAMES[other]}`,
                deliberate: true,
              },
            ]
          : []),
        {
          action: "reinstall",
          label: `Reinstall ${s.latest}`,
          deliberate: true,
        },
        atomic,
      ];
    }
    case "newer":
      return [
        {
          action: "reinstall",
          label: `Install ${s.latest} over it`,
          deliberate: true,
        },
        atomic,
      ];
    default:
      return [];
  }
}

export const fileById = (id: FirmwareFile["id"]) =>
  FIRMWARE_FILES.find((f) => f.id === id)!;

/** The files an action writes, in order: the amp DSP first, then the main DSP. `build`: the
 * build chosen (Install, Update, Reinstall), or the one to switch to (Switch); Standard where the
 * model is not offered it (buildsFor). Since firmware 1.5.0 a build is both DSPs: Fast runs the amp
 * DSP at 425 MHz too (the Room and a playing loop together; on Standard the Room pauses while the
 * looper records or plays), so a switch writes both. `model`: the pedal's, detected or selected: the
 * AmpliFIRE 3 gets its own stock main DSP image back (Atomic's AtomicAmp.ldr, not the 12's and the
 * 6's); the amp DSP's stock image is the same on every model. */
export function planFor(
  action: Action,
  build: Build,
  s: FirmwareState,
  model: number | null = null,
): FirmwareFile[] {
  const written: Build = build === "fast" && buildsFor(model).includes("fast") ? "fast" : "standard";
  const main = fileById(written === "fast" ? "nam-dsp1-fast" : "nam-dsp1-standard");
  const amp = fileById(written === "fast" ? "nam-dsp2-fast" : "nam-dsp2");
  switch (action) {
    case "install":
    case "reinstall":
    case "switch":
      return [amp, main];
    case "update":
      // the amp DSP too, unless the status says it runs this firmware's program already, in the build chosen
      return s.kind === "older" && s.ampCurrent === true && s.build === written
        ? [main]
        : [amp, main];
    case "atomic":
      return [
        fileById("atomic-dsp2"),
        fileById(model === MODEL_AF3 ? "atomic-dsp1-af3" : "atomic-dsp1"),
      ];
  }
}

/** What the section says the pedal runs. */
export function stateText(s: FirmwareState): string {
  switch (s.kind) {
    case "unknown":
      return "Connect the pedal to see what it runs.";
    case "bootloader":
      return "The pedal's controller is in its own bootloader (it started with a footswitch held). Nothing can be written now: switch the pedal off, and on again without holding a footswitch, then connect.";
    case "unsupported":
      return `This pedal reports itself as ${modelName(s.model)}, which this installer does not support. Nothing will be written to it.`;
    case "silent":
      return "The pedal's controller answers, but no firmware answers it: none runs (a write that broke off, for instance). Either firmware can be written whole.";
    case "atomic":
      return `The pedal runs Atomic's own firmware (DSP ${s.version}).`;
    case "older":
      return `The pedal runs NAM firmware ${s.version}${s.build ? `, ${BUILD_NAMES[s.build]}` : ""}. ${s.latest} is here.${
        s.ampCurrent === true
          ? " Its amp DSP already runs this firmware's program: only the main DSP is written."
          : s.ampCurrent === false
            ? " Its amp DSP runs an older program: both DSPs are written."
            : " Whether its amp DSP runs this firmware's program cannot be told: both DSPs are written."
      }`;
    case "current":
      return `The pedal runs NAM firmware ${s.version}, ${s.build ? BUILD_NAMES[s.build] : "build not known"}: up to date.`;
    case "newer":
      return `The pedal runs NAM firmware ${s.version}, newer than the ${s.latest} this page has.`;
  }
}

export const BUILD_TEXT: Record<Build, string> = {
  standard:
    "Both DSPs at the 400 MHz clock Atomic set. The one to choose unless you need more room. The Room pauses while the looper records or plays.",
  fast: "Both DSPs at 425 MHz: about 6 % more room for effects in every preset, and the Room keeps playing while the looper runs. It runs the processors above the clock Atomic set, and has been measured stable on one pedal only. If your pedal crackles, freezes or does not start with it, install Standard again.",
};

/** Said when Fast is chosen, before anything is written. */
export const FAST_WARNING =
  "Fast runs both of the pedal's processors above the clock their maker rates them for. It has run on one pedal only: you install it at your own risk. If the pedal crackles, freezes, loses the amp or does not start, install Standard again.";

/** Why an AmpliFIRE 3 is offered Standard only (the build chooser's place). */
export const AF3_BUILD_TEXT =
  "Standard: both DSPs at the 400 MHz clock Atomic set (the Room pauses while the looper records or plays). Fast (425 MHz) is not offered for the AmpliFIRE 3: its chips have not been tested above that clock.";

export { ATOMIC_VERSION, NAM_VERSION, NAM_AMP_PROGRAM };
