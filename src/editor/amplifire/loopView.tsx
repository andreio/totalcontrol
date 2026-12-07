// The FX loop as the pane shows it (src/amplifire/loop.ts): in its editor, where it runs and
// what is missing ("AUX jacks are not set to FX loop", with the button that sets them); on the
// chain, a pill while the jacks are not its return; elsewhere, the send's settings greyed while
// the loop carries the send jack.

import React from "react";
import { Button } from "@/components/ui/button";
import { loopOf, loopState, sendTaken, type LoopParams, type LoopState } from "@/amplifire/loop";
import { getSession, useEditable } from "./store";

/** The loop's parameters and state; null for a pedal without the block. Re-renders only when
 * the state changes. */
export function useLoop(): { p: LoopParams; state: LoopState } | null {
  const s = getSession();
  const p = React.useMemo(() => loopOf(s.schema), [s]);
  const subscribe = React.useCallback(
    (fn: () => void) => {
      const offs = [s.subscribeMeters(fn), s.subscribeValues(fn)];
      return () => offs.forEach((off) => off());
    },
    [s]
  );
  const key = React.useSyncExternalStore(subscribe, () => {
    if (!p) return "";
    const st = loopState(p, s.values, s.getMeters()?.mainProgram ? s.getMeters()?.words.quality : undefined);
    return `${st.runs ?? ""}|${st.auxNotLoop ? 1 : 0}|${st.idle ? 1 : 0}`;
  });
  return React.useMemo(() => {
    if (!p) return null;
    const [runs, aux, idle] = key.split("|");
    return { p, state: { runs: (runs || null) as LoopState["runs"], auxNotLoop: aux === "1", idle: idle === "1" } };
  }, [p, key]);
}

/** The send's settings that do not reach the jack now, with why (to grey them). */
export function useSendTaken(): Map<string, string> {
  const loop = useLoop();
  return React.useMemo(() => (loop ? sendTaken(loop.p, loop.state) : new Map<string, string>()), [loop]);
}

/** In the loop's editor: where it runs, and what is missing. */
export function LoopNote() {
  const s = getSession();
  const editable = useEditable();
  const loop = useLoop();
  if (!loop) return null;
  const { p, state } = loop;
  if (state.auxNotLoop)
    return (
      <div className="flex flex-wrap items-center gap-3 rounded-md border border-amber-500/40 bg-amber-950/20 px-3 py-2 text-[12px] text-amber-200">
        <span className="flex-1">AUX jacks are not set to FX loop: the loop sends, but nothing comes back.</span>
        {p.aux && p.auxLoop >= 0 && (
          <Button size="sm" variant="secondary" disabled={!editable} onClick={() => s.setParam(p.aux!.index, p.auxLoop)}>
            Set AUX to FX loop
          </Button>
        )}
      </div>
    );
  return (
    <p className="text-[12px] text-slate-500">
      {state.idle
        ? "On, but not running yet (no room, starting, or moving)."
        : state.runs
          ? `Runs ${state.runs === "before" ? "before" : "after"} the amp: send jack to your unit, its output to AUX return left.`
          : "Send jack to your unit, its output to AUX return left."}
    </p>
  );
}

/** On the chain: while the loop is on and the AUX jacks are not its return. */
export function LoopPill() {
  const loop = useLoop();
  if (!loop?.state.auxNotLoop) return null;
  return (
    <span
      title="AUX jacks are not set to FX loop: the loop sends, but nothing comes back. Open the loop to set them."
      className="absolute bottom-full left-1/2 mb-1 -translate-x-1/2 whitespace-nowrap rounded-full border border-amber-500/50 bg-slate-950 px-1.5 text-[10px] leading-[14px] text-amber-300"
    >
      AUX not set
    </span>
  );
}
