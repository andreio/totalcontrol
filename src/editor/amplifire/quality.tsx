// The quality settings: the parameters that trade sound for the pedal's processing time
// (the schema's tier "quality"). They are one family and show one way wherever they are: the
// setting as buttons, and beside it what the block is running now, with a quiet sign when
// the pedal has stepped it down for lack of room. A block that reports nothing shows the
// setting alone.

import React from "react";
import { ChevronsDown } from "lucide-react";
import { cn } from "@/lib/utils";
import type { SchemaParam } from "@/amplifire/schema";
import { Segmented } from "./controls";
import { QUALITY_HELP, runningText, useRunning } from "./running";

export function RunningNote({ param, className }: { param: SchemaParam; className?: string }) {
  const r = useRunning(param);
  if (!r) return null;
  return (
    <span className={cn("flex items-center gap-1 whitespace-nowrap text-[12px]", r.short ? "text-amber-300" : "text-slate-500", className)}>
      {r.short && <ChevronsDown className="size-3.5" />}
      {runningText(param, r)}
    </span>
  );
}

/** A block's quality settings, a row each: the same on every block's page. */
export function QualityRows({ rows }: { rows: { param: SchemaParam; label: string }[] }) {
  if (!rows.length) return null;
  return (
    <div className="grid grid-cols-[auto_auto_1fr] items-center gap-x-4 gap-y-2 border-t border-slate-800 pt-3" title={QUALITY_HELP}>
      {rows.map(({ param, label }) => (
        <React.Fragment key={param.key}>
          <span className="text-[12px] text-slate-400">{label}</span>
          <Segmented param={param} label={label} />
          <RunningNote param={param} />
        </React.Fragment>
      ))}
    </div>
  );
}
