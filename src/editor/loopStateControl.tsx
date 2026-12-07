import { LoopToggle, LoopToggleToText } from "@/consts";
import { cn } from "@/lib/utils";

// One look per state, so a row of loops reads at a glance: Keep is a dashed
// outline (nothing is sent for it), On is lit green, Off is dark. Toggle is
// only shown for a loop that already holds it.
const TILE: Record<LoopToggle, string> = {
  [LoopToggle.unchanged]: "border-dashed border-slate-400 bg-transparent",
  [LoopToggle.set]: "border-green-400 bg-green-900/40",
  [LoopToggle.unset]: "border-slate-950 bg-slate-800",
  [LoopToggle.toggle]: "border-amber-400 bg-amber-900/30",
};

const LAMP: Record<LoopToggle, string> = {
  [LoopToggle.unchanged]: "border border-dashed border-slate-300",
  [LoopToggle.set]: "bg-green-400 shadow-[0_0_6px_#4ade80]",
  [LoopToggle.unset]: "border border-slate-600 bg-slate-950",
  [LoopToggle.toggle]: "bg-amber-400",
};

const NAME: Record<LoopToggle, string> = {
  [LoopToggle.unchanged]: "text-slate-300",
  [LoopToggle.set]: "text-green-50",
  [LoopToggle.unset]: "text-slate-100",
  [LoopToggle.toggle]: "text-amber-50",
};

const SEGMENT_CHOSEN: Record<LoopToggle, string> = {
  [LoopToggle.unchanged]:
    "border-dashed border-slate-300 bg-slate-600 text-slate-100",
  [LoopToggle.set]:
    "border-green-400 bg-green-500 font-semibold text-slate-950",
  [LoopToggle.unset]: "border-slate-500 bg-slate-950 text-slate-100",
  [LoopToggle.toggle]:
    "border-amber-400 bg-amber-500 font-semibold text-slate-950",
};

const STATE_TITLE: Record<LoopToggle, string> = {
  [LoopToggle.unchanged]: "Keep: leave the loop as it is",
  [LoopToggle.set]: "On: turn the loop on",
  [LoopToggle.unset]: "Off: turn the loop off",
  [LoopToggle.toggle]: "Toggle: flip the loop",
};

// A loop and its state as one tile: the name, and a button per state.
export const LoopStateControl = ({
  name,
  value,
  states,
  onChange,
}: {
  name: string;
  value: LoopToggle;
  // The states offered, in this order. A value that is not one of them gets
  // a button of its own, so it shows and stays until another is chosen.
  states: LoopToggle[];
  onChange: (value: LoopToggle) => void;
}) => {
  const shown = states.includes(value) ? states : [...states, value];
  return (
    <div
      role="group"
      aria-label={name}
      className={cn(
        "flex w-52 flex-col gap-2 rounded-md border p-2 transition-colors",
        TILE[value]
      )}
    >
      <div className="flex items-center gap-2">
        <span
          aria-hidden
          className={cn("size-2.5 shrink-0 rounded-full", LAMP[value])}
        />
        <span className={cn("truncate text-sm", NAME[value])}>{name}</span>
      </div>
      <div className="grid auto-cols-fr grid-flow-col gap-1 rounded-md bg-slate-950/40 p-0.5">
        {shown.map((state) => (
          <button
            key={state}
            type="button"
            title={STATE_TITLE[state]}
            aria-pressed={value === state}
            onClick={() => onChange(state)}
            className={cn(
              "h-7 rounded border px-1 text-xs transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring",
              value === state
                ? SEGMENT_CHOSEN[state]
                : "border-transparent text-slate-400 hover:bg-slate-700/60 hover:text-slate-100"
            )}
          >
            {LoopToggleToText[state]}
          </button>
        ))}
      </div>
    </div>
  );
};
