import React from "react";
import { CodeContext, CodeEditor, CodeEditorHandle } from "../codeEditor";
import { Reveal } from "../macroEditor";

type Props = {
  code: string;
  macroNames: ReadonlySet<string>;
  /** The document, for completing and checking names. */
  context?: CodeContext;
  /** A line to show and put the cursor on; a new object asks again. */
  reveal?: Reveal | null;
  /** Something to put under the code box, such as the tools that act on the code. */
  renderTools?: (selectedLines: () => { fromLine: number; toLine: number } | null) => React.ReactNode;
  onChange: (code: string) => void;
  onEditEnd: () => void;
};

/** Program.s: what the display runs once when it powers on. */
export const ProgramView = ({ code, macroNames, context, reveal, renderTools, onChange, onEditEnd }: Props) => {
  const codeRef = React.useRef<CodeEditorHandle>(null);
  React.useEffect(() => {
    if (reveal) codeRef.current?.reveal(reveal.line, reveal.from, reveal.to);
  }, [reveal]);
  return (
    <section
      data-view="program"
      className="flex min-h-0 flex-1 flex-col rounded-lg border border-slate-800 bg-slate-900 p-5"
    >
      <header className="max-w-2xl shrink-0">
        <h1 className="text-base font-semibold text-slate-50">Startup script</h1>
        <p className="mt-1 text-[13px] leading-relaxed text-slate-400">
          Runs once when the display powers on. It declares the global variables (
          <code className="font-mono text-slate-300">int sys0=0</code>), sets things like the baud
          rate and brightness, and ends by showing the first page. Nextion Editor calls it Program.s.
        </p>
      </header>
      <div className="mt-4 flex min-h-0 flex-1 flex-col gap-1">
        <CodeEditor
          ref={codeRef}
          className="min-h-0 flex-1"
          code={code}
          macroNames={macroNames}
          context={context}
          ariaLabel="Startup script"
          onChange={onChange}
          onBlur={onEditEnd}
        />
        {renderTools?.(() => codeRef.current?.selectedLines() ?? null)}
      </div>
    </section>
  );
};
