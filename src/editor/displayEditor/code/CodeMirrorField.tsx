// The CodeMirror half of CodeEditor. It is imported lazily, so CodeMirror is
// only downloaded and set up when a code box is first used.

import React from "react";
import { Diagnostic, setDiagnostics } from "@codemirror/lint";
import { openSearchPanel } from "@codemirror/search";
import { Annotation, Compartment, EditorSelection, EditorState } from "@codemirror/state";
import { EditorView, lineNumbers, placeholder as placeholderExtension } from "@codemirror/view";
import type { CodeProblem } from "../codeCheck";
import { nextionSetup } from "./cmSetup";
import type { CompletionOptions } from "./complete";

/** Where the cursor goes when the editor appears. */
export type StartAt =
  | { kind: "point"; x: number; y: number }
  | { kind: "line"; line: number; from?: number; to?: number }
  | { kind: "end" }
  | null;

export type FieldHandle = {
  focus(): void;
  reveal(line: number, from?: number, to?: number): void;
  selectedLines(): { fromLine: number; toLine: number } | null;
  openFind(): void;
};

type Props = {
  code: string;
  problems: CodeProblem[];
  completion: () => CompletionOptions;
  showLineNumbers: boolean;
  readOnly?: boolean;
  ariaLabel?: string;
  placeholder?: string;
  /** Applied once, when the editor is created. null: don't take the focus. */
  startAt: StartAt;
  onChange: (code: string) => void;
};

// Marks a change that came from outside (the document was replaced), so it is
// not reported back as an edit.
const external = Annotation.define<boolean>();

function toDiagnostics(state: EditorState, problems: CodeProblem[]): Diagnostic[] {
  const diagnostics: Diagnostic[] = [];
  for (const problem of problems) {
    if (problem.line < 1 || problem.line > state.doc.lines) continue;
    const line = state.doc.line(problem.line);
    const indent = /^\s*/.exec(line.text)![0].length;
    const from = line.from + Math.min(problem.from ?? indent, line.length);
    const to = line.from + Math.min(Math.max(problem.to ?? line.length, (problem.from ?? indent) + 1), line.length);
    diagnostics.push({
      from,
      to: Math.max(from, to),
      severity: problem.severity ?? "error",
      message: problem.message,
    });
  }
  return diagnostics;
}

const revealIn = (view: EditorView, lineNumber: number, from?: number, to?: number) => {
  const line = view.state.doc.line(Math.min(Math.max(1, lineNumber), view.state.doc.lines));
  const anchor = line.from + Math.min(from ?? 0, line.length);
  const head = line.from + Math.min(to ?? from ?? 0, line.length);
  view.dispatch({
    selection: EditorSelection.single(anchor, head),
    effects: EditorView.scrollIntoView(anchor, { y: "center" }),
  });
  view.focus();
};

const CodeMirrorField = React.forwardRef<FieldHandle, Props>(function CodeMirrorField(
  { code, problems, completion, showLineNumbers, readOnly, ariaLabel, placeholder, startAt, onChange },
  ref
) {
  const host = React.useRef<HTMLDivElement>(null);
  const viewRef = React.useRef<EditorView | null>(null);
  const numbers = React.useRef(new Compartment());
  const latest = React.useRef({ onChange, completion });
  latest.current = { onChange, completion };
  /** Texts reported through onChange that have not all come back as `code` yet. */
  const emitted = React.useRef<string[]>([]);
  const initial = React.useRef({ code, showLineNumbers, readOnly, ariaLabel, placeholder, startAt });

  React.useEffect(() => {
    const start = initial.current;
    const view = new EditorView({
      parent: host.current!,
      state: EditorState.create({
        doc: start.code,
        extensions: [
          numbers.current.of(start.showLineNumbers ? lineNumbers() : []),
          nextionSetup({
            completion: () => latest.current.completion(),
            readOnly: start.readOnly,
            ariaLabel: start.ariaLabel,
          }),
          start.placeholder ? placeholderExtension(start.placeholder) : [],
          EditorView.updateListener.of((update) => {
            if (!update.docChanged) return;
            if (update.transactions.every((tr) => tr.annotation(external))) return;
            const text = update.state.doc.toString();
            emitted.current.push(text);
            if (emitted.current.length > 64) emitted.current.shift();
            latest.current.onChange(text);
          }),
        ],
      }),
    });
    viewRef.current = view;
    const at = start.startAt;
    if (at) {
      if (at.kind === "line") {
        revealIn(view, at.line, at.from, at.to);
      } else {
        const pos = at.kind === "point" ? view.posAtCoords({ x: at.x, y: at.y }, false) : view.state.doc.length;
        view.dispatch({ selection: EditorSelection.cursor(pos) });
        view.focus();
      }
    }
    return () => {
      viewRef.current = null;
      view.destroy();
    };
  }, []);

  // The document was changed from outside: undo in the shell, a replace, a rename.
  // A value we reported ourselves coming back is not such a change, even if
  // more has been typed since (the newer text is already on its way round).
  React.useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const echo = emitted.current.lastIndexOf(code);
    if (echo >= 0) {
      emitted.current.splice(0, echo);
      return;
    }
    if (view.state.doc.toString() === code) return;
    emitted.current = [];
    const head = Math.min(view.state.selection.main.head, code.length);
    view.dispatch({
      changes: { from: 0, to: view.state.doc.length, insert: code },
      selection: EditorSelection.cursor(head),
      annotations: external.of(true),
    });
  }, [code]);

  const problemKey = problems.map((p) => `${p.line}:${p.from}:${p.to}:${p.severity}:${p.message}`).join("\n");
  React.useEffect(() => {
    const view = viewRef.current;
    if (!view || view.state.doc.toString() !== code) return;
    view.dispatch(setDiagnostics(view.state, toDiagnostics(view.state, problems)));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- problems change exactly when their key does
  }, [problemKey, code]);

  React.useEffect(() => {
    viewRef.current?.dispatch({
      effects: numbers.current.reconfigure(showLineNumbers ? lineNumbers() : []),
    });
  }, [showLineNumbers]);

  React.useImperativeHandle(
    ref,
    (): FieldHandle => ({
      focus: () => viewRef.current?.focus(),
      reveal: (line, from, to) => {
        if (viewRef.current) revealIn(viewRef.current, line, from, to);
      },
      selectedLines: () => {
        const view = viewRef.current;
        if (!view) return null;
        const range = view.state.selection.main;
        if (range.empty) return null;
        const fromLine = view.state.doc.lineAt(range.from).number;
        const last = view.state.doc.lineAt(range.to);
        // A selection that ends at the start of a line doesn't include that line.
        const toLine = last.from === range.to && last.number > fromLine ? last.number - 1 : last.number;
        return { fromLine, toLine };
      },
      openFind: () => {
        if (viewRef.current) openSearchPanel(viewRef.current);
      },
    }),
    []
  );

  return <div ref={host} className="flex min-h-0 flex-1 flex-col" />;
});

export default CodeMirrorField;
