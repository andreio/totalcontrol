// The Room IR block (amplifire-nam 2026-12-05: schema/blocks/room.toml, docs/notes/room.md,
// docs/protocol.md section 8 and METERS word 12): a measured room's impulse response, played on
// the amp DSP beside the amp model, fed from the mono signal behind the post-EQ and added in
// stereo at the very end of the chain, behind the reverb block. Not the reverb's engine "Room",
// which is an algorithm.
//
// Its responses live in the store's eight PLACES, each two records of the model bank with a
// magic of their own (`bank.magic_room`): place r's left side in model slot 95 - 2r, its right
// side in 94 - 2r. A side's body is 8 words of its own header (RMIR, the side, the pair's number,
// the taps, the rate, 0, 0, 0) and 15,872 float taps, the LAST tap first. A place is played only
// when both its sides are there with the same pair number ("whole"). Models may use slots 80-95
// too: an editor asks before a response goes over a model or a model over a side.
//
// A pedal whose schema has no room block and no room magic has none of this.

import type { Slot } from "./client.ts";
import type { Schema, SchemaBlock, SchemaParam } from "./schema.ts";

/** A side's first body word, "RMIR" (tools/roomlay.py MAGIC). */
export const SIDE_MAGIC = 0x524d4952;
/** Words of a side's own header in front of its taps. */
export const SIDE_HDR = 8;
/** Taps a side: 0.661 s at 24 kHz. */
export const ROOM_TAPS = 15872;
export const ROOM_FS = 24000;
/** A side's body (tools/roomlay.py SIDE_WORDS): 15,880 words; its record 16 + 15,880 + 2, and
 * on a firmware after the Room's first image up to 256 words of summary behind the taps
 * (roomSummary.ts), so 15,898 to 16,154 words. */
export const SIDE_WORDS = SIDE_HDR + ROOM_TAPS;
/** The most summary words a side may carry behind its taps. */
export const SIDE_EXTRA = 256;
export const SIDE_NAMES = ["left", "right"] as const;

export interface RoomParams {
  block: SchemaBlock;
  on: SchemaParam;
  /** Which place the block plays (0 .. places - 1). */
  ir: SchemaParam;
  places: number;
  /** The record magic of a side (`bank.magic_room`). */
  magic: number;
}

/** The Room block and its store, if this schema has them. */
export function roomOf(schema: Schema): RoomParams | null {
  const block = schema.block("room");
  const on = schema.param("room.on");
  const ir = schema.param("room.ir");
  const magic = schema.proto.bank.magic_room;
  if (!block || !on || !ir || magic === undefined || schema.proto.state.room === undefined) return null;
  return { block, on, ir, places: ir.max - ir.min + 1, magic: magic >>> 0 };
}

/** Whether the schema's model bank may hold sides of room responses (the record magic). */
export const hasRoomStore = (schema: Schema) => schema.proto.bank.magic_room !== undefined;

/** Places of the store: 8 (room.ir's range where the schema has the block). */
export const placeCount = (schema: Schema) => roomOf(schema)?.places ?? 8;

/** The model slots of place r: [left, right]. */
export function roomSlots(schema: Schema, r: number): [number, number] {
  const top = schema.sizes.nams - 1;
  return [top - 2 * r, top - 1 - 2 * r];
}

/** The place and side whose side may lie in model slot k; null for a slot below them. */
export function roomSide(schema: Schema, k: number): { place: number; side: 0 | 1 } | null {
  const d = schema.sizes.nams - 1 - k;
  if (!hasRoomStore(schema) || d < 0 || d >= 2 * placeCount(schema)) return null;
  return { place: d >> 1, side: (d & 1) as 0 | 1 };
}

/** The first model slot a place may use (80). */
export const firstRoomSlot = (schema: Schema) => schema.sizes.nams - 2 * placeCount(schema);

// ------------------------------------------------------------------ the places

export interface RoomPlace {
  place: number;
  slots: [number, number];
  /** What BIG_LIST says of each slot: "room" for a whole side. */
  states: [string, string];
  names: [string, string];
  /** Each side's pair number (null where no side is). */
  pairs: [number | null, number | null];
  /** Both sides there, of one response: what the block plays. */
  whole: boolean;
  /** The response's name when whole, else "". */
  name: string;
}

/** The places as the model slots' list and the sides' pair numbers say (tools/afctl.py
 * room_list). `pair(k)`: the pair number word of the side in slot k, if read. */
export function roomPlaces(schema: Schema, nams: Slot[], pair: (k: number) => number | null | undefined): RoomPlace[] {
  const out: RoomPlace[] = [];
  for (let r = 0; r < placeCount(schema); r++) {
    const slots = roomSlots(schema, r);
    const states = slots.map((k) => nams[k]?.state ?? "empty") as [string, string];
    const names = slots.map((k) => nams[k]?.name ?? "") as [string, string];
    const pairs = slots.map((k, i) => (states[i] === "room" ? pair(k) ?? null : null)) as [number | null, number | null];
    const whole = states[0] === "room" && states[1] === "room" && pairs[0] !== null && pairs[0] === pairs[1] && pairs[0] !== 0;
    out.push({ place: r, slots, states, names, pairs, whole, name: whole ? names[0].trim() : "" });
  }
  return out;
}

/** "Hall", "(empty)", "not whole": a place as one short text. */
export function placeText(x: RoomPlace | undefined): string {
  if (!x) return "";
  if (x.whole) return x.name || "(no name)";
  if (x.states[0] === "empty" && x.states[1] === "empty") return "(empty)";
  if (x.states.some((s) => s !== "empty" && s !== "room")) return "(slots hold other records)";
  return "(not whole)";
}

/** Why a place is not whole, in a sentence; "" when it is or is empty. */
export function placeTrouble(x: RoomPlace): string {
  if (x.whole || (x.states[0] === "empty" && x.states[1] === "empty")) return "";
  const parts = x.slots.map((k, i) => {
    const st = x.states[i];
    const what =
      st === "room" ? `a side of "${x.names[i].trim()}"` : st === "empty" ? "nothing" : st === "ok" ? `the amp model "${x.names[i].trim()}"` : `a record that is ${st}`;
    return `the ${SIDE_NAMES[i]} side's slot ${k + 1} holds ${what}`;
  });
  const two = x.states[0] === "room" && x.states[1] === "room";
  return `${two ? "Sides of two different responses" : "Not whole"}: ${parts.join("; ")}. Not played; upload a response here again to mend it.`;
}

/** What a response put into place r would replace: the slots that hold anything but nothing or
 * a side (an amp model, a record that is damaged, newer or unknown). */
export function roomPutConflicts(schema: Schema, nams: Slot[], r: number): { slot: number; side: 0 | 1; state: string; name: string }[] {
  return roomSlots(schema, r).flatMap((k, i) => {
    const st = nams[k]?.state ?? "empty";
    return st === "empty" || st === "room" ? [] : [{ slot: k, side: i as 0 | 1, state: st, name: (nams[k]?.name ?? "").trim() }];
  });
}

/** The room response a model put into slot k would break: the side lying there, or null. */
export function modelPutConflict(schema: Schema, nams: Slot[], k: number): { place: number; side: 0 | 1; name: string } | null {
  const at = roomSide(schema, k);
  if (!at || nams[k]?.state !== "room") return null;
  return { ...at, name: (nams[k]?.name ?? "").trim() };
}

/** A model slot that holds a side, as its row in the models' list says it. */
export function sideText(schema: Schema, nams: Slot[], k: number): string {
  const at = roomSide(schema, k);
  if (!at || nams[k]?.state !== "room") return "";
  return `Room IR ${at.place + 1}, ${SIDE_NAMES[at.side]} side: ${(nams[k]?.name ?? "").trim() || "(no name)"}`;
}

// ------------------------------------------------------------------ what the block is doing

/** METERS word 12 (`quality`), bits 24-28: the Room block's flags (fx_room.asm fx_room_flags;
 * all 0 while room.on is off). */
export const ROOM_BITS = { noEngine: 24, empty: 25, plays: 26, sending: 27, failed: 28 };

export type RoomRun = "no engine" | "empty" | "failed" | "sending" | "plays";

/** What the block reports it is doing; null: nothing to say (off, the amp DSP away, no report). */
export function roomRun(quality: number | undefined): RoomRun | null {
  if (quality === undefined) return null;
  const bit = (k: number) => ((quality >>> k) & 1) === 1;
  if (bit(ROOM_BITS.noEngine)) return "no engine";
  if (bit(ROOM_BITS.empty)) return "empty";
  if (bit(ROOM_BITS.failed)) return "failed";
  if (bit(ROOM_BITS.sending)) return "sending";
  if (bit(ROOM_BITS.plays)) return "plays";
  return null;
}

/** The same from the settings, where the pedal reports nothing (a pedal not running the main
 * program): on, and the place chosen not whole. */
export function roomRunFromSettings(p: RoomParams, values: ArrayLike<number>, places: RoomPlace[] | null): RoomRun | null {
  if (!values[p.on.index] || !places) return null;
  const x = places[values[p.ir.index]];
  return x && !x.whole ? "empty" : null;
}

/** On the chain, over the block: a few words, or "" for none. */
export function roomPill(run: RoomRun | null): string {
  return run === "no engine" ? "No engine" : run === "empty" ? "No response" : run === "failed" ? "Not sent" : run === "sending" ? "Sending" : "";
}

/** The sentence the block's editor shows. `place`: room.ir's value; `name`: what is there. */
export function roomRunText(run: RoomRun | null, place: number, name: string): string {
  switch (run) {
    case "no engine":
      return "The amp DSP's firmware has no room engine (it is older than this one): the Room IR is silent, the amp plays as always.";
    case "empty":
      return `No response stored in place ${place + 1}: the Room IR is silent.`;
    case "failed":
      return "The response could not be sent to the amp DSP (three tries): the Room IR is silent. Choose the response again, or switch the block off and on, to try again.";
    case "sending":
      return "The response is on its way to the amp DSP: the amp is silent for about a tenth of a second.";
    case "plays":
      return `Plays ${name ? `"${name}"` : `place ${place + 1}`}.`;
    default:
      return "";
  }
}

/** Said once where it helps: the first switch-on, or another response chosen, sends it to the
 * amp DSP, and the amp is silent meanwhile. */
export const SILENCE_TEXT =
  "The Room IR sends its response to the amp DSP when it is switched on or another response is chosen: the amp is silent for about a tenth of a second while it goes.";

// ------------------------------------------------------------------ a side's words

const f32view = new DataView(new ArrayBuffer(4));
const wordOf = (x: number) => {
  f32view.setFloat32(0, x, true);
  return f32view.getUint32(0, true);
};
const floatOf = (w: number) => {
  f32view.setUint32(0, w >>> 0, true);
  return f32view.getFloat32(0, true);
};

/** A side as the store keeps it behind the record's header (tools/roomlay.py side_words()): its
 * header, then the taps (h[0] first in `taps`) as 32-bit floats, LAST tap first. */
export function sideWords(taps: ArrayLike<number>, side: 0 | 1, pair: number): Uint32Array {
  if (taps.length !== ROOM_TAPS) throw new Error(`a side is ${ROOM_TAPS} taps, not ${taps.length}`);
  const w = new Uint32Array(SIDE_WORDS);
  w.set([SIDE_MAGIC, side, pair >>> 0, ROOM_TAPS, ROOM_FS, 0, 0, 0]);
  for (let i = 0; i < ROOM_TAPS; i++) w[SIDE_HDR + i] = wordOf(taps[ROOM_TAPS - 1 - i]);
  return w;
}

/** A side's taps, h[0] first, from its words. */
export function sideTaps(words: ArrayLike<number>): Float32Array {
  const h = new Float32Array(ROOM_TAPS);
  for (let i = 0; i < ROOM_TAPS; i++) h[i] = floatOf(words[SIDE_HDR + ROOM_TAPS - 1 - i]);
  return h;
}

/** Whether a side's body (its header, taps and any summary behind them) has a side's length. */
export const sideLength = (n: number) => n >= SIDE_WORDS && n <= SIDE_WORDS + SIDE_EXTRA;

/** Why these are not a response's two sides (tools/afctl.py room_put's check, and any summary
 * behind the taps), or "". */
export function sidesTrouble(left: ArrayLike<number>, right: ArrayLike<number>): string {
  for (const [side, w] of [left, right].entries()) {
    if (!sideLength(w.length) || w[0] !== SIDE_MAGIC || w[1] !== side || w[3] !== ROOM_TAPS || !w[2] || w[2] !== left[2])
      return `its ${SIDE_NAMES[side]} side is not one (8 header words and ${ROOM_TAPS} taps, at most ${SIDE_EXTRA} words behind them, the same pair number in both)`;
  }
  return "";
}
