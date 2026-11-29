import React from "react";
import { flushSync } from "react-dom";
import { Lock } from "lucide-react";
import { cn } from "@/lib/utils";
import { CatalogComponent, DisplayPage, DisplayProject } from "./api";
import {
  boundsOf,
  contains,
  Edges,
  Guide,
  intersects,
  rectBetween,
  resizeRect,
  scaleRects,
  snapMove,
  snapResize,
} from "./canvas/geometry";
import { CanvasTextEditor } from "./canvas/textEditor";
import { componentText, TextTarget } from "./canvas/textTarget";
import { componentName, isVisual, Rect, rectOf } from "./model";
import { drawPage, FontProvider, PictureImages } from "./render";

export type CanvasContext = { x: number; y: number; hits: number[] };

type Props = {
  project: DisplayProject;
  page: DisplayPage;
  images: PictureImages;
  /** Real glyphs for text, where the fonts could be decoded. */
  fontProvider?: FontProvider;
  /** Draw buttons in their pressed look. */
  pressed?: boolean;
  /**
   * The page as it is to be drawn, when that is not `page` itself: the same
   * components at the same places, showing the art of blocks that has not
   * been stored as pictures yet, or blocks in another state. `pressed` lists
   * components (by index) drawn pressed.
   */
  shown?: { page: DisplayPage; pressed?: number[] };
  /**
   * The components picked together with one: the parts of a block. Without
   * it every component is picked by itself.
   */
  unitOf?: (index: number) => number[];
  /** What to call a selection that is one such thing; null for anything else. */
  unitLabel?: (indexes: number[]) => string | null;
  /** A double click on a component that has no text to type (or with ⌘): open what it belongs to. */
  onOpenUnit?: (index: number) => void;
  zoom: number;
  /** Where the page's top-left corner is on the stage, in screen pixels. */
  origin: { x: number; y: number };
  /** Indexes of the selected components; empty means the page itself. */
  selection: number[];
  /** Indexes that can't be picked or moved on the canvas / aren't drawn. */
  locked: ReadonlySet<number>;
  hidden: ReadonlySet<number>;
  snap: boolean;
  outlines: boolean;
  grid: boolean;
  /** The kind of component the next click or drag creates. */
  placing: CatalogComponent | { label: string } | null;
  /** Dragging with Alt makes copies. */
  canDuplicate: boolean;
  /** The pointer moves the view instead (space bar held). */
  panning: boolean;
  onSelect: (indexes: number[]) => void;
  /** Called while dragging or resizing; `key` groups an undo step. */
  onRectsChange: (rects: { index: number; rect: Rect }[], key: string) => void;
  /**
   * Make copies of these components. They must land at the end of the page
   * in the order of their indexes, which is where the drag then finds them.
   */
  onDuplicate: (indexes: number[], key: string) => void;
  onEditEnd: () => void;
  /** A rectangle was drawn for the new component, or a point was clicked. */
  onPlace: (rect: Partial<Rect>) => void;
  onPanBy: (dx: number, dy: number) => void;
  /** A context menu is about to open at this page position. */
  onContext: (context: CanvasContext) => void;
  /**
   * A text was typed on the canvas (double click on a component that shows
   * text): take it as one undo step. Without it nothing is edited in place.
   */
  onTextCommit?: (index: number, text: string) => void;
  /**
   * What a double click on this component edits, where that is not simply its
   * own `txt`: null for nothing, undefined for the component's own text.
   */
  textOf?: (index: number) => TextTarget | null | undefined;
};

// Which edges each resize handle moves: [left, top, right, bottom].
const HANDLES: Record<string, Edges> = {
  nw: [1, 1, 0, 0],
  n: [0, 1, 0, 0],
  ne: [0, 1, 1, 0],
  e: [0, 0, 1, 0],
  se: [0, 0, 1, 1],
  s: [0, 0, 0, 1],
  sw: [1, 0, 0, 1],
  w: [1, 0, 0, 0],
};

/** Screen pixels a pointer may wander before a press becomes a drag. */
const SLOP = 3;
/** Screen pixels within which a dragged edge snaps. */
const SNAP_DISTANCE = 6;
/** The pixel grid shows from this zoom up. */
export const GRID_FROM_ZOOM = 6;

type Gesture =
  | { kind: "pan"; x: number; y: number }
  | {
      kind: "move";
      startX: number;
      startY: number;
      indexes: number[];
      base: Rect[];
      bounds: Rect;
      moved: boolean;
      /** Alt was down at the press: copy on drag, pick the one underneath on click. */
      alt: boolean;
      copied: boolean;
      hits: number[];
      /** What a plain click (no drag) selects. */
      click: number[] | null;
    }
  | {
      kind: "resize";
      startX: number;
      startY: number;
      indexes: number[];
      base: Rect[];
      bounds: Rect;
      edges: Edges;
      moved: boolean;
    }
  | { kind: "marquee"; x0: number; y0: number; keep: number[]; moved: boolean }
  | { kind: "place"; x0: number; y0: number; startX: number; startY: number; moved: boolean };

export const DisplayCanvas = ({
  project,
  page,
  images,
  fontProvider,
  pressed,
  shown,
  unitOf,
  unitLabel,
  onOpenUnit,
  zoom,
  origin,
  selection,
  locked,
  hidden,
  snap,
  outlines,
  grid,
  placing,
  canDuplicate,
  panning,
  onSelect,
  onRectsChange,
  onDuplicate,
  onEditEnd,
  onPlace,
  onPanBy,
  onContext,
  onTextCommit,
  textOf,
}: Props) => {
  const surfaceRef = React.useRef<HTMLDivElement>(null);
  const canvasRef = React.useRef<HTMLCanvasElement>(null);
  const gesture = React.useRef<Gesture | null>(null);
  const [guides, setGuides] = React.useState<Guide[]>([]);
  const [marquee, setMarquee] = React.useState<Rect | null>(null);
  const [hover, setHover] = React.useState<number | null>(null);
  const [dragging, setDragging] = React.useState(false);
  // The text being typed on the canvas, and the component it belongs to.
  const [editing, setEditing] = React.useState<{ index: number; target: TextTarget } | null>(null);
  const { width, height, fonts } = project;
  // Another page: whatever was being typed belonged to the one before.
  React.useEffect(() => setEditing(null), [page.name]);

  const source = shown?.page ?? page;
  const shownPressed = shown?.pressed;
  const drawn = React.useMemo(() => {
    if (hidden.size === 0) return { page: source, pressed: shownPressed };
    // Without the hidden ones, the positions in the list shift.
    const kept = source.components.map((_, i) => i).filter((i) => i === 0 || !hidden.has(i));
    return {
      page: { ...source, components: kept.map((i) => source.components[i]) },
      pressed: shownPressed?.map((i) => kept.indexOf(i)).filter((i) => i > 0),
    };
  }, [source, shownPressed, hidden]);
  React.useEffect(() => {
    const context = canvasRef.current?.getContext("2d");
    if (!context) return;
    drawPage(context, drawn.page, width, height, images, fonts, {
      fontProvider,
      pressed: pressed ? drawn.page.components.map((_, index) => index) : drawn.pressed,
    });
  }, [drawn, width, height, images, fonts, fontProvider, pressed]);

  const visual = (index: number) => {
    const component = page.components[index];
    return index > 0 && component !== undefined && isVisual(component);
  };
  /** Can be picked and moved on the canvas. */
  const free = (index: number) => visual(index) && !locked.has(index) && !hidden.has(index);
  const rectAt = (index: number) => rectOf(page.components[index]);
  /** What is picked with a component, as far as it can be picked on the canvas. */
  const unit = (index: number) => {
    const together = unitOf?.(index).filter(free) ?? [];
    return together.includes(index) ? together : [index];
  };
  const withUnits = (indexes: number[]) => [...new Set(indexes.flatMap(unit))];

  const selectedVisual = selection.filter(visual);
  const movable = selectedVisual.filter(free).sort((a, b) => a - b);
  const bounds = boundsOf(movable.map(rectAt));

  const pagePoint = (event: { clientX: number; clientY: number }) => {
    const box = surfaceRef.current!.getBoundingClientRect();
    return {
      x: Math.floor((event.clientX - box.left - origin.x) / zoom),
      y: Math.floor((event.clientY - box.top - origin.y) / zoom),
    };
  };

  /** The components under a point, front first. */
  const hitsAt = (x: number, y: number) => {
    const hits: number[] = [];
    for (let i = page.components.length - 1; i > 0; i--) {
      if (free(i) && contains(rectAt(i), x, y)) hits.push(i);
    }
    return hits;
  };

  /** What a moving thing can snap to: everything shown that isn't moving with it. */
  const snapTargets = (moving: number[]) => {
    const set = new Set(moving);
    const targets: Rect[] = [];
    page.components.forEach((_, i) => {
      if (visual(i) && !hidden.has(i) && !set.has(i)) targets.push(rectAt(i));
    });
    return targets;
  };

  const onPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    const surface = event.currentTarget;
    if (event.button === 1 || (event.button === 0 && panning)) {
      gesture.current = { kind: "pan", x: event.clientX, y: event.clientY };
      surface.setPointerCapture(event.pointerId);
      event.preventDefault();
      return;
    }
    if (event.button !== 0) return;
    surface.focus();
    surface.setPointerCapture(event.pointerId);
    const { x, y } = pagePoint(event);
    const start = { startX: event.clientX, startY: event.clientY };

    if (placing) {
      gesture.current = { kind: "place", x0: x, y0: y, ...start, moved: false };
      return;
    }

    const handle = (event.target as HTMLElement).dataset.handle;
    if (handle && bounds) {
      gesture.current = {
        kind: "resize",
        ...start,
        indexes: movable,
        base: movable.map(rectAt),
        bounds,
        edges: HANDLES[handle],
        moved: false,
      };
      return;
    }

    const hits = hitsAt(x, y);
    if (event.shiftKey) {
      if (hits.length > 0) {
        // Shift-click adds to the selection, or takes away from it.
        const hit = hits.find((i) => selection.includes(i)) ?? hits[0];
        const together = unit(hit);
        onSelect(
          selection.includes(hit)
            ? selection.filter((i) => !together.includes(i))
            : [...selection, ...together.filter((i) => !selection.includes(i))]
        );
      } else {
        gesture.current = { kind: "marquee", x0: x, y0: y, keep: selection, moved: false };
      }
      return;
    }

    // Keep the selection when it is under the pointer, so that a component
    // lying under another one can still be dragged.
    const held = hits.find((i) => selection.includes(i));
    const target = held ?? hits[0];
    if (target === undefined) {
      if (selection.length > 0) onSelect([]);
      gesture.current = { kind: "marquee", x0: x, y0: y, keep: [], moved: false };
      return;
    }
    const picked = unit(target);
    const indexes = held === undefined ? picked : movable;
    if (held === undefined) onSelect(picked);
    const base = indexes.map(rectAt);
    gesture.current = {
      kind: "move",
      ...start,
      indexes,
      base,
      bounds: boundsOf(base)!,
      moved: false,
      alt: event.altKey,
      copied: false,
      hits,
      // A click on one of several selected components narrows to it (and what it belongs to).
      click: held !== undefined && selection.some((i) => !picked.includes(i)) ? picked : null,
    };
  };

  const onPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const current = gesture.current;
    if (!current) {
      if (placing || panning) return;
      const { x, y } = pagePoint(event);
      const hit = hitsAt(x, y)[0] ?? null;
      if (hit !== hover) setHover(hit);
      return;
    }
    if (current.kind === "pan") {
      onPanBy(event.clientX - current.x, event.clientY - current.y);
      current.x = event.clientX;
      current.y = event.clientY;
      return;
    }
    if (current.kind === "marquee") {
      const { x, y } = pagePoint(event);
      if (!current.moved && x === current.x0 && y === current.y0) return;
      current.moved = true;
      const area = rectBetween(current.x0, current.y0, x, y);
      setMarquee(area);
      const inside = page.components
        .map((_, i) => i)
        .filter((i) => free(i) && intersects(rectAt(i), area));
      onSelect([...current.keep, ...withUnits(inside).filter((i) => !current.keep.includes(i))]);
      return;
    }
    if (current.kind === "place") {
      const { x, y } = pagePoint(event);
      const far =
        Math.abs(event.clientX - current.startX) > SLOP ||
        Math.abs(event.clientY - current.startY) > SLOP;
      if (!current.moved && !far) return;
      current.moved = true;
      setMarquee(rectBetween(current.x0, current.y0, x, y));
      return;
    }

    const screenX = event.clientX - current.startX;
    const screenY = event.clientY - current.startY;
    let dx = Math.round(screenX / zoom);
    let dy = Math.round(screenY / zoom);
    // A click without movement must not count as an edit.
    if (!current.moved) {
      if (Math.abs(screenX) < SLOP && Math.abs(screenY) < SLOP) return;
      if (dx === 0 && dy === 0) return;
      current.moved = true;
      setDragging(true);
      setHover(null);
    }
    // Ctrl or Cmd held turns snapping off for this drag (or on, if it is off).
    const snapping = snap !== (event.ctrlKey || event.metaKey);
    const threshold = Math.max(1, Math.round(SNAP_DISTANCE / zoom));
    const size = { w: width, h: height };

    if (current.kind === "resize") {
      let next = resizeRect(current.bounds, current.edges, dx, dy);
      let lines: Guide[] = [];
      if (snapping) {
        ({ rect: next, guides: lines } = snapResize(
          next,
          current.edges,
          snapTargets(current.indexes),
          size,
          threshold
        ));
      }
      setGuides(lines);
      const rects = scaleRects(current.base, current.bounds, next);
      // Drawn at once: React would otherwise hold a pointer move back behind
      // the release that follows it, and show the size before it for a frame.
      flushSync(() =>
        onRectsChange(
          current.indexes.map((index, i) => ({ index, rect: rects[i] })),
          "drag"
        )
      );
      return;
    }

    if (current.indexes.length === 0) return;
    // A block is copied as a block (Duplicate), not as loose components.
    if (current.alt && canDuplicate && !current.copied && (unitLabel?.(current.indexes) ?? null) === null) {
      // The copies land at the end of the page, in the order of `indexes`.
      const first = page.components.length;
      onDuplicate(current.indexes, "drag");
      current.indexes = current.indexes.map((_, i) => first + i);
      current.copied = true;
    }
    // Shift keeps the move on one axis.
    if (event.shiftKey) {
      if (Math.abs(dx) >= Math.abs(dy)) dy = 0;
      else dx = 0;
    }
    let next = { ...current.bounds, x: current.bounds.x + dx, y: current.bounds.y + dy };
    let lines: Guide[] = [];
    if (snapping) {
      const others = current.copied
        ? snapTargets([]) // the originals stay behind and can be snapped to
        : snapTargets(current.indexes);
      ({ rect: next, guides: lines } = snapMove(next, others, size, threshold));
      if (event.shiftKey) {
        // Snapping must not pull the move off its axis.
        if (dy === 0) next.y = current.bounds.y;
        else next.x = current.bounds.x;
        lines = lines.filter((g) => (dy === 0 ? g.axis === "x" : g.axis === "y"));
      }
    }
    setGuides(lines);
    const moveX = next.x - current.bounds.x;
    const moveY = next.y - current.bounds.y;
    flushSync(() =>
      onRectsChange(
        current.indexes.map((index, i) => ({
          index,
          rect: { ...current.base[i], x: current.base[i].x + moveX, y: current.base[i].y + moveY },
        })),
        "drag"
      )
    );
  };

  const finish = (event: React.PointerEvent<HTMLDivElement>, cancelled: boolean) => {
    const current = gesture.current;
    if (!current) return;
    gesture.current = null;
    setGuides([]);
    setMarquee(null);
    setDragging(false);
    if (current.kind === "pan" || current.kind === "marquee") return;
    if (current.kind === "place") {
      if (cancelled) return;
      const { x, y } = pagePoint(event);
      onPlace(current.moved ? rectBetween(current.x0, current.y0, x, y) : { x: current.x0, y: current.y0 });
      return;
    }
    if (current.moved) {
      onEditEnd();
      return;
    }
    if (current.kind !== "move" || cancelled) return;
    if (current.alt) {
      // Alt-click picks the next component underneath.
      const at = current.hits.findIndex((i) => selection.includes(i));
      if (current.hits.length > 1) onSelect(unit(current.hits[(at + 1) % current.hits.length]));
    } else if (current.click) {
      onSelect(current.click);
    }
  };

  /** A double click on something that shows text: type the text right there. */
  const onDoubleClick = (event: React.MouseEvent<HTMLDivElement>) => {
    if (!onTextCommit || placing || panning || event.button !== 0) return;
    const { x, y } = pagePoint(event);
    const hits = hitsAt(x, y);
    const held = hits.find((i) => selection.includes(i));
    // What is selected first, then from the front: a hotspot over a text leads to the text.
    const order = held === undefined ? hits : [held, ...hits.filter((i) => i !== held)];
    if (!(event.metaKey || event.ctrlKey)) {
      for (const index of order) {
        const component = page.components[index];
        const asked = textOf?.(index);
        const target = asked === undefined ? componentText(component, fonts, componentName(component)) : asked;
        if (target) {
          setEditing({ index, target });
          return;
        }
      }
    }
    // Nothing to type there: a block opens, so that its parts can be picked one by one.
    if (order.length > 0) onOpenUnit?.(order[0]);
  };

  const onContextMenu = (event: React.MouseEvent<HTMLDivElement>) => {
    const { x, y } = pagePoint(event);
    const hits = hitsAt(x, y);
    if (hits.length > 0 && !hits.some((i) => selection.includes(i))) onSelect([hits[0]]);
    onContext({ x, y, hits });
  };

  const box = (rect: Rect): React.CSSProperties => ({
    left: rect.x * zoom,
    top: rect.y * zoom,
    width: rect.w * zoom,
    height: rect.h * zoom,
  });

  // The label sits above the selection, or below it when there is no room.
  const labelBounds = bounds ?? boundsOf(selectedVisual.map(rectAt));
  const labelBelow = labelBounds !== null && labelBounds.y * zoom + origin.y < 26;
  // A selection that is one block reads as one thing: one frame, the block's name.
  const asUnit = selectedVisual.length > 0 ? (unitLabel?.(selectedVisual) ?? null) : null;
  const label =
    labelBounds === null
      ? null
      : asUnit !== null
        ? asUnit
        : selectedVisual.length === 1
          ? `${componentName(page.components[selectedVisual[0]])}  id ${selectedVisual[0]}  ${labelBounds.x}, ${labelBounds.y}  ${labelBounds.w} × ${labelBounds.h}`
          : `${selectedVisual.length} selected  ${labelBounds.w} × ${labelBounds.h}`;
  const small = bounds !== null && (bounds.w * zoom < 28 || bounds.h * zoom < 28);
  const hovered = hover !== null && !selection.includes(hover) && free(hover) ? hover : null;
  const hoveredUnit = hovered === null ? [] : unit(hovered);
  const hoveredBox = hovered === null ? null : (boundsOf(hoveredUnit.map(rectAt)) ?? rectAt(hovered));
  const hoveredLabel = hovered === null ? null : hoveredUnit.length > 1 || unitLabel ? (unitLabel?.(hoveredUnit)?.split("  ").slice(0, 2).join("  ") ?? null) : null;

  return (
    <div
      ref={surfaceRef}
      data-canvas-surface
      className={cn(
        "absolute inset-0 select-none overflow-hidden outline-none",
        placing ? "cursor-crosshair" : panning ? "cursor-grab" : "cursor-default"
      )}
      style={{ touchAction: "none" }}
      tabIndex={0}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={(event) => finish(event, false)}
      onPointerCancel={(event) => finish(event, true)}
      onPointerLeave={() => hover !== null && setHover(null)}
      onDoubleClick={onDoubleClick}
      onContextMenu={onContextMenu}
    >
      <div
        className="absolute"
        style={{ left: origin.x, top: origin.y, width: width * zoom, height: height * zoom }}
      >
        <canvas
          ref={canvasRef}
          data-page-canvas
          width={width}
          height={height}
          className="absolute left-0 top-0 shadow-[0_0_0_1px_rgb(51_65_85)]"
          style={{ width: width * zoom, height: height * zoom, imageRendering: "pixelated" }}
        />
        {grid && zoom >= GRID_FROM_ZOOM && (
          <div
            className="pointer-events-none absolute inset-0"
            style={{
              backgroundImage:
                "linear-gradient(to right, rgb(148 163 184 / 0.16) 1px, transparent 1px), linear-gradient(to bottom, rgb(148 163 184 / 0.16) 1px, transparent 1px)",
              backgroundSize: `${zoom}px ${zoom}px`,
            }}
          />
        )}
        {outlines &&
          page.components.map((_, index) =>
            visual(index) && !hidden.has(index) && !selection.includes(index) ? (
              <div
                key={index}
                className="pointer-events-none absolute border border-dashed border-white/25"
                style={box(rectAt(index))}
              />
            ) : null
          )}
        {hovered !== null && hoveredBox && !dragging && !editing && (
          <div
            data-hovered={hovered}
            className="pointer-events-none absolute border border-sky-400/80"
            style={box(hoveredBox)}
          >
            <span className="absolute -top-[18px] left-[-1px] whitespace-nowrap rounded-sm bg-slate-900/90 px-1 text-[11px] leading-4 text-sky-300">
              {hoveredLabel ?? (
                <>
                  {componentName(page.components[hovered])}
                  <span className="ml-1.5 text-slate-400">id {hovered}</span>
                </>
              )}
            </span>
          </div>
        )}
        {selectedVisual.map((index) => {
          const fixed = !free(index);
          return (
            <div
              key={index}
              data-selected={index}
              className={cn(
                "pointer-events-none absolute border",
                fixed
                  ? "border-dashed border-amber-400/80 shadow-[0_0_0_1px_rgb(2_6_23/0.6)]"
                  : asUnit !== null && selectedVisual.length > 1
                    ? "border-sky-400/25"
                    : "border-sky-400 shadow-[0_0_0_1px_rgb(2_6_23/0.6)]"
              )}
              style={box(rectAt(index))}
            >
              {fixed && (
                <Lock className="absolute right-0.5 top-0.5 size-3 rounded-sm bg-slate-900/80 p-px text-amber-300" />
              )}
            </div>
          );
        })}
        {bounds && (
          <div
            data-selection-bounds
            className={cn(
              "absolute",
              movable.length > 1 &&
                (asUnit !== null
                  ? "border border-sky-400 shadow-[0_0_0_1px_rgb(2_6_23/0.6)]"
                  : "border border-dashed border-sky-400/70"),
              !placing && !panning && "cursor-move"
            )}
            style={box(bounds)}
          >
            {!dragging &&
              Object.keys(HANDLES).map((handle) =>
                small && handle.length === 1 ? null : (
                  <span
                    key={handle}
                    data-handle={handle}
                    className="absolute size-2 rounded-[1px] border border-sky-500 bg-white"
                    style={{
                      cursor: `${handle}-resize`,
                      left: handle.includes("w") ? -4 : handle.includes("e") ? undefined : "calc(50% - 4px)",
                      right: handle.includes("e") ? -4 : undefined,
                      top: handle.includes("n") ? -4 : handle.includes("s") ? undefined : "calc(50% - 4px)",
                      bottom: handle.includes("s") ? -4 : undefined,
                    }}
                  />
                )
              )}
          </div>
        )}
        {label && labelBounds && (
          <span
            data-selection-label
            data-unit={asUnit !== null}
            className="pointer-events-none absolute whitespace-pre rounded-sm bg-sky-500 px-1.5 text-[11px] font-medium leading-[18px] text-white"
            style={{
              left: labelBounds.x * zoom - 1,
              top: labelBelow ? (labelBounds.y + labelBounds.h) * zoom + 6 : labelBounds.y * zoom - 24,
            }}
          >
            {label}
          </span>
        )}
        {guides.map((guide) => (
          <span
            key={`${guide.axis}${guide.at}`}
            data-guide={guide.axis}
            className="pointer-events-none absolute bg-rose-400"
            style={
              guide.axis === "x"
                ? { left: guide.at * zoom, top: guide.from * zoom, width: 1, height: (guide.to - guide.from) * zoom }
                : { top: guide.at * zoom, left: guide.from * zoom, height: 1, width: (guide.to - guide.from) * zoom }
            }
          />
        ))}
        {editing && (
          <CanvasTextEditor
            key={editing.index}
            target={editing.target}
            zoom={zoom}
            onCancel={() => setEditing(null)}
            onCommit={(text) => {
              setEditing(null);
              onTextCommit?.(editing.index, text);
            }}
          />
        )}
        {marquee && (
          <div
            data-marquee
            className={cn(
              "pointer-events-none absolute border",
              placing ? "border-sky-400 bg-sky-400/20" : "border-sky-400/80 bg-sky-400/10"
            )}
            style={box(marquee)}
          >
            {placing && (
              <span className="absolute -bottom-5 left-0 whitespace-nowrap rounded-sm bg-sky-500 px-1 text-[11px] leading-4 text-white">
                {marquee.w} × {marquee.h}
              </span>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
