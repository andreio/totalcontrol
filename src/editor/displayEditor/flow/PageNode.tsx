// A page on the map: its live picture, with every control that can be
// touched as a spot that can be picked or dragged onto another page, and
// under it what the page does in a few plain lines.

import React from "react";
import { ArrowDown, ArrowDownToLine, ArrowLeft, ArrowRight, ArrowUp, CornerUpLeft, Keyboard, TriangleAlert } from "lucide-react";
import { cn } from "@/lib/utils";
import type { DisplayPage, DisplayProject } from "../api";
import type { FontProvider, PictureImages } from "../render";
import { PageThumb } from "../shell/pageThumb";
import type { Swipe } from "../actions";
import type { Control } from "./graph";
import type { Point, Size } from "./layout";
import { HEADER_H, NODE_PAD, NODE_W, THUMB_W, thumbHeight } from "./metrics";

export type PageFacts = {
  /** Components that report a touch to the firmware. */
  reports: number;
  swipes: { direction: Swipe; name: string; missing: boolean }[];
  /** Controls whose own code changes the page. */
  links: number;
  keyboards: number;
  /** It goes back to the page that opened it (a keyboard page). */
  returns: boolean;
  /** Page numbers it goes to that are worked out when the code runs. */
  computed: string[];
  /** Components without a place on the screen that change the page. */
  unseen: { component: number; name: string }[];
  problem: { tone: "warn" | "info"; text: string } | null;
};

export type DropState = "none" | "target" | "over";

type Props = {
  project: DisplayProject;
  page: DisplayPage;
  /** The page as it is to be drawn, where that differs: blocks whose pictures are only made at the next save. */
  drawn?: DisplayPage;
  pageIndex: number;
  images: PictureImages;
  fontProvider?: FontProvider;
  position: Point;
  controls: Control[];
  facts: PageFacts;
  start: boolean;
  selected: boolean;
  dimmed: boolean;
  selectedControl: number | null;
  /** Component ids to light up (a touch picked in the firmware). */
  lit: ReadonlySet<number> | null;
  drop: DropState;
  /** One line on what a control does, for the tag shown while it is pointed at. */
  summaryOf: (component: number) => string;
  onHeaderDown: (event: React.PointerEvent) => void;
  onControlDown: (event: React.PointerEvent, component: number) => void;
  onHot: (component: number | null) => void;
  onOpen: () => void;
  onSize: (size: Size) => void;
};

const SWIPE_ICON = { left: ArrowLeft, right: ArrowRight, up: ArrowUp, down: ArrowDown };

const line = "flex h-[18px] min-w-0 items-center gap-1.5 text-[11px] leading-none";

export const PageNode = React.memo(function PageNode({
  project,
  page,
  drawn,
  pageIndex,
  images,
  fontProvider,
  position,
  controls,
  facts,
  start,
  selected,
  dimmed,
  selectedControl,
  lit,
  drop,
  summaryOf,
  onHeaderDown,
  onControlDown,
  onHot,
  onOpen,
  onSize,
}: Props) {
  const ref = React.useRef<HTMLDivElement>(null);
  const [hot, setHot] = React.useState<number | null>(null);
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

  const scale = THUMB_W / project.width;
  const height = thumbHeight(project.width, project.height);
  const spots = controls.filter((c) => c.component > 0 && c.rect !== null && c.rect.w > 0 && c.rect.h > 0 && (c.linkable || c.reports.press || c.reports.release));
  // While a link is dragged over this page, the page as a whole is the target.
  const targeted = drop !== "none";
  const hotControl = hot === null || targeted ? undefined : controls[hot];
  const point = (component: number | null) => {
    if (targeted && component !== null) return;
    setHot(component);
    onHot(component);
  };

  return (
    <div
      ref={ref}
      data-flow-node={`page:${pageIndex}`}
      data-flow-page={page.name}
      data-drop={drop}
      className={cn(
        "absolute select-none rounded-lg border bg-slate-900 shadow-lg shadow-black/40 transition-[opacity,box-shadow,border-color] duration-150",
        selected ? "border-sky-400" : drop === "over" ? "border-sky-300" : drop === "target" ? "border-sky-500/50" : "border-slate-700",
        drop === "over" && "shadow-[0_0_0_3px_rgba(56,189,248,0.35)]",
        dimmed && "opacity-45"
      )}
      style={{ left: position.x, top: position.y, width: NODE_W }}
    >
      <header
        data-flow-handle
        className="flex cursor-grab items-center gap-2 px-2.5 active:cursor-grabbing"
        style={{ height: HEADER_H }}
        onPointerDown={onHeaderDown}
        onDoubleClick={onOpen}
      >
        <span className="font-mono text-[12px] tabular-nums text-sky-300">{pageIndex}</span>
        <span className="min-w-0 truncate font-mono text-[13px] font-medium text-slate-50">{page.name}</span>
        {start && (
          <span data-start className="ml-auto flex shrink-0 items-center gap-1 rounded bg-sky-500/15 px-1.5 py-0.5 text-[11px] leading-none text-sky-300">
            starts here
          </span>
        )}
        {drop === "over" && !start && <span className="ml-auto shrink-0 text-[11px] text-sky-300">go here</span>}
      </header>

      <div className="relative" style={{ marginLeft: NODE_PAD, width: THUMB_W, height }}>
        <PageThumb project={project} page={drawn ?? page} images={images} fontProvider={fontProvider} width={THUMB_W} />
        <div className="group/spots absolute inset-0 overflow-hidden rounded-[3px]" onPointerLeave={() => point(null)}>
          {spots.map((control) => {
            const rect = control.rect!;
            const reports = control.reports.press || control.reports.release;
            const linked = control.links.length > 0;
            const isSelected = selectedControl === control.component;
            const isLit = lit?.has(control.component) ?? false;
            return (
              <div
                key={control.component}
                data-flow-control={`${pageIndex}/${control.component}`}
                data-control-name={control.name}
                className={cn(
                  "absolute cursor-crosshair rounded-[2px] border transition-colors",
                  isSelected
                    ? "z-10 border-sky-300 bg-sky-400/25 shadow-[0_0_0_1px_rgba(125,211,252,0.9)]"
                    : isLit
                      ? "z-10 border-emerald-300 bg-emerald-400/30"
                      : hot === control.component && !targeted
                        ? cn("z-10 bg-white/10", reports ? "border-emerald-300" : "border-sky-300")
                        : linked
                          ? "border-sky-400/70"
                          : cn("border-transparent", !targeted && "group-hover/spots:border-white/25")
                )}
                style={{
                  left: Math.round(rect.x * scale),
                  top: Math.round(rect.y * scale),
                  width: Math.max(6, Math.round(rect.w * scale)),
                  height: Math.max(6, Math.round(rect.h * scale)),
                }}
                onPointerEnter={() => point(control.component)}
                onPointerDown={(event) => onControlDown(event, control.component)}
              />
            );
          })}
        </div>
        {hotControl && hotControl.rect && (
          <div
            data-flow-tag
            className="pointer-events-none absolute z-20 max-w-[236px] truncate rounded border border-slate-600 bg-slate-950/95 px-1.5 py-0.5 text-[11px] leading-[15px] text-slate-200 shadow-md shadow-black/50"
            style={{
              left: Math.max(0, Math.min(THUMB_W - 150, Math.round(hotControl.rect.x * scale))),
              // Above the control; under it when it sits at the top of the screen.
              ...(hotControl.rect.y * scale < 24
                ? { top: Math.round((hotControl.rect.y + hotControl.rect.h) * scale) + 4 }
                : { top: Math.round(hotControl.rect.y * scale) - 4, transform: "translateY(-100%)" }),
            }}
          >
            <span className="font-mono text-slate-50">{hotControl.name}</span>
            <span className="text-slate-400"> · {summaryOf(hotControl.component)}</span>
          </div>
        )}
      </div>

      <footer className="flex flex-col px-2.5 pb-2 pt-1.5">
        {facts.reports > 0 && (
          <span data-fact="reports" className={cn(line, "text-emerald-300")}>
            <ArrowDownToLine className="size-3 shrink-0" />
            <span className="truncate">
              {facts.reports} {facts.reports === 1 ? "touch goes" : "touches go"} to the firmware
            </span>
          </span>
        )}
        {facts.links > 0 && (
          <span data-fact="links" className={cn(line, "text-sky-300")}>
            <ArrowRight className="size-3 shrink-0" />
            <span className="truncate">
              {facts.links} {facts.links === 1 ? "control changes" : "controls change"} the page
            </span>
          </span>
        )}
        {facts.unseen.map((unseen) => (
          <span key={unseen.component} data-fact="unseen" className={cn(line, "text-sky-300")}>
            <ArrowRight className="size-3 shrink-0" />
            <span className="truncate">
              <span className="font-mono">{unseen.name}</span> changes the page
            </span>
          </span>
        ))}
        {facts.swipes.length > 0 && (
          <span data-fact="swipes" className={cn(line, "text-slate-300")}>
            <span className="shrink-0 text-slate-500">swipe</span>
            <span className="flex min-w-0 items-center gap-1.5 truncate">
              {facts.swipes.map((swipe) => {
                const Icon = SWIPE_ICON[swipe.direction];
                return (
                  <span key={swipe.direction} className={cn("flex min-w-0 items-center gap-0.5", swipe.missing && "text-amber-400")}>
                    <Icon className="size-3 shrink-0 text-sky-400" />
                    <span className="truncate font-mono">{swipe.name}</span>
                  </span>
                );
              })}
            </span>
          </span>
        )}
        {facts.keyboards > 0 && (
          <span data-fact="keyboards" className={cn(line, "text-slate-300")}>
            <Keyboard className="size-3 shrink-0 text-sky-400" />
            {facts.keyboards} {facts.keyboards === 1 ? "field opens" : "fields open"} a keyboard
          </span>
        )}
        {facts.returns && (
          <span data-fact="returns" className={cn(line, "text-slate-300")}>
            <CornerUpLeft className="size-3 shrink-0 text-sky-400" />
            <span className="truncate">goes back to the page that opened it</span>
          </span>
        )}
        {facts.computed.map((expression) => (
          <span key={expression} data-fact="computed" className={cn(line, "text-slate-300")}>
            <CornerUpLeft className="size-3 shrink-0 text-sky-400" />
            <span className="truncate">
              goes to the page numbered <span className="font-mono">{expression}</span>
            </span>
          </span>
        ))}
        {facts.problem && (
          <span data-fact="problem" className={cn(line, facts.problem.tone === "warn" ? "text-amber-400" : "text-slate-400")}>
            {facts.problem.tone === "warn" && <TriangleAlert className="size-3 shrink-0" />}
            <span className="truncate">{facts.problem.text}</span>
          </span>
        )}
      </footer>
    </div>
  );
});
