// The looper of firmware 1.5 (amplifire-nam: docs/notes/looper.md; docs/protocol.md, request
// LOOPER; schema/blocks/looper.toml; the footswitch mode Looper in schema/blocks/panel.toml): one
// loop with one undo layer, a setting of the pedal (it plays on across preset changes and is lost
// at power-off). Its two words decoded, what its one-button control and its other switches do in
// each state, the time each rate and channel count gives, which settings clear the loop, what a
// view shows between the pedal's readings, and a plain stand-in for the stand-in pedal.
//
// The state word (LOOPER's first): bits 24-31 0x4C ('L') while DSP 2 has the looper's engine (the
// whole word 0 when it has not: an older DSP 2 image); 16-23 commands DSP 2 has taken; 12 WAIT (an
// overdub refused for want of a free undo layer); 11, 10, 9, 8 on, First, mono, full rate (DSP 2's
// configuration in force); 7 BAD (DSP 2's memory failed its check); 6 FULL (the recording reached
// the memory's end); 5 the last overdub undone; 4 an undo offered; 3 a provisional press; 0-2 the
// state (0 empty, 1 recording, 2 playing, 3 overdubbing, 4 stopped). The position word: bits 0-15
// the loop's length (so far, while recording), 16-31 where the playback is in it, 10 ms each.

import type { Schema, SchemaParam } from "./schema.ts";

export type LoopState = "empty" | "recording" | "playing" | "overdubbing" | "stopped";
export const LOOP_STATES: readonly LoopState[] = ["empty", "recording", "playing", "overdubbing", "stopped"];

/** The state word's mark while DSP 2 has the engine. */
export const ENGINE_MARK = 0x4c;
const BIT = { wait: 12, on: 11, first: 10, mono: 9, fullRate: 8, bad: 7, full: 6, undone: 5, undo: 4, held: 3 } as const;

export interface LooperReading {
  /** DSP 2 runs the looper's engine (an older DSP 2 image does not: nothing else here holds). */
  engine: boolean;
  state: LoopState;
  /** A press in Playing not yet known to be an overdub or a hold (the pedal shows
   * it as an overdub). */
  held: boolean;
  /** An undo is offered (the last overdub can be taken back), or it is undone (and can be redone). */
  undo: boolean;
  undone: boolean;
  /** The recording reached the end of the memory and became the loop there. */
  full: boolean;
  /** DSP 2's memory failed its check at start-up: the looper does not record. */
  bad: boolean;
  /** An overdub refused for a moment: the looper is still freeing its undo layer. */
  wait: boolean;
  /** DSP 2's configuration in force. */
  on: boolean;
  first: boolean;
  mono: boolean;
  fullRate: boolean;
  /** Commands DSP 2 has taken (mod 256). */
  taken: number;
  /** The loop's length (so far, while recording) and where the playback is, in seconds. */
  length: number;
  position: number;
}

export const NO_LOOPER: LooperReading = {
  engine: false,
  state: "empty",
  held: false,
  undo: false,
  undone: false,
  full: false,
  bad: false,
  wait: false,
  on: false,
  first: false,
  mono: false,
  fullRate: false,
  taken: 0,
  length: 0,
  position: 0,
};

const bit = (w: number, b: number) => ((w >>> b) & 1) === 1;

export function decodeLooper(stateWord: number, positionWord: number): LooperReading {
  const w = stateWord >>> 0;
  const p = positionWord >>> 0;
  if (w >>> 24 !== ENGINE_MARK) return NO_LOOPER;
  return {
    engine: true,
    state: LOOP_STATES[w & 7] ?? "empty",
    held: bit(w, BIT.held),
    undo: bit(w, BIT.undo),
    undone: bit(w, BIT.undone),
    full: bit(w, BIT.full),
    bad: bit(w, BIT.bad),
    wait: bit(w, BIT.wait),
    on: bit(w, BIT.on),
    first: bit(w, BIT.first),
    mono: bit(w, BIT.mono),
    fullRate: bit(w, BIT.fullRate),
    taken: (w >>> 16) & 0xff,
    length: (p & 0xffff) / 100,
    position: (p >>> 16) / 100,
  };
}

/** The two words made from a reading (the stand-in pedal and the tests). */
export function encodeLooper(r: LooperReading): [number, number] {
  if (!r.engine) return [0, 0];
  let w = (ENGINE_MARK << 24) | ((r.taken & 0xff) << 16) | LOOP_STATES.indexOf(r.state);
  for (const [k, b] of Object.entries(BIT)) if (r[k as keyof typeof BIT]) w |= 1 << b;
  const cs = (s: number) => Math.max(0, Math.min(0xffff, Math.round(s * 100)));
  return [w >>> 0, ((cs(r.position) << 16) | cs(r.length)) >>> 0];
}

// ------------------------------------------------------------------ the settings

/** The looper's parameters, by id; null for a schema without the looper (a pedal before 1.5).
 * `request`: the schema has the request LOOPER. */
export interface LooperParams {
  on: SchemaParam;
  pos: SchemaParam;
  rate: SchemaParam;
  mono: SchemaParam;
  level?: SchemaParam;
  comp?: SchemaParam;
  cmd: SchemaParam;
  request: boolean;
}

export function looperOf(schema: Schema): LooperParams | null {
  const p = (id: string) => schema.param(`looper.${id}`);
  const [on, pos, rate, mono, cmd] = ["on", "pos", "rate", "mono", "cmd"].map(p);
  if (!schema.block("looper") || !on || !pos || !rate || !mono || !cmd || cmd.type !== "enum") return null;
  return { on, pos, rate, mono, cmd, level: p("level"), comp: p("comp"), request: schema.proto.op.looper !== undefined };
}

/** The commands looper.cmd takes, by their names in the schema. */
export type LoopCommand = "Press" | "Release" | "Rec/Dub" | "Play" | "Stop" | "Undo/Redo" | "Clear";

/** A command's raw value (-1 where the schema has no such value). */
export const commandRaw = (lp: LooperParams, c: LoopCommand) => lp.cmd.values.indexOf(c);

/** The loop's room in DSP 2's memory: 1,916,672 pairs, 39.9 s at the full rate in stereo
 * (docs/notes/looper.md 1); the half rate and mono each double it. */
export const LOOP_PAIRS = 1_916_672;
export const FULL_RATE_HZ = 48000;

export interface LoopGeometry {
  first: boolean;
  fullRate: boolean;
  /** Mono in force: asked for, or at the First place (always mono there). */
  mono: boolean;
}

const named = (p: SchemaParam, raw: number) => p.values[raw] ?? "";

/** The geometry these values ask for (`change`: one value other than they have). */
export function geometryOf(lp: LooperParams, values: ArrayLike<number>, change?: { index: number; raw: number }): LoopGeometry {
  const v = (p: SchemaParam) => (change && change.index === p.index ? change.raw : values[p.index]);
  const first = named(lp.pos, v(lp.pos)) === "First";
  return { first, fullRate: named(lp.rate, v(lp.rate)) === "Full", mono: first || named(lp.mono, v(lp.mono)) === "Mono" };
}

/** The longest loop of a geometry, in seconds. */
export const loopSeconds = (g: Pick<LoopGeometry, "fullRate" | "mono">) => (LOOP_PAIRS / FULL_RATE_HZ) * (g.fullRate ? 1 : 2) * (g.mono ? 2 : 1);

/** "80 s", "39.9 s": a loop time as the pages say it (whole seconds from 60 up). */
export function secondsText(s: number): string {
  return s >= 60 ? `${Math.round(s)} s` : `${(Math.floor(s * 10) / 10).toFixed(1)} s`;
}

/** "0:07.4", "1:12": a loop's length or position as a clock (tenths below a minute). */
export function clockText(s: number): string {
  const t = Math.max(0, s);
  const m = Math.floor(t / 60);
  const rest = t - 60 * m;
  return m ? `${m}:${String(Math.floor(rest)).padStart(2, "0")}` : `${(Math.floor(rest * 10) / 10).toFixed(1)}`;
}

/** Whether setting parameter `index` to `raw` changes the loop's geometry (rate, channels or
 * place): DSP 2 then clears the loop (docs/notes/looper.md 1; looper.asm lp_ocfg, bits 1-3 of the
 * configuration). Switching the looper on or off does not. */
export function clearsLoop(lp: LooperParams, values: ArrayLike<number>, index: number, raw: number): boolean {
  if (![lp.pos.index, lp.rate.index, lp.mono.index].includes(index)) return false;
  const a = geometryOf(lp, values);
  const b = geometryOf(lp, values, { index, raw });
  return a.first !== b.first || a.fullRate !== b.fullRate || a.mono !== b.mono;
}

// ------------------------------------------------------------------ the controls

/** What the one-button control (the LOOP footswitch, a MIDI controller, the page's big button)
 * does in this state: pressed, and held 1.0 s (the hold takes the press back; null: nothing).
 * Firmware 1.5.1: every press does the next step (a second press within 0.1 s is the first's
 * bounce); until then a second press within 0.4 s stopped the loop, and the hold was 0.6 s.
 * docs/notes/looper.md, the owner's table. */
export interface OneButton {
  press: "Record" | "Play" | "Overdub";
  hold: string | null;
}

export function oneButton(r: LooperReading): OneButton {
  switch (r.state) {
    case "empty":
      return { press: "Record", hold: null };
    case "recording":
      return { press: "Play", hold: null };
    case "playing":
      return { press: "Overdub", hold: r.undone ? "Redo" : r.undo ? "Undo" : null };
    case "overdubbing":
      return { press: "Play", hold: "Undo" };
    case "stopped":
      return { press: "Play", hold: "Clear" };
  }
}

/** The other switches, each only where it acts: Stop while something plays or records, Undo or
 * Redo while the last overdub can be taken back or brought back (and the loop is not being
 * recorded), Clear while there is a loop; Clear asks first while the loop plays or records (on
 * the pedal it is held 0.6 s then). */
export interface Transport {
  stop: boolean;
  undo: "Undo" | "Redo" | null;
  clear: boolean;
  clearAsks: boolean;
}

export function transportOf(r: LooperReading): Transport {
  const running = r.state === "recording" || r.state === "playing" || r.state === "overdubbing";
  const undoable = (r.undo || r.undone || r.state === "overdubbing") && r.state !== "empty" && r.state !== "recording";
  return {
    stop: running,
    undo: undoable ? (r.undone && r.state !== "overdubbing" ? "Redo" : "Undo") : null,
    clear: r.state !== "empty",
    clearAsks: running,
  };
}

/** The pedal's LOOP light (docs/notes/looper.md 1, "Lights"): red recording, red and yellow
 * overdubbing or a provisional press, yellow playing, a slow yellow blink stopped, dark empty; its
 * UNDO light yellow while an undo is offered, red while undone. */
export type Lamp = "dark" | "red" | "yellow" | "both" | "blink";

export function loopLamp(r: LooperReading): Lamp {
  if (r.state === "recording") return "red";
  if (r.state === "overdubbing" || (r.state === "playing" && r.held)) return "both";
  if (r.state === "playing") return "yellow";
  if (r.state === "stopped") return "blink";
  return "dark";
}

export const undoLamp = (r: LooperReading): Lamp => (r.undone ? "red" : r.undo ? "yellow" : "dark");

/** The state as the pages name it ("Overdubbing" also for a provisional press: the pedal shows it so). */
export function stateText(r: LooperReading): string {
  if (r.state === "playing" && r.held) return "Overdubbing";
  return { empty: "Empty", recording: "Recording", playing: "Playing", overdubbing: "Overdubbing", stopped: "Stopped" }[r.state];
}

// ------------------------------------------------------------------ between readings

const wrap = (x: number, n: number) => (n > 0 ? ((x % n) + n) % n : 0);

/** What a view shows between the pedal's readings (ten a second while it is on): the playback's
 * position moving on by the clock while the loop plays, the length growing while it records; a
 * reading pulls the shown position halfway to it, or sets it when it is more than a quarter
 * second away (a jump: a new loop, a restart). Times in ms. */
export class LooperDisplay {
  reading: LooperReading = NO_LOOPER;
  /** The position and the length shown, seconds. */
  position = 0;
  length = 0;
  /** The longest loop (a recording shown growing stops there). */
  cap: number | null = null;
  private at: number | null = null;

  reply(r: LooperReading, at: number) {
    this.advance(at);
    const prev = this.reading;
    this.reading = r;
    const moving = r.state === "playing" || r.state === "overdubbing";
    if (r.state === "recording") {
      this.length = r.length;
      this.position = r.length;
    } else {
      this.length = r.length;
      const e = wrap(r.position - this.position + r.length / 2, r.length) - r.length / 2;
      const fresh = !moving || prev.state !== r.state || Math.abs(e) > 0.25 || prev.length !== r.length;
      this.position = fresh ? r.position : wrap(this.position + e / 2, r.length);
    }
  }

  advance(at: number) {
    const dt = this.at === null ? 0 : Math.max(0, at - this.at) / 1000;
    this.at = at;
    const r = this.reading;
    if (r.state === "recording") {
      this.length = Math.min(this.length + dt, this.cap ?? Infinity);
      this.position = this.length;
    } else if ((r.state === "playing" || r.state === "overdubbing") && this.length > 0) {
      this.position = wrap(this.position + dt, this.length);
    }
  }
}

// ------------------------------------------------------------------ the stand-in

/** A second press within this is the first's bounce (firmware 1.5.1; a double press within 400 ms until then). */
const BOUNCE_MS = 100;
const HOLD_MS = 1000;
/** The shortest loop: a recording ended sooner is no loop. */
const SHORTEST_MS = 150;

type InHand = "rec" | "rece" | "hold" | "dube" | "play";

/**
 * A plain looper for the stand-in pedal (fakePedal.ts) and the tests: the states, the one-button
 * control with its hold (and a bounce let through as one press), Rec/Dub, Play, Stop, Undo/Redo, Clear, one undo layer,
 * a loop that ends at the memory's end, a position by the clock; a change of geometry clears it,
 * switching it off stops it. Not the firmware: the times are the clock's (ms) as commands come.
 */
export class LoopMachine {
  state: LoopState = "empty";
  held = false;
  undo = false;
  undone = false;
  full = false;
  bad = false;
  taken = 0;
  geometry: LoopGeometry = { first: false, fullRate: false, mono: false };
  on = false;
  /** The loop's length (ms) once recorded; when it plays from its start; when recording began. */
  private lengthMs = 0;
  private playFrom = 0;
  private recFrom = 0;
  private inHand: InHand | null = null;
  private pressAt = -Infinity;
  private down = false;

  /** Whatever was due by `now`: a hold's take-back, a press standing once its bounce is past, a
   * recording reaching the memory's end. */
  advance(now: number) {
    if (this.inHand) {
      if (this.down && now - this.pressAt >= HOLD_MS) this.holdBack();
      else if (!this.down && now - this.pressAt >= BOUNCE_MS) {
        const was = this.inHand;
        this.inHand = null;
        if (was === "hold") this.dub();
      }
    }
    if (this.state === "recording" && now - this.recFrom >= this.capMs()) {
      this.lengthMs = this.capMs();
      this.full = true;
      this.state = "playing";
      this.playFrom = this.recFrom + this.lengthMs;
    }
  }

  private capMs() {
    return loopSeconds(this.geometry) * 1000;
  }

  /** A command (looper.cmd's value names), at `now`. */
  command(c: LoopCommand, now: number) {
    this.advance(now);
    this.taken = (this.taken + 1) & 0xff;
    if (c === "Press") this.press(now);
    else if (c === "Release") this.release(now);
    else {
      this.inHand = null;
      if (c === "Rec/Dub") this.recDub(now);
      else if (c === "Play") this.play(now);
      else if (c === "Stop") this.stop(now);
      else if (c === "Undo/Redo") this.toggleUndo();
      else if (c === "Clear") this.clear();
    }
  }

  /** The configuration: a change of geometry clears the loop; switched off, it stops. */
  configure(on: boolean, g: LoopGeometry, now: number) {
    this.advance(now);
    if (g.first !== this.geometry.first || g.fullRate !== this.geometry.fullRate || g.mono !== this.geometry.mono) this.clear();
    this.geometry = g;
    if (this.on && !on && this.state !== "empty") this.stop(now);
    this.on = on;
  }

  private press(now: number) {
    if (now - this.pressAt < BOUNCE_MS) {
      // the press before's bounce: the same press, down again
      this.down = true;
      return;
    }
    this.pressAt = now;
    this.down = true;
    if (this.state === "empty") {
      this.inHand = "rec";
      this.record(now);
    } else if (this.state === "recording") {
      this.inHand = "rece";
      this.endRecording(now);
    } else if (this.state === "playing") {
      this.inHand = "hold";
      this.held = true;
    } else if (this.state === "overdubbing") {
      this.inHand = "dube";
      this.endDub();
    } else {
      this.inHand = "play";
      this.play(now);
    }
  }

  private release(now: number) {
    this.down = false;
    if (this.inHand === "hold" && now - this.pressAt >= BOUNCE_MS) {
      this.inHand = null;
      this.dub();
    }
  }

  private holdBack() {
    const was = this.inHand;
    this.inHand = null;
    this.down = false;
    if (was === "hold" || was === "dube") {
      this.held = false;
      this.toggleUndo();
    } else if (was === "rec" || was === "play") this.clear();
  }

  private record(now: number) {
    if (this.bad) return;
    this.state = "recording";
    this.recFrom = now;
    this.full = false;
  }

  private endRecording(now: number) {
    const ms = Math.min(now - this.recFrom, this.capMs());
    if (ms < SHORTEST_MS) {
      this.clear();
      return;
    }
    this.lengthMs = ms;
    this.state = "playing";
    this.playFrom = now;
  }

  private dub() {
    this.held = false;
    // the layer before is kept; the new overdub is the one an undo takes back
    this.undo = false;
    this.undone = false;
    this.state = "overdubbing";
  }

  private endDub() {
    this.state = "playing";
    this.undo = true;
    this.undone = false;
  }

  private recDub(now: number) {
    if (this.state === "empty") this.record(now);
    else if (this.state === "recording") this.endRecording(now);
    else if (this.state === "playing") this.dub();
    else if (this.state === "overdubbing") this.endDub();
    else this.play(now);
  }

  private play(now: number) {
    if (this.state === "recording") this.endRecording(now);
    else if (this.state === "overdubbing") this.endDub();
    else if (this.state === "stopped") {
      this.state = "playing";
      this.playFrom = now;
    }
  }

  private stop(now: number) {
    this.held = false;
    // a recording ends (a loop, or none if too short), an overdub ends: what plays stops
    if (this.state === "recording") this.endRecording(now);
    else if (this.state === "overdubbing") this.endDub();
    if ((this.state as LoopState) === "playing") this.state = "stopped";
  }

  private toggleUndo() {
    if (this.state === "empty" || this.state === "recording") return;
    if (this.state === "overdubbing") {
      this.endDub();
      this.undo = false;
      this.undone = true;
      return;
    }
    if (this.undone) {
      this.undone = false;
      this.undo = true;
    } else if (this.undo) {
      this.undo = false;
      this.undone = true;
    }
  }

  private clear() {
    this.state = "empty";
    this.held = false;
    this.undo = false;
    this.undone = false;
    this.full = false;
    this.lengthMs = 0;
    this.inHand = null;
  }

  /** The reading at `now`, as request LOOPER gives it. */
  reading(now: number): LooperReading {
    this.advance(now);
    const rec = this.state === "recording";
    const len = rec ? now - this.recFrom : this.lengthMs;
    const pos = this.state === "playing" || this.state === "overdubbing" ? wrap(now - this.playFrom, this.lengthMs) : 0;
    return {
      engine: true,
      state: this.state,
      held: this.held,
      undo: this.undo,
      undone: this.undone,
      full: this.full,
      bad: this.bad,
      wait: false,
      on: this.on,
      first: this.geometry.first,
      mono: this.geometry.mono,
      fullRate: this.geometry.fullRate,
      taken: this.taken,
      length: len / 1000,
      position: pos / 1000,
    };
  }
}
