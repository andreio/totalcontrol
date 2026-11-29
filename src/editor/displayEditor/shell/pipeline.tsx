import React from "react";
import {
  Check,
  Download,
  Hammer,
  LoaderCircle,
  LucideIcon,
  MonitorUp,
  Pencil,
  Save,
  TriangleAlert,
  Undo2,
  X,
} from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Tip } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { DisplayProject, tftUrl } from "../api";
import { canSaveInPlace } from "../projectFile";
import { STRUCTURE_OFF_REASON } from "./actions";
import { Step, StepState } from "./pipelineSteps";
import { Build } from "./useBuild";

const ICONS: Record<Step["id"], LucideIcon> = {
  edit: Pencil,
  save: Save,
  compile: Hammer,
  upload: MonitorUp,
};

const Node = ({ step }: { step: Step }) => {
  const Icon = ICONS[step.id];
  const base = "flex size-6 shrink-0 items-center justify-center rounded-full [&_svg]:size-3.5";
  switch (step.state) {
    case "running":
      return (
        <span className={cn(base, "bg-sky-500/15 text-sky-300")}>
          <LoaderCircle className="animate-spin" />
        </span>
      );
    case "done":
      return (
        <span className={cn(base, "bg-emerald-400/15 text-emerald-400")}>
          {step.id === "edit" ? <Pencil /> : <Check strokeWidth={2.5} />}
        </span>
      );
    case "failed":
      return (
        <span className={cn(base, "bg-red-400/15 text-red-400")}>
          <X strokeWidth={2.5} />
        </span>
      );
    case "blocked":
      return (
        <span className={cn(base, "bg-amber-400/15 text-amber-300")}>
          <TriangleAlert />
        </span>
      );
    case "next":
      return (
        <span className={cn(base, "bg-white/20 text-white")}>
          <Icon />
        </span>
      );
    default:
      return (
        <span className={cn(base, "border border-slate-700 text-slate-500")}>
          <Icon />
        </span>
      );
  }
};

const SHELL: Record<StepState, string> = {
  idle: "border-transparent text-slate-500 hover:bg-slate-900",
  waiting: "border-transparent text-slate-300 hover:bg-slate-900",
  next: "border-sky-500 bg-sky-500 text-white hover:bg-sky-400 hover:border-sky-400",
  running: "border-sky-500/40 bg-sky-500/10 text-sky-100",
  done: "border-transparent text-slate-200 hover:bg-slate-900",
  failed: "border-red-400/40 bg-red-400/10 text-red-200 hover:bg-red-400/15",
  blocked: "border-amber-400/30 bg-amber-400/5 text-amber-100 hover:bg-amber-400/10",
};

const CAPTION: Record<StepState, string> = {
  idle: "text-slate-600",
  waiting: "text-slate-500",
  next: "text-sky-100",
  running: "text-sky-300",
  done: "text-slate-500",
  failed: "text-red-300",
  blocked: "text-amber-300/80",
};

const StepButton = React.forwardRef<
  HTMLButtonElement,
  { step: Step } & React.ButtonHTMLAttributes<HTMLButtonElement>
>(({ step, className, ...props }, ref) => (
  <button
    ref={ref}
    data-step={step.id}
    data-step-state={step.state}
    disabled={step.disabled}
    className={cn(
      "relative flex h-10 min-w-[132px] items-center gap-2 overflow-hidden rounded-lg border pl-2 pr-3 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-sky-400 disabled:pointer-events-none",
      SHELL[step.state],
      step.disabled && step.state !== "blocked" && "opacity-60",
      className
    )}
    {...props}
  >
    <Node step={step} />
    <span className="flex min-w-0 flex-col">
      <span className="truncate text-[13px] font-medium leading-4">{step.title}</span>
      <span className={cn("truncate text-[11px] leading-[14px] tabular-nums", CAPTION[step.state])}>
        {step.caption}
      </span>
    </span>
    {step.state === "running" && (
      <span className="absolute inset-x-0 bottom-0 h-0.5 bg-sky-500/20">
        <span
          className={cn("block h-full bg-sky-400 transition-[width] duration-700 ease-linear", step.progress === undefined && "w-1/3 animate-pulse")}
          style={step.progress === undefined ? undefined : { width: `${step.progress * 100}%` }}
        />
      </span>
    )}
  </button>
));
StepButton.displayName = "StepButton";

/** The line between two steps: solid once the project has passed the first. */
const Link = ({ passed }: { passed: boolean }) => (
  <span
    aria-hidden
    className={cn("h-px w-5 shrink-0", passed ? "bg-emerald-400/50" : "bg-slate-700")}
  />
);

type Props = {
  steps: Step[];
  project: DisplayProject | null;
  build: Build;
  onRevert: () => void;
};

/**
 * Edited → Saved → Compiled → On display. Each step shows how far the
 * current version of the project has got, and is the button that takes it there.
 */
export const Pipeline = ({ steps, project, build, onRevert }: Props) => {
  const [edit, save, compile, upload] = steps;
  const hinted = (step: Step, button: React.ReactElement) =>
    step.hint ? (
      <Tip label={step.hint} side="bottom">
        {/* The span keeps the hint available while the button is disabled. */}
        <span className="flex">{button}</span>
      </Tip>
    ) : (
      button
    );
  return (
    <nav aria-label="Build" data-pipeline className="flex items-center">
      <Popover>
        <PopoverTrigger asChild>
          <StepButton step={edit} />
        </PopoverTrigger>
        <PopoverContent align="start" className="w-[340px] p-0" data-changes>
          <div className="flex items-center justify-between border-b border-slate-800 px-3 py-2">
            <span className="text-[13px] font-medium text-slate-100">
              {build.changes.length === 0 ? "Nothing to save" : "Not saved yet"}
            </span>
            <button
              disabled={build.changes.length === 0}
              onClick={onRevert}
              className="flex h-6 items-center gap-1 rounded-md px-1.5 text-xs text-slate-300 outline-none hover:bg-slate-800 focus-visible:ring-1 focus-visible:ring-sky-500 disabled:hidden"
            >
              <Undo2 className="size-3.5" /> Discard all
            </button>
          </div>
          {build.changes.length === 0 ? (
            <p className="px-3 py-3 text-xs leading-relaxed text-slate-400">
              {project
                ? "Move something, change a property or edit an event, and what you changed is listed here until you save."
                : "Open a project to begin."}
            </p>
          ) : (
            <ul className="max-h-72 overflow-y-auto py-1">
              {build.changes.map((change) => (
                <li key={change.text} className="flex items-start gap-2 px-3 py-1 text-xs">
                  <span
                    className={cn(
                      "mt-1.5 size-1.5 shrink-0 rounded-full",
                      change.structural && build.blocked ? "bg-amber-400" : "bg-sky-400"
                    )}
                  />
                  <span className="min-w-0 break-words font-mono text-[11px] leading-5 text-slate-300">
                    {change.text}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {build.blocked && (
            <p className="border-t border-slate-800 px-3 py-2 text-xs leading-relaxed text-amber-200">
              {STRUCTURE_OFF_REASON} Undo the changes marked in amber to save the rest.
            </p>
          )}
          {!canSaveInPlace() && project && (
            <p className="border-t border-slate-800 px-3 py-2 text-xs leading-relaxed text-slate-400">
              This browser can't write files in place: Save downloads the new file.
            </p>
          )}
        </PopoverContent>
      </Popover>
      <Link passed={save.state === "done"} />
      {hinted(save, <StepButton step={save} onClick={build.save} />)}
      <Link passed={compile.state === "done"} />
      {hinted(
        compile,
        <StepButton
          step={compile}
          onClick={
            compile.state === "running" || (compile.state === "failed" && !build.logOpen)
              ? () => build.setLogOpen(true)
              : build.compile
          }
        />
      )}
      {compile.state === "done" && project && (
        <Tip label="Download the compiled .tft" side="bottom">
          <a
            data-action="download-tft"
            href={tftUrl(project)}
            className="-ml-1 mr-1 flex size-7 items-center justify-center rounded-md text-slate-400 outline-none hover:bg-slate-800 hover:text-slate-100 focus-visible:ring-1 focus-visible:ring-sky-500"
          >
            <Download className="size-4" />
          </a>
        </Tip>
      )}
      <Link passed={upload.state === "done"} />
      {hinted(
        upload,
        <StepButton
          step={upload}
          onClick={
            upload.state === "running" || (upload.state === "failed" && !build.logOpen)
              ? () => build.setLogOpen(true)
              : build.upload
          }
        />
      )}
    </nav>
  );
};
