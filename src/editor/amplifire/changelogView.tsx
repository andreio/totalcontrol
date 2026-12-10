// The changelog on the About page (src/amplifire/changelog.ts): the newest version open, its new things
// each in a box of its own (the name strong, a short sentence), its fixes a quiet list under them; the
// older versions a line each (version, date, what it was about), opened by a click. The editor's own
// type scale and colours: block headings 17-20 px, group labels 11 px slate, the boxes of the views.

import React from "react";
import { ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { CHANGELOG, dateText, grouped, type Change, type ChangeKind, type Release } from "@/amplifire/changelog";
import { NAM_VERSION } from "@/amplifire/firmwareManifest";

/** Unreleased, or the day it came out, and whether the Firmware tab offers it. */
function Status({ release }: { release: Release }) {
  if (release.unreleased) return <span className="text-[12px] text-amber-300">Unreleased</span>;
  return (
    <span className="flex items-baseline gap-2 text-[12px] text-slate-500">
      {release.date && <span className="tabular-nums">{dateText(release.date)}</span>}
      {release.version === NAM_VERSION && <span className="text-sky-300">Available</span>}
    </span>
  );
}

function GroupHeading({ kind, heading }: { kind: ChangeKind; heading: string }) {
  return (
    <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
      <span className={cn("size-1.5 rounded-full", kind === "feature" ? "bg-sky-400" : "bg-slate-600")} />
      {heading}
    </div>
  );
}

/** The new things: each its own box, the name strong. */
function NewList({ changes }: { changes: Change[] }) {
  return (
    <ul className="grid gap-2 sm:grid-cols-2">
      {changes.map((c) => (
        <li key={c.title} className="flex flex-col gap-0.5 rounded-md border border-slate-800 bg-slate-900 px-3 py-2">
          <span className="text-[13px] font-semibold text-slate-100">{c.title}</span>
          <span className="text-[12px] leading-snug text-slate-400">{c.text}</span>
        </li>
      ))}
    </ul>
  );
}

/** The fixes and the smaller additions: a plain list. */
function FixedList({ changes }: { changes: Change[] }) {
  return (
    <ul className="flex max-w-[80ch] flex-col gap-1.5 text-[12px] leading-snug text-slate-400">
      {changes.map((c) => (
        <li key={c.title} className="flex gap-2">
          <span className="mt-[6px] size-1 shrink-0 rounded-full bg-slate-600" />
          <span>
            <span className="text-slate-300">{c.title}.</span> {c.text}
          </span>
        </li>
      ))}
    </ul>
  );
}

function Groups({ release }: { release: Release }) {
  return (
    <>
      {grouped(release).map((g) => (
        <div key={g.kind} className="flex flex-col gap-2">
          <GroupHeading kind={g.kind} heading={g.heading} />
          {g.kind === "feature" ? <NewList changes={g.changes} /> : <FixedList changes={g.changes} />}
        </div>
      ))}
    </>
  );
}

/** The newest version, open. */
function Latest({ release }: { release: Release }) {
  return (
    <article aria-label={`Version ${release.version}`} className="flex flex-col gap-4 rounded-md border border-slate-800 bg-slate-950/40 p-4">
      <header className="flex flex-col gap-1">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <h4 className="text-[20px] font-semibold tabular-nums text-slate-100">{release.version}</h4>
          <Status release={release} />
        </div>
        <p className="max-w-[70ch] text-[13px] leading-relaxed text-slate-300">{release.summary}</p>
      </header>
      <Groups release={release} />
    </article>
  );
}

/** An older version: a line, opened by a click. */
function Older({ release }: { release: Release }) {
  const [open, setOpen] = React.useState(false);
  return (
    <Collapsible open={open} onOpenChange={setOpen} className="border-t border-slate-800 first:border-0">
      <CollapsibleTrigger className="flex w-full items-center gap-2 rounded py-2 text-left hover:text-slate-100 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-sky-500">
        <ChevronRight className={cn("size-4 shrink-0 text-slate-500 transition-transform", open && "rotate-90")} />
        <span className="w-12 shrink-0 text-[14px] font-semibold tabular-nums text-slate-200">{release.version}</span>
        <span className="hidden shrink-0 sm:block">
          <Status release={release} />
        </span>
        <span className="min-w-0 truncate text-[12px] text-slate-400">{release.summary}</span>
      </CollapsibleTrigger>
      <CollapsibleContent className="flex flex-col gap-3 pb-3 pl-6 pt-1">
        <span className="sm:hidden">
          <Status release={release} />
        </span>
        <Groups release={release} />
      </CollapsibleContent>
    </Collapsible>
  );
}

export function ChangelogView() {
  const [latest, ...older] = CHANGELOG;
  return (
    <div className="flex flex-col gap-3">
      <p className="text-[12px] text-slate-500">Firmware offered in the Firmware tab: {NAM_VERSION}.</p>
      {latest && <Latest release={latest} />}
      {older.length > 0 && (
        <div className="flex flex-col">
          {older.map((r) => (
            <Older key={r.version} release={r} />
          ))}
        </div>
      )}
    </div>
  );
}
