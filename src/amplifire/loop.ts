// The FX loop (block `loop`, 2026-12-04; amplifire-nam build/loop/out/NOTES.txt, docs/protocol.md
// METERS word 12): where it runs, whether the AUX jacks are its return, and what that does to
// the send jack. The pedal reports it in word 12's bits 20-23, which no `running` mark names:
//   20  it runs before the amp      21  it runs after the amp
//   22  loop.on while the AUX jacks are not its return (out_set.aux is not "FX loop")
//   23  loop.on and it does not run (kept off for lack of room, starting, or moving)
// A pedal without the block has none of this.

import type { Schema, SchemaParam } from "./schema.ts";

export const LOOP_BITS = { before: 20, after: 21, auxNot: 22, idle: 23 };

export interface LoopState {
  /** Where it runs now, if it runs. While it runs the send jack carries its send. */
  runs: "before" | "after" | null;
  /** Switched on while the AUX jacks are not its return: it sends, nothing comes back. */
  auxNotLoop: boolean;
  /** Switched on and not running (no room, starting, moving between its places). */
  idle: boolean;
}

export interface LoopParams {
  on: SchemaParam;
  aux?: SchemaParam;
  /** out_set.aux's value "FX loop" (-1: this schema's AUX input has none). */
  auxLoop: number;
  send?: SchemaParam;
  sendLevel?: SchemaParam;
}

/** The FX loop's parameters, if this schema has the block. */
export function loopOf(schema: Schema): LoopParams | null {
  const on = schema.param("loop.on");
  if (!schema.block("loop") || !on) return null;
  const aux = schema.param("out_set.aux");
  return {
    on,
    aux,
    auxLoop: aux ? aux.values.findIndex((v) => /fx loop/i.test(v)) : -1,
    send: schema.param("out_set.send"),
    sendLevel: schema.param("out_set.send_lvl"),
  };
}

/** The loop's state from the pedal's report (meter word 12), or from the settings where there
 * is no report (a pedal not running the main program, the demo before its first meters). */
export function loopState(p: LoopParams, values: ArrayLike<number>, quality: number | undefined): LoopState {
  const on = values[p.on.index] !== 0;
  if (quality !== undefined) {
    const bit = (k: number) => ((quality >>> k) & 1) === 1;
    return {
      runs: bit(LOOP_BITS.before) ? "before" : bit(LOOP_BITS.after) ? "after" : null,
      auxNotLoop: bit(LOOP_BITS.auxNot),
      idle: bit(LOOP_BITS.idle),
    };
  }
  return { runs: null, auxNotLoop: on && !!p.aux && values[p.aux.index] !== p.auxLoop, idle: false };
}

/** The settings that do not reach the send jack while the loop runs, with why. */
export function sendTaken(p: LoopParams, s: LoopState): Map<string, string> {
  const m = new Map<string, string>();
  if (!s.runs) return m;
  for (const x of [p.send, p.sendLevel]) if (x) m.set(x.key, "The send jack carries the FX loop's send while the loop is on.");
  return m;
}
