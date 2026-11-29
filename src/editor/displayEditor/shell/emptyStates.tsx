import React from "react";
import { Check, Copy, FolderOpen, History, LoaderCircle } from "lucide-react";
import { HMI_SERVER } from "../api";
import { canSaveInPlace } from "../projectFile";
import { NewProjectIcon, requestNewProject } from "./newProject";

const primary =
  "flex h-9 items-center gap-2 rounded-md bg-sky-500 px-4 text-[13px] font-medium text-white outline-none hover:bg-sky-400 focus-visible:ring-2 focus-visible:ring-sky-300 disabled:opacity-50";
const secondary =
  "flex h-9 items-center gap-2 rounded-md border border-slate-700 px-4 text-[13px] font-medium text-slate-200 outline-none hover:bg-slate-800 focus-visible:ring-2 focus-visible:ring-sky-400 disabled:opacity-50";

const COMMAND = "tools/nextion-hmi/hmi-server";

/** The local server isn't answering: say what it is and how to start it. */
export const NoServer = ({ onRetry }: { onRetry: () => void }) => {
  const [copied, setCopied] = React.useState(false);
  return (
    <div data-empty="server" className="flex flex-1 items-center justify-center p-8">
      <div className="w-full max-w-[520px]">
        <h1 className="text-xl font-semibold text-slate-50">Start the display server</h1>
        <p className="mt-2 text-[13px] leading-relaxed text-slate-400">
          A browser can't read a Nextion project, run the compiler or reach the display by
          itself. A small program on this computer does that for it. Start it from the firmware
          repository:
        </p>
        <div className="mt-4 flex items-center gap-2 rounded-lg border border-slate-800 bg-slate-900 py-2 pl-4 pr-2">
          <code className="min-w-0 flex-1 truncate font-mono text-[13px] text-slate-100">{COMMAND}</code>
          <button
            className="flex h-7 items-center gap-1.5 rounded-md px-2 text-xs text-slate-300 outline-none hover:bg-slate-800 focus-visible:ring-1 focus-visible:ring-sky-500"
            onClick={() =>
              navigator.clipboard?.writeText(COMMAND).then(() => {
                setCopied(true);
                setTimeout(() => setCopied(false), 1500);
              })
            }
          >
            {copied ? <Check className="size-3.5 text-emerald-400" /> : <Copy className="size-3.5" />}
            {copied ? "Copied" : "Copy"}
          </button>
        </div>
        <p className="mt-4 flex items-start gap-2 text-xs leading-5 text-slate-500">
          <LoaderCircle className="mt-[3px] size-3.5 shrink-0 animate-spin" />
          <span>
            Looking for it at <span className="font-mono text-slate-400">{HMI_SERVER}</span>. This
            page carries on by itself once it answers.
          </span>
        </p>
        <button className={`${secondary} mt-5`} onClick={onRetry}>
          Check now
        </button>
      </div>
    </div>
  );
};

type NoProjectProps = {
  recent: FileSystemFileHandle | null;
  busy: boolean;
  onOpen: () => void;
  onReopen: (handle: FileSystemFileHandle) => void;
};

/** Nothing is open: one sentence on what this is, and the way in. */
export const NoProject = ({ recent, busy, onOpen, onReopen }: NoProjectProps) => (
  <div data-empty="project" className="flex flex-1 items-center justify-center p-8">
    <div className="w-full max-w-[520px]">
      <h1 className="text-xl font-semibold text-slate-50">Open a Nextion project</h1>
      <p className="mt-2 text-[13px] leading-relaxed text-slate-400">
        Lay out the pages of a .HMI file, write what happens on touch, then compile it and send
        it to the display. The steps along the top show how far the project has got.
      </p>
      <div className="mt-5 flex flex-wrap items-center gap-2">
        <button className={primary} disabled={busy} onClick={onOpen} data-action="open">
          {busy ? <LoaderCircle className="size-4 animate-spin" /> : <FolderOpen className="size-4" />}
          Open a .HMI file…
        </button>
        <button className={secondary} disabled={busy} onClick={requestNewProject} data-action="new-project">
          <NewProjectIcon className="size-4 text-slate-400" /> New project…
        </button>
        {recent && (
          <button className={secondary} disabled={busy} onClick={() => onReopen(recent)} data-action="reopen">
            <History className="size-4 text-slate-400" /> Reopen {recent.name}
          </button>
        )}
      </div>
      <p className="mt-3 text-xs text-slate-500">Or drop the file anywhere on this window.</p>
      <ul className="mt-6 space-y-1.5 border-t border-slate-800 pt-4 text-xs leading-relaxed text-slate-400">
        <li>
          Saving writes back into the file you opened. Before each save the previous version is
          copied to <span className="font-mono text-slate-300">~/.local/share/nextion-hmi/backups</span>.
        </li>
        <li>Close the project in Nextion Editor first; two editors on one file overwrite each other.</li>
        {!canSaveInPlace() && (
          <li data-note="no-save-in-place" className="text-amber-200">
            This browser can't write files in place, so Save downloads the new file and you
            replace yours with it. Chrome and Edge save straight into the file.
          </li>
        )}
      </ul>
    </div>
  </div>
);
