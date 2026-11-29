// The firmware on the map: the other half of the conversation. What it hears
// (touches, by the names it gives their ids), which pages it opens, and what
// it writes on the display. Read from its sources by the server; read only.

import React from "react";
import { Cpu, RefreshCw } from "lucide-react";
import { cn } from "@/lib/utils";
import type { DisplayPage } from "../api";
import { FirmwareModel, FirmwareTouchRow, shortRoot } from "./graph";
import type { Point, Size } from "./layout";

type Props = {
  model: FirmwareModel;
  pages: DisplayPage[];
  /** How many touches are reported in all. */
  reported: number;
  position: Point;
  width: number;
  selected: boolean;
  dimmed: boolean;
  /** The touch id picked or pointed at, to light its chip. */
  litTouch: number | null;
  selectedTouch: number | null;
  onHeaderDown: (event: React.PointerEvent) => void;
  onSelect: () => void;
  onTouch: (value: number) => void;
  onHotTouch: (value: number | null) => void;
  onReload: () => void;
  onSize: (size: Size) => void;
};

const heading = "text-[10px] font-medium uppercase tracking-[0.08em] text-slate-500";

const TouchChip = ({
  row,
  lit,
  selected,
  onPick,
  onHot,
}: {
  row: FirmwareTouchRow;
  lit: boolean;
  selected: boolean;
  onPick: () => void;
  onHot: (on: boolean) => void;
}) => (
  <button
    type="button"
    data-fw-touch={row.touch.value}
    data-fw-handled={row.handled}
    data-fw-unmatched={row.unmatched}
    title={`${row.touch.name} = ${row.touch.value}`}
    className={cn(
      "flex h-[22px] items-center gap-1.5 rounded border px-1.5 font-mono text-[11px] leading-none outline-none transition-colors focus-visible:ring-1 focus-visible:ring-emerald-400",
      row.unmatched
        ? "border-dashed border-amber-400/70 text-amber-300"
        : row.handled
          ? "border-emerald-400/40 bg-emerald-400/10 text-emerald-200 hover:border-emerald-300"
          : "border-slate-700 text-slate-400 hover:border-slate-500",
      (lit || selected) && "border-emerald-300 bg-emerald-400/25 text-emerald-50"
    )}
    onPointerDown={(event) => event.stopPropagation()}
    onPointerEnter={() => onHot(true)}
    onPointerLeave={() => onHot(false)}
    onClick={(event) => {
      event.stopPropagation();
      onPick();
    }}
  >
    <span className="tabular-nums opacity-60">{row.touch.value}</span>
    {row.touch.name}
  </button>
);

const where = (at: { file: string; line: number }) => `${at.file}:${at.line}`;

export const FirmwareNode = React.memo(function FirmwareNode({
  model,
  pages,
  reported,
  position,
  width,
  selected,
  dimmed,
  litTouch,
  selectedTouch,
  onHeaderDown,
  onSelect,
  onTouch,
  onHotTouch,
  onReload,
  onSize,
}: Props) {
  const ref = React.useRef<HTMLDivElement>(null);
  const sizeRef = React.useRef(onSize);
  sizeRef.current = onSize;
  React.useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const report = () => sizeRef.current({ w: element.offsetWidth, h: element.offsetHeight });
    report();
    const observer = new ResizeObserver(report);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const talking = React.useMemo(() => talkingPages(model, pages), [model, pages]);
  const handled = model.touches.filter((row) => row.handled);
  const named = model.touches.filter((row) => !row.handled);
  const chip = (row: FirmwareTouchRow) => (
    <TouchChip
      key={row.touch.name}
      row={row}
      lit={litTouch === row.touch.value}
      selected={selectedTouch === row.touch.value}
      onPick={() => onTouch(row.touch.value)}
      onHot={(on) => onHotTouch(on ? row.touch.value : null)}
    />
  );

  return (
    <div
      ref={ref}
      data-flow-node="firmware"
      className={cn(
        "absolute select-none rounded-lg border bg-[#0b1512] shadow-lg shadow-black/40 transition-[opacity,border-color] duration-150",
        selected ? "border-emerald-400" : "border-emerald-400/30",
        dimmed && "opacity-45"
      )}
      style={{ left: position.x, top: position.y, width }}
      onClick={onSelect}
    >
      <header
        data-flow-handle
        className="flex h-9 cursor-grab items-center gap-2 border-b border-emerald-400/15 px-3 active:cursor-grabbing"
        onPointerDown={onHeaderDown}
      >
        <Cpu className="size-4 shrink-0 text-emerald-400" />
        <span className="text-[13px] font-semibold text-slate-50">Firmware</span>
        <span className="min-w-0 truncate text-xs text-slate-400" title={model.available ? model.root : undefined}>
          {model.available
            ? `what the controller's program does with the display · read from ${shortRoot(model.root)}, never changed`
            : "the controller's program"}
        </span>
        {model.available && (
          <button
            type="button"
            aria-label="Read the firmware sources again"
            title="Read the firmware sources again"
            className="ml-auto inline-flex size-6 shrink-0 items-center justify-center rounded text-slate-500 outline-none hover:bg-emerald-400/10 hover:text-slate-200 focus-visible:ring-1 focus-visible:ring-emerald-400"
            onPointerDown={(event) => event.stopPropagation()}
            onClick={(event) => {
              event.stopPropagation();
              onReload();
            }}
          >
            <RefreshCw className="size-3.5" />
          </button>
        )}
      </header>

      {!model.available ? (
        <p data-fw-unavailable className="max-w-2xl px-3 py-3 text-xs leading-relaxed text-slate-400">
          <span className="text-emerald-300">
            {reported} {reported === 1 ? "touch is" : "touches are"} reported here.
          </span>{" "}
          What the firmware does with them is not shown: the server has no firmware sources to read. A current hmi-server
          reads them from the <span className="font-mono text-slate-300">src</span> folder of its repository, or from the
          folder given with <span className="font-mono text-slate-300">--firmware</span>.
        </p>
      ) : (
        <div className="grid grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_minmax(0,1.1fr)] divide-x divide-emerald-400/10">
          <section data-fw-section="hears" className="flex min-w-0 flex-col gap-2 p-3">
            <h3 className={heading}>
              Hears touches <span className="normal-case tracking-normal text-slate-600">· by component id, on every page alike</span>
            </h3>
            {model.touches.length === 0 ? (
              <p className="text-xs text-slate-500">It names no touch ids.</p>
            ) : (
              <>
                {handled.length > 0 && (
                  <div>
                    <p className="mb-1 text-[11px] text-slate-400">Acts on {handled.length}</p>
                    <div className="flex flex-wrap gap-1">{handled.map(chip)}</div>
                  </div>
                )}
                {named.length > 0 && (
                  <div>
                    <p className="mb-1 text-[11px] text-slate-400">
                      Names {named.length} more, and does nothing with {named.length === 1 ? "it" : "them"} yet
                    </p>
                    <div className="flex flex-wrap gap-1">{named.map(chip)}</div>
                  </div>
                )}
              </>
            )}
            {model.unnamed.length > 0 && model.touches.length > 0 && (
              <p data-fw-unnamed className="text-[11px] leading-relaxed text-slate-400">
                Reported without a name here:{" "}
                {model.unnamed.map((entry, index) => (
                  <React.Fragment key={entry.id}>
                    {index > 0 && ", "}
                    <span className="font-mono text-slate-300">
                      {[...new Set(entry.on.map((o) => o.name))].join("/")}
                    </span>{" "}
                    (id {entry.id})
                  </React.Fragment>
                ))}
              </p>
            )}
          </section>

          <section data-fw-section="opens" className="flex min-w-0 flex-col gap-2 p-3">
            <h3 className={heading}>Opens pages</h3>
            {model.opens.length === 0 ? (
              <p className="text-xs text-slate-500">It never sends a page command.</p>
            ) : (
              model.opens.map((open, index) => (
                <p key={index} className="flex items-baseline gap-2 text-xs text-slate-300">
                  <span className="font-mono text-emerald-200">{open.command.format}</span>
                  <span className="truncate text-[11px] text-slate-500">
                    {open.computed ? "any page, by number" : open.missing !== null ? "no such page" : ""} · {where(open.command.at)}
                  </span>
                </p>
              ))
            )}
            {model.pages.length > 0 && (
              <ul className="flex flex-col gap-0.5">
                {model.pages.map((entry) => (
                  <li key={entry.id.name} data-fw-page={entry.id.value} className="flex items-baseline gap-1.5 font-mono text-[11px]">
                    <span className="w-3 shrink-0 text-right tabular-nums text-slate-500">{entry.id.value}</span>
                    <span className="truncate text-slate-300">{entry.id.name}</span>
                    <span className="text-slate-600">is</span>
                    {entry.page === null ? (
                      <span className="text-amber-400">no page</span>
                    ) : (
                      <span className="truncate text-slate-50">{pages[entry.page]?.name}</span>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section data-fw-section="writes" className="flex min-w-0 flex-col gap-2 p-3">
            <h3 className={heading}>Writes on the display</h3>
            {model.sets.length === 0 ? (
              <p className="text-xs text-slate-500">It sets nothing by name.</p>
            ) : (
              <ul className="flex flex-col gap-0.5">
                {model.sets.map((set) => {
                  const count = Math.max(0, ...set.matches.map((m) => m.names.length));
                  const everywhere = set.matches.length > 0 && talking.every((p) => set.matches.some((m) => m.page === p));
                  return (
                    <li key={`${set.target}.${set.attribute}`} data-fw-set={`${set.target}.${set.attribute}`} className="flex items-baseline gap-2 text-[11px]">
                      <span className="shrink-0 font-mono text-emerald-200">
                        {set.target}.{set.attribute}
                      </span>
                      {set.matches.length === 0 ? (
                        <span className="truncate text-amber-400">no component has this name</span>
                      ) : (
                        <span className={cn("truncate", everywhere ? "text-slate-500" : "text-amber-300/90")}>
                          {count > 1 ? `${count} components, ` : ""}
                          {everywhere
                            ? talking.length > 1
                              ? `on all ${talking.length} pages that report`
                              : `on ${pages[talking[0]]?.name}`
                            : `only on ${set.matches.map((m) => pages[m.page]?.name).join(", ")}`}
                        </span>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
            {model.others.length > 0 && (
              <p className="truncate text-[11px] text-slate-500">
                Also sends <span className="font-mono text-slate-400">{model.others.map((c) => c.format).join("  ")}</span>
              </p>
            )}
          </section>
        </div>
      )}
    </div>
  );
});

/** The pages that take part in the conversation: those the touches come from. */
const talkingPages = (model: FirmwareModel, pages: DisplayPage[]): number[] => {
  const talking = new Set<number>();
  for (const row of model.touches) for (const match of row.on) if (match.state === "reports") talking.add(match.page);
  return talking.size > 0 ? [...talking] : pages.map((_, index) => index);
};
