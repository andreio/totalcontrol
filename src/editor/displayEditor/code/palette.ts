// Colours and metrics of code, shared by the CodeMirror theme and the plain
// highlighted view that stands in for it until an editor is used. The two
// must look the same, so both read their values from here.

import type { TokenType } from "./language";

export const CODE_FONT =
  'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace';
export const CODE_FONT_SIZE = 12;
export const CODE_LINE_HEIGHT = 18;
/** Space above the first and below the last line. */
export const CODE_PAD_Y = 6;
/** Space left and right of every line. */
export const CODE_PAD_X = 8;

export const COLORS = {
  background: "#020617", // slate-950
  text: "#e2e8f0", // slate-200
  dim: "#94a3b8", // slate-400
  faint: "#475569", // slate-600
  line: "#1e293b", // slate-800
  border: "#334155", // slate-700
  panel: "#0f172a", // slate-900
  accent: "#0ea5e9", // sky-500
  error: "#f87171", // red-400
  warning: "#fbbf24", // amber-400
};

export const TOKEN_COLORS: Record<TokenType, string> = {
  space: "inherit",
  comment: "#64748b", // slate-500
  marker: "#0ea5e9", // sky-500
  text: "#6ee7b7", // emerald-300
  number: "#fcd34d", // amber-300
  keyword: "#38bdf8", // sky-400
  instruction: "#c4b5fd", // violet-300
  sysvar: "#5eead4", // teal-300
  constant: "#fdba74", // orange-300
  label: "#f9a8d4", // pink-300
  macro: "#f9a8d4",
  name: "#e2e8f0", // slate-200
  attribute: "#bae6fd", // sky-200
  operator: "#94a3b8", // slate-400
  punct: "#94a3b8",
  self: "#5eead4",
};

export const ITALIC: ReadonlySet<TokenType> = new Set<TokenType>(["comment"]);

export const underline = (color: string) =>
  ({
    textDecorationLine: "underline",
    textDecorationStyle: "wavy",
    textDecorationColor: color,
    textDecorationSkipInk: "none",
    textUnderlineOffset: "3px",
  }) as const;
