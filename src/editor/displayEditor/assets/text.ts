// Words and constants shared by the views of the assets manager.

import type { CSSProperties } from "react";
import { UsageOfOne } from "./usage";

// Transparent pictures sit on a quiet checker so their shape shows.
export const CHECKER: CSSProperties = {
  backgroundColor: "#0b1220",
  backgroundImage:
    "linear-gradient(45deg, #172033 25%, transparent 25%, transparent 75%, #172033 75%), linear-gradient(45deg, #172033 25%, transparent 25%, transparent 75%, #172033 75%)",
  backgroundSize: "12px 12px",
  backgroundPosition: "0 0, 6px 6px",
};

export const plural = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;

/** One line on who uses a picture or font: "shown by 3 components · named in 1 line of code". */
export const usageText = (usage: UsageOfOne, verb: "shown" | "used") => {
  const parts: string[] = [];
  if (usage.shown.length > 0) parts.push(`${verb} by ${plural(usage.shown.length, "component")}`);
  if (usage.held.length > 0) parts.push(`${usage.shown.length > 0 ? "" : "only "}kept by ${usage.held.length} that ${usage.held.length === 1 ? "doesn't" : "don't"} show it`);
  if (usage.code.length > 0) parts.push(parts.length > 0 ? plural(usage.code.length, "code line") : `named in ${plural(usage.code.length, "line")} of code`);
  return parts.length > 0 ? parts.join(" · ") : "not used";
};

export const isUsed = (usage: UsageOfOne) => usage.shown.length + usage.held.length + usage.code.length > 0;
