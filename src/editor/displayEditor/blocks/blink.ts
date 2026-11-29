// Blink: one timer per page fades every block whose bit of a mask variable is
// set. This writes that timer's code and reads it back.
//
// The code is what the real project's hand-written `blink_timer` holds, line
// for line, so that existing code is recognised as generated and nothing has
// to be rewritten to adopt it:
//
//     if(rising.val==1)            the fade: opacity goes down to `low` and
//     {                            back up past `high`, `step` per tick
//       aphV.val+=13
//     }else
//     {
//       aphV.val-=13
//     }
//     if(aphV.val<=30)
//     {
//       rising.val=1
//     }
//     if(aphV.val>127)
//     {
//       rising.val=0
//     }
//     comp.val=blink.val&1         then once per blinking block: its bit of
//     if(comp.val==1)              the mask decides between the fading
//     {                            opacity and the resting one
//       loop0.aph=aphV.val
//     }else
//     {
//       loop0.aph=127
//     }
//
// Pure, so it runs under Node for the tests.

import type { BlinkEngine } from "./types";

/** One blinking thing: the bit of the mask that switches it, and the components that fade. */
export type BlinkTarget = { bit: number; names: string[] };

/** What a new page's blink is made of; the names are the real project's, which the firmware already uses. */
export const DEFAULT_BLINK: BlinkEngine = {
  timer: "blink_timer",
  mask: "blink",
  level: "aphV",
  test: "comp",
  rising: "rising",
  step: 13,
  low: 30,
  high: 127,
  rest: 127,
  tim: 50,
};

/** The timer's code for an engine and its targets, in bit order. */
export function blinkCode(engine: BlinkEngine, targets: BlinkTarget[]): string[] {
  const { level, test, rising, mask } = engine;
  const lines = [
    `if(${rising}.val==1)`,
    "{",
    `  ${level}.val+=${engine.step}`,
    "}else",
    "{",
    `  ${level}.val-=${engine.step}`,
    "}",
    `if(${level}.val<=${engine.low})`,
    "{",
    `  ${rising}.val=1`,
    "}",
    `if(${level}.val>${engine.high})`,
    "{",
    `  ${rising}.val=0`,
    "}",
  ];
  for (const target of [...targets].sort((a, b) => a.bit - b.bit)) {
    const value = 2 ** target.bit;
    lines.push(
      `${test}.val=${mask}.val&${value}`,
      `if(${test}.val==${value})`,
      "{",
      ...target.names.map((name) => `  ${name}.aph=${level}.val`),
      "}else",
      "{",
      ...target.names.map((name) => `  ${name}.aph=${engine.rest}`),
      "}"
    );
  }
  return lines;
}

/** Code as it is compared: lines trimmed, blank lines and plain comment lines dropped. */
export const comparable = (lines: string[]): string[] =>
  lines.map((line) => line.trim()).filter((line) => line !== "" && !line.startsWith("//"));

export const sameCode = (a: string[], b: string[]): boolean => {
  const x = comparable(a);
  const y = comparable(b);
  return x.length === y.length && x.every((line, i) => line === y[i]);
};

const NAME = "([A-Za-z_][A-Za-z0-9_]*)";

/**
 * Read a timer's code as a blink. Returns the engine (without the timer's own
 * name and interval) and the targets if the code is exactly what `blinkCode`
 * writes for them, else null. Equivalent means equal after trimming lines and
 * dropping blank and comment lines; nothing looser.
 */
export function parseBlink(
  code: string
): { engine: Omit<BlinkEngine, "timer" | "tim">; targets: BlinkTarget[] } | null {
  const lines = comparable(code.split("\n"));
  const head = new RegExp(`^if\\(${NAME}\\.val==1\\)$`).exec(lines[0] ?? "");
  const up = new RegExp(`^${NAME}\\.val\\+=(\\d+)$`).exec(lines[2] ?? "");
  const low = new RegExp(`^if\\(${NAME}\\.val<=(\\d+)\\)$`).exec(lines[7] ?? "");
  const high = new RegExp(`^if\\(${NAME}\\.val>(\\d+)\\)$`).exec(lines[11] ?? "");
  if (!head || !up || !low || !high) return null;
  const partial = {
    rising: head[1],
    level: up[1],
    step: Number(up[2]),
    low: Number(low[2]),
    high: Number(high[2]),
  };
  const targets: BlinkTarget[] = [];
  let mask: string | null = null;
  let test: string | null = null;
  let rest: number | null = null;
  let i = 15;
  while (i < lines.length) {
    const pick = new RegExp(`^${NAME}\\.val=${NAME}\\.val&(\\d+)$`).exec(lines[i]);
    if (!pick) return null;
    const value = Number(pick[3]);
    const bit = Math.log2(value);
    if (!Number.isInteger(bit)) return null;
    test ??= pick[1];
    mask ??= pick[2];
    const names: string[] = [];
    let j = i + 3;
    for (; j < lines.length; j++) {
      const set = new RegExp(`^${NAME}\\.aph=${NAME}\\.val$`).exec(lines[j]);
      if (!set) break;
      names.push(set[1]);
    }
    if (names.length === 0) return null;
    const off = new RegExp(`^${NAME}\\.aph=(\\d+)$`).exec(lines[j + 2] ?? "");
    if (!off) return null;
    rest ??= Number(off[2]);
    targets.push({ bit, names });
    i = j + 2 + names.length + 1;
  }
  if (mask === null || test === null || rest === null) return null;
  const engine = { ...partial, mask, test, rest };
  // Only code that the generator would write itself counts.
  const again = blinkCode({ ...engine, timer: "", tim: 0 }, targets);
  return sameCode(again, lines) ? { engine, targets } : null;
}
