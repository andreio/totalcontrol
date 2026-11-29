import React from "react";
import { ArrowRight, Check, Copy, LoaderCircle, Terminal, X } from "lucide-react";
import { Tip } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { Job } from "../api";
import { CompileError, compilerMessage, parseCompileLog } from "../code/compileErrors";

const isError = (line: string) => /\berror\b|\bfailed\b|traceback|can't|cannot|refused/i.test(line);

/** The lines of a failed job's log that say what went wrong, most telling first. */
function errorLines(job: Job): string[] {
  if (job.running || job.ok) return [];
  const lines = job.log.split("\n").map((line) => line.trim()).filter(Boolean);
  const errors = lines.filter(isError);
  // A log without a recognisable error still ended somehow: show its last line.
  return errors.length > 0 ? [...new Set(errors)] : lines.slice(-1);
}

/** Where the code that a compiler message is about is, and the way there. */
export type ErrorTarget = { title: string; line: number; others: number; go: () => void };

type Props = {
  job: Job | null;
  onClose: () => void;
  /** Finds the code a compiler message names; null if it is nowhere in the code. */
  locate?: (error: CompileError) => ErrorTarget | null;
};

/** What the compiler or uploader printed, with what went wrong called out. */
export const BuildDrawer = ({ job, onClose, locate }: Props) => {
  const logRef = React.useRef<HTMLPreElement>(null);
  const [copied, setCopied] = React.useState(false);
  const log = job?.log ?? "";
  // Follow the output while it grows.
  React.useEffect(() => {
    const element = logRef.current;
    if (element) element.scrollTop = element.scrollHeight;
  }, [log]);

  const what = job?.kind === "upload" ? "Upload" : "Compile";
  const failed = job !== null && !job.running && !job.ok;
  // Nextion Editor's own messages ("Error:the macro is invalid:nosuch( Double
  // click to jump to code)"), each with the place in the code it is about.
  const compilerErrors = React.useMemo(
    () => (failed ? parseCompileLog(log).map((error) => ({ error, target: locate?.(error) ?? null })) : []),
    [failed, log, locate]
  );
  const targetByLine = new Map(compilerErrors.map(({ error, target }) => [error.message, target]));
  const errors = job && compilerErrors.length === 0 ? errorLines(job) : [];
  const copy = () => {
    navigator.clipboard?.writeText(log).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  };

  return (
    <section
      data-build-drawer
      data-state={!job ? "empty" : job.running ? "running" : job.ok ? "ok" : "failed"}
      className="flex h-64 shrink-0 flex-col overflow-hidden rounded-lg border border-slate-800 bg-slate-900"
    >
      <header className="flex h-9 shrink-0 items-center gap-2 border-b border-slate-800 pl-3 pr-1.5">
        <Terminal className="size-4 text-slate-500" />
        <h2 className="text-[13px] font-medium text-slate-100">{job ? `${what} log` : "Build log"}</h2>
        {job &&
          (job.running ? (
            <span className="flex items-center gap-1 text-xs text-sky-300">
              <LoaderCircle className="size-3.5 animate-spin" /> running
            </span>
          ) : job.ok ? (
            <span className="flex items-center gap-1 text-xs text-emerald-400">
              <Check className="size-3.5" /> finished
            </span>
          ) : (
            <span className="flex items-center gap-1 text-xs text-red-400">
              <X className="size-3.5" /> failed
            </span>
          ))}
        <span className="flex-1" />
        <Tip label={copied ? "Copied" : "Copy the log"}>
          <button
            aria-label="Copy the log"
            disabled={!log}
            onClick={copy}
            className="flex size-7 items-center justify-center rounded-md text-slate-400 outline-none hover:bg-slate-800 hover:text-slate-100 focus-visible:ring-1 focus-visible:ring-sky-500 disabled:opacity-40"
          >
            {copied ? <Check className="size-4 text-emerald-400" /> : <Copy className="size-4" />}
          </button>
        </Tip>
        <Tip label="Close the log">
          <button
            aria-label="Close the log"
            data-action="close-log"
            onClick={onClose}
            className="flex size-7 items-center justify-center rounded-md text-slate-400 outline-none hover:bg-slate-800 hover:text-slate-100 focus-visible:ring-1 focus-visible:ring-sky-500"
          >
            <X className="size-4" />
          </button>
        </Tip>
      </header>
      {compilerErrors.length > 0 && (
        <div data-build-errors className="shrink-0 border-b border-red-400/20 bg-red-400/10 px-3 py-2">
          <p className="text-xs font-medium text-red-300">
            {what} failed. {compilerErrors.length === 1 ? "The reason given:" : "The reasons given:"}
          </p>
          <ul className="mt-1 max-h-24 overflow-y-auto">
            {compilerErrors.map(({ error, target }) => (
              <li key={`${error.logLine}`} className="flex min-w-0 items-baseline gap-2 text-xs leading-6">
                <span className="min-w-0 shrink truncate font-mono text-red-200">{error.message}</span>
                {target ? (
                  <button
                    data-error-jump
                    onClick={target.go}
                    className="flex min-w-0 shrink-0 items-center gap-1 rounded px-1.5 text-sky-300 outline-none hover:bg-sky-400/10 hover:text-sky-200 focus-visible:ring-1 focus-visible:ring-sky-500"
                  >
                    <ArrowRight className="size-3.5 shrink-0" />
                    <span className="truncate">
                      {target.title}, line {target.line}
                    </span>
                    {target.others > 0 && (
                      <span className="shrink-0 text-slate-400">
                        (first of {target.others + 1} places)
                      </span>
                    )}
                  </button>
                ) : (
                  <span data-error-nowhere className="shrink-0 text-slate-400">
                    {error.token === ""
                      ? "the message names nothing to look for"
                      : `${error.token} is not in the code as it is now`}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
      {errors.length > 0 && (
        <div
          data-build-errors
          className="shrink-0 border-b border-red-400/20 bg-red-400/10 px-3 py-2"
        >
          <p className="text-xs font-medium text-red-300">
            {what} failed. {errors.length === 1 ? "The reason given:" : "The reasons given:"}
          </p>
          <ul className="mt-1 max-h-20 overflow-y-auto">
            {errors.map((line) => (
              <li key={line} className="font-mono text-xs leading-5 text-red-200">
                {line}
              </li>
            ))}
          </ul>
        </div>
      )}
      <pre
        ref={logRef}
        className="min-h-0 flex-1 overflow-auto px-3 py-2 font-mono text-xs leading-5 text-slate-300"
      >
        {!job
          ? "Nothing has been compiled or uploaded yet. The output of Compile and Upload appears here."
          : log === ""
            ? `${what} started…`
            : log.split("\n").map((line, index) => {
                const message = failed ? compilerMessage(line) : null;
                const target = message === null ? null : (targetByLine.get(message) ?? null);
                return (
                  <span
                    key={index}
                    // The editor says "Double click to jump to code"; here one click does.
                    {...(target
                      ? { "data-log-jump": true, role: "button", tabIndex: 0, onClick: target.go, title: `Go to ${target.title}, line ${target.line}` }
                      : {})}
                    onKeyDown={target ? (event) => event.key === "Enter" && target.go() : undefined}
                    className={cn(
                      "block",
                      failed && isError(line) && "text-red-300",
                      target && "cursor-pointer outline-none hover:underline focus-visible:underline"
                    )}
                  >
                    {line || " "}
                  </span>
                );
              })}
      </pre>
    </section>
  );
};
