import React from "react";
import { ChevronRight, Eye, EyeOff, Lock, LockOpen, PanelTop, Search, X } from "lucide-react";
import { Tip } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { DisplayPage } from "../api";
import type { BlockKind } from "../blocks/art/types";
import { KindIcon } from "../blocks/ui/kindIcon";
import { isPlaceholder, namesOn } from "../document";
import { componentName, isVisual } from "../model";
import { Structure } from "./actions";
import { LayerFlag } from "./editorPrefs";
import { InlineName } from "./inlineName";
import { SectionHeading } from "./navigator";
import { TypeIcon } from "./typeIcon";
import { useReorder } from "./useReorder";

/** A block of the page, for listing its parts under it. */
export type LayerBlock = {
  name: string;
  kind: BlockKind;
  /** How many copies; 0 for a block that is not repeated. */
  copies: number;
  /** "ok", "pending", "detached" or "broken"; absent when unknown. */
  state?: string;
  /** Every component it is made of, by index. */
  indexes: number[];
};

const STATE_DOT: Record<string, { className: string; says: string }> = {
  pending: { className: "bg-sky-400", says: "Its pictures are made at the next save" },
  detached: { className: "bg-amber-400", says: "Changed by hand: its components no longer match the block" },
  broken: { className: "bg-red-400", says: "A part of it is missing" },
};

type Props = {
  page: DisplayPage;
  /** The page's blocks. Their parts are listed under them instead of among the other components. */
  blocks?: LayerBlock[];
  /** The block whose parts are being picked one by one. */
  openBlock?: string | null;
  onSelectBlock?: (name: string) => void;
  /** Pick one part of a block by itself. */
  onSelectPart?: (index: number) => void;
  selection: number[];
  locked: ReadonlySet<number>;
  hidden: ReadonlySet<number>;
  structure: Structure;
  onSelect: (indexes: number[]) => void;
  /** Renames the component and the code that refers to it. */
  onRename: (index: number, name: string) => void;
  /** Why the component at `index` can't be called `name`, or null. */
  nameProblem?: (index: number, name: string) => string | null;
  /** Renames a block: its parts, its markers and the code that names them. Without it block rows can't be renamed. */
  onRenameBlock?: (name: string, newName: string) => void;
  /** Why the block `name` can't be called `newName`, or null. */
  blockNameProblem?: (name: string, newName: string) => string | null;
  /** Put these before what is now at `before`; the order is the drawing order. */
  onReorder: (indexes: number[], before: number) => void;
  onSetFlag: (flag: LayerFlag, indexes: number[], on: boolean) => void;
  /** Open the insert palette with a free id chosen for the new component. */
  onUseFreeId: (id: number) => void;
  /** Take the free ids out, which lowers the ids after them (asks first). */
  onCompact: () => void;
};

/**
 * What is on the page being shown. Components on screen are listed front
 * first and can be dragged to change the drawing order; timers and variables
 * have a list of their own.
 */
export const Layers = ({
  page,
  blocks = [],
  openBlock = null,
  onSelectBlock,
  onSelectPart,
  selection,
  locked,
  hidden,
  structure,
  onSelect,
  onRename,
  nameProblem,
  onRenameBlock,
  blockNameProblem,
  onReorder,
  onSetFlag,
  onUseFreeId,
  onCompact,
}: Props) => {
  const [query, setQuery] = React.useState("");
  const [renaming, setRenaming] = React.useState<number | null>(null);
  // The block whose name is being typed.
  const [renamingBlock, setRenamingBlock] = React.useState<string | null>(null);
  // Blocks whose parts are shown; the one that is open always shows them.
  const [expanded, setExpanded] = React.useState<ReadonlySet<string>>(new Set());
  /** Where a Shift-click extends the selection from. */
  const anchor = React.useRef<number | null>(null);

  const text = query.trim().toLowerCase();
  const matches = (index: number) => {
    const component = page.components[index];
    return (
      text === "" ||
      componentName(component).toLowerCase().includes(text) ||
      component.typeName.toLowerCase().includes(text)
    );
  };
  // Free ids are slots that deleted components left, not components.
  const free = page.components.map((c, index) => (index > 0 && isPlaceholder(c) ? index : -1)).filter((i) => i > 0);
  const all = page.components
    .map((_, index) => index)
    .filter((index) => index > 0 && !isPlaceholder(page.components[index]));
  // Front first: the last one drawn is on top.
  // The parts of blocks are listed under their block; a search lists everything flat.
  const owned = new Set(text === "" ? blocks.flatMap((block) => block.indexes) : []);
  const onScreen = all.filter((i) => isVisual(page.components[i]) && !owned.has(i)).reverse();
  const offScreen = all.filter((i) => !isVisual(page.components[i]) && !owned.has(i));
  const shownOnScreen = onScreen.filter(matches);
  const shownOffScreen = offScreen.filter(matches);
  const order = [...shownOnScreen, ...shownOffScreen];
  // Front first, like the components: by the block's front-most part.
  const listed = text === "" ? [...blocks].sort((a, b) => Math.max(...b.indexes, 0) - Math.max(...a.indexes, 0)) : [];

  const canReorder = structure !== "off" && text === "" && renaming === null;
  const reorder = useReorder((from, before) => {
    const picked = onScreen[from];
    const moving = selection.includes(picked) ? selection.filter((i) => onScreen.includes(i)) : [picked];
    // Above a row means in front of it; below the last row means behind everything on screen.
    onReorder(moving, before < onScreen.length ? onScreen[before] + 1 : onScreen[onScreen.length - 1]);
  }, canReorder);

  const click = (event: React.MouseEvent, index: number) => {
    if (event.shiftKey && anchor.current !== null) {
      const a = order.indexOf(anchor.current);
      const b = order.indexOf(index);
      if (a >= 0 && b >= 0) {
        onSelect(order.slice(Math.min(a, b), Math.max(a, b) + 1));
        return;
      }
    }
    anchor.current = index;
    if (event.metaKey || event.ctrlKey) {
      onSelect(selection.includes(index) ? selection.filter((i) => i !== index) : [...selection, index]);
    } else {
      onSelect([index]);
    }
  };

  const row = (index: number, draggable: number | null, part = false) => {
    const component = page.components[index];
    const name = componentName(component);
    const selected = selection.includes(index);
    const isLocked = locked.has(index);
    const isHidden = hidden.has(index);
    const visual = isVisual(component);
    return (
      <div
        key={index}
        {...(draggable === null ? {} : reorder.rowProps(draggable))}
        data-layer={name}
        data-selected={selected}
        data-layer-part={part || undefined}
        role="button"
        tabIndex={0}
        onClick={(event) => (part && onSelectPart ? onSelectPart(index) : click(event, index))}
        // A part's name belongs to its block: the firmware and the block's code know it by that.
        onDoubleClick={() => !part && setRenaming(index)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && event.target === event.currentTarget) (part && onSelectPart ? onSelectPart : (i: number) => onSelect([i]))(index);
          if (event.key === "F2" && !part) setRenaming(index);
        }}
        className={cn(
          "group flex h-7 cursor-default items-center gap-1.5 rounded-md pr-1 outline-none focus-visible:ring-1 focus-visible:ring-sky-500",
          part ? "pl-5" : "pl-1",
          selected ? "bg-sky-500/15" : "hover:bg-slate-800",
          draggable !== null && reorder.drag?.from === draggable && "opacity-50"
        )}
      >
        {/* The id is what firmware knows the component by. */}
        <span
          data-layer-id={index}
          className={cn("w-5 shrink-0 text-right text-[11px] tabular-nums", selected ? "text-sky-300" : "text-slate-500")}
        >
          {index}
        </span>
        <TypeIcon
          type={component.type}
          className={cn("size-3.5 shrink-0", selected ? "text-sky-300" : "text-slate-500")}
        />
        {renaming === index ? (
          <InlineName
            value={name}
            others={new Set([...namesOn(page)].filter((other) => other !== name))}
            validate={nameProblem && ((next) => nameProblem(index, next))}
            onCommit={(next) => onRename(index, next)}
            onDone={() => setRenaming(null)}
          />
        ) : (
          <>
            <span
              className={cn(
                "min-w-0 flex-1 truncate font-mono text-xs",
                selected ? "text-sky-100" : "text-slate-200",
                isHidden && "text-slate-500 line-through decoration-slate-600"
              )}
            >
              {name || "(unnamed)"}
            </span>
            <span className="shrink-0 truncate text-[11px] text-slate-500 group-hover:hidden">
              {component.key == null ? <span className="text-sky-300">new</span> : component.typeName}
            </span>
          </>
        )}
        {visual && renaming !== index && (
          <span data-no-drag className="flex shrink-0 items-center">
            <Tip label={isLocked ? "Unlock" : "Lock: can't be picked or moved on the canvas"}>
              <button
                aria-label={isLocked ? `Unlock ${name}` : `Lock ${name}`}
                data-layer-lock={name}
                onClick={(event) => {
                  event.stopPropagation();
                  onSetFlag("locked", [index], !isLocked);
                }}
                className={cn(
                  "size-6 items-center justify-center rounded text-slate-400 outline-none hover:bg-slate-700 hover:text-slate-100 focus-visible:ring-1 focus-visible:ring-sky-500",
                  isLocked ? "flex text-amber-300" : "hidden group-hover:flex"
                )}
              >
                {isLocked ? <Lock className="size-3.5" /> : <LockOpen className="size-3.5" />}
              </button>
            </Tip>
            <Tip label={isHidden ? "Show" : "Hide while editing; the display still shows it"}>
              <button
                aria-label={isHidden ? `Show ${name}` : `Hide ${name}`}
                data-layer-hide={name}
                onClick={(event) => {
                  event.stopPropagation();
                  onSetFlag("hidden", [index], !isHidden);
                }}
                className={cn(
                  "size-6 items-center justify-center rounded text-slate-400 outline-none hover:bg-slate-700 hover:text-slate-100 focus-visible:ring-1 focus-visible:ring-sky-500",
                  isHidden ? "flex text-slate-300" : "hidden group-hover:flex"
                )}
              >
                {isHidden ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
              </button>
            </Tip>
          </span>
        )}
      </div>
    );
  };

  return (
    <section
      data-layers
      className="flex min-h-[180px] flex-1 flex-col rounded-lg border border-slate-800 bg-slate-900"
    >
      <header className="flex h-9 shrink-0 items-center gap-2 pl-3 pr-1.5">
        <SectionHeading className="min-w-0 truncate">
          Layers <span className="normal-case tracking-normal text-slate-600">on {page.name}</span>
        </SectionHeading>
        <label className="ml-auto flex h-6 w-[104px] shrink-0 items-center gap-1 rounded-md border border-slate-700 bg-slate-950 px-1.5 focus-within:border-sky-500">
          <Search className="size-3 shrink-0 text-slate-500" />
          <input
            data-layer-search
            className="w-full min-w-0 bg-transparent text-xs text-slate-100 outline-none placeholder:text-slate-500"
            placeholder="Find"
            value={query}
            spellCheck={false}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => event.key === "Escape" && setQuery("")}
          />
          {query && (
            <button aria-label="Clear" onClick={() => setQuery("")} className="text-slate-500 hover:text-slate-200">
              <X className="size-3" />
            </button>
          )}
        </label>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto px-1.5 pb-1.5">
        {text === "" && (
          <div
            data-layer-page
            role="button"
            tabIndex={0}
            onClick={() => onSelect([])}
            onKeyDown={(event) => event.key === "Enter" && onSelect([])}
            className={cn(
              "flex h-7 cursor-default items-center gap-1.5 rounded-md pl-1 pr-2 outline-none focus-visible:ring-1 focus-visible:ring-sky-500",
              selection.length === 0 ? "bg-sky-500/15 text-sky-100" : "text-slate-300 hover:bg-slate-800"
            )}
          >
            <span className={cn("w-5 shrink-0 text-right text-[11px] tabular-nums", selection.length === 0 ? "text-sky-300" : "text-slate-500")}>
              0
            </span>
            <PanelTop className={cn("size-3.5", selection.length === 0 ? "text-sky-300" : "text-slate-500")} />
            <span className="shrink-0 text-xs">The page itself</span>
            <span className="min-w-0 flex-1 truncate text-right text-[11px] text-slate-500">background, events</span>
          </div>
        )}
        {text === "" && free.length > 0 && (
          // Slots that deleted components left, so that the ids after them stay as they are.
          <div data-free-ids className="mb-1 mt-0.5 flex flex-wrap items-center gap-1 rounded-md border border-dashed border-slate-700 px-1.5 py-1">
            <Tip label="Deleted components leave their id free, so that the ids after them stay as they are. Pick one to put a new component there.">
              <span className="mr-0.5 text-[11px] text-slate-400">Free {free.length === 1 ? "id" : "ids"}</span>
            </Tip>
            {free.map((id) => (
              <Tip key={id} label={`Insert a new component with id ${id}`}>
                <button
                  data-free-id={id}
                  data-use-free-id={id}
                  disabled={structure === "off"}
                  onClick={() => onUseFreeId(id)}
                  className="h-5 min-w-6 rounded border border-slate-700 bg-slate-950 px-1 text-[11px] tabular-nums text-slate-200 outline-none hover:border-sky-500 hover:text-sky-200 focus-visible:ring-1 focus-visible:ring-sky-500 disabled:opacity-40"
                >
                  {id}
                </button>
              </Tip>
            ))}
            <Tip label="Take the free ids out. Components after them get lower ids; you are shown which before anything changes.">
              <button
                data-action="compact-ids"
                disabled={structure === "off"}
                onClick={onCompact}
                className="ml-auto h-5 rounded px-1 text-[11px] text-slate-400 outline-none hover:bg-slate-800 hover:text-slate-100 focus-visible:ring-1 focus-visible:ring-sky-500 disabled:opacity-40"
              >
                Compact…
              </button>
            </Tip>
          </div>
        )}
        {listed.length > 0 && (
          <div data-layer-blocks>
            <SectionHeading className="px-2 pb-1 pt-2">Blocks</SectionHeading>
            {listed.map((block) => {
              const open = expanded.has(block.name) || openBlock === block.name;
              const visual = block.indexes.filter((i) => isVisual(page.components[i]));
              const selected = openBlock !== block.name && visual.length > 0 && visual.every((i) => selection.includes(i));
              const partly = !selected && block.indexes.some((i) => selection.includes(i));
              const dot = block.state ? STATE_DOT[block.state] : undefined;
              return (
                <React.Fragment key={block.name}>
                  <div
                    data-layer-block={block.name}
                    data-selected={selected}
                    role="button"
                    tabIndex={0}
                    onClick={() => onSelectBlock?.(block.name)}
                    onDoubleClick={() => onRenameBlock && structure !== "off" && setRenamingBlock(block.name)}
                    onKeyDown={(event) => {
                      if (event.target !== event.currentTarget) return;
                      if (event.key === "Enter") onSelectBlock?.(block.name);
                      if (event.key === "F2" && onRenameBlock && structure !== "off") setRenamingBlock(block.name);
                    }}
                    className={cn(
                      "group flex h-7 cursor-default items-center gap-1 rounded-md pr-2 outline-none focus-visible:ring-1 focus-visible:ring-sky-500",
                      selected ? "bg-sky-500/15" : partly ? "bg-slate-800/60" : "hover:bg-slate-800"
                    )}
                  >
                    <button
                      type="button"
                      aria-label={open ? `Hide the parts of ${block.name}` : `Show the parts of ${block.name}`}
                      aria-expanded={open}
                      data-layer-block-toggle={block.name}
                      onClick={(event) => {
                        event.stopPropagation();
                        setExpanded((previous) => {
                          const next = new Set(previous);
                          if (open) next.delete(block.name);
                          else next.add(block.name);
                          return next;
                        });
                      }}
                      className="flex size-5 shrink-0 items-center justify-center rounded text-slate-500 outline-none hover:text-slate-200 focus-visible:ring-1 focus-visible:ring-sky-500"
                    >
                      <ChevronRight className={cn("size-3.5 transition-transform", open && "rotate-90")} />
                    </button>
                    <KindIcon kind={block.kind} repeated={block.copies > 0} className={cn("size-3.5 shrink-0", selected ? "text-sky-300" : "text-sky-400/80")} />
                    {renamingBlock === block.name && onRenameBlock ? (
                      <InlineName
                        value={block.name}
                        others={new Set()}
                        // A pattern holds "%d" where one digit or more goes.
                        maxLength={block.copies > 0 ? 16 : undefined}
                        validate={(next) => blockNameProblem?.(block.name, next) ?? null}
                        onCommit={(next) => onRenameBlock(block.name, next)}
                        onDone={() => setRenamingBlock(null)}
                      />
                    ) : (
                      <span className={cn("min-w-0 flex-1 truncate font-mono text-xs", selected ? "text-sky-100" : "text-slate-200")}>{block.name}</span>
                    )}
                    {dot && (
                      <Tip label={dot.says}>
                        <span data-layer-block-state={block.state} className={cn("size-1.5 shrink-0 rounded-full", dot.className)} />
                      </Tip>
                    )}
                    <span className="shrink-0 text-[11px] text-slate-500">
                      {block.kind}
                      {block.copies > 0 ? ` × ${block.copies}` : ""}
                    </span>
                  </div>
                  {open && block.indexes.slice().sort((a, b) => b - a).map((index) => row(index, null, true))}
                </React.Fragment>
              );
            })}
            {shownOnScreen.length > 0 && (
              <SectionHeading className="px-2 pb-1 pt-3">Other components</SectionHeading>
            )}
          </div>
        )}
        <div ref={reorder.containerRef} className="relative">
          {shownOnScreen.map((index) => row(index, canReorder ? onScreen.indexOf(index) : null))}
          {reorder.drag && (
            <span
              className="pointer-events-none absolute inset-x-0 h-0.5 -translate-y-px rounded bg-sky-400"
              style={{ top: reorder.drag.top }}
            />
          )}
        </div>
        {shownOffScreen.length > 0 && (
          <>
            <SectionHeading className="px-2 pb-1 pt-3">Timers and variables</SectionHeading>
            {shownOffScreen.map((index) => row(index, null))}
          </>
        )}
        {order.length === 0 && free.length === 0 && listed.length === 0 && (
          <p className="px-2 py-3 text-xs leading-relaxed text-slate-500">
            {text === ""
              ? "Nothing on this page yet. Insert a block or a component from the bar above the page."
              : `Nothing on this page matches “${query.trim()}”.`}
          </p>
        )}
      </div>
    </section>
  );
};
