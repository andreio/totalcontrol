// What the blocks run now against what was asked for: the quality settings' levels read from
// the meters (marks.ts says where), the blocks the load account keeps off or puts out (the
// diagnostics table, account.ts), and the words the pane says it with. The rows are in
// quality.tsx, the marks on the chain in chainView.tsx.

import React from "react";
import type { Running } from "@/amplifire/marks";
import type { SchemaBlock, SchemaParam } from "@/amplifire/schema";
import { ACCOUNT_WORDS, UNLISTED_BLOCKS, accountBlocks, keptBits, keptOff, levelName, stepsDown, unlistedKept, type BlockRun, type Kept } from "@/amplifire/account";
import { onSwitch } from "@/amplifire/schema";
import { getMarks, getSession } from "./store";

/** The family's one sentence of help. */
export const QUALITY_HELP = "Auto: the best that fits. Any other choice is the most the block may use. When room is short the pedal steps one level down at a time.";

/** "running High", "running Eco: stepped down, no room". */
export const runningText = (p: SchemaParam, r: Running) => `running ${levelName(p, r.level)}${r.short ? ": stepped down, no room" : ""}`;

/** What the block of a quality setting runs now; re-renders only when that changes. */
export function useRunning(p: SchemaParam): Running | null {
  const s = getSession();
  const marks = getMarks();
  // a number, so that the same report read again is no change
  const bits = React.useSyncExternalStore(s.subscribeMeters, () => {
    const r = marks.running(p, s.getMeters()?.words ?? {});
    return r ? r.level | (r.short ? 8 : 0) : 0;
  });
  return React.useMemo(() => (bits ? { level: bits & 7, short: (bits & 8) !== 0 } : null), [bits]);
}

const NO_RUN: BlockRun = { steps: [], kept: "" };

/** What blocks run against what was asked: their quality settings (and their parts') that run
 * below the setting, and whether the account keeps them off. Re-renders only when that
 * changes (the meters come ten times a second, the table twice). */
export function useBlockRuns(blocks: SchemaBlock[]): Map<string, BlockRun> {
  const s = getSession();
  const marks = getMarks();
  const subscribe = React.useCallback(
    (fn: () => void) => {
      // (the kept-off bits come with ACCOUNT where the pedal has it, else from the table; the
      // Drop's from POLL's flags)
      const offs = [s.subscribeMeters(fn), ...(s.needsTable ? [s.subscribeDiag(fn)] : []), s.subscribeValues(fn), s.subscribe(fn)];
      return () => offs.forEach((off) => off());
    },
    [s]
  );
  // a string, so that the same state read again is no change
  const key = React.useSyncExternalStore(subscribe, () => {
    const words = s.getMeters()?.words;
    const bits = keptBits(words, s.getDiag()?.load, accountBlocks(s.schema).length);
    const kept = keptOff(bits.held, bits.out, accountBlocks(s.schema));
    for (const b of blocks) {
      const on = UNLISTED_BLOCKS.includes(b.id) ? onSwitch(s.schema, b) : undefined;
      if (on && unlistedKept(s.keptOffFor(), words?.[ACCOUNT_WORDS.kept], s.values[on.index] !== 0)) kept.set(b.id, "no room");
    }
    return blocks
      .map((b) => {
        const steps = words ? stepsDown(marks, b, s.values, words) : [];
        return `${kept.get(b.id) ?? ""}|${steps.map((x) => `${x.param.index}:${x.asked}:${x.level}`).join(",")}`;
      })
      .join(";");
  });
  return React.useMemo(() => {
    const words = s.getMeters()?.words ?? {};
    const parts = key.split(";");
    return new Map(
      blocks.map((b, i) => {
        const [kept, steps] = (parts[i] ?? "|").split("|");
        if (!kept && !steps) return [b.id, NO_RUN];
        return [b.id, { kept: kept as Kept, steps: steps ? stepsDown(marks, b, s.values, words) : [] }];
      })
    );
  }, [key, s, marks, blocks]);
}

/** useBlockRuns for one block. */
export function useBlockRun(block: SchemaBlock): BlockRun {
  const blocks = React.useMemo(() => [block], [block]);
  return useBlockRuns(blocks).get(block.id) ?? NO_RUN;
}
