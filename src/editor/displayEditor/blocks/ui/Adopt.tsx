// Turning what is on a page into blocks, and the small cards that tell where
// a page or a component stands with blocks: the list of what was found on a
// page ("Find blocks on this page"), the offer for a selected component, the
// note on a part of a block, and the page's own summary.

import React from "react";
import { ArrowLeft, Blocks, Check, ChevronDown, Sparkles, TriangleAlert, X } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import type { DisplayPage, DisplayProject } from "../../api";
import { boundsOf } from "../../canvas/geometry";
import type { Doc } from "../../document";
import { headingClass, Hint } from "../../inspector/ui";
import { componentName, isVisual, Rect, rectOf } from "../../model";
import { drawPage, FontProvider, PictureImages } from "../../render";
import { adoptBlink, adoptBlock, PageSuggestions, suggestBlocks, Suggestion, wrapSpec } from "../adopt";
import type { BlockKind } from "../art/types";
import { regenerateBlink } from "../blocks";
import { layoutOfPage } from "../layout";
import { instancesOf } from "../plan";
import { readPageBlocks } from "../storage";
import { StatusPill } from "./BlockInspector";
import { KindIcon } from "./kindIcon";
import { KIND_NAMES } from "./ops";
import { litPage } from "./preview";
import type { BlockTools } from "./useBlockTools";

const primary =
  "flex h-8 items-center justify-center gap-1.5 rounded-md bg-sky-500 px-3 text-[13px] font-medium text-white outline-none hover:bg-sky-400 focus-visible:ring-2 focus-visible:ring-sky-300 disabled:bg-slate-800 disabled:text-slate-500";
const secondary =
  "flex h-7 items-center gap-1.5 rounded-md border border-slate-700 px-2 text-xs text-slate-200 outline-none hover:bg-slate-800 focus-visible:ring-1 focus-visible:ring-sky-500 disabled:opacity-50";
const linkButton =
  "rounded text-sky-400 underline-offset-2 outline-none hover:underline focus-visible:ring-1 focus-visible:ring-sky-500";
const quiet = "text-xs leading-relaxed text-slate-400";

const count = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** "r0 … r8" */
const copiesOf = (suggestion: Suggestion) => {
  const names = instancesOf(suggestion.spec).map((instance) => instance.name);
  return names.length <= 2 ? names.join(", ") : `${names[0]} … ${names[names.length - 1]}`;
};

const indexesOf = (page: DisplayPage, names: string[]) => {
  const wanted = new Set(names);
  return page.components.map((c, index) => (index > 0 && wanted.has(componentName(c)) ? index : -1)).filter((index) => index > 0);
};

/** A piece of a drawing of the page, no larger than the room given. */
const Crop = ({ source, rect, maxW, maxH }: { source: HTMLCanvasElement | null; rect: Rect; maxW: number; maxH: number }) => {
  const ref = React.useRef<HTMLCanvasElement>(null);
  const scale = Math.min(1, maxW / rect.w, maxH / rect.h);
  const w = Math.max(1, Math.round(rect.w * scale));
  const h = Math.max(1, Math.round(rect.h * scale));
  React.useEffect(() => {
    const context = ref.current?.getContext("2d");
    if (!context || !source) return;
    context.clearRect(0, 0, w, h);
    context.imageSmoothingQuality = "high";
    context.drawImage(source, rect.x, rect.y, rect.w, rect.h, 0, 0, w, h);
  }, [source, rect.x, rect.y, rect.w, rect.h, w, h]);
  return <canvas ref={ref} width={w} height={h} className="rounded-[3px] ring-1 ring-slate-700" style={{ width: w, height: h }} />;
};

type FindProps = {
  project: DisplayProject;
  doc: Doc;
  page: DisplayPage;
  pageIndex: number;
  tools: BlockTools;
  images: PictureImages;
  fontProvider?: FontProvider;
  onClose: () => void;
};

/**
 * "Find blocks on this page": the components that already work like blocks,
 * to look through and accept. Accepting records what they are and changes
 * nothing else.
 */
export const FindBlocksPanel = ({ project, doc, page, pageIndex, tools, images, fontProvider, onClose }: FindProps) => {
  const { ctx, firmware } = tools;
  const found = React.useMemo<PageSuggestions>(() => suggestBlocks(doc, pageIndex, firmware), [doc, pageIndex, firmware]);
  const [skipped, setSkipped] = React.useState<ReadonlySet<string>>(new Set());
  const [skipBlink, setSkipBlink] = React.useState(false);
  const [done, setDone] = React.useState<{ blocks: number; blink: boolean } | null>(null);

  // The page as it is, and with everything found shown lit: each row is a piece of these.
  const [normal, lit] = React.useMemo(() => {
    const draw = (shown: DisplayPage, pressed: number[]) => {
      const canvas = document.createElement("canvas");
      canvas.width = project.width;
      canvas.height = project.height;
      const context = canvas.getContext("2d");
      if (context) drawPage(context, shown, project.width, project.height, images, project.fonts, { fontProvider, pressed, hints: false });
      return canvas;
    };
    const other = ctx ? litPage(page, "all", ctx, found.blocks.map((suggestion) => suggestion.spec)) : { page, pressed: [] };
    return [draw(page, []), draw(other.page, other.pressed)];
  }, [page, project.width, project.height, project.fonts, images, fontProvider, ctx, found]);

  const chosen = found.blocks.filter((suggestion) => !skipped.has(suggestion.spec.name));
  const withBlink = found.blink !== null && !skipBlink;
  const nothing = found.blocks.length === 0 && found.blink === null;
  const already = readPageBlocks(page).blocks.length;

  const accept = () => {
    const ok = tools.apply(
      (current) => {
        let next = current;
        for (const suggestion of chosen) next = adoptBlock(next, pageIndex, suggestion.spec);
        if (withBlink && found.blink) next = adoptBlink(next, pageIndex, found.blink.engine);
        return next;
      },
      { select: null }
    );
    if (ok) setDone({ blocks: chosen.length, blink: withBlink });
  };

  return (
    <div data-find-blocks className="flex min-h-0 flex-1 flex-col">
      <header className="flex shrink-0 items-start gap-2 border-b border-slate-800 p-3">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-sky-500/15 text-sky-300">
          <Sparkles className="size-4" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="text-[13px] font-medium leading-tight text-slate-100">Blocks found on {page.name}</h2>
          <p className="mt-0.5 text-xs leading-snug text-slate-400">
            Components that already work like a button, a toggle or a tile.
          </p>
        </div>
        <button
          type="button"
          aria-label="Close"
          data-action="close-find"
          onClick={onClose}
          className="rounded-md p-1 text-slate-400 outline-none hover:bg-slate-800 hover:text-slate-100 focus-visible:ring-1 focus-visible:ring-sky-500"
        >
          <X className="size-4" />
        </button>
      </header>

      {done ? (
        <div data-find-done className="flex flex-1 flex-col items-start gap-3 p-4">
          <span className="flex size-9 items-center justify-center rounded-full bg-emerald-400/15 text-emerald-300">
            <Check className="size-5" />
          </span>
          <p className="text-[13px] font-medium text-slate-100">
            {count(done.blocks, "block")} recorded{done.blink ? ", and the page's blink" : ""}.
          </p>
          <p className={quiet}>
            Nothing on the page changed: every component, id, name, picture and line of your code is as it was. The
            blocks are a few comment lines in the page's first event, which Nextion Editor keeps and the display never sees.
          </p>
          <p className={quiet}>
            Select one on the page to see what the firmware uses of it, or to let the editor draw it. Undo takes all of
            them back in one step.
          </p>
          <button type="button" className={primary} onClick={onClose}>
            Done
          </button>
        </div>
      ) : nothing ? (
        <div data-find-empty className="flex flex-1 flex-col gap-2 p-4">
          <p className="text-[13px] font-medium text-slate-100">
            {already > 0 ? "Everything here that works like a block already is one." : "Nothing here works like a block yet."}
          </p>
          <p className={quiet}>
            A block is found by what a component does: a crop or picture that switches its picture when touched is a
            button, one that reports its touch and is lit from outside is a toggle, a text the firmware fills is a tile.
            Plain texts and pictures are left alone.
          </p>
          <p className={quiet}>New blocks come from Insert, above the page.</p>
        </div>
      ) : (
        <>
          <p className="shrink-0 border-b border-slate-800 bg-slate-950/40 px-3 py-2 text-xs leading-relaxed text-slate-300">
            <span className="font-medium text-slate-100">Accepting changes nothing on the page.</span> No id, no name,
            no picture and no line of code moves; the editor only writes down what these are.
          </p>
          <ul className="min-h-0 flex-1 overflow-y-auto p-1.5">
            {found.blocks.map((suggestion) => {
              const { spec } = suggestion;
              const on = !skipped.has(spec.name);
              const indexes = indexesOf(page, suggestion.components);
              const firstNames = new Set(Object.values(instancesOf(spec)[0]?.parts ?? {}));
              const rect = boundsOf(
                page.components.filter((c, index) => index > 0 && firstNames.has(componentName(c)) && isVisual(c)).map(rectOf)
              );
              return (
                <li key={spec.name}>
                  <div
                    data-suggestion={spec.name}
                    data-kind={spec.kind}
                    role="button"
                    tabIndex={0}
                    onClick={() => tools.select(indexes.filter((index) => isVisual(page.components[index])))}
                    onKeyDown={(event) => event.key === "Enter" && tools.select(indexes)}
                    className={cn(
                      "flex cursor-default items-start gap-2 rounded-md p-1.5 outline-none hover:bg-slate-800 focus-visible:ring-1 focus-visible:ring-sky-500",
                      !on && "opacity-50"
                    )}
                  >
                    <input
                      type="checkbox"
                      aria-label={`Make ${spec.name} a block`}
                      checked={on}
                      onClick={(event) => event.stopPropagation()}
                      onChange={() =>
                        setSkipped((previous) => {
                          const next = new Set(previous);
                          if (on) next.add(spec.name);
                          else next.delete(spec.name);
                          return next;
                        })
                      }
                      className="mt-1 size-3.5 shrink-0 accent-sky-500"
                    />
                    <div className="flex w-[108px] shrink-0 items-center justify-center gap-1 rounded-md bg-slate-950/60 p-1">
                      {rect && <Crop source={normal} rect={rect} maxW={50} maxH={36} />}
                      {rect && <Crop source={lit} rect={rect} maxW={50} maxH={36} />}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="flex items-center gap-1.5">
                        <KindIcon kind={spec.kind} repeated={Boolean(spec.repeat)} className="size-3.5 shrink-0 text-sky-300" />
                        <span className="truncate font-mono text-xs text-slate-100">{spec.name}</span>
                        <span className="shrink-0 text-xs text-slate-400">
                          {KIND_NAMES[spec.kind].toLowerCase()}
                          {spec.repeat ? ` × ${spec.repeat.count}` : ""}
                        </span>
                        {suggestion.confidence === "likely" && (
                          <Hint side="top" content="Inferred from how it is named and used, not from its own code. Look at it before accepting.">
                            <span className="shrink-0 rounded-full border border-amber-400/40 px-1.5 text-[10px] leading-4 text-amber-200">likely</span>
                          </Hint>
                        )}
                      </p>
                      <p className="mt-0.5 text-[11px] leading-snug text-slate-400">
                        {spec.repeat ? `${copiesOf(suggestion)}. ` : ""}
                        {suggestion.why.replace(/^./, (c) => c.toUpperCase())}
                        {/[.!?]$/.test(suggestion.why) ? "" : "."}
                      </p>
                    </div>
                  </div>
                </li>
              );
            })}
            {found.blink && (
              <li>
                <label data-suggestion-blink className={cn("flex cursor-default items-start gap-2 rounded-md p-1.5 hover:bg-slate-800", skipBlink && "opacity-50")}>
                  <input type="checkbox" checked={!skipBlink} onChange={() => setSkipBlink(!skipBlink)} className="mt-1 size-3.5 shrink-0 accent-sky-500" />
                  <div className="min-w-0 flex-1">
                    <p className="text-xs text-slate-100">
                      Blink <span className="font-mono text-slate-300">{found.blink.engine.timer}</span>
                    </p>
                    <p className="mt-0.5 text-[11px] leading-snug text-slate-400">
                      Fades {count(found.blink.targets.length, "thing")} by the bits of{" "}
                      <span className="font-mono text-slate-300">{found.blink.engine.mask}.val</span>.{" "}
                      {found.blink.equivalent
                        ? "Its code is, line for line, what the editor would write, so from now on it follows the blocks by itself."
                        : "Its code is kept as your own and never rewritten."}
                    </p>
                  </div>
                </label>
              </li>
            )}
          </ul>
          <footer className="flex shrink-0 items-center gap-2 border-t border-slate-800 p-3">
            <button type="button" data-action="accept-blocks" disabled={chosen.length === 0 && !withBlink} className={cn(primary, "flex-1")} onClick={accept}>
              <Blocks className="size-4" />
              {chosen.length === found.blocks.length ? `Make all ${found.blocks.length} blocks` : `Make ${count(chosen.length, "block")}`}
            </button>
            <button
              type="button"
              className={secondary}
              onClick={() => setSkipped(skipped.size === 0 ? new Set(found.blocks.map((suggestion) => suggestion.spec.name)) : new Set())}
            >
              {skipped.size === 0 ? "None" : "All"}
            </button>
          </footer>
        </>
      )}
    </div>
  );
};

// ---- the page's own summary ---------------------------------------------------------------

type PageCardProps = {
  doc: Doc;
  page: DisplayPage;
  pageIndex: number;
  tools: BlockTools;
  onFind: () => void;
  onShowLayouts: () => void;
  onInsert: () => void;
  /** One of Nextion Editor's own pages (a keyboard): nothing is offered there unless it has blocks. */
  system?: boolean;
};

/** Where a page stands with blocks, above the page's own properties. */
export const PageBlocksCard = ({ doc, page, pageIndex, tools, onFind, onShowLayouts, onInsert, system }: PageCardProps) => {
  const { blocks, statuses, firmware } = tools;
  const suggestions = React.useMemo(() => suggestBlocks(doc, pageIndex, firmware), [doc, pageIndex, firmware]);
  const record = readPageBlocks(page).record;
  const layout = layoutOfPage(doc, page.name);
  const troubled = blocks.filter((block) => {
    const state = statuses.get(block.spec.name)?.state;
    return state === "detached" || state === "broken";
  });
  const pending = blocks.filter((block) => statuses.get(block.spec.name)?.state === "pending").length;
  const blinkStatus = record.blink ? statuses.get(record.blink.timer) : undefined;
  const findable = system ? 0 : suggestions.blocks.length + (suggestions.blink ? 1 : 0);
  if (system && blocks.length === 0) return null;
  return (
    <section data-page-blocks className="mb-3 rounded-lg border border-slate-800 bg-slate-950/40 p-2.5">
      <div className="flex items-center gap-2">
        <Blocks className="size-4 shrink-0 text-sky-300" />
        <span className={headingClass}>Blocks</span>
        <span className="ml-auto text-xs text-slate-400">
          {blocks.length === 0 ? "none on this page" : `${blocks.length} on this page`}
        </span>
      </div>
      {blocks.length === 0 && findable === 0 && (
        <p data-blocks-teach className="mt-2 text-xs leading-relaxed text-slate-400">
          A block is a finished control: a button, a toggle, a tile, a grid of them. You say what it shows and does;
          the editor makes its components, pictures and code, and keeps the ids the firmware uses where they are.{" "}
          <button type="button" className={linkButton} onClick={onInsert}>
            Insert one
          </button>
          .
        </p>
      )}
      {blocks.length > 0 && (
        <p data-blocks-summary className="mt-2 text-xs leading-relaxed text-slate-300">
          {troubled.length > 0
            ? `${count(troubled.length, "block")} changed by hand:`
            : pending === 0
              ? "All in step: their components are what they describe."
              : pending === blocks.length
                ? "Their pictures are made at the next save."
                : `${pending} get their pictures at the next save; the others are in step.`}
        </p>
      )}
      {troubled.length > 0 && (
        <ul className="mt-1.5 flex flex-col gap-0.5">
          {troubled.map((block) => (
            <li key={block.spec.name}>
              <button
                type="button"
                data-troubled={block.spec.name}
                onClick={() => tools.selectBlock(block.spec.name)}
                className="flex h-7 w-full items-center gap-1.5 rounded-md px-1 text-left outline-none hover:bg-slate-800 focus-visible:ring-1 focus-visible:ring-sky-500"
              >
                <KindIcon kind={block.spec.kind} repeated={Boolean(block.spec.repeat)} className="size-3.5 shrink-0 text-slate-400" />
                <span className="min-w-0 flex-1 truncate font-mono text-xs text-slate-200">{block.spec.name}</span>
                <StatusPill status={statuses.get(block.spec.name)} />
              </button>
            </li>
          ))}
        </ul>
      )}
      {record.blink && (
        <p data-page-blink className="mt-2 flex flex-wrap items-baseline gap-x-1.5 text-xs leading-relaxed text-slate-400">
          <span>
            Blink: <span className="font-mono text-slate-300">{record.blink.timer}</span> fades the blocks whose bit of{" "}
            <span className="font-mono text-slate-300">{record.blink.mask}.val</span> is set
            {record.blink.custom ? " (your own code, never rewritten)." : "."}
          </span>
          {blinkStatus && blinkStatus.state !== "ok" && (
            <span className="flex items-baseline gap-1.5 text-amber-200">
              <TriangleAlert className="size-3 shrink-0 translate-y-0.5" />
              {blinkStatus.differences[0]?.text ?? "Its code was changed by hand"}.
              <button
                type="button"
                data-action="regenerate-blink"
                className={linkButton}
                onClick={() => tools.apply((current, ctx) => regenerateBlink(current, pageIndex, ctx))}
              >
                Write it again
              </button>
            </span>
          )}
        </p>
      )}
      {findable > 0 && (
        <div data-blocks-findable className="mt-2 flex items-center gap-2 rounded-md border border-sky-500/30 bg-sky-500/10 px-2 py-1.5">
          <Sparkles className="size-3.5 shrink-0 text-sky-300" />
          <span className="min-w-0 flex-1 text-xs leading-snug text-sky-100">
            {suggestions.blocks.length > 0
              ? `${count(suggestions.blocks.reduce((sum, s) => sum + s.components.length, 0), "component")} here already work like ${count(suggestions.blocks.length, "block")}.`
              : "The blink timer here can be kept by the editor."}
          </span>
          <button type="button" data-action="find-blocks" className={cn(secondary, "border-sky-400/40 text-sky-50 hover:bg-sky-500/20")} onClick={onFind}>
            Find blocks
          </button>
        </div>
      )}
      {layout && (
        <p data-page-layout className="mt-2 text-xs leading-relaxed text-slate-400">
          Kept alike with {layout.pages.filter((name) => name !== page.name).join(" and ")}: {count(layout.shared.length, "component")} at the same ids.{" "}
          <button type="button" className={linkButton} onClick={onShowLayouts}>
            Shared layout
          </button>
        </p>
      )}
    </section>
  );
};

// ---- a selected component that is no block ----------------------------------------------------

const WRAP_KINDS: BlockKind[] = ["button", "toggle", "tile", "field", "meter", "slider", "banner"];

type OfferProps = {
  doc: Doc;
  page: DisplayPage;
  pageIndex: number;
  /** The selected components, none of which belongs to a block. */
  selection: number[];
  tools: BlockTools;
};

/** "Make this a toggle…": for components that are not part of a block yet. */
export const BlockOffer = ({ doc, page, pageIndex, selection, tools }: OfferProps) => {
  const suggestions = React.useMemo(() => suggestBlocks(doc, pageIndex, tools.firmware), [doc, pageIndex, tools.firmware]);
  const names = selection.map((index) => componentName(page.components[index]));
  // What was found that these components are part of.
  const matching = suggestions.blocks.filter((suggestion) => names.some((name) => suggestion.components.includes(name)));
  const single = selection.length === 1 ? page.components[selection[0]] : undefined;
  if (!tools.ctx || (matching.length === 0 && !single)) return null;
  const adopt = (suggestion: Suggestion) => tools.apply((current) => adoptBlock(current, pageIndex, suggestion.spec), { select: suggestion.spec.name });
  const wrap = (kind: BlockKind) => {
    if (!single) return;
    const name = componentName(single);
    tools.apply((current) => adoptBlock(current, pageIndex, wrapSpec(current.pages[pageIndex], name, kind)), { select: name });
  };
  return (
    <section data-block-offer className="mb-3 rounded-lg border border-slate-800 bg-slate-950/40 p-2.5">
      {matching.slice(0, 2).map((suggestion) => (
        <div key={suggestion.spec.name} className="mb-2 flex items-start gap-2 last:mb-0">
          <Sparkles className="mt-0.5 size-3.5 shrink-0 text-sky-300" />
          <div className="min-w-0 flex-1">
            <p className="text-xs leading-relaxed text-slate-200">
              {suggestion.spec.repeat ? (
                <>
                  One of {suggestion.spec.repeat.count} that work like a{" "}
                  <span className="text-slate-50">{KIND_NAMES[suggestion.spec.kind].toLowerCase()}</span> ({copiesOf(suggestion)}).
                </>
              ) : (
                <>
                  Works like a <span className="text-slate-50">{KIND_NAMES[suggestion.spec.kind].toLowerCase()}</span>.
                </>
              )}{" "}
              <span className="text-slate-400">{suggestion.why.replace(/^./, (c) => c.toUpperCase())}.</span>
            </p>
            <button type="button" data-action="adopt-suggestion" className={cn(secondary, "mt-1.5")} onClick={() => adopt(suggestion)}>
              <Blocks className="size-3.5" />
              Make {suggestion.spec.repeat ? `${suggestion.spec.name} a block of ${suggestion.spec.repeat.count}` : "it a block"}
            </button>
          </div>
        </div>
      ))}
      {single && (
        <div className={cn("flex items-center gap-2", matching.length > 0 && "mt-2 border-t border-slate-800 pt-2")}>
          <span className="min-w-0 flex-1 text-xs leading-snug text-slate-400">
            {matching.length > 0 ? "Or say yourself what it is." : "Not part of a block. If it works like one, say what it is:"}
          </span>
          <DropdownMenu>
            <DropdownMenuTrigger data-action="make-block" className={secondary}>
              Make it a… <ChevronDown className="size-3.5 text-slate-500" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-64">
              <DropdownMenuLabel className="normal-case tracking-normal">
                It keeps its id, its name, its pictures and its code. Nothing on the page changes.
              </DropdownMenuLabel>
              {WRAP_KINDS.map((kind) => (
                <DropdownMenuItem key={kind} data-make-kind={kind} onSelect={() => wrap(kind)}>
                  <KindIcon kind={kind} /> {KIND_NAMES[kind]}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      )}
    </section>
  );
};

/** Above the properties of a component that is a part of a block. */
export const PartBanner = ({
  name,
  blockName,
  kind,
  roles,
  drawn,
  onBack,
}: {
  name: string;
  blockName: string;
  kind: BlockKind;
  roles: string[];
  drawn: boolean;
  onBack: () => void;
}) => (
  <section data-part-banner className="mb-3 rounded-lg border border-sky-500/30 bg-sky-500/10 p-2.5">
    <button type="button" data-action="back-to-block" className="flex items-center gap-1.5 rounded text-xs font-medium text-sky-200 outline-none hover:text-sky-50 focus-visible:ring-1 focus-visible:ring-sky-500" onClick={onBack}>
      <ArrowLeft className="size-3.5" />
      Back to the {KIND_NAMES[kind].toLowerCase()} <span className="font-mono">{blockName}</span>
    </button>
    <p className="mt-1.5 text-xs leading-relaxed text-slate-300">
      <span className="font-mono text-slate-100">{name}</span> is {roles.length > 0 ? `the ${roles.join(" and ")} of` : "a timer of"} that block.{" "}
      {drawn
        ? "The block decides its place, pictures and generated code: change those here and the block is shown as changed by hand, until you regenerate it or let it go. Everything else is yours."
        : "The block only records what it is; change what you like."}
    </p>
  </section>
);
