// The tuner of the firmware's next image (amplifire-nam: docs/protocol.md, request TUNER and
// meter word 13; schema/blocks/tuner.toml; docs/notes/tuner.md 9 (b) and (c); tools/afctl.py
// tuner_decode): its word decoded, whether a schema has it, and what a view shows between the
// pedal's readings so that it stands still enough to be read.
//
// The word: bits 0-1 the state (0 the tuner is off, 1 no note, 2 a note not locked: cents to a
// few cents, 3 locked: cents to a tenth), 2-8 the note (the MIDI number, 0 none), 9-19 tenths
// of a cent from that note at tuner.ref (two's complement, -500 .. +500), 20-31 the strobe's
// phase (4,096 a turn; it moves 0.25 turn a second for each cent, forwards when sharp, while
// the state is 3, and stands otherwise). A new reading about 35 times a second.

import type { Schema, SchemaParam } from "./schema.ts";

export const NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
/** How often a view asks while it shows and the tuner is on (docs/notes/tuner.md 9 (c)). */
export const TUNER_MS = 40;
/** In tune: under half a cent (the pedal's "OK"); out of tune again from 0.7 cent, so that a
 * reading on the edge does not flicker between the two. */
export const IN_TUNE_TENTHS = 5;
export const OUT_OF_TUNE_TENTHS = 7;
/** The number shown changes at most every 200 ms (the pedal's line 2: a number that changes
 * faster cannot be read), at once for a new note or state. */
export const NUMBER_HOLD_MS = 200;
/** The needle eases towards the reading with this time constant. */
export const NEEDLE_TAU_MS = 120;

export type TunerState = 0 | 1 | 2 | 3;

export interface TunerReading {
  state: TunerState;
  /** The MIDI note number, 0 for none; its name ("A#") and octave. */
  note: number;
  name: string;
  octave: number | null;
  /** Tenths of a cent from the note at the reference (a few cents only while not locked). */
  tenths: number;
  /** The strobe's phase, 0 to 1 (a turn). */
  phase: number;
  /** The frequency as read, Hz (0 with no note). */
  hz: number;
  word: number;
}

export const OFF_READING: TunerReading = { state: 0, note: 0, name: "", octave: null, tenths: 0, phase: 0, hz: 0, word: 0 };

export function decodeTuner(word: number, hz = 0): TunerReading {
  const w = word >>> 0;
  const note = (w >>> 2) & 0x7f;
  let tenths = (w >>> 9) & 0x7ff;
  if (tenths & 0x400) tenths -= 0x800;
  return {
    state: (w & 3) as TunerState,
    note,
    name: note ? NOTE_NAMES[note % 12] : "",
    octave: note ? Math.floor(note / 12) - 1 : null,
    tenths,
    phase: (w >>> 20) / 4096,
    hz: Number.isFinite(hz) ? hz : 0,
    word: w,
  };
}

/** The word made from its fields (for the stand-in pedal and the tests). */
export function encodeTuner(state: TunerState, note: number, tenths: number, phase: number): number {
  const t = Math.max(-500, Math.min(500, Math.round(tenths))) & 0x7ff;
  const ph = Math.floor((((phase % 1) + 1) % 1) * 4096) & 0xfff;
  return ((state & 3) | ((note & 0x7f) << 2) | (t << 9) | (ph << 20)) >>> 0;
}

/** The tuner's parameters, if this schema has the block, and how it is read: by the request
 * TUNER, or else by the meter word. null: this pedal has no tuner. */
export interface TunerParams {
  on: SchemaParam;
  out?: SchemaParam;
  ref?: SchemaParam;
  mains?: SchemaParam;
  by: "request" | "meter";
}

export function tunerOf(schema: Schema): TunerParams | null {
  const b = schema.block("tuner");
  const on = schema.param("tuner.on");
  if (!b || !on || on.type !== "switch") return null;
  const by = schema.proto.op.tuner !== undefined ? "request" : schema.proto.meter.tuner !== undefined ? "meter" : null;
  if (!by) return null;
  return { on, out: schema.param("tuner.out"), ref: schema.param("tuner.ref"), mains: schema.param("tuner.mains"), by };
}

const wrap = (x: number) => x - Math.floor(x);

/** What a view shows, moved between the pedal's readings: the strobe's phase (it follows the
 * pedal's as docs/notes/tuner.md 9 (c) says, so that the motion does not depend on when the
 * readings come and a lost one costs nothing), the number (held NUMBER_HOLD_MS), the needle
 * (eased), in tune or not (with hysteresis). Times in ms. */
export class TunerDisplay {
  /** The strobe's phase, 0 to 1. */
  phase = 0;
  /** The needle, in tenths of a cent. */
  needle = 0;
  /** The number shown, in tenths of a cent; null: none. The frequency shown with it. */
  number: number | null = null;
  hz = 0;
  inTune = false;
  reading: TunerReading = OFF_READING;
  private at: number | null = null;
  private numberAt = -Infinity;

  /** A reading from the pedal, at time `at`. */
  reply(r: TunerReading, at: number) {
    this.advance(at);
    const prev = this.reading;
    const fresh = r.state !== prev.state || r.note !== prev.note;
    if (r.state === 3) {
      // a reading newly locked takes the pedal's phase; after that the view's own motion is
      // pulled halfway towards it, or set to it when it is more than a quarter turn away
      const e = wrap(r.phase - this.phase + 0.5) - 0.5;
      this.phase = fresh || prev.state !== 3 || Math.abs(e) > 0.25 ? r.phase : wrap(this.phase + e / 2);
    }
    this.reading = r;
    if (fresh || at - this.numberAt >= NUMBER_HOLD_MS) {
      this.number = r.state >= 2 ? r.tenths : null;
      this.hz = r.state >= 2 ? r.hz : 0;
      this.numberAt = at;
    }
    if (fresh) this.needle = r.state >= 2 ? r.tenths : 0;
    const size = Math.abs(r.tenths);
    this.inTune = r.state === 3 && (this.inTune && !fresh ? size < OUT_OF_TUNE_TENTHS : size < IN_TUNE_TENTHS);
  }

  /** Time passes (a frame of the view): the strobe moves while the reading is locked, the
   * needle eases towards it. */
  advance(at: number) {
    const dt = this.at === null ? 0 : Math.max(0, at - this.at);
    this.at = at;
    const r = this.reading;
    if (r.state === 3) this.phase = wrap(this.phase + (0.25 * (r.tenths / 10) * dt) / 1000);
    const target = r.state >= 2 ? r.tenths : 0;
    this.needle += (target - this.needle) * (1 - Math.exp(-dt / NEEDLE_TAU_MS));
  }
}

/** The needle's scale: -50 to +50 cents with the middle spread out (the square root of the
 * share), so that half a cent is still a tenth of the way from the middle to an end: of that
 * way 0.5 cent is 10 %, 5 cents 32 %, 20 cents 63 %. Returns 0 to 1. */
export function needleShare(tenths: number): number {
  const c = Math.max(-1, Math.min(1, tenths / 500));
  return 0.5 + 0.5 * Math.sign(c) * Math.sqrt(Math.abs(c));
}

/** "-3.1", "+0.2", "0.0": a locked reading's cents; a note not locked: whole cents. */
export function centsText(tenths: number, locked: boolean): string {
  if (!locked) {
    const c = Math.round(tenths / 10);
    return `${c > 0 ? "+" : c < 0 ? "−" : ""}${Math.abs(c)}`;
  }
  const v = Math.abs(tenths) / 10;
  return `${tenths > 0 ? "+" : tenths < 0 ? "−" : ""}${v.toFixed(1)}`;
}
