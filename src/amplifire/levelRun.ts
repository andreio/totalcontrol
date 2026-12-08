// "Match levels", the run (no React): the owner plays a few seconds on each chosen preset, the
// editor measures how loud each comes out (levels.ts, from the meters the pedal has), works out
// each preset's level setting (out.level) and, when he applies it, stores it in each preset (load,
// set, store: its other values as stored). What was current before (the preset, its unsaved
// edits, its name) is put back after the run, whether it was stopped or only measured, and after
// applying. The last applied run can be undone (its old levels), for as long as the page is open.
//
// The run is driven by the reads of METERS (Session.onMeterRead), read as fast as the link gives
// them while a preset is measured (Session.listen, a lease renewed with every read: when the run
// ends, however it ends, the lease runs out and the usual pace comes back by itself). Its times
// are the transport's clock: the gap after a load, the seconds of sound, the wait before it asks.

import { CLAIM, Take, matchPlan, type PlannedRow, type TakeResult } from "./levels.ts";
import type { MeterReadEvent, Session } from "./session.ts";

export interface RunOptions {
  /** The presets, in the order they are played. */
  presets: number[];
  leads: number[];
  /** How far leads go above the rest, dB. */
  offset: number;
  /** A preset whose level the others are matched to; null: the median of those not leads. */
  reference: number | null;
  /** Seconds of sound above the gates a preset needs. */
  needSound: number;
  /** After a load, the time before listening (a delay's or a reverb's tail from the preset
   * before), ms. */
  gap: number;
  /** With no sound this long, it asks instead of waiting on, ms. */
  giveUp: number;
  /** How far the playing may be from the first preset's before it asks again, dB. */
  inputTolerance: number;
}

export const RUN_DEFAULTS = { offset: 2, needSound: 6, gap: 1500, giveUp: 20000, inputTolerance: 2 };

/** Input sound (s) with nothing at the output before it says the output is silent. */
const SILENT_AFTER = 2;
/** Reads slower than this on average make the result less sure than the claim: said so. */
export const SLOW_READS_MS = 50;

/** The settings in front of the output's meters: one moved during a run, the presets measured
 * before it and after it no longer compare. */
export const GLOBAL_LEVELS = ["out_set.level", "out_set.main"];

/** Why a preset's measurement waits for his answer. */
export type AskWhy = "input" | "clipped" | "silent" | "none";
export type Answer = "again" | "take" | "skip" | "stop";

export interface PresetResult {
  preset: number;
  name: string;
  lead: boolean;
  /** out.level as stored, raw. */
  stored: number;
  /** out.level while measured, raw (his own move of it during the take; else as stored). */
  at: number;
  take: TakeResult;
  /** The reads' mean spacing over the take, ms. */
  pace: number;
  /** What spoils it, said with the result. */
  notes: string[];
}

export type RunStep =
  | { kind: "idle" }
  | { kind: "loading"; i: number }
  | { kind: "listening"; i: number; take: TakeResult | null; settling: boolean; restarted: string }
  | { kind: "ask"; i: number; why: AskWhy; text: string; take: TakeResult }
  | { kind: "restoring" }
  | { kind: "done"; plan: PlannedRow[]; target: number; results: PresetResult[]; notes: string[] }
  | { kind: "stopped"; why: string }
  | { kind: "applying"; done: number; total: number }
  | { kind: "applied"; rows: PlannedRow[]; notes: string[] };

/** What was current: put back after a run, after applying, after an undo. */
export interface Snapshot {
  preset: number;
  empty: boolean;
  edited: boolean;
  values: Int16Array;
  name: string;
}

export function snapshotOf(s: Session): Snapshot {
  const v = s.getView();
  return { preset: v.preset, empty: v.currentEmpty, edited: v.flags.has("edited"), values: s.values.slice(0, s.schema.nPreset), name: v.presetName };
}

const levelParam = (s: Session) => s.schema.param("out.level")!;

/** What spoils a match before it starts (the outputs silent): said beside Start. */
export function spoilersNow(s: Session): string[] {
  const out: string[] = [];
  const val = (k: string) => {
    const p = s.schema.param(k);
    return p ? s.values[p.index] : null;
  };
  if (val("tuner.on") && val("tuner.out") === 0) out.push("The tuner is on and mutes the outputs");
  if (val("out_set.level") === 0) out.push("LEVEL is at zero");
  return out;
}

/** The last applied run, a session each: its presets' levels before and after. */
export interface Applied {
  rows: { preset: number; name: string; before: number; after: number }[];
}
const lastRuns = new WeakMap<Session, Applied>();
export const lastApplied = (s: Session): Applied | null => lastRuns.get(s) ?? null;

/** Loads each preset, sets its level, stores it; a preset whose level is no longer `expect` (it
 * was changed since) is left alone. What was stored, and what was not and why. */
async function writeLevels(
  s: Session,
  list: { preset: number; raw: number; expect?: number }[],
  progress: (done: number) => void
): Promise<{ stored: number[]; notes: string[] }> {
  const p = levelParam(s);
  const stored: number[] = [];
  const notes: string[] = [];
  for (const { preset, raw, expect } of list) {
    if (s.getView().phase !== "connected") {
      notes.push(`The pedal went away: preset ${preset + 1} and those after it were not stored.`);
      break;
    }
    await s.loadPreset(preset);
    if (s.getView().preset !== preset) {
      notes.push(`Preset ${preset + 1} could not be loaded: not stored.`);
      continue;
    }
    if (expect !== undefined && s.values[p.index] !== expect) {
      notes.push(`Preset ${preset + 1}'s level was changed since: left as it is.`);
      continue;
    }
    s.setParam(p.index, raw);
    await s.storePreset(preset);
    const rec = s.getView().stored;
    if (rec && rec.values.get(p.id16 & 0xffff) === raw) stored.push(preset);
    else notes.push(`Preset ${preset + 1} was not stored.`);
    progress(stored.length);
  }
  return { stored, notes };
}

/** The preset that was current, with its unsaved edits and its name. A preset whose stored level
 * was changed (`changed`: its level before and after) gets the new one, with his own unsaved
 * change of it on top. A current slot that was empty cannot be loaded: its values are put back. */
async function putBack(s: Session, snap: Snapshot, changed: Map<number, { before: number; after: number }>): Promise<string[]> {
  if (s.getView().phase !== "connected") return [];
  if (!snap.empty && (s.getView().preset !== snap.preset || s.getView().flags.has("edited"))) await s.loadPreset(snap.preset);
  const lvl = levelParam(s);
  const want = snap.values.slice();
  const c = changed.get(snap.preset);
  if (c && !snap.empty) want[lvl.index] = c.after + (snap.values[lvl.index] - c.before);
  for (let i = 0; i < want.length; i++) if (s.values[i] !== want[i]) s.setParam(i, want[i]);
  if (s.getView().presetName !== snap.name) await s.renameCurrent(snap.name);
  return snap.empty && s.getView().preset !== snap.preset
    ? [`Slot ${snap.preset + 1} was empty: the pedal does not load an empty slot, so what was on screen is back on preset ${s.getView().preset + 1}, not stored there. Store it where you want it.`]
    : [];
}

type Heard =
  | { kind: "taken"; take: TakeResult; at: number; pace: number }
  | { kind: "ask"; why: AskWhy; take: TakeResult; at: number; pace: number }
  | { kind: "moved" }
  | { kind: "skip" }
  | { kind: "stop" };

export class LevelRun {
  readonly s: Session;
  readonly opts: RunOptions;
  step: RunStep = { kind: "idle" };
  readonly results: PresetResult[] = [];
  /** What the run has to say about the whole of it (a global level moved, a preset left out). */
  readonly notes: string[] = [];
  private readonly listeners = new Set<() => void>();
  private snapshot: Snapshot | null = null;
  private refInput: number | null = null;
  private globals: number[] = [];
  private stopped = false;
  private stopWhy = "";
  /** Ends what waits now (a preset being listened to, a question). */
  private interrupt: ((a: "skip" | "stop") => void) | null = null;
  private answer: ((a: Answer) => void) | null = null;
  private onRead: ((r: MeterReadEvent) => void) | null = null;
  private offs: (() => void)[] = [];
  private lastEmit = 0;

  constructor(s: Session, opts: Partial<RunOptions> & { presets: number[] }) {
    this.s = s;
    this.opts = { leads: [], reference: null, ...RUN_DEFAULTS, ...opts };
  }

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  };

  getStep = () => this.step;

  private set(step: RunStep) {
    // while listening, the screen is told at most every 60 ms (a read comes every 20 or so)
    const now = performance.now();
    const same = step.kind === "listening" && this.step.kind === "listening" && this.step.i === step.i && step.restarted === this.step.restarted;
    this.step = step;
    if (same && now - this.lastEmit < 60) return;
    this.lastEmit = now;
    for (const fn of this.listeners) fn();
  }

  /** The input's level the others are held to (the first preset kept), dB. */
  get reference() {
    return this.refInput;
  }

  // ------------------------------------------------------------------ measuring

  /** Measures the presets in turn, puts back what was current, ends with the plan (or stopped:
   * nothing stored). */
  async start() {
    const s = this.s;
    // (the settings' own store waits for the run: it has the link)
    const release = s.holdSettings();
    try {
      await this.run();
    } finally {
      release();
    }
  }

  private async run() {
    const s = this.s;
    this.snapshot = snapshotOf(s);
    this.globals = GLOBAL_LEVELS.map((k) => s.schema.param(k)).map((p) => (p ? s.values[p.index] : 0));
    this.offs.push(
      s.onMeterRead((r) => this.onRead?.(r)),
      s.subscribe(() => {
        if (s.getView().phase !== "connected" && !this.stopped) {
          const snap = this.snapshot!;
          this.halt(
            `The pedal went away during the run: nothing was stored. Preset ${snap.preset + 1} was current before it` +
              (snap.edited ? ", with changes that were not stored: they could not be put back." : ".")
          );
        }
      })
    );
    for (let i = 0; i < this.opts.presets.length && !this.stopped; i++) await this.measure(i);
    this.onRead = null;
    if (s.getView().phase === "connected") {
      this.set({ kind: "restoring" });
      this.notes.push(...(await putBack(s, this.snapshot, new Map())));
    }
    for (const off of this.offs.splice(0)) off();
    if (this.stopped) return this.set({ kind: "stopped", why: [this.stopWhy, ...this.notes.slice(-1).filter((x) => x.startsWith("Slot "))].join(" ") });
    this.finish();
  }

  /** One preset: load it, listen until it has enough sound or something asks him. Played again
   * (or the pedal moved to another preset meanwhile), it is loaded again: from the start, with no
   * tail of what was played before. */
  private async measure(i: number) {
    const s = this.s;
    const k = this.opts.presets[i];
    let restarted = "";
    for (;;) {
      this.set({ kind: "loading", i });
      await s.loadPreset(k);
      if (this.stopped) return;
      if (s.getView().preset !== k) {
        this.notes.push(`Preset ${k + 1} could not be loaded: left out.`);
        return;
      }
      const stored = s.values[levelParam(s).index];
      const name = s.getView().presetName.trim();
      const h = await this.listen(i, restarted);
      if (this.stopped || h.kind === "stop" || h.kind === "skip") return;
      if (h.kind === "moved") {
        restarted = "The pedal went to another preset: this one is loaded again.";
        continue;
      }
      if (h.kind === "taken") {
        return this.keep(k, name, stored, h, h.at !== stored ? ["Its level was moved while it was measured: worked out from the new setting."] : []);
      }
      const a = await this.ask(i, h.why, h.take);
      if (this.stopped || a === "stop" || a === "skip") return;
      if (a === "take") {
        const notes =
          h.why === "clipped"
            ? ["The output reached full scale: it reads too quiet, so its level comes out too high."]
            : h.why === "input"
              ? ["Played harder or softer than the first preset."]
              : [];
        return this.keep(k, name, stored, h, notes);
      }
      restarted = h.why === "input" ? "Again: play as on the first preset." : "";
    }
  }

  private keep(preset: number, name: string, stored: number, h: { take: TakeResult; at: number; pace: number }, notes: string[]) {
    if (h.take.level === null) return;
    if (this.refInput === null && h.take.input !== null) this.refInput = h.take.input;
    if (h.pace > SLOW_READS_MS) notes.push(`The meters came every ${Math.round(h.pace)} ms: less sure than the claim.`);
    this.results.push({ preset, name, lead: this.opts.leads.includes(preset), stored, at: h.at, take: h.take, pace: h.pace, notes });
  }

  /** Listens to the current preset until it has enough sound or something asks him. */
  private listen(i: number, restartedWhy: string): Promise<Heard> {
    const s = this.s;
    const k = this.opts.presets[i];
    const lvl = levelParam(s);
    let at = s.values[lvl.index];
    let take: Take | null = null;
    let restarted = restartedWhy;
    let lastSound = 0;
    let lastSoundAt = 0;
    let first = 0;
    let counted = 0;
    let release = s.listen();
    const heard = new Promise<Heard>((resolve) => {
      const end = (h: Heard) => {
        this.onRead = null;
        this.interrupt = null;
        release();
        resolve(h);
      };
      this.interrupt = (a) => end({ kind: a });
      this.onRead = (r) => {
        if (this.stopped) return end({ kind: "stop" });
        release = s.listen();
        if (s.getView().preset !== k) return end({ kind: "moved" });
        if (s.values[lvl.index] !== at) {
          // his own move of the preset's level: measured anew at the new setting
          at = s.values[lvl.index];
          take = null;
          restarted = "The preset's level moved: measured again from here.";
        }
        this.watchGlobals(i);
        if (!take) {
          first = r.t + (lastSoundAt === 0 ? this.opts.gap : 0);
          take = new Take(first);
          lastSoundAt = first;
          lastSound = 0;
          counted = 0;
        }
        take.push(r);
        if (r.t > first) counted++;
        const res = take.result();
        if (res.sound > lastSound) {
          lastSound = res.sound;
          lastSoundAt = r.t;
        }
        this.set({ kind: "listening", i, take: res, settling: r.t < first, restarted });
        const pace = counted > 1 ? (r.t - first) / counted : 0;
        if (res.silentOut && take.inputSound() >= SILENT_AFTER) return end({ kind: "ask", why: "silent", take: res, at, pace });
        if (res.sound >= this.opts.needSound) {
          if (res.clipped) return end({ kind: "ask", why: "clipped", take: res, at, pace });
          const off = this.refInput !== null && res.input !== null ? res.input - this.refInput : 0;
          if (Math.abs(off) > this.opts.inputTolerance) return end({ kind: "ask", why: "input", take: res, at, pace });
          return end({ kind: "taken", take: res, at, pace });
        }
        if (r.t - lastSoundAt > this.opts.giveUp) return end({ kind: "ask", why: "none", take: res, at, pace });
      };
    });
    // (told after the waiting is in place: a stop or a skip from what is told ends it)
    this.set({ kind: "listening", i, take: null, settling: true, restarted });
    return heard;
  }

  /** LEVEL or the main level moved during the run: said once a move. */
  private watchGlobals(i: number) {
    const s = this.s;
    GLOBAL_LEVELS.forEach((key, j) => {
      const p = s.schema.param(key);
      if (!p || s.values[p.index] === this.globals[j]) return;
      this.globals[j] = s.values[p.index];
      this.notes.push(
        `${key === "out_set.level" ? "LEVEL" : p.name} moved while preset ${this.opts.presets[i] + 1} was measured: the presets measured before and after it do not compare. Run the match again.`
      );
      for (const fn of this.listeners) fn();
    });
  }

  /** Says why and waits for his answer. */
  private ask(i: number, why: AskWhy, take: TakeResult): Promise<Answer> {
    let text: string;
    if (why === "input") {
      const d = (take.input ?? 0) - (this.refInput ?? 0);
      text = `You played this preset ${Math.abs(d).toFixed(1)} dB ${d > 0 ? "harder" : "softer"} than the first. Play it again as you played the first, or take it as it is.`;
    } else if (why === "clipped") {
      text =
        "The output reaches full scale on this preset: its peaks are flattened and it reads too quiet. Turn LEVEL down and run the match again, or take it as it is.";
    } else if (why === "silent") {
      const said = spoilersNow(this.s).map((x) => (x.startsWith("The ") ? `the ${x.slice(4)}` : x));
      text = `The guitar comes in, but nothing comes out${
        said.length ? `: ${said.join(", and ")}` : " (the tuner's mute, LEVEL at zero, or the preset's level far down)"
      }. Put it right and play again, or skip this preset.`;
    } else {
      text = `No sound came for ${Math.round(this.opts.giveUp / 1000)} s. Play (chords and single notes, as you normally play), or skip this preset.`;
    }
    this.set({ kind: "ask", i, why, text, take });
    return new Promise<Answer>((resolve) => {
      this.answer = resolve;
      this.interrupt = (a) => resolve(a);
    }).finally(() => {
      this.answer = null;
      this.interrupt = null;
    });
  }

  /** His answer to a question. */
  reply(a: Answer) {
    if (a === "stop") return this.stop();
    if (a === "skip") return this.skip();
    this.answer?.(a);
  }

  /** Leaves the preset being measured (or asked about) out, on to the next. */
  skip() {
    this.interrupt?.("skip");
  }

  /** Stops the run: nothing stored; what was current is put back. */
  stop() {
    this.halt("Stopped: nothing was stored.");
  }

  private halt(why: string) {
    if (this.stopped) return;
    this.stopped = true;
    this.stopWhy = why;
    this.interrupt?.("stop");
  }

  private finish() {
    const p = levelParam(this.s);
    const rows = this.results.filter((r) => r.take.level !== null);
    const plan = matchPlan(
      rows.map((r) => ({ preset: r.preset, name: r.name, lead: r.lead, measured: r.take.level!, before: r.at })),
      { offset: this.opts.offset, reference: this.opts.reference, min: p.min, max: p.max, step: p.step }
    );
    // the table says the level as stored; the change is worked out from the one measured at
    const planned = plan.rows.map((row, j) => ({ ...row, before: rows[j].stored, change: (row.after - rows[j].stored) * p.step }));
    const notes = [...this.notes];
    if (this.opts.reference !== null && !rows.some((r) => r.preset === this.opts.reference)) {
      notes.push("The reference preset was not measured: matched to the middle of the rest.");
    }
    this.set({ kind: "done", plan: planned, target: plan.target, results: this.results, notes: [...notes, CLAIM] });
  }

  // ------------------------------------------------------------------ applying

  /** Sets each preset's level and stores it (its other values as stored), puts back what is
   * current, and keeps the old levels for an undo. */
  async apply() {
    if (this.step.kind !== "done") return;
    const release = this.s.holdSettings();
    try {
      await this.applyHeld();
    } finally {
      release();
    }
  }

  private async applyHeld() {
    if (this.step.kind !== "done") return;
    const s = this.s;
    const rows = this.step.plan.filter((r) => r.after !== r.before);
    const snap = snapshotOf(s);
    this.set({ kind: "applying", done: 0, total: rows.length });
    const { stored, notes } = await writeLevels(
      s,
      rows.map((r) => ({ preset: r.preset, raw: r.after, expect: r.before })),
      (done) => this.set({ kind: "applying", done, total: rows.length })
    );
    const done = rows.filter((r) => stored.includes(r.preset));
    notes.push(...(await putBack(s, snap, new Map(done.map((r) => [r.preset, { before: r.before, after: r.after }])))));
    if (done.length) lastRuns.set(s, { rows: done.map((r) => ({ preset: r.preset, name: r.name, before: r.before, after: r.after })) });
    this.set({ kind: "applied", rows: done, notes });
  }
}

/** Undoes the last applied run: each preset's old level stored again (one whose level was
 * changed since is left alone), what is current put back. */
export async function undoLast(
  s: Session,
  progress: (done: number, total: number) => void = () => {}
): Promise<{ undone: number[]; notes: string[] } | null> {
  const u = lastRuns.get(s);
  if (!u || s.getView().phase !== "connected") return null;
  const release = s.holdSettings();
  try {
    return await undoHeld(s, u, progress);
  } finally {
    release();
  }
}

async function undoHeld(s: Session, u: Applied, progress: (done: number, total: number) => void): Promise<{ undone: number[]; notes: string[] }> {
  const snap = snapshotOf(s);
  progress(0, u.rows.length);
  const { stored, notes } = await writeLevels(
    s,
    u.rows.map((r) => ({ preset: r.preset, raw: r.before, expect: r.after })),
    (done) => progress(done, u.rows.length)
  );
  notes.push(...(await putBack(s, snap, new Map(u.rows.filter((r) => stored.includes(r.preset)).map((r) => [r.preset, { before: r.after, after: r.before }])))));
  lastRuns.delete(s);
  return { undone: stored, notes };
}
