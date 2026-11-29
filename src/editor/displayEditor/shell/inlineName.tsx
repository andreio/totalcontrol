import React from "react";
import { cn } from "@/lib/utils";
import { NAME_LIMIT, nameProblem } from "../document";

type Props = {
  value: string;
  /** Names it may not take. */
  others: ReadonlySet<string>;
  /** Why a name can't be used, or null; replaces the plain rules and `others`. */
  validate?: (name: string) => string | null;
  onCommit: (name: string) => void;
  onDone: () => void;
  className?: string;
  /** The most characters to type; a component's name holds 14, a repeated block's pattern (`loop%d`) may be longer. */
  maxLength?: number;
};

/** A name being changed in place: Enter keeps it, Esc leaves it as it was. */
export const InlineName = ({ value, others, validate, onCommit, onDone, className, maxLength = NAME_LIMIT }: Props) => {
  const [text, setText] = React.useState(value);
  const problem = text === value ? null : validate ? validate(text) : nameProblem(text, others);
  const finish = (keep: boolean) => {
    if (keep && text !== value && !problem) onCommit(text);
    onDone();
  };
  return (
    <span className="relative min-w-0 flex-1">
      <input
        autoFocus
        data-inline-name
        className={cn(
          "h-6 w-full rounded border bg-slate-950 px-1 font-mono text-xs text-slate-100 outline-none",
          problem ? "border-red-400" : "border-sky-500",
          className
        )}
        value={text}
        maxLength={maxLength}
        spellCheck={false}
        onFocus={(event) => event.target.select()}
        onChange={(event) => setText(event.target.value)}
        onBlur={() => finish(true)}
        onKeyDown={(event) => {
          event.stopPropagation();
          if (event.key === "Enter") finish(true);
          if (event.key === "Escape") finish(false);
        }}
        onPointerDown={(event) => event.stopPropagation()}
        onDoubleClick={(event) => event.stopPropagation()}
      />
      {problem && (
        <span data-inline-name-problem className="absolute inset-x-0 top-7 z-10 rounded border border-red-400/40 bg-slate-900 px-1.5 py-0.5 text-[11px] text-red-300 shadow-lg">
          {problem}
        </span>
      )}
    </span>
  );
};
