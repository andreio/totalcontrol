// The load account (amplifire-nam docs/notes/main.md 11; src/dsp1/main.asm, main_room) as the
// pane shows it: what each stretch of DSP 1's frame takes as measured, what the account has
// booked of it and where its limit is, so that the free part of a bar is room a block can
// still be given; and, block by block, what runs below what was asked for because the
// account did it (a quality setting's running level, a block kept off or put out).
//
// Where the figures come from (docs/protocol.md METERS; tools/afdiag.py `load`):
//   measured     METERS word 5, the last frame's cycles, and 6, the most since the last read;
//                main_ld through the diagnostics table: before the model and after it, last
//                and worst, in cycles
//   the account  main_free_pre and main_free_post, what is still free before the model and
//                after it (table entry `room`), and the limits it counts them against,
//                MAIN_LIM_PRE and MAIN_LIM_POST (entries `room_pre`, `room_post`), in its own
//                unit; meter word 11 carries the two free figures roughly (diag.ts)
//   hard limits  the link's deadline before the model and the frame, in cycles (`lim_pre`,
//                `lim_frame`)
//   kept off     main_held (in `room`) and main_out (`put_out`), a bit a block: ACCOUNT_BLOCKS
// "Booked" is the limit less what the account says is free, and means nothing more than what
// the account counts as taken.
//
// The account's unit is a simulated instruction (1.35 cycles) in a plain build and a cycle in
// a calibrated one; the table does not say which. accountUnit() works it out from the limit
// before the model and the deadline, the way tools/mkdsp1.py derives the one from the other.

import { formatValue, type Schema, type SchemaBlock, type SchemaParam } from "./schema.ts";
import { FRAME_CYCLES, type Load } from "./diag.ts";
import type { Marks } from "./marks.ts";

/** The blocks the account keeps, by their number: bit k of main_held and main_out is block
 * ACCOUNT_BLOCKS[k] (main.asm MAIN_K_*, tools/mkdsp1.py BLOCKS), unless the schema says it
 * with its own list (accountBlocks). The FX loop is block 12 since 2026-12-04, the Room IR
 * block 13 since 2026-12-05 (bits 13 and 29 of the word kept). */
export const ACCOUNT_BLOCKS = ["gate", "wah", "comp", "chorus", "flanger", "drive", "preeq", "cab", "posteq", "tri", "delay", "reverb", "loop", "room"];

/** The schema's "account" list where it has one (bit k is account[k]), else main.asm's order. */
export function accountBlocks(schema: Schema): string[] {
  const list = schema.json.account;
  return Array.isArray(list) && list.every((x) => typeof x === "string") ? list : ACCOUNT_BLOCKS;
}

/** The account's figures as words, by the names the main program's load owner proposed for the
 * schema step after the tuner (all in cycles): what the editor reads first wherever a pedal has
 * them, the diagnostics table (PEEK) otherwise.
 *   frameTyp  the typical frame the account holds for its check A
 *   frameLim  check A's limit (0.92 of the frame)
 *   preNeed   check B's figure: the worst before the model and one frame's carry
 *   preLim    check B's limit: the link's deadline
 *   preLast   the stretch before the model, the last frame (asked for)
 *   preMost   its most since the last read, cleared when read (asked for)
 *   kept      bits 0-11 the blocks kept off for lack of room, 16-27 those put out (asked for) */
export const ACCOUNT_WORDS = {
  frameTyp: "frame_typ",
  frameLim: "frame_lim",
  preNeed: "pre_need",
  preLim: "pre_lim",
  preLast: "pre_last",
  preMost: "pre_most",
  kept: "kept",
};

/** The blocks kept off and put out, as bits: from the word `kept` where the pedal has it
 * (bits 0-15 kept off, 16-31 put out, one a block of the account's list: `blocks` of them, 13
 * since the FX loop, 14 since the Room IR), else from the diagnostics table. */
export function keptBits(
  words: Record<string, number> | undefined,
  load: Load | null | undefined,
  blocks = ACCOUNT_BLOCKS.length
): { held?: number; out?: number } {
  const w = words?.[ACCOUNT_WORDS.kept];
  const mask = (1 << Math.min(16, blocks)) - 1;
  if (w !== undefined) return { held: w & mask, out: (w >>> 16) & mask };
  return { held: load?.keptOff, out: load?.putOut };
}

/** The main program's blocks past the account word's sixteen (docs/protocol.md ACCOUNT word 9):
 * the Drop, firmware 1.5's seventeenth (MAIN_K_DROP 16). It is never put out; kept off for lack of
 * room it shows only in POLL's flag kept_off. */
export const UNLISTED_BLOCKS = ["drop"];

/** How long kept_off must have held before it is taken for such a block: the flag also stands
 * for a block still starting (a fade in of some milliseconds), and the account's word is read
 * twice a second. */
export const UNLISTED_KEPT_MS = 1200;

/** Whether a switched-on block of UNLISTED_BLOCKS is kept off: POLL's kept_off has held a while
 * (`keptOffFor`, ms; null: clear) and the account's word `kept`, read meanwhile, has no block of
 * its own kept off or put out (its halves count the blocks starting and waiting too: main.asm
 * main_held), so the block not running is the one it has no bit for. With one of its own in it the
 * flag cannot tell the two apart: false, nothing is said. */
export function unlistedKept(keptOffFor: number | null, keptWord: number | undefined, on: boolean): boolean {
  return on && keptOffFor !== null && keptOffFor >= UNLISTED_KEPT_MS && keptWord !== undefined && (keptWord >>> 0) === 0;
}

/** The blocks the load account may put out when the chain does not fit even at its lowest,
 * in the order it does (the owner, 2026-12-04; docs/firmware.md): the others never are. The
 * Room IR is the last of them (2026-12-05, docs/notes/room.md 5), where the pedal has it. */
export const PUT_OUT_ORDER = ["reverb", "delay", "tri", "flanger", "chorus", "wah", "comp", "room"];

/** How the put-out order is said: a block's name as it reads inside a sentence. */
const PUT_OUT_NAMES: Record<string, string> = {
  reverb: "reverb",
  delay: "delay",
  tri: "tri chorus",
  flanger: "flanger",
  chorus: "chorus",
  wah: "wah",
  comp: "compressor",
  room: "Room IR",
};

/** "Reverb, delay, ... and compressor": the put-out order of a pedal whose account keeps these
 * blocks (the schema's list: a pedal without the Room IR does not name it). */
export function putOutText(blocks: string[] = ACCOUNT_BLOCKS): string {
  const names = PUT_OUT_ORDER.filter((id) => blocks.includes(id)).map((id) => PUT_OUT_NAMES[id] ?? id);
  const text = names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}` : names.join("");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** What the bars are drawn against, and the account's limit and free figure, for the stretch
 * before the amp and the whole frame: from the account's words where the pedal has them
 * (cycles), else from the diagnostics table (in the account's unit). Null where neither is. */
export interface AccountFigures {
  pre: { hard: number; limit?: number; free?: number; unit: number | null; worst?: number } | null;
  frame: { hard: number; limit?: number; free?: number; unit: number | null };
  /** Where the measured stretch before the amp comes from: its word, the table, or nowhere. */
  preFrom: "words" | "table" | null;
}

export function accountFigures(
  words: Record<string, number> | undefined,
  load: Load | null | undefined,
  /** The build's deadline and frame in cycles where they are known without the full table read. */
  hard?: { limPre: number; limFrame: number } | null
): AccountFigures {
  const w = (k: keyof typeof ACCOUNT_WORDS) => words?.[ACCOUNT_WORDS[k]];
  const unit = accountUnit(load?.limPre, load?.roomPre);
  const frameHard = load?.limFrame ?? hard?.limFrame ?? FRAME_CYCLES;
  const frameLim = w("frameLim");
  const frameTyp = w("frameTyp");
  const frame =
    frameLim !== undefined && frameTyp !== undefined
      ? { hard: frameHard, limit: frameLim, free: frameLim - frameTyp, unit: 1 }
      : { hard: frameHard, limit: load?.roomPost, free: load?.freePost, unit };
  const preLim = w("preLim");
  const preNeed = w("preNeed");
  const preWorst = w("preMost") ?? load?.preWorst;
  const pre =
    preLim !== undefined && preNeed !== undefined
      ? { hard: load?.limPre ?? hard?.limPre ?? preLim, limit: preLim, free: preLim - preNeed, unit: 1, worst: preWorst }
      : load
        ? { hard: load.limPre, limit: load.roomPre, free: load.freePre, unit, worst: preWorst }
        : null;
  return { pre, frame, preFrom: w("preLast") !== undefined ? "words" : load ? "table" : null };
}

/** What a build keeps off the limit before the model for link_put's own work while a model is
 * sent, in the account's unit (tools/mkdsp1.py PUT_X): MAIN_LIM_PRE = deadline / unit - PUT_X. */
export const PUT_X = 68;

/** Cycles in one unit of the account: 1 for a calibrated build, about 1.35 for a plain one;
 * null when the table lacks either figure. */
export function accountUnit(deadlineCycles: number | undefined, limitPre: number | undefined): number | null {
  if (!deadlineCycles || !limitPre || limitPre <= 0) return null;
  const r = deadlineCycles / (limitPre + PUT_X);
  return Math.abs(r - 1) < 0.02 ? 1 : Math.round(r * 1000) / 1000;
}

// ------------------------------------------------------------------ a bar

/** One stretch of the frame, all in cycles but the account's own two figures. */
export interface Stretch {
  /** What the bar is drawn against: the deadline before the amp, or the whole frame. */
  hard: number;
  /** What that is, for the tooltip ("the time a sample has to reach the amp DSP"). */
  hardIs: string;
  /** Measured: a typical frame (the median of recent reads) and the worst seen. */
  typical?: number;
  worst?: number;
  /** Over what the worst was taken ("since it was last cleared"). */
  worstSpan?: string;
  /** The account's limit and what it counts as free, in its unit. */
  limit?: number;
  free?: number;
  /** Cycles in a unit of the account (accountUnit). */
  unit?: number | null;
  /** false: the account does not count this stretch (the amp DSP's). */
  account?: boolean;
  /** The pedal's load limits are off: nothing is booked or free. */
  limitsOff?: boolean;
  /** Something the tooltip should add (what the measured figure includes). */
  note?: string;
}

/** A bar as drawn: shares of `hard`, 0 to 1, or null where the figure is not known. */
export interface Bar {
  typical: number | null;
  worst: number | null;
  /** What the account has booked, and its limit: the free room lies between them. */
  booked: number | null;
  limit: number | null;
  free: number | null;
  /** A typical frame takes more than the account's limit (more than 90 % of the whole where
   * the account is not known). */
  over: boolean;
  /** The worst measured took more than the whole. */
  worstPast: boolean;
  /** The account's figures are not drawn: the limits are off, or the limit the pedal reports
   * is above the whole (a build with its limits lifted). The caption says "load limits off". */
  limitsOff: boolean;
  /** The caption's numbers: "62%" and "23% free". */
  used: string;
  room: string;
  /** The tooltip, a line each. */
  lines: string[];
}

const fmt = (n: number) => Math.round(n).toLocaleString("en-US");
const pct = (share: number) => `${Math.round(share * 100)}%`;
const clamp01 = (x: number) => Math.max(0, Math.min(1, x));

/** Cycles in an account unit that a build can have: 1 (cycles) to some 2.5 (a simulated
 * instruction costs at least one cycle). A unit outside this is worked out from a limit that
 * is no real one. */
const UNIT_RANGE = [0.98, 2.5];

export function loadBar(name: string, s: Stretch): Bar {
  const share = (cycles: number | undefined) => (cycles === undefined || !(s.hard > 0) ? null : clamp01(cycles / s.hard));
  const unit = s.unit ?? null;
  const known = s.limit !== undefined && s.free !== undefined && unit !== null && s.limit > 0;
  // a limit above the whole (in cycles, or already in the account's own units) is no limit: a
  // build whose limits are lifted. Then nothing is booked or free, as with the limits off.
  const credible =
    known && unit! >= UNIT_RANGE[0] && unit! <= UNIT_RANGE[1] && s.limit! <= s.hard && s.limit! * unit! <= s.hard * 1.001;
  const account = credible && !s.limitsOff;
  const limitCycles = account ? s.limit! * unit! : undefined;
  const bookedUnits = account ? Math.max(0, Math.min(s.limit!, s.limit! - s.free!)) : undefined;
  const bookedCycles = bookedUnits !== undefined ? bookedUnits * unit! : undefined;
  // free: what the account would still let in, and never more than lies between the measured
  // frame and the limit, so that the two shares of the caption never add up past the limit
  const acctFree = limitCycles !== undefined && bookedCycles !== undefined ? limitCycles - bookedCycles : undefined;
  const freeCycles =
    acctFree === undefined ? undefined : Math.max(0, Math.min(acctFree, s.typical !== undefined ? limitCycles! - s.typical : acctFree));
  const pctOf = (cycles: number) => Math.round((cycles / s.hard) * 100);
  const bar: Bar = {
    typical: share(s.typical),
    worst: share(s.worst),
    booked: share(bookedCycles),
    limit: share(limitCycles),
    free: freeCycles === undefined || !(s.hard > 0) ? null : clamp01(freeCycles / s.hard),
    over: s.typical !== undefined && s.typical > (limitCycles ?? 0.9 * s.hard),
    worstPast: s.worst !== undefined && s.worst > s.hard,
    limitsOff: !account && (!!s.limitsOff || (known && !credible)),
    used: s.typical !== undefined && s.hard > 0 ? pct(s.typical / s.hard) : "",
    room: "",
    lines: [],
  };
  if (freeCycles !== undefined && s.hard > 0) {
    // the same rounding as the first share's: the two never read as more than the limit
    const room = s.typical !== undefined ? Math.min(pctOf(freeCycles), pctOf(limitCycles!) - pctOf(s.typical)) : pctOf(freeCycles);
    bar.room = `${Math.max(0, room)}% free`;
  }
  if (bar.limitsOff) bar.room = "load limits off";
  const of = (cycles: number) => `${fmt(cycles)} cycles (${pct(cycles / s.hard)})`;
  const lines = [`${name}: against ${fmt(s.hard)} cycles, ${s.hardIs}`];
  if (s.typical !== undefined) lines.push(`Measured, a typical frame: ${of(s.typical)}`);
  if (s.worst !== undefined) lines.push(`Measured, the worst${s.worstSpan ? ` ${s.worstSpan}` : ""}: ${of(s.worst)}`);
  if (bookedCycles !== undefined && limitCycles !== undefined && freeCycles !== undefined && acctFree !== undefined) {
    const inUnits = unit !== 1 ? ` (${fmt(bookedUnits!)} of its ${fmt(s.limit!)}, counted at ${unit} cycles each)` : "";
    lines.push(`Booked by the load account: ${of(bookedCycles)}${inUnits}`);
    lines.push(`The load account's limit: ${of(limitCycles)}`);
    lines.push(
      `Free for more: ${of(freeCycles)}` +
        (acctFree > freeCycles + 0.5
          ? ` (the account itself counts ${fmt(acctFree)} free; the measured frame is above what it books, and only what lies below the limit is shown)`
          : "")
    );
  } else if (s.limitsOff) {
    lines.push("The load limits are off: nothing is booked or held back; past the whole the sound breaks.");
  } else if (known && !credible) {
    lines.push(`The pedal reports a limit of ${fmt(s.limit!)}, more than the whole: its load limits are lifted, so nothing is booked or free here.`);
  } else if (s.account !== false) {
    lines.push("The load account's figures are not known (this firmware has no diagnostics table).");
  }
  if (s.note) lines.push(s.note);
  bar.lines = lines;
  return bar;
}

/** Reads of a figure over a while: a typical one is their median. */
export class Recent {
  private readonly xs: { at: number; x: number }[] = [];
  readonly windowMs: number;

  constructor(windowMs: number) {
    this.windowMs = windowMs;
  }

  push(at: number, x: number) {
    this.xs.push({ at, x });
    while (this.xs.length && this.xs[0].at < at - this.windowMs) this.xs.shift();
  }

  /** The median of the reads in the window; undefined before the first. */
  typical(): number | undefined {
    if (!this.xs.length) return undefined;
    const s = this.xs.map((r) => r.x).sort((a, b) => a - b);
    const m = s.length >> 1;
    return s.length & 1 ? s[m] : (s[m - 1] + s[m]) / 2;
  }

  clear() {
    this.xs.length = 0;
  }
}

/** Whether a counter has moved within the last `holdMs` (a late word for the amp DSP, the amp
 * DSP coming up again): counters only grow, and a warning is shown while one has just moved. */
export class Moved {
  private last: number | null = null;
  private movedAt = -Infinity;
  readonly holdMs: number;

  constructor(holdMs: number) {
    this.holdMs = holdMs;
  }

  /** A new read of the counter; null: not known now. */
  see(at: number, count: number | null) {
    if (count === null) return;
    if (this.last !== null && count !== this.last) this.movedAt = at;
    this.last = count;
  }

  recent(at: number) {
    return at - this.movedAt <= this.holdMs;
  }

  reset() {
    this.last = null;
    this.movedAt = -Infinity;
  }
}

// ------------------------------------------------------------------ block by block

export type Kept = "" | "no room" | "put out";

/** The blocks the account does not run although they are switched on: kept off for lack of
 * room (main_held) or put out because what runs after the model did not fit even at its
 * lowest (main_out). */
export function keptOff(held: number | undefined, out: number | undefined, blocks: string[] = ACCOUNT_BLOCKS): Map<string, Kept> {
  const m = new Map<string, Kept>();
  blocks.forEach((id, k) => {
    if (((out ?? 0) >>> k) & 1) m.set(id, "put out");
    else if (((held ?? 0) >>> k) & 1) m.set(id, "no room");
  });
  return m;
}

/** Running levels neither a setting's values nor its schema's `running.more` name, by the
 * setting's key (a stand-in for a schema from before `more`). */
export const EXTRA_LEVELS: Record<string, Record<number, string>> = {};

/** The name of running level `level` of quality setting `p`: its value's, else the schema's
 * `running.more` (level values.length on: the drive's "4x 2 rounds"), else EXTRA_LEVELS. */
export function levelName(p: SchemaParam, level: number): string {
  return p.values[level] ?? p.running?.more?.[level - p.values.length] ?? EXTRA_LEVELS[p.key]?.[level] ?? `level ${level}`;
}

/** A quality setting whose block runs below what it asks for. */
export interface Step {
  param: SchemaParam;
  /** The setting's raw value and its name ("Auto", "4x"). */
  asked: number;
  askedText: string;
  /** The level running and its name. */
  level: number;
  runningText: string;
}

/** The block's parts that apply now (the drive model, the reverb engine chosen). */
export function partsInUse(schema: Schema, block: SchemaBlock, values: ArrayLike<number>): SchemaBlock[] {
  return schema.partsOf(block).filter((p) => p.scope === block.scope && (!p.when || values[p.when.index] === p.when.value));
}

/** The quality settings of a block (and of its part in use) that run below what they ask for. */
export function stepsDown(marks: Marks, block: SchemaBlock, values: ArrayLike<number>, words: Record<string, number>): Step[] {
  const out: Step[] = [];
  for (const p of marks.quality([block, ...partsInUse(marks.schema, block, values)])) {
    if (!marks.live(p, values)) continue;
    const r = marks.running(p, words);
    if (!r?.short) continue;
    const asked = values[p.index];
    out.push({ param: p, asked, askedText: formatValue(p, asked), level: r.level, runningText: levelName(p, r.level) });
  }
  return out;
}

/** What a block runs against what was asked: the settings stepped down, kept off or not. */
export interface BlockRun {
  steps: Step[];
  kept: Kept;
}

/** How a stepped setting comes back, where it is not at once when room is there again. */
export const COMES_BACK: Record<string, string> = {
  "delay.quality": "It comes back at the delay's next silence, or when you touch Quality.",
};

/** One line for a block's tooltip or editor: what was asked, what runs, who did it. `blocks`:
 * the account's list (accountBlocks), which says what the put-out order names. */
export function runLines(run: BlockRun, blocks: string[] = ACCOUNT_BLOCKS): string[] {
  const lines: string[] = [];
  if (run.kept === "no room") lines.push("Switched on, but kept off: no room for it.");
  if (run.kept === "put out")
    lines.push(`Switched on, but put out: the chain does not fit even at its lowest. ${putOutText(blocks)} give way, in that order; the rest never.`);
  for (const s of run.steps) {
    lines.push(`${s.param.name}: asked ${s.askedText}, running ${s.runningText}. Stepped down a level for lack of room. ${COMES_BACK[s.param.key] ?? ""}`.trim());
  }
  return lines;
}
