// The load account's limits lifted (the setting "Load limits" Off; the owner's "brakes off"),
// and what tells that the sound is breaking: samples that reached the amp DSP late, the amp
// DSP lost. With the limits Off nothing is stepped down or kept off, whatever is switched on.
//
// The names are the ones the main program's load owner proposed (2026-12-03) for the schema
// step after the tuner: BIND. Each is used only where the pedal's schema has it; a pedal
// without them is read as before: the setting's own value says whether the limits are off,
// and the diagnostics table's counters (diag.ts, through PEEK) stand in for the counts. A
// pedal whose schema has no LIMITS_PARAM shows no switch.

import type { Dsp2, MeterSummary } from "./diag.ts";
import type { Schema, SchemaParam } from "./schema.ts";

/** The stored global setting (sys block): On (the default) the account's limits hold. */
export const LIMITS_PARAM = "sys.limits";

/** The firmware's names ("" for one it does not have):
 *  offFlag     POLL flag, set while sys.limits is Off: the account lets everything in
 *  awayFlag    POLL flag, set while DSP 2 is not there
 *  lateFlag    POLL flag, a word for DSP 2 was late since the last POLL
 *  lateMeter   count: words handed to DSP 2 late since start (LINK_V_LATE)
 *  lostMeter   count: times DSP 2 came (LINK_V_UPS): every rise after the first is a loss and a return
 *  brakeMeter  count: the brake's events (a block stepped down because a word was late or two
 *              frames ran over the frame) */
export const BIND = {
  offFlag: "limits_off",
  awayFlag: "dsp2_away",
  lateFlag: "late",
  lateMeter: "late",
  lostMeter: "d2_ups",
  brakeMeter: "brake",
};

/** The setting, if this schema has it. */
export function limitsParam(schema: Schema): SchemaParam | undefined {
  const p = schema.param(LIMITS_PARAM);
  return p && (p.type === "switch" || p.type === "enum") ? p : undefined;
}

const named = (p: SchemaParam, name: string) => p.values.findIndex((v) => v.toLowerCase() === name);

/** The setting's raw value for Off: 0 for a switch, the value named "Off" for an enum. */
export function offRaw(p: SchemaParam): number {
  return p.type === "enum" && named(p, "off") >= 0 ? named(p, "off") : 0;
}

/** The setting's raw value for On: 1 for a switch, the value named "On" for an enum. */
export function onRaw(p: SchemaParam): number {
  return p.type === "enum" && named(p, "on") >= 0 ? named(p, "on") : 1;
}

/** Whether the limits are off now: by the POLL flag where the firmware has it, else by the
 * setting's value; null when this firmware has neither. */
export function limitsOff(schema: Schema, values: ArrayLike<number>, flags: ReadonlySet<string>): boolean | null {
  if (BIND.offFlag && schema.proto.flag[BIND.offFlag] !== undefined) return flags.has(BIND.offFlag);
  const p = limitsParam(schema);
  return p ? values[p.index] === offRaw(p) : null;
}

/** Samples that reached the amp DSP late, a counter: the meter word where the firmware has
 * it, else the link's count of words handed to DSP 2 too late (LINK_V_LATE); null: unknown. */
export function lateCount(m: MeterSummary | null, d: Dsp2 | null): number | null {
  const w = BIND.lateMeter ? m?.words[BIND.lateMeter] : undefined;
  if (w !== undefined) return w;
  return d ? d.late : null;
}

/** The amp DSP lost and found, a counter: the meter word where the firmware has it, else how
 * many times DSP 2 has come up (each time after the first, it had been lost). */
export function lostCount(m: MeterSummary | null, d: Dsp2 | null): number | null {
  const w = BIND.lostMeter ? m?.words[BIND.lostMeter] : undefined;
  if (w !== undefined) return w;
  return d ? d.ups : null;
}

/** The brake's events, a count; null for a pedal without the word. */
export function brakeCount(m: MeterSummary | null): number | null {
  return (BIND.brakeMeter ? m?.words[BIND.brakeMeter] : undefined) ?? null;
}

/** The amp DSP is gone now: the POLL flag where the firmware has it, else the link's state in
 * meter word 7 (2: DSP 2 has gone). */
export function ampGone(m: MeterSummary | null, flags: ReadonlySet<string> = new Set()): boolean {
  if (BIND.awayFlag && flags.has(BIND.awayFlag)) return true;
  return m?.mainProgram === true && ((m.words.dsp2 ?? 0) & 15) === 2;
}

/** A word for DSP 2 was late since the last POLL (the flag, where the firmware has it). */
export const lateNow = (flags: ReadonlySet<string>) => !!BIND.lateFlag && flags.has(BIND.lateFlag);

/** The amp DSP itself late: its results late and frames dropped (DSP 2's status words). */
export function ampLateCount(d: Dsp2 | null): number | null {
  return d && d.resultsLate !== undefined ? d.resultsLate + (d.framesDropped ?? 0) : null;
}

// ------------------------------------------------------------------ now, and earlier

/** How long a thing that happened counts as happening now, and as having happened earlier;
 * the last FADE_MS of the second it fades out. Nothing needs a click to go away. */
export const NOW_MS = 5000;
export const EARLIER_MS = 30000;
export const FADE_MS = 5000;

/** The warnings' bits that tell of events (meter word 11 bits 0-11, the diagnostics table's
 * warnings word all fifteen; diag.ts WARNINGS). The pedal keeps an event's for 10 s after the
 * last event (since step 5; until it, until cleared), the editor shows it EARLIER_MS. */
export const LATCHED = { neverCame: 1, lost: 2, ampLate: 5, late: 6, clip: 7, wait: 12, guard: 13, brake: 14 };

export type Happening = "late" | "ampLate" | "lost" | "clip" | "brake" | "guard" | "wait";
const LATCHED_KINDS: [number, Happening][] = [
  [LATCHED.late, "late"],
  [LATCHED.ampLate, "ampLate"],
  [LATCHED.lost, "lost"],
  [LATCHED.clip, "clip"],
  [LATCHED.wait, "wait"],
  [LATCHED.guard, "guard"],
  [LATCHED.brake, "brake"],
];
/** The latched bits that tell of events (they fade); the others are conditions (DSP 2 never
 * came, no model, ...), listed while the pedal reports them. */
export const EVENT_BITS = LATCHED_KINDS.map(([b]) => b);

/** When a thing last happened: `ago` ms; `before`: only known from a warning the pedal held
 * when the editor connected (its time is not known). */
export interface Happened {
  ago: number;
  before: boolean;
}

/** The last time each thing happened, from what tells of it: a count that moved, a flag, a
 * latched warning that rose (or was there when the editor connected). */
export class Happenings {
  private readonly last = new Map<Happening, { at: number; before: boolean }>();
  private readonly counts = new Map<Happening, number>();
  private bits: number | null = null;

  event(kind: Happening, at: number, before = false) {
    this.last.set(kind, { at, before });
  }

  /** A count read: a move is an event (the first read is none). */
  count(kind: Happening, at: number, value: number | null) {
    if (value === null) return;
    const prev = this.counts.get(kind);
    if (prev !== undefined && value !== prev) this.event(kind, at);
    this.counts.set(kind, value);
  }

  /** The latched warnings read: a bit that rose is an event; one set at the first read
   * happened before the editor connected. */
  latched(bits: number, at: number) {
    const first = this.bits === null;
    for (const [b, kind] of LATCHED_KINDS) {
      const on = ((bits >>> b) & 1) === 1;
      const was = !first && ((this.bits! >>> b) & 1) === 1;
      if (on && !was && !(first && this.last.has(kind))) this.event(kind, at, first);
    }
    this.bits = bits;
  }

  /** Happening now: within NOW_MS of an event the editor saw. */
  now(kind: Happening, at: number): boolean {
    const e = this.last.get(kind);
    return !!e && !e.before && at - e.at <= NOW_MS;
  }

  /** Happened earlier and over: within EARLIER_MS, not now. */
  was(kind: Happening, at: number): Happened | null {
    const e = this.last.get(kind);
    if (!e || this.now(kind, at)) return null;
    const ago = at - e.at;
    return ago <= EARLIER_MS ? { ago, before: e.before } : null;
  }

  reset() {
    this.last.clear();
    this.counts.clear();
    this.bits = null;
  }
}

/** How visible an "earlier" mark is: whole until its last FADE_MS, then fading to nothing. */
export const fadeOf = (h: Happened) => Math.max(0, Math.min(1, (EARLIER_MS - h.ago) / FADE_MS));

const WHAT: Record<Happening, string> = {
  late: "Samples reached the amp DSP late",
  ampLate: "The amp DSP was late or dropped frames",
  lost: "The amp DSP was lost and came back",
  clip: "An output clipped",
  brake: "The load account's brake stepped a block down",
  guard: "The drive's output guard silenced the drive",
  wait: "The load account gave up waiting for the drive or the wah to step down",
};

/** "Samples reached the amp DSP late 12 s ago." */
export function earlierText(kind: Happening, h: Happened): string {
  return h.before ? `${WHAT[kind]} shortly before the editor connected.` : `${WHAT[kind]} ${Math.max(1, Math.round(h.ago / 1000))} s ago.`;
}

/** What is happening now, for the kinds alarmText does not say ("" for none). */
export function nowText(kind: "brake" | "guard" | "wait"): string {
  return {
    brake: BRAKE_TEXT,
    guard: "The drive's output guard is silencing the drive: its model's output went out of range.",
    wait: "The load account gave up waiting for the drive or the wah to step down.",
  }[kind];
}

/** The counts since the editor connected (the Diagnostics tab shows them): the first read is
 * the base; a count below its base (the pedal started again) starts a new base. */
export class SinceConnect {
  private base = new Map<string, number>();
  private now = new Map<string, number>();
  clips = 0;

  see(name: string, value: number | null) {
    if (value === null) return;
    const b = this.base.get(name);
    if (b === undefined || value < b) this.base.set(name, value);
    this.now.set(name, value);
  }

  get(name: string): number | null {
    const b = this.base.get(name);
    const n = this.now.get(name);
    return b === undefined || n === undefined ? null : n - b;
  }

  reset() {
    this.base.clear();
    this.now.clear();
    this.clips = 0;
  }
}

/** The settings a clear writes (main_diag.asm, tools/afdiag.py `clear`): null for a pedal
 * without them. */
export function diagSettings(schema: Schema): { page: SchemaParam; act: SchemaParam; load: number } | null {
  const page = schema.param("sys_diag.page");
  const act = schema.param("sys_diag.act");
  if (!page || !act || page.type !== "enum") return null;
  return { page, act, load: page.values.findIndex((v) => v.toLowerCase() === "load") };
}

/** The pages whose action clears the warnings: none shown, and System (main_dg_do). */
export const CLEARING_PAGES = [0, 10];

/** What the brake's tooltip line says. */
export const BRAKE_TEXT = "The load account's brake stepped a block down in the last seconds: a word for the amp DSP was late, or two frames ran over.";

/** The warning while the sound breaks, or "" while it does not. */
export function alarmText(a: { late: boolean; lost: boolean }, off: boolean | null): string {
  const parts: string[] = [];
  if (a.late)
    parts.push(
      off
        ? "Samples are reaching the amp DSP late: the sound breaks. Switch a block off, or the load limits back on."
        : "Samples are reaching the amp DSP late: the sound breaks."
    );
  if (a.lost) parts.push("The amp DSP was lost: the amp plays clean until it is back.");
  return parts.join(" ");
}
