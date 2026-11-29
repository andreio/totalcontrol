import React from "react";
import { Plus } from "lucide-react";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Tip } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { Catalog, CatalogComponent } from "../api";
import { BlockArt } from "../blocks/art/BlockArt";
import type { ArtRequest } from "../blocks/art/types";
import { STRUCTURE_OFF_REASON } from "../shell/actions";
import { TypeIcon } from "../shell/typeIcon";
import { catalogGroups, groupTitle } from "./catalogGroups";

/** A block the palette offers, with what to draw for it. */
export type PaletteBlock = {
  id: string;
  title: string;
  says: string;
  keywords?: string;
  /** One copy as it will look. */
  art: ArtRequest;
  /** For a grid: how many copies to draw, and how many per row. */
  copies?: { count: number; cols: number };
};

type Props = {
  /** Ready-made controls to offer above the plain components; absent = none. */
  blocks?: PaletteBlock[];
  onPickBlock?: (id: string) => void;
  catalog: Catalog | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onPick: (entry: CatalogComponent) => void;
  /** The id a new component gets at the end of the page. */
  nextId: number;
  /** Ids that deleted components left free on this page. */
  freeIds: number[];
  /** The free id the new component takes; null for the end of the page. */
  slot: number | null;
  onSlot: (slot: number | null) => void;
};

/** The Insert button of the canvas toolbar: every kind of component, searchable. */
export const InsertPalette = ({ blocks, onPickBlock, catalog, open, onOpenChange, onPick, nextId, freeIds, slot, onSlot }: Props) => {
  const withBlocks = blocks !== undefined && blocks.length > 0;
  const groups = React.useMemo(() => (catalog ? catalogGroups(catalog) : []), [catalog]);
  const button = (
    <button
      data-action="insert"
      disabled={!catalog}
      className={cn(
        "flex h-7 items-center gap-1.5 rounded-md bg-sky-500 px-2.5 text-[13px] font-medium text-white outline-none hover:bg-sky-400 focus-visible:ring-2 focus-visible:ring-sky-300",
        "disabled:bg-slate-800 disabled:text-slate-500"
      )}
    >
      <Plus className="size-4" /> Insert
    </button>
  );
  if (!catalog) {
    return (
      <Tip label={STRUCTURE_OFF_REASON}>
        <span>{button}</span>
      </Tip>
    );
  }
  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <Tip label={withBlocks ? "Insert a block or a component" : "Insert a component"} keys="I">
        <PopoverTrigger asChild>{button}</PopoverTrigger>
      </Tip>
      <PopoverContent className={cn("overflow-hidden p-0", withBlocks ? "w-[420px]" : "w-72")} align="start">
        <Command>
          <CommandInput placeholder={withBlocks ? "Find a block or a component…" : "Find a component…"} autoFocus />
          {freeIds.length > 0 && (
            <div data-insert-slots className="flex flex-wrap items-center gap-1 border-b border-slate-800 px-2 py-1.5">
              <span className="mr-0.5 text-[11px] text-slate-500">It gets</span>
              {[null, ...freeIds].map((id) => (
                <button
                  key={id ?? "new"}
                  data-slot={id ?? "new"}
                  aria-pressed={slot === id}
                  onClick={() => onSlot(id)}
                  className={cn(
                    "h-6 rounded-md border px-1.5 text-[11px] tabular-nums outline-none focus-visible:ring-1 focus-visible:ring-sky-500",
                    slot === id
                      ? "border-sky-500 bg-sky-500/15 text-sky-100"
                      : "border-slate-700 text-slate-300 hover:border-slate-500"
                  )}
                >
                  {id === null ? `new id ${nextId}` : `free id ${id}`}
                </button>
              ))}
            </div>
          )}
          <CommandList className={withBlocks ? "max-h-[min(560px,70vh)]" : "max-h-[420px]"}>
            <CommandEmpty>Nothing by that name.</CommandEmpty>
            {withBlocks && (
              <CommandGroup
                heading="Blocks"
                className="[&_[cmdk-group-items]]:grid [&_[cmdk-group-items]]:grid-cols-2 [&_[cmdk-group-items]]:gap-1.5 [&_[cmdk-group-items]]:px-1 [&_[cmdk-group-items]]:pb-1"
              >
                <p data-blocks-intro className="col-span-2 px-1 pb-1 text-xs leading-relaxed text-slate-400">
                  Finished controls. You place one and say what it shows and does; the editor makes
                  its components, pictures and code.
                </p>
                {blocks!.map((block) => {
                  const cols = block.copies?.cols ?? 1;
                  const count = block.copies?.count ?? 1;
                  const artWidth = cols * block.art.width + (cols - 1) * 2;
                  return (
                    <CommandItem
                      key={block.id}
                      value={`${block.title} ${block.says} ${block.keywords ?? ""} block`}
                      data-insert-block={block.id}
                      className={cn(
                        "flex-col items-stretch gap-1.5 rounded-lg border border-slate-800 bg-slate-950/60 p-1.5 data-[selected=true]:border-sky-500/70 data-[selected=true]:bg-slate-950",
                        artWidth > 170 && "col-span-2"
                      )}
                      onSelect={() => {
                        onOpenChange(false);
                        onPickBlock?.(block.id);
                      }}
                    >
                      <span className="flex h-[58px] items-center justify-center overflow-hidden rounded-md" style={{ background: "rgb(8 12 24)" }}>
                        <span className="grid gap-0.5" style={{ gridTemplateColumns: `repeat(${cols}, auto)` }}>
                          {Array.from({ length: count }, (_, n) => (
                            <BlockArt key={n} request={block.art} ground="none" />
                          ))}
                        </span>
                      </span>
                      <span className="flex min-w-0 items-baseline gap-1.5 px-0.5">
                        <span className="shrink-0 text-[13px] font-medium text-slate-100">{block.title}</span>
                        <span className="min-w-0 truncate text-[11px] text-slate-500">{block.says}</span>
                      </span>
                    </CommandItem>
                  );
                })}
              </CommandGroup>
            )}
            {groups.map(([group, entries]) => (
              <CommandGroup key={group} heading={groupTitle(group)}>
                {entries.map((entry) => (
                  <CommandItem
                    key={entry.type}
                    value={`${entry.label} ${entry.typeName}`}
                    data-insert={entry.typeName}
                    onSelect={() => {
                      onOpenChange(false);
                      onPick(entry);
                    }}
                  >
                    <TypeIcon type={entry.type} />
                    <span>{entry.label.charAt(0).toUpperCase() + entry.label.slice(1)}</span>
                    {!entry.visual && (
                      <span className="ml-auto text-[11px] text-slate-500">not on screen</span>
                    )}
                  </CommandItem>
                ))}
              </CommandGroup>
            ))}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
};
