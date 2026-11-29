// Pages that are kept alike: the firmware uses one table of component ids for
// several pages, so those pages must hold the same component under the same
// name at each of those ids. This view says which pages those are, shows that
// they still are alike, and what differs where they are not.

import React from "react";
import { Check, CopyCheck, Equal, TriangleAlert, Unlink } from "lucide-react";
import { cn } from "@/lib/utils";
import type { DisplayPage, DisplayProject } from "../../api";
import type { Doc } from "../../document";
import { headingClass, Hint, TooltipProvider } from "../../inspector/ui";
import { componentName } from "../../model";
import type { FontProvider, PictureImages } from "../../render";
import { PageThumb } from "../../shell/pageThumb";
import { TypeIcon } from "../../shell/typeIcon";
import { layoutsOf, layoutStatus, setLayout, SharedSlot, suggestLayouts, syncLayout } from "../layout";
import { BlockError, Layout } from "../types";
import { Choice } from "./fields";

type Props = {
  project: DisplayProject;
  doc: Doc;
  /** The pages as they are to be drawn. */
  drawn: DisplayPage[];
  images: PictureImages;
  fontProvider?: FontProvider;
  onApply: (doc: Doc) => void;
  onNotice: (notice: { text: string; error: boolean }) => void;
  onShowPage: (pageIndex: number) => void;
  onShowComponent: (pageIndex: number, componentIndex: number) => void;
};

const button =
  "flex h-7 shrink-0 items-center gap-1.5 rounded-md border border-slate-700 px-2 text-xs text-slate-200 outline-none hover:bg-slate-800 focus-visible:ring-1 focus-visible:ring-sky-500 disabled:opacity-50";
const primary =
  "flex h-8 shrink-0 items-center gap-1.5 rounded-md bg-sky-500 px-3 text-[13px] font-medium text-white outline-none hover:bg-sky-400 focus-visible:ring-2 focus-visible:ring-sky-300";

const list = (names: string[]) =>
  names.length <= 1 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;

const STATE: Record<SharedSlot["state"], { label: string; className: string }> = {
  same: { label: "alike", className: "text-emerald-300" },
  differs: { label: "differs", className: "text-amber-300" },
  misplaced: { label: "other id", className: "text-red-300" },
  missing: { label: "missing", className: "text-red-300" },
};

/** A name for a new layout that no layout has. */
const freeLayoutName = (taken: string[]) => {
  if (!taken.includes("shared")) return "shared";
  for (let n = 2; ; n++) if (!taken.includes(`shared${n}`)) return `shared${n}`;
};

const Pages = ({ names, doc, drawn, project, images, fontProvider, onShowPage }: Pick<Props, "doc" | "drawn" | "project" | "images" | "fontProvider" | "onShowPage"> & { names: string[] }) => (
  <div className="flex flex-wrap gap-3">
    {names.map((name) => {
      const index = doc.pages.findIndex((page) => page.name === name);
      if (index < 0) {
        return (
          <span key={name} className="flex h-[68px] w-[120px] items-center justify-center rounded-md border border-dashed border-red-400/50 text-xs text-red-300">
            {name} is gone
          </span>
        );
      }
      return (
        <button
          key={name}
          type="button"
          data-layout-page={name}
          onClick={() => onShowPage(index)}
          className="group flex flex-col gap-1 rounded-md text-left outline-none focus-visible:ring-1 focus-visible:ring-sky-500"
        >
          <PageThumb project={project} page={drawn[index] ?? doc.pages[index]} images={images} fontProvider={fontProvider} width={120} />
          <span className="text-xs text-slate-300 group-hover:text-sky-300">
            {name} <span className="text-slate-500">page {index}</span>
          </span>
        </button>
      );
    })}
  </div>
);

export const LayoutsView = ({ project, doc, drawn, images, fontProvider, onApply, onNotice, onShowPage, onShowComponent }: Props) => {
  const layouts = layoutsOf(doc);
  const suggested = React.useMemo(() => suggestLayouts(doc), [doc]);
  // Which page a layout is brought back in line from, per layout.
  const [sources, setSources] = React.useState<Record<string, string>>({});
  const [onlyDiffering, setOnlyDiffering] = React.useState(false);

  const run = (change: () => Doc) => {
    try {
      const next = change();
      if (next !== doc) onApply(next);
    } catch (error) {
      if (!(error instanceof BlockError)) throw error;
      onNotice({ text: error.message, error: true });
    }
  };
  const record = (layout: Layout) =>
    run(() => {
      const name = freeLayoutName(layouts.map((entry) => entry.name));
      return setLayout(doc, name, { ...layout, name });
    });

  const pageShared = { doc, drawn, project, images, fontProvider, onShowPage };

  return (
    <TooltipProvider delayDuration={350} skipDelayDuration={200}>
      <section data-view="layouts" className="flex min-h-0 flex-1 flex-col overflow-y-auto rounded-lg border border-slate-800 bg-slate-900 p-5">
        <header className="max-w-2xl shrink-0">
          <h1 className="text-base font-semibold text-slate-50">Shared layout</h1>
          <p className="mt-1 text-[13px] leading-relaxed text-slate-400">
            Firmware often uses one table of component ids for several pages: touch id 14 means the same control on each
            of them. Those pages then have to hold the same component, under the same name, at every one of those ids.
            Say here which pages belong together, and the editor keeps them alike: an edit of a shared component on one
            page goes to the others in the same step, and anything that drifts apart is listed.
          </p>
        </header>

        {suggested.map((layout) => (
          <div key={layout.pages.join("/")} data-layout-suggestion className="mt-5 max-w-3xl rounded-lg border border-sky-500/30 bg-sky-500/10 p-3">
            <p className="text-[13px] leading-relaxed text-sky-50">
              <span className="font-medium">{list(layout.pages)}</span> already hold{" "}
              <span className="font-medium">{layout.shared.length} components</span> under the same name at the same id.
            </p>
            <div className="mt-3">
              <Pages names={layout.pages} {...pageShared} />
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-3">
              <button type="button" data-action="keep-alike" className={primary} onClick={() => record(layout)}>
                <CopyCheck className="size-4" /> Keep them alike
              </button>
              <span className="min-w-0 flex-1 text-xs leading-relaxed text-sky-100/80">
                Nothing on the pages changes: what differs between them today
                {Object.keys(layout.vary ?? {}).length > 0 ? ` (in ${Object.keys(layout.vary ?? {}).length} of the components)` : ""} is written down as allowed to differ.
              </span>
            </div>
          </div>
        ))}

        {layouts.length === 0 && suggested.length === 0 && (
          <div data-layouts-empty className="mt-6 max-w-2xl rounded-lg border border-dashed border-slate-700 p-4">
            <p className="text-[13px] font-medium text-slate-200">No pages share a layout yet.</p>
            <p className="mt-1 text-xs leading-relaxed text-slate-400">
              The editor offers one as soon as two pages hold eight or more components under the same name at the same
              id. The quickest way there: duplicate a page (its menu in the page list). The copy starts with every
              component at the same id.
            </p>
          </div>
        )}

        {layouts.map((layout) => {
          const status = layoutStatus(doc, layout);
          const off = status.slots.filter((slot) => slot.state !== "same");
          const source = sources[layout.name] ?? layout.pages[0];
          const first = doc.pages.find((page) => page.name === layout.pages[0]);
          const firstIndex = first ? doc.pages.indexOf(first) : -1;
          const slots = onlyDiffering ? off : status.slots;
          return (
            <div key={layout.name} data-layout={layout.name} className="mt-6 max-w-4xl">
              <div className="flex flex-wrap items-center gap-3">
                <h2 className="text-[13px] font-semibold text-slate-100">
                  {list(layout.pages)} <span className="font-normal text-slate-500">are kept alike</span>
                </h2>
                {status.ok ? (
                  <span data-layout-state="ok" className="flex h-5 items-center gap-1 rounded-full border border-emerald-400/30 bg-emerald-400/10 px-1.5 text-[11px] text-emerald-200">
                    <Check className="size-3" /> {layout.shared.length} components alike
                  </span>
                ) : (
                  <span data-layout-state="differs" className="flex h-5 items-center gap-1 rounded-full border border-amber-400/40 bg-amber-400/10 px-1.5 text-[11px] text-amber-200">
                    <TriangleAlert className="size-3" /> {off.length} of {layout.shared.length} differ
                  </span>
                )}
                <span className="flex-1" />
                <Hint side="top" content="Forget that these pages belong together. The pages stay exactly as they are.">
                  <button type="button" data-action="forget-layout" className={button} onClick={() => run(() => setLayout(doc, layout.name, null))}>
                    <Unlink className="size-3.5" /> Stop keeping them alike
                  </button>
                </Hint>
              </div>
              <div className="mt-3">
                <Pages names={layout.pages} {...pageShared} />
              </div>
              {status.missingPages.length > 0 && (
                <p className="mt-2 text-xs text-red-300">
                  {list(status.missingPages)} {status.missingPages.length === 1 ? "is" : "are"} no longer in the project.
                </p>
              )}

              {!status.ok && (
                <div data-layout-sync className="mt-3 flex flex-wrap items-center gap-2 rounded-md border border-amber-400/30 bg-amber-400/10 px-3 py-2">
                  <span className="text-xs leading-relaxed text-amber-100">
                    {off.length} shared component{off.length === 1 ? " is" : "s are"} no longer the same on every page. Make
                    them alike again, taking them from
                  </span>
                  <span className="w-36">
                    <Choice
                      value={source}
                      ariaLabel="The page to take them from"
                      choices={layout.pages.map((name) => ({ value: name, label: name }))}
                      onChange={(name) => setSources((previous) => ({ ...previous, [layout.name]: String(name) }))}
                    />
                  </span>
                  <button
                    type="button"
                    data-action="sync-layout"
                    className={cn(button, "border-amber-300/40 text-amber-50 hover:bg-amber-400/15")}
                    onClick={() => run(() => syncLayout(doc, layout.name, source, off.filter((slot) => slot.state === "differs").map((slot) => slot.name)))}
                  >
                    <Equal className="size-3.5" /> Make alike
                  </button>
                </div>
              )}

              <div className="mt-3 flex items-center justify-between">
                <span className={headingClass}>The shared components</span>
                {off.length > 0 && (
                  <label className="flex cursor-pointer items-center gap-1.5 text-xs text-slate-400">
                    <input type="checkbox" className="size-3.5 accent-sky-500" checked={onlyDiffering} onChange={() => setOnlyDiffering(!onlyDiffering)} />
                    Only what differs
                  </label>
                )}
              </div>
              <div className="mt-1.5 overflow-hidden rounded-md border border-slate-800">
                <div className="grid grid-cols-[44px_minmax(0,150px)_70px_minmax(0,1fr)] gap-x-3 border-b border-slate-800 bg-slate-950/50 px-3 py-1.5 text-[11px] uppercase tracking-wide text-slate-500">
                  <span>Id</span>
                  <span>Name</span>
                  <span>State</span>
                  <span>May differ in · differs in</span>
                </div>
                <ul>
                  {slots.map((slot) => {
                    const component = first && slot.id !== null ? first.components[slot.id] : undefined;
                    const vary = layout.vary?.[slot.name] ?? [];
                    return (
                      <li
                        key={slot.name}
                        data-layout-slot={slot.name}
                        data-slot-state={slot.state}
                        className="grid grid-cols-[44px_minmax(0,150px)_70px_minmax(0,1fr)] items-baseline gap-x-3 border-b border-slate-800/60 px-3 py-1 text-xs last:border-b-0"
                      >
                        <span className="tabular-nums text-slate-400">{slot.id ?? "?"}</span>
                        <button
                          type="button"
                          disabled={slot.id === null || firstIndex < 0}
                          onClick={() => slot.id !== null && firstIndex >= 0 && onShowComponent(firstIndex, slot.id)}
                          className="flex min-w-0 items-center gap-1.5 rounded text-left outline-none hover:text-sky-300 focus-visible:ring-1 focus-visible:ring-sky-500"
                        >
                          {component && <TypeIcon type={component.type} className="size-3.5 shrink-0 text-slate-500" />}
                          <span className="truncate font-mono text-slate-200">{component ? componentName(component) : slot.name}</span>
                        </button>
                        <span className={STATE[slot.state].className}>{STATE[slot.state].label}</span>
                        <span className="min-w-0 text-slate-400">
                          {vary.length > 0 && (
                            <span className="text-slate-500">
                              each page's own: <span className="font-mono">{vary.join(", ")}</span>
                            </span>
                          )}
                          {slot.differences.map((difference) => (
                            <span key={difference} className="block text-amber-200">
                              {difference}
                            </span>
                          ))}
                          {slot.state === "differs" && (
                            <button
                              type="button"
                              data-action="sync-slot"
                              className="mt-0.5 rounded text-sky-400 underline-offset-2 outline-none hover:underline focus-visible:ring-1 focus-visible:ring-sky-500"
                              onClick={() => run(() => syncLayout(doc, layout.name, source, [slot.name]))}
                            >
                              Take it from {source}
                            </button>
                          )}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </div>
            </div>
          );
        })}
      </section>
    </TooltipProvider>
  );
};
