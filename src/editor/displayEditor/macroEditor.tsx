import React from "react";
import { ArrowDown, ArrowUp, Plus, Trash2, Workflow } from "lucide-react";
import { Tip } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { Macro } from "./api";
import { checkCode, macroNameProblem } from "./codeCheck";
import { CodeContext, CodeEditor, CodeEditorHandle } from "./codeEditor";
import type { Confirm } from "./shell/confirm";

type Props = {
  macros: Macro[];
  /** The macro to show; the editor keeps its own choice when this is left out. */
  selected?: number;
  onSelect?: (index: number) => void;
  /** The document, for completing and checking names in the code. */
  context?: CodeContext;
  /** A line to show and put the cursor on; a new object asks again. */
  reveal?: Reveal | null;
  /** Something to put under the code box, such as the tools that act on the code. */
  renderTools?: (index: number, selectedLines: () => LineSelection) => React.ReactNode;
  onChange: (macros: Macro[], key?: string) => void;
  onEditEnd: () => void;
  /** Asks before a macro with code is deleted, in the pane's own dialog. */
  confirm?: Confirm;
  /** The places that run a macro with `call`, to name them before it is deleted. */
  callersOf?: (name: string) => string[];
};

export type Reveal = { line: number; from?: number; to?: number };
type LineSelection = { fromLine: number; toLine: number } | null;

const lineCount = (code: string) => {
  const lines = code.split("\n").filter((line) => line.trim()).length;
  return `${lines} line${lines === 1 ? "" : "s"}`;
};

const newName = (macros: Macro[]) => {
  const names = new Set(macros.map((m) => m.name));
  for (let n = 1; ; n++) {
    if (!names.has(`macro${n}`)) return `macro${n}`;
  }
};

const iconButton =
  "flex size-7 items-center justify-center rounded-md text-slate-400 outline-none hover:bg-slate-800 hover:text-slate-100 focus-visible:ring-1 focus-visible:ring-sky-500 disabled:pointer-events-none disabled:opacity-40";

/** Macros are global events: any code can run one with `call name`. */
export const MacroEditor = ({
  macros,
  selected,
  onSelect,
  context,
  reveal,
  renderTools,
  onChange,
  onEditEnd,
  confirm,
  callersOf,
}: Props) => {
  const [own, setOwn] = React.useState(0);
  const codeRef = React.useRef<CodeEditorHandle>(null);
  React.useEffect(() => {
    if (reveal) codeRef.current?.reveal(reveal.line, reveal.from, reveal.to);
  }, [reveal]);
  const choose = (index: number) => {
    setOwn(index);
    onSelect?.(index);
  };
  const index = Math.min(selected ?? own, macros.length - 1);
  const macro = macros[index] as Macro | undefined;
  const names = new Set(macros.map((m) => m.name));

  const replace = (changed: Macro, key: string) =>
    onChange(macros.map((m, i) => (i === index ? changed : m)), `${index}/${key}`);

  const add = () => {
    onChange([...macros, { name: newName(macros), code: "" }]);
    choose(macros.length);
  };

  const move = (by: number) => {
    const target = index + by;
    if (!macro || target < 0 || target >= macros.length) return;
    const next = macros.slice();
    [next[index], next[target]] = [next[target], next[index]];
    onChange(next);
    choose(target);
  };

  const remove = async () => {
    if (!macro) return;
    const callers = callersOf?.(macro.name) ?? [];
    if (confirm && (macro.code.trim() !== "" || callers.length > 0)) {
      const lines = macro.code.split("\n").filter((line) => line.trim()).length;
      const agreed = await confirm({
        title: `Delete the macro ${macro.name || "(unnamed)"}?`,
        body: (
          <>
            {lines > 0 && `Its ${lines} line${lines === 1 ? " of code goes" : "s of code go"} with it. `}
            Undo brings it back.
            {callers.length > 0 && (
              <>
                {" "}
                It is still called from {callers.length === 1 ? "one place" : `${callers.length} places`}, and the
                project won't compile until {callers.length === 1 ? "that call is" : "those calls are"} changed:
                <ul
                  data-macro-callers
                  className="mt-3 max-h-40 overflow-y-auto rounded-md border border-slate-800 bg-slate-950 py-1"
                >
                  {callers.map((caller) => (
                    <li key={caller} className="px-2.5 py-0.5 text-xs text-slate-300">
                      {caller}
                    </li>
                  ))}
                </ul>
              </>
            )}
          </>
        ),
        confirm: callers.length > 0 ? "Delete anyway" : "Delete macro",
        danger: true,
      });
      if (!agreed) return;
    }
    onChange(macros.filter((_, i) => i !== index));
  };

  const nameProblem = macro
    ? macroNameProblem(macro.name, macros.filter((_, i) => i !== index).map((m) => m.name))
    : null;

  return (
    <section
      data-view="macros"
      className="flex min-h-0 flex-1 overflow-hidden rounded-lg border border-slate-800 bg-slate-900"
    >
      <div className="flex w-60 shrink-0 flex-col border-r border-slate-800">
        <header className="flex h-10 shrink-0 items-center gap-0.5 pl-3 pr-1.5">
          <h2 className="mr-auto text-[11px] font-medium uppercase tracking-wide text-slate-500">
            Macros
          </h2>
          <Tip label="Move up">
            <button className={iconButton} aria-label="Move up" disabled={index <= 0} onClick={() => move(-1)}>
              <ArrowUp className="size-4" />
            </button>
          </Tip>
          <Tip label="Move down">
            <button
              className={iconButton}
              aria-label="Move down"
              disabled={!macro || index >= macros.length - 1}
              onClick={() => move(1)}
            >
              <ArrowDown className="size-4" />
            </button>
          </Tip>
          <Tip label="Add a macro">
            <button className={iconButton} aria-label="Add a macro" data-action="add-macro" onClick={add}>
              <Plus className="size-4" />
            </button>
          </Tip>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto px-1.5 pb-1.5">
          {macros.map((m, i) => (
            <button
              key={i}
              data-macro={m.name}
              className={cn(
                "flex h-8 w-full items-center gap-2 rounded-md px-2 text-left outline-none focus-visible:ring-1 focus-visible:ring-sky-500",
                i === index ? "bg-sky-500/15" : "hover:bg-slate-800"
              )}
              onClick={() => choose(i)}
            >
              <span
                className={cn(
                  "min-w-0 flex-1 truncate font-mono text-xs",
                  i === index ? "text-sky-100" : "text-slate-200"
                )}
              >
                {m.name || "(unnamed)"}
              </span>
              {checkCode(m.code, names).length > 0 && (
                <span className="size-1.5 shrink-0 rounded-full bg-red-400" />
              )}
              <span className="shrink-0 text-[11px] tabular-nums text-slate-500">{lineCount(m.code)}</span>
            </button>
          ))}
          {macros.length === 0 && (
            <p className="px-2 py-2 text-xs leading-relaxed text-slate-500">No macros yet.</p>
          )}
        </div>
      </div>

      {macro ? (
        <div className="flex min-w-0 flex-1 flex-col gap-3 p-5">
          <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1">
            <label className="flex items-center gap-2 text-xs text-slate-400">
              Name
              <input
                data-macro-name
                className={cn(
                  "h-7 w-52 rounded-md border bg-slate-950 px-2 font-mono text-[13px] text-slate-100 outline-none focus:border-sky-500",
                  nameProblem ? "border-red-400" : "border-slate-700"
                )}
                value={macro.name}
                maxLength={14}
                spellCheck={false}
                onChange={({ target: { value } }) => replace({ ...macro, name: value }, "name")}
                onBlur={onEditEnd}
              />
            </label>
            {nameProblem ? (
              <span className="text-xs text-red-400">{nameProblem}</span>
            ) : (
              <span className="text-xs text-slate-400">
                Run it from any code with{" "}
                <code className="font-mono text-slate-200">call {macro.name}</code>
              </span>
            )}
            <Tip label="Delete this macro">
              <button className={cn(iconButton, "ml-auto hover:text-red-300")} aria-label="Delete this macro" data-action="delete-macro" onClick={remove}>
                <Trash2 className="size-4" />
              </button>
            </Tip>
          </div>
          <div className="flex min-h-0 flex-1 flex-col gap-1">
            <CodeEditor
              ref={codeRef}
              className="min-h-0 flex-1"
              code={macro.code}
              macroNames={names}
              context={context}
              ariaLabel={`Macro ${macro.name}`}
              onChange={(code) => replace({ ...macro, code }, "code")}
              onBlur={onEditEnd}
            />
            {renderTools?.(index, () => codeRef.current?.selectedLines() ?? null)}
          </div>
          <p className="shrink-0 text-xs leading-relaxed text-slate-500">
            A macro is not tied to a page, so name the page of anything it uses (
            <code className="font-mono text-slate-400">settings.t0.txt</code>, not{" "}
            <code className="font-mono text-slate-400">t0.txt</code>) or use the global variables
            of the startup script.
          </p>
        </div>
      ) : (
        <div className="flex flex-1 flex-col items-center justify-center gap-2 p-8 text-center">
          <Workflow className="size-6 text-slate-600" />
          <p className="text-sm font-medium text-slate-200">No macros yet</p>
          <p className="max-w-sm text-[13px] leading-relaxed text-slate-400">
            A macro is a piece of code with a name. Write it once, then run it from any event
            with <code className="font-mono text-slate-300">call name</code>.
          </p>
          <button
            onClick={add}
            className="mt-2 flex h-8 items-center gap-1.5 rounded-md bg-sky-500 px-3 text-[13px] font-medium text-white outline-none hover:bg-sky-400 focus-visible:ring-2 focus-visible:ring-sky-300"
          >
            <Plus className="size-4" /> Add a macro
          </button>
        </div>
      )}
    </section>
  );
};
