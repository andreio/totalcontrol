import React from "react";
import { checkCode, CodeProblem } from "./codeCheck";
import type { FieldHandle, StartAt } from "./code/CodeMirrorField";
import type { CodeContext } from "./code/context";
import { Token, tokenizeLine } from "./code/language";
import {
  CODE_FONT,
  CODE_FONT_SIZE,
  CODE_LINE_HEIGHT,
  CODE_PAD_X,
  CODE_PAD_Y,
  COLORS,
  ITALIC,
  TOKEN_COLORS,
  underline,
} from "./code/palette";

export type { CodeContext } from "./code/context";

type Props = {
  code: string;
  /** Names that `call` may use. */
  macroNames: ReadonlySet<string>;
  /** Classes for the box. A height class (h-[480px], flex-1) gives a box of
   *  that height that scrolls; without one the box grows with the code. */
  className?: string;
  /** Lines the box shows at least. */
  rows?: number;
  onChange: (code: string) => void;
  onBlur: () => void;

  /** The document and the page this code is on. Turns on completion of
   *  component, page, attribute and macro names, and the checks on names. */
  context?: CodeContext;
  /** Lines after which the box scrolls, when its height is not fixed. Default 24. */
  maxRows?: number;
  /** "auto" (default) shows line numbers once the code has three lines. */
  lineNumbers?: boolean | "auto";
  readOnly?: boolean;
  placeholder?: string;
  /** Name of the box for screen readers, e.g. "Touch release event". */
  ariaLabel?: string;
  /** Start with the cursor in the box. */
  autoFocus?: boolean;
  /** Don't list the problems under the box (they stay marked in the code). */
  hideProblems?: boolean;
};

export type CodeEditorHandle = {
  focus(): void;
  /** Show a line (from 1) and put the cursor on it; with columns, select them. */
  reveal(line: number, from?: number, to?: number): void;
  /** The lines the selection covers (from 1, inclusive); null if nothing is selected. */
  selectedLines(): { fromLine: number; toLine: number } | null;
  /** Open the find and replace bar of this box. */
  openFind(): void;
};

// CodeMirror is loaded on first use, and once for all editors.
type FieldModule = typeof import("./code/CodeMirrorField");
let fieldModule: FieldModule | null = null;
let fieldLoading: Promise<FieldModule> | null = null;
const loadField = () =>
  (fieldLoading ??= import("./code/CodeMirrorField").then((module) => (fieldModule = module)));

const problemKey = (problems: CodeProblem[]) =>
  problems.map((p) => `${p.line}:${p.from}:${p.to}:${p.severity}:${p.message}`).join("\n");

const FIXED_HEIGHT = /(^|\s)(h-|max-h-|flex-1|flex-auto|grow|basis-)/;

type Mark = { from: number; to: number; color: string };

/** One line as coloured pieces, split where a problem starts or ends. */
function pieces(line: string, tokens: Token[], marks: Mark[]) {
  const cuts = new Set<number>([0, line.length]);
  for (const token of tokens) cuts.add(token.from).add(token.to);
  for (const mark of marks) cuts.add(Math.min(mark.from, line.length)).add(Math.min(mark.to, line.length));
  const points = [...cuts].sort((a, b) => a - b);
  const out: { text: string; token?: Token; mark?: Mark }[] = [];
  for (let k = 0; k + 1 < points.length; k++) {
    const [from, to] = [points[k], points[k + 1]];
    out.push({
      text: line.slice(from, to),
      token: tokens.find((t) => t.from <= from && to <= t.to),
      mark: marks.find((m) => m.from <= from && to <= m.to),
    });
  }
  return out;
}

/** The code as plain highlighted text, laid out exactly like the editor. */
const StaticCode = React.memo(function StaticCode({
  code,
  problems,
  showLineNumbers,
  placeholder,
}: {
  code: string;
  problems: CodeProblem[];
  showLineNumbers: boolean;
  placeholder?: string;
}) {
  const lines = code.split("\n");
  const marksByLine = new Map<number, Mark[]>();
  for (const problem of problems) {
    const text = lines[problem.line - 1];
    if (text === undefined) continue;
    const indent = /^\s*/.exec(text)![0].length;
    const from = problem.from ?? indent;
    const mark = {
      from,
      to: Math.max(problem.to ?? text.length, from + 1),
      color: problem.severity === "warning" ? COLORS.warning : COLORS.error,
    };
    marksByLine.set(problem.line, [...(marksByLine.get(problem.line) ?? []), mark]);
  }
  return (
    <>
      {showLineNumbers && (
        <div
          aria-hidden
          className="sticky left-0 shrink-0 select-none text-right"
          style={{ color: COLORS.faint, backgroundColor: COLORS.background, padding: `${CODE_PAD_Y}px 0` }}
        >
          {lines.map((_, index) => (
            <div key={index} style={{ padding: "0 2px 0 10px", minWidth: 14, boxSizing: "content-box" }}>
              {index + 1}
            </div>
          ))}
        </div>
      )}
      <div className="min-w-0 flex-1 whitespace-pre" style={{ padding: `${CODE_PAD_Y}px 0` }}>
        {code === "" && placeholder ? (
          <div style={{ padding: `0 ${CODE_PAD_X}px`, color: COLORS.faint }}>{placeholder}</div>
        ) : (
          lines.map((line, index) => (
            <div key={index} style={{ padding: `0 ${CODE_PAD_X}px`, minHeight: CODE_LINE_HEIGHT }}>
              {pieces(line, tokenizeLine(line), marksByLine.get(index + 1) ?? []).map((piece, k) => (
                <span
                  key={k}
                  style={{
                    color: piece.token && TOKEN_COLORS[piece.token.type],
                    fontStyle: piece.token && ITALIC.has(piece.token.type) ? "italic" : undefined,
                    ...(piece.mark ? underline(piece.mark.color) : undefined),
                  }}
                >
                  {piece.text}
                </span>
              ))}
            </div>
          ))
        )}
      </div>
    </>
  );
});

/**
 * A code box for Nextion event code: highlighting, completion, problems
 * marked in place and listed underneath, find and replace (Ctrl/Cmd+F), its
 * own undo. Until it is first pointed at or focused it is plain highlighted
 * text, so many can be on screen at once.
 */
export const CodeEditor = React.forwardRef<CodeEditorHandle, Props>(function CodeEditor(
  {
    code,
    macroNames,
    className,
    rows,
    onChange,
    onBlur,
    context,
    maxRows = 24,
    lineNumbers = "auto",
    readOnly,
    placeholder,
    ariaLabel,
    autoFocus,
    hideProblems,
  },
  ref
) {
  // null: plain text. Otherwise CodeMirror is (being) shown, started this way.
  const [start, setStart] = React.useState<{ at: StartAt } | null>(autoFocus ? { at: { kind: "end" } } : null);
  const [Field, setField] = React.useState(() => fieldModule?.default ?? null);
  const field = React.useRef<FieldHandle>(null);
  const box = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    // Fetch CodeMirror when the browser has a moment, so the first click finds it ready.
    if (fieldModule) return;
    const id = window.setTimeout(() => void loadField(), 300);
    return () => window.clearTimeout(id);
  }, []);

  React.useEffect(() => {
    if (!start || Field) return;
    let current = true;
    loadField().then((module) => current && setField(() => module.default));
    return () => {
      current = false;
    };
  }, [start, Field]);

  // The shell and the canvas listen for keys on the window (undo, nudging).
  // Keys typed into code are not for them; saving is.
  React.useEffect(() => {
    const element = box.current;
    if (!element) return;
    const onKeyDown = (event: KeyboardEvent) => {
      const save = (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s";
      const unusedEscape = event.key === "Escape" && !event.defaultPrevented;
      if (!save && !unusedEscape) event.stopPropagation();
    };
    element.addEventListener("keydown", onKeyDown);
    return () => element.removeEventListener("keydown", onKeyDown);
  }, []);

  const found = React.useMemo(
    () => checkCode(code, macroNames, context),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the context object is usually new each render
    [code, macroNames, context?.doc, context?.pageIndex]
  );
  // The same problems as last time keep their array, so nothing below re-renders.
  const kept = React.useRef(found);
  if (kept.current !== found && problemKey(kept.current) !== problemKey(found)) kept.current = found;
  const problems = kept.current;

  const lineCount = React.useMemo(() => code.split("\n").length, [code]);
  // Once shown, line numbers stay: text that jumps sideways while typing is worse.
  const numbered = React.useRef(false);
  if (lineNumbers === "auto" ? lineCount >= 3 : lineNumbers) numbered.current = true;
  else if (lineNumbers === false) numbered.current = false;
  const showLineNumbers = numbered.current;

  const latest = React.useRef({ context, macroNames });
  latest.current = { context, macroNames };
  const completion = React.useCallback(
    () => ({ context: latest.current.context, macroNames: latest.current.macroNames }),
    []
  );

  // A start without a cursor position (from hovering) gives way to one with,
  // and any start gives way to a line that is to be shown.
  const activate = (at: StartAt) =>
    setStart((current) => (current && at?.kind !== "line" && (current.at || !at) ? current : { at }));

  React.useImperativeHandle(
    ref,
    (): CodeEditorHandle => ({
      focus: () => (field.current ? field.current.focus() : activate({ kind: "end" })),
      reveal: (line, from, to) =>
        field.current ? field.current.reveal(line, from, to) : activate({ kind: "line", line, from, to }),
      selectedLines: () => field.current?.selectedLines() ?? null,
      openFind: () => field.current?.openFind(),
    }),
    []
  );

  const fixedHeight = FIXED_HEIGHT.test(className ?? "");
  const height = (lineTotal: number) => lineTotal * CODE_LINE_HEIGHT + 2 * CODE_PAD_Y + 2;
  const hasError = problems.some((p) => p.severity !== "warning");
  const live = start !== null && Field !== null;

  return (
    <>
      <div
        ref={box}
        data-code-editor={live ? "live" : "plain"}
        className={`flex min-w-0 flex-col overflow-hidden rounded-md border bg-slate-950 text-left focus-within:border-sky-500 ${
          hasError ? "border-red-400/70" : "border-slate-700"
        } ${className ?? ""}`}
        style={{
          minHeight: height(Math.max(1, rows ?? 1)),
          maxHeight: fixedHeight ? undefined : height(Math.max(maxRows, rows ?? 1)),
          fontFamily: CODE_FONT,
          fontSize: CODE_FONT_SIZE,
          lineHeight: `${CODE_LINE_HEIGHT}px`,
          color: COLORS.text,
          cursor: "text",
          // Long lines scroll inside the box; they never widen what is around it.
          contain: "inline-size",
        }}
        onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) onBlur();
        }}
        onClick={(event) => {
          // Inside a <label>, a click would be passed on to the first field in it
          // (the find bar's input). The code itself is not a labelled control.
          if (!(event.target as Element).closest("input, button, select, textarea, a")) {
            event.preventDefault();
          }
        }}
        onPointerEnter={(event) => {
          // A mouse over the box: swap in the real editor before the click lands.
          if (event.pointerType === "mouse" && !readOnly) activate(null);
        }}
      >
        {live ? (
          <Field
            ref={field}
            code={code}
            problems={problems}
            completion={completion}
            showLineNumbers={showLineNumbers}
            readOnly={readOnly}
            ariaLabel={ariaLabel}
            placeholder={placeholder}
            startAt={start.at}
            onChange={onChange}
          />
        ) : (
          <div
            className="flex min-h-0 flex-1 items-start overflow-auto outline-none"
            role="textbox"
            aria-multiline
            aria-readonly={readOnly}
            aria-label={ariaLabel ?? "Code"}
            tabIndex={0}
            onFocus={() => activate({ kind: "end" })}
            onPointerDown={(event) => {
              // Touch, or a click that beat the hover: start with the cursor where it landed.
              if (event.button !== 0) return;
              event.preventDefault();
              activate({ kind: "point", x: event.clientX, y: event.clientY });
            }}
          >
            <StaticCode
              code={code}
              problems={problems}
              showLineNumbers={showLineNumbers}
              placeholder={placeholder}
            />
          </div>
        )}
      </div>
      {!hideProblems &&
        problems.map((problem, index) => (
          <span
            key={`${index}/${problem.line}/${problem.message}`}
            className={`text-xs ${problem.severity === "warning" ? "text-amber-400" : "text-red-400"}`}
          >
            Line {problem.line}: {problem.message}
          </span>
        ))}
    </>
  );
});
