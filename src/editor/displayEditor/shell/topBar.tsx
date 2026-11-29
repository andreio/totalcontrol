import {
  ChevronDown,
  CircleHelp,
  FolderOpen,
  History,
  MonitorSmartphone,
  Redo2,
  RefreshCw,
  Search,
  Terminal,
  Undo2,
} from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Kbd, Tip } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { DisplayProject } from "../api";
import { Structure } from "./actions";
import { keysFor } from "./keys";
import { DeviceSettingsIcon, NewProjectIcon, requestDeviceSettings, requestNewProject } from "./newProject";
import { Pipeline } from "./pipeline";
import { Step } from "./pipelineSteps";
import { Build } from "./useBuild";

type Props = {
  project: DisplayProject | null;
  /** The file opened last time, offered again. */
  recent: FileSystemFileHandle | null;
  build: Build;
  steps: Step[];
  structure: Structure;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onRevert: () => void;
  onPalette: () => void;
  onShortcuts: () => void;
};

const iconButton =
  "flex size-8 items-center justify-center rounded-md text-slate-300 outline-none hover:bg-slate-800 hover:text-slate-50 focus-visible:ring-1 focus-visible:ring-sky-500 disabled:pointer-events-none disabled:text-slate-600";

/** The project and its undo on the left, the way to the display in the middle. */
export const TopBar = ({
  project,
  recent,
  build,
  steps,
  structure,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onRevert,
  onPalette,
  onShortcuts,
}: Props) => {
  const busy = build.busy !== null;
  const jobFailed = build.job !== null && !build.job.running && build.job.ok === false;
  return (
    <header
      data-top-bar
      className="grid h-14 shrink-0 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-4 border-b border-slate-800 bg-slate-950 px-3"
    >
      <div className="flex min-w-0 items-center gap-1">
        <DropdownMenu>
          <DropdownMenuTrigger
            data-project-menu
            className="flex h-10 min-w-0 max-w-[260px] items-center gap-2.5 rounded-lg pl-1.5 pr-2 text-left outline-none hover:bg-slate-900 focus-visible:ring-1 focus-visible:ring-sky-500 data-[state=open]:bg-slate-900"
          >
            <span className="flex size-7 shrink-0 items-center justify-center rounded-md bg-slate-800 text-sky-300">
              <MonitorSmartphone className="size-4" />
            </span>
            <span className="flex min-w-0 flex-col">
              <span className="truncate text-[13px] font-medium leading-4 text-slate-100">
                {project ? project.name : "Display"}
              </span>
              <span className="truncate text-[11px] leading-[14px] text-slate-500">
                {project
                  ? `${project.width} × ${project.height} · ${project.model.replace(/\s*\(.*\)$/, "")}`
                  : "No project open"}
              </span>
            </span>
            <ChevronDown className="size-3.5 shrink-0 text-slate-500" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-64">
            <DropdownMenuItem disabled={busy} onSelect={build.openFile}>
              <FolderOpen /> Open a .HMI file…
            </DropdownMenuItem>
            <DropdownMenuItem disabled={busy} data-action="new-project" onSelect={() => setTimeout(requestNewProject, 0)}>
              <NewProjectIcon /> New project…
            </DropdownMenuItem>
            {project && build.handle && (
              <DropdownMenuItem disabled={busy} onSelect={() => build.reopen(build.handle!)}>
                <RefreshCw /> Reload {project.name} from disk
              </DropdownMenuItem>
            )}
            {!project && recent && (
              <DropdownMenuItem disabled={busy} onSelect={() => build.reopen(recent)}>
                <History /> Reopen {recent.name}
              </DropdownMenuItem>
            )}
            {project && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem disabled={busy} data-action="device-settings" onSelect={() => setTimeout(requestDeviceSettings, 0)}>
                  <DeviceSettingsIcon /> Device settings…
                </DropdownMenuItem>
                <DropdownMenuLabel className="normal-case tracking-normal text-slate-400">
                  {project.model}
                  <br />
                  Saved by Nextion Editor 1.{project.editorVersion}
                </DropdownMenuLabel>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
        <span className="mx-1 h-5 w-px shrink-0 bg-slate-800" />
        <Tip label="Undo" keys={keysFor("⌘Z")} side="bottom">
          <span className="flex">
            <button aria-label="Undo" data-action="undo" className={iconButton} disabled={!canUndo} onClick={onUndo}>
              <Undo2 className="size-4" />
            </button>
          </span>
        </Tip>
        <Tip label="Redo" keys={keysFor("⌘⇧Z")} side="bottom">
          <span className="flex">
            <button aria-label="Redo" data-action="redo" className={iconButton} disabled={!canRedo} onClick={onRedo}>
              <Redo2 className="size-4" />
            </button>
          </span>
        </Tip>
      </div>

      <Pipeline steps={steps} project={project} build={build} onRevert={onRevert} />

      <div className="flex min-w-0 items-center justify-end gap-1">
        {structure === "preview" && (
          <Tip
            side="bottom"
            label="Adding, deleting and reordering work here from a stand-in catalog, but this hmi-server can't save them yet."
          >
            <span
              data-structure-preview
              className="mr-1 shrink-0 rounded-md border border-amber-400/30 bg-amber-400/5 px-1.5 py-0.5 text-[11px] text-amber-200"
            >
              Structure preview
            </span>
          </Tip>
        )}
        <Tip label={build.logOpen ? "Hide the build log" : "Show the build log"} side="bottom">
          <button
            aria-label="Build log"
            data-action="toggle-log"
            aria-pressed={build.logOpen}
            onClick={() => build.setLogOpen(!build.logOpen)}
            className={cn(iconButton, "relative", build.logOpen && "bg-slate-800 text-slate-50")}
          >
            <Terminal className="size-4" />
            {jobFailed && <span className="absolute right-1.5 top-1.5 size-1.5 rounded-full bg-red-400" />}
          </button>
        </Tip>
        <button
          data-action="palette"
          onClick={onPalette}
          className="flex h-8 w-44 items-center gap-2 rounded-md border border-slate-800 bg-slate-900 px-2 text-xs text-slate-400 outline-none hover:border-slate-700 hover:text-slate-200 focus-visible:border-sky-500"
        >
          <Search className="size-3.5" />
          <span className="flex-1 text-left">Find anything</span>
          <Kbd>{keysFor("⌘K")}</Kbd>
        </button>
        <Tip label="Shortcuts" keys="?" side="bottom">
          <button aria-label="Shortcuts" data-action="shortcuts" className={iconButton} onClick={onShortcuts}>
            <CircleHelp className="size-4" />
          </button>
        </Tip>
      </div>
    </header>
  );
};
