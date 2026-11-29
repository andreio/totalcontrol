import React from "react";
import {
  BoxSelect,
  BringToFront,
  ChevronDown,
  ChevronUp,
  Clipboard,
  Copy,
  CopyPlus,
  Eye,
  EyeOff,
  Layers,
  Lightbulb,
  Lock,
  LockOpen,
  Minus,
  MonitorSmartphone,
  Plus,
  Scan,
  Scissors,
  SendToBack,
  ZoomIn,
  Timer,
  Trash2,
  Variable,
} from "lucide-react";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuLabel,
  ContextMenuSeparator,
  ContextMenuShortcut,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Tip } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { Catalog, CatalogComponent, DisplayPage, DisplayProject } from "../api";
import { CanvasContext, DisplayCanvas, GRID_FROM_ZOOM } from "../displayCanvas";
import { freeIds as freeIdsOf, isPendingTemplate, isPlaceholder } from "../document";
import { componentName, isVisual, Rect, rectOf, TYPE } from "../model";
import { FontProvider, PictureImages } from "../render";
import { CanvasActions, SelectionFacts, STRUCTURE_OFF_REASON, ZoomTarget } from "../shell/actions";
import { Prefs } from "../shell/editorPrefs";
import { boundsOf } from "./geometry";
import type { PaletteBlock } from "./insertPalette";
import type { TextTarget } from "./textTarget";
import { Rulers, RULER } from "./rulers";
import { CanvasToolbar, ToolButton } from "./toolbar";

const ZOOMS = [0.5, 0.75, 1, 1.5, 2, 3, 4, 6, 8, 12, 16];
const MIN_ZOOM = 0.25;
const MAX_ZOOM = 24;
// Room the floating toolbar and the bottom bar take from the canvas area.
const TOP_ROOM = 56;
const BOTTOM_ROOM = 44;
const SIDE_ROOM = 24;

type ViewState = { zoom: number; x: number; y: number; fit: boolean };

export type StageHandle = { zoom: (to: ZoomTarget) => void };

type Props = {
  project: DisplayProject;
  page: DisplayPage;
  images: PictureImages;
  fontProvider?: FontProvider;
  /** Draw buttons in their pressed look. */
  pressed?: boolean;
  selection: number[];
  locked: ReadonlySet<number>;
  hidden: ReadonlySet<number>;
  prefs: Prefs;
  onPrefs: (changed: Partial<Prefs>) => void;
  catalog: Catalog | null;
  facts: SelectionFacts;
  actions: CanvasActions;
  /** The kind of component the next click on the page creates; `hint` says more than the usual line. */
  placing: CatalogComponent | { label: string; hint: string } | null;
  /** The page as it is to be drawn, units of selection and their names: see DisplayCanvas. */
  shown?: { page: DisplayPage; pressed?: number[] };
  unitOf?: (index: number) => number[];
  unitLabel?: (indexes: number[]) => string | null;
  onOpenUnit?: (index: number) => void;
  /** Blocks the insert palette offers. */
  blocks?: PaletteBlock[];
  onPickBlock?: (id: string) => void;
  /**
   * The two ways of looking at blocks: everything lit (pressed, on, chosen),
   * and in the display's own colours. Absent on pages without blocks.
   */
  blockView?: { lit: boolean; onLit: (lit: boolean) => void; display: boolean | null; onDisplay: (display: boolean) => void };
  insertOpen: boolean;
  onInsertOpenChange: (open: boolean) => void;
  /** The free id the next new component takes; null for the end of the page. */
  slot: number | null;
  onSlot: (slot: number | null) => void;
  onPlace: (rect: Partial<Rect>) => void;
  onRectsChange: (rects: { index: number; rect: Rect }[], key: string) => void;
  onDuplicate: (indexes: number[], key: string) => void;
  onEditEnd: () => void;
  /** A text typed on the canvas, after a double click on a component that shows text. */
  onTextCommit?: (index: number, text: string) => void;
  /** What a double click on a component edits, where it is not its own text (see DisplayCanvas). */
  textOf?: (index: number) => TextTarget | null | undefined;
};

const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));

const percent = (zoom: number) => `${Math.round(zoom * 100)}%`;

/** "free id 29", "free ids 29, 31": the ones `count` copies would take. */
const freeIdsLabel = (free: number[], count: number) => {
  const taken = free.slice(0, Math.max(1, count));
  return `free id${taken.length === 1 ? "" : "s"} ${taken.join(", ")}`;
};

/**
 * The page on a quiet backdrop, with zoom and pan, the floating toolbar, and
 * along the bottom the components that have no place on the screen.
 */
export const Stage = React.forwardRef<StageHandle, Props>(function Stage(
  {
    project,
    page,
    images,
    fontProvider,
    pressed,
    selection,
    locked,
    hidden,
    prefs,
    onPrefs,
    catalog,
    facts,
    actions,
    placing,
    shown: shownPage,
    unitOf,
    unitLabel,
    onOpenUnit,
    blocks,
    onPickBlock,
    blockView,
    insertOpen,
    onInsertOpenChange,
    slot,
    onSlot,
    onPlace,
    onRectsChange,
    onDuplicate,
    onEditEnd,
    onTextCommit,
    textOf,
  },
  ref
) {
  const areaRef = React.useRef<HTMLDivElement>(null);
  const [size, setSize] = React.useState({ w: 0, h: 0 });
  const [view, setView] = React.useState<ViewState>({ zoom: 1, x: 0, y: 0, fit: true });
  const [space, setSpace] = React.useState(false);
  const [context, setContext] = React.useState<CanvasContext | null>(null);
  const { width, height } = project;

  React.useLayoutEffect(() => {
    const area = areaRef.current;
    if (!area) return;
    const measure = () => setSize({ w: area.clientWidth, h: area.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(area);
    return () => observer.disconnect();
  }, []);

  /** The view that shows a rectangle of the page as large as fits. */
  const viewOf = React.useCallback(
    (rect: Rect, limit: number): ViewState => {
      const roomW = Math.max(40, size.w - 2 * SIDE_ROOM);
      const roomH = Math.max(40, size.h - TOP_ROOM - BOTTOM_ROOM);
      let zoom = Math.min(roomW / rect.w, roomH / rect.h, limit);
      // Whole steps keep display pixels evenly sized.
      zoom = zoom >= 1 ? Math.floor(zoom * 4) / 4 : Math.max(MIN_ZOOM, Math.floor(zoom * 20) / 20);
      return {
        zoom,
        x: Math.round(SIDE_ROOM + (roomW - rect.w * zoom) / 2 - rect.x * zoom),
        y: Math.round(TOP_ROOM + (roomH - rect.h * zoom) / 2 - rect.y * zoom),
        fit: false,
      };
    },
    [size]
  );

  const fitted = React.useMemo(
    () => ({ ...viewOf({ x: 0, y: 0, w: width, h: height }, 4), fit: true }),
    [viewOf, width, height]
  );
  const shown = view.fit ? fitted : view;

  const zoomAround = (zoom: number, anchor?: { x: number; y: number }) => {
    const next = clamp(zoom, MIN_ZOOM, MAX_ZOOM);
    const at = anchor ?? { x: size.w / 2, y: size.h / 2 };
    setView({
      zoom: next,
      x: Math.round(at.x - ((at.x - shown.x) * next) / shown.zoom),
      y: Math.round(at.y - ((at.y - shown.y) * next) / shown.zoom),
      fit: false,
    });
  };

  const selectedRects = selection
    .map((index) => page.components[index])
    .filter((component) => component !== undefined && isVisual(component))
    .map(rectOf);
  const marked = boundsOf(selectedRects);

  const zoomTo = (to: ZoomTarget) => {
    if (to === "fit") setView((current) => ({ ...current, fit: true }));
    else if (to === "selection") {
      if (marked) setView(viewOf({ x: marked.x - 8, y: marked.y - 8, w: marked.w + 16, h: marked.h + 16 }, 8));
      else setView((current) => ({ ...current, fit: true }));
    } else if (to === "in") zoomAround(ZOOMS.find((z) => z > shown.zoom + 0.001) ?? MAX_ZOOM);
    else if (to === "out") zoomAround([...ZOOMS].reverse().find((z) => z < shown.zoom - 0.001) ?? MIN_ZOOM);
    else zoomAround(to);
  };
  const zoomRef = React.useRef(zoomTo);
  zoomRef.current = zoomTo;
  React.useImperativeHandle(ref, () => ({ zoom: (to) => zoomRef.current(to) }), []);

  // Wheel: pinch or Ctrl/Cmd zooms around the pointer, otherwise it pans.
  const wheel = React.useRef<(event: WheelEvent) => void>();
  wheel.current = (event) => {
    event.preventDefault();
    const box = areaRef.current!.getBoundingClientRect();
    if (event.ctrlKey || event.metaKey) {
      const factor = Math.exp(-event.deltaY * 0.01);
      zoomAround(Math.round(shown.zoom * factor * 100) / 100, {
        x: event.clientX - box.left,
        y: event.clientY - box.top,
      });
    } else {
      setView({ ...shown, x: shown.x - event.deltaX, y: shown.y - event.deltaY, fit: false });
    }
  };
  React.useEffect(() => {
    const area = areaRef.current;
    if (!area) return;
    const onWheel = (event: WheelEvent) => wheel.current?.(event);
    area.addEventListener("wheel", onWheel, { passive: false });
    return () => area.removeEventListener("wheel", onWheel);
  }, []);

  // Holding the space bar turns the pointer into a hand that moves the view.
  React.useEffect(() => {
    const typing = (target: EventTarget | null) =>
      target instanceof HTMLElement &&
      target.closest("input, textarea, select, button, [contenteditable=true], [role=dialog], [role=menu]") !== null;
    const down = (event: KeyboardEvent) => {
      if (event.code !== "Space" || typing(event.target)) return;
      event.preventDefault();
      setSpace(true);
    };
    const up = (event: KeyboardEvent) => {
      if (event.code === "Space") setSpace(false);
    };
    const blur = () => setSpace(false);
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", blur);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", blur);
    };
  }, []);

  const pending = isPendingTemplate(page);
  const offScreen = page.components
    .map((component, index) => ({ component, index }))
    .filter(({ component, index }) => index > 0 && !isVisual(component) && !isPlaceholder(component));
  const free = freeIdsOf(page);
  const takes = slot !== null && free.includes(slot) ? slot : page.components.length;
  const off = facts.structure === "off";
  const inset = prefs.rulers ? RULER : 0;

  return (
    <div
      data-stage
      className="relative min-h-0 flex-1 overflow-hidden rounded-lg border border-slate-800 bg-slate-950"
    >
      <ContextMenu onOpenChange={(open) => !open && setContext(null)}>
        <ContextMenuTrigger asChild disabled={pending}>
          <div ref={areaRef} className="absolute" style={{ left: inset, top: inset, right: 0, bottom: 0 }}>
            {pending ? (
              <div className="flex h-full flex-col items-center justify-center gap-2 px-8 text-center">
                <p className="text-sm font-medium text-slate-200">
                  {page.name} is made when you save
                </p>
                <p className="max-w-sm text-[13px] leading-relaxed text-slate-400">
                  It is one of Nextion Editor's own {page.template} pages. The server builds it,
                  and after the save it opens here like any other page.
                </p>
              </div>
            ) : (
              <DisplayCanvas
                project={project}
                page={page}
                images={images}
                fontProvider={fontProvider}
                pressed={pressed}
                shown={shownPage}
                unitOf={unitOf}
                unitLabel={unitLabel}
                onOpenUnit={onOpenUnit}
                zoom={shown.zoom}
                origin={shown}
                selection={selection}
                locked={locked}
                hidden={hidden}
                snap={prefs.snap}
                outlines={prefs.outlines}
                grid={prefs.grid}
                placing={placing}
                canDuplicate={!off}
                panning={space}
                onSelect={actions.select}
                onRectsChange={onRectsChange}
                onDuplicate={onDuplicate}
                onEditEnd={onEditEnd}
                onPlace={onPlace}
                onPanBy={(dx, dy) => setView({ ...shown, x: shown.x + dx, y: shown.y + dy, fit: false })}
                onContext={setContext}
                onTextCommit={onTextCommit}
                textOf={textOf}
              />
            )}
          </div>
        </ContextMenuTrigger>
        <ContextMenuContent className="w-60">
          {context && context.hits.length > 1 && (
            <>
              <ContextMenuSub>
                <ContextMenuSubTrigger>
                  <Layers /> Select layer
                </ContextMenuSubTrigger>
                <ContextMenuSubContent>
                  {context.hits.map((index) => (
                    <ContextMenuItem key={index} onSelect={() => actions.select([index])}>
                      <span className="font-mono text-xs">{componentName(page.components[index])}</span>
                      <ContextMenuShortcut>{page.components[index].typeName}</ContextMenuShortcut>
                    </ContextMenuItem>
                  ))}
                </ContextMenuSubContent>
              </ContextMenuSub>
              <ContextMenuSeparator />
            </>
          )}
          <ContextMenuItem disabled={off || facts.count === 0} onSelect={actions.cut}>
            <Scissors /> Cut <ContextMenuShortcut>⌘X</ContextMenuShortcut>
          </ContextMenuItem>
          <ContextMenuItem disabled={facts.count === 0} onSelect={actions.copy}>
            <Copy /> Copy <ContextMenuShortcut>⌘C</ContextMenuShortcut>
          </ContextMenuItem>
          <ContextMenuItem
            disabled={off || !facts.canPaste}
            onSelect={() => actions.paste(context ? { x: context.x, y: context.y } : undefined)}
          >
            <Clipboard /> Paste here <ContextMenuShortcut>⌘V</ContextMenuShortcut>
          </ContextMenuItem>
          {!off && facts.canPaste && facts.clipCount > 0 && free.length > 0 && (
            // Like a new component, a copy can take an id a deleted one left free.
            <ContextMenuItem
              data-menu="paste-free"
              onSelect={() => actions.paste(context ? { x: context.x, y: context.y } : undefined, true)}
            >
              <Clipboard className="opacity-0" /> Paste here, into {freeIdsLabel(free, facts.clipCount)}
            </ContextMenuItem>
          )}
          <ContextMenuItem disabled={off || facts.count === 0} onSelect={() => actions.duplicate()}>
            <CopyPlus /> Duplicate <ContextMenuShortcut>⌘D</ContextMenuShortcut>
          </ContextMenuItem>
          {!off && facts.plain > 0 && free.length > 0 && (
            <ContextMenuItem data-menu="duplicate-free" onSelect={() => actions.duplicate(true)}>
              <CopyPlus className="opacity-0" /> Duplicate into {freeIdsLabel(free, facts.plain)}
            </ContextMenuItem>
          )}
          <ContextMenuItem danger disabled={off || facts.count === 0} onSelect={actions.remove}>
            <Trash2 className="!text-red-400" /> Delete <ContextMenuShortcut>⌫</ContextMenuShortcut>
          </ContextMenuItem>
          <ContextMenuSeparator />
          <ContextMenuItem disabled={off || facts.count === 0} onSelect={() => actions.arrange("front")}>
            <BringToFront /> Bring to front <ContextMenuShortcut>]</ContextMenuShortcut>
          </ContextMenuItem>
          <ContextMenuItem disabled={off || facts.count === 0} onSelect={() => actions.arrange("forward")}>
            <ChevronUp /> Bring forward <ContextMenuShortcut>⌘]</ContextMenuShortcut>
          </ContextMenuItem>
          <ContextMenuItem disabled={off || facts.count === 0} onSelect={() => actions.arrange("backward")}>
            <ChevronDown /> Send backward <ContextMenuShortcut>⌘[</ContextMenuShortcut>
          </ContextMenuItem>
          <ContextMenuItem disabled={off || facts.count === 0} onSelect={() => actions.arrange("back")}>
            <SendToBack /> Send to back <ContextMenuShortcut>[</ContextMenuShortcut>
          </ContextMenuItem>
          <ContextMenuSeparator />
          <ContextMenuItem disabled={facts.count === 0} onSelect={actions.toggleLocked}>
            {facts.locked ? <LockOpen /> : <Lock />} {facts.locked ? "Unlock" : "Lock"}
            <ContextMenuShortcut>⌘⇧L</ContextMenuShortcut>
          </ContextMenuItem>
          <ContextMenuItem disabled={facts.count === 0} onSelect={actions.toggleHidden}>
            {facts.hidden ? <Eye /> : <EyeOff />} {facts.hidden ? "Show" : "Hide while editing"}
            <ContextMenuShortcut>⌘⇧H</ContextMenuShortcut>
          </ContextMenuItem>
          <ContextMenuSeparator />
          <ContextMenuItem onSelect={actions.selectAll}>
            <BoxSelect /> Select all <ContextMenuShortcut>⌘A</ContextMenuShortcut>
          </ContextMenuItem>
          <ContextMenuItem disabled={facts.count === 0} onSelect={() => actions.zoom("selection")}>
            <ZoomIn /> Zoom to selection <ContextMenuShortcut>⇧2</ContextMenuShortcut>
          </ContextMenuItem>
          {off && (
            <>
              <ContextMenuSeparator />
              <ContextMenuLabel className="normal-case tracking-normal">
                {STRUCTURE_OFF_REASON}
              </ContextMenuLabel>
            </>
          )}
        </ContextMenuContent>
      </ContextMenu>

      {prefs.rulers && (
        <Rulers
          size={size}
          zoom={shown.zoom}
          origin={shown}
          page={{ w: width, h: height }}
          marked={marked}
        />
      )}

      {!pending && (
        <CanvasToolbar
          className="absolute left-1/2 top-3 -translate-x-1/2"
          blocks={blocks}
          onPickBlock={onPickBlock}
          catalog={catalog}
          facts={facts}
          actions={actions}
          insertOpen={insertOpen}
          onInsertOpenChange={onInsertOpenChange}
          nextId={page.components.length}
          freeIds={free}
          slot={slot}
          onSlot={onSlot}
        />
      )}
      {placing && (
        <p
          data-placing
          className="pointer-events-none absolute left-1/2 top-[60px] -translate-x-1/2 whitespace-nowrap rounded-md border border-sky-500/40 bg-slate-900 px-2.5 py-1 text-xs text-sky-200 shadow-lg shadow-black/40"
        >
          {"hint" in placing ? (
            placing.hint
          ) : (
            <>
              Click on the page to place a {placing.label.toLowerCase()}, or drag to give it a size. It gets{" "}
              {takes === page.components.length ? "the new" : "the free"} id {takes}. Esc cancels.
            </>
          )}
        </p>
      )}

      <div
        className="absolute inset-x-0 bottom-0 flex h-9 items-center gap-2 border-t border-slate-800 bg-slate-900 pl-3 pr-1.5"
        onPointerDown={(event) => event.stopPropagation()}
      >
        <span className="shrink-0 text-[11px] uppercase tracking-wide text-slate-500">
          Not on screen
        </span>
        <div data-offscreen-tray className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto">
          {offScreen.length === 0 && (
            <span className="truncate text-xs text-slate-500">
              Timers and variables of this page show up here.
            </span>
          )}
          {offScreen.map(({ component, index }) => {
            const selected = selection.includes(index);
            const Icon = component.type === TYPE.TIMER ? Timer : Variable;
            return (
              <Tip key={index} label={`${component.typeName}: select it to see its properties`}>
                <button
                  data-offscreen={componentName(component)}
                  onClick={(event) =>
                    actions.select(
                      event.shiftKey || event.metaKey || event.ctrlKey
                        ? selected
                          ? selection.filter((i) => i !== index)
                          : [...selection, index]
                        : [index]
                    )
                  }
                  className={cn(
                    "flex h-6 shrink-0 items-center gap-1 rounded-md border px-1.5 font-mono text-[11px] outline-none focus-visible:ring-1 focus-visible:ring-sky-500",
                    selected
                      ? "border-sky-500 bg-sky-500/15 text-sky-100"
                      : "border-slate-700 bg-slate-950 text-slate-300 hover:border-slate-500"
                  )}
                >
                  <Icon className={cn("size-3", selected ? "text-sky-300" : "text-slate-500")} />
                  {componentName(component)}
                </button>
              </Tip>
            );
          })}
        </div>

        {blockView && (
          <>
            <span className="mx-1 h-4 w-px shrink-0 bg-slate-700" />
            <Tip label="Show every block in its other state: buttons pressed, toggles on, tiles chosen" keys="⇧L">
              <button
                data-action="show-lit"
                aria-pressed={blockView.lit}
                onClick={() => blockView.onLit(!blockView.lit)}
                className={cn(
                  "flex h-7 shrink-0 items-center gap-1.5 rounded-md border px-2 text-xs outline-none focus-visible:ring-1 focus-visible:ring-sky-500",
                  blockView.lit ? "border-amber-400/60 bg-amber-400/15 text-amber-100" : "border-transparent text-slate-300 hover:bg-slate-800"
                )}
              >
                <Lightbulb className="size-3.5" /> Lit
              </button>
            </Tip>
            {blockView.display !== null && (
              <Tip label="Show the art as the display will: 65,536 colours, dithered, the pixels the file gets" keys="⇧D">
                <button
                  data-action="show-display"
                  aria-pressed={blockView.display}
                  onClick={() => blockView.onDisplay(!blockView.display)}
                  className={cn(
                    "flex h-7 shrink-0 items-center gap-1.5 rounded-md border px-2 text-xs outline-none focus-visible:ring-1 focus-visible:ring-sky-500",
                    blockView.display ? "border-sky-500/60 bg-sky-500/15 text-sky-100" : "border-transparent text-slate-300 hover:bg-slate-800"
                  )}
                >
                  <MonitorSmartphone className="size-3.5" /> As on the display
                </button>
              </Tip>
            )}
          </>
        )}
        <span className="mx-1 h-4 w-px shrink-0 bg-slate-700" />
        <ToolButton icon={Minus} label="Zoom out" keys="−" onClick={() => zoomTo("out")} />
        <DropdownMenu>
          <DropdownMenuTrigger
            data-zoom
            className="flex h-7 w-[76px] shrink-0 items-center justify-between rounded-md border border-slate-700 bg-slate-950 px-2 text-xs tabular-nums text-slate-200 outline-none hover:border-slate-500 focus-visible:border-sky-500"
          >
            {percent(shown.zoom)}
            <ChevronDown className="size-3 text-slate-500" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56">
            <DropdownMenuItem onSelect={() => zoomTo("fit")}>
              Fit the page <DropdownMenuShortcut>⇧1</DropdownMenuShortcut>
            </DropdownMenuItem>
            <DropdownMenuItem disabled={!marked} onSelect={() => zoomTo("selection")}>
              Zoom to selection <DropdownMenuShortcut>⇧2</DropdownMenuShortcut>
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            {[1, 2, 4, 8].map((zoom) => (
              <DropdownMenuItem key={zoom} onSelect={() => zoomTo(zoom)}>
                {percent(zoom)}
                {zoom === 1 && <DropdownMenuShortcut>⌘0</DropdownMenuShortcut>}
              </DropdownMenuItem>
            ))}
            <DropdownMenuSeparator />
            <DropdownMenuLabel>Show</DropdownMenuLabel>
            <DropdownMenuCheckboxItem checked={prefs.snap} onCheckedChange={(snap) => onPrefs({ snap })}>
              Snap while dragging <DropdownMenuShortcut>⇧S</DropdownMenuShortcut>
            </DropdownMenuCheckboxItem>
            <DropdownMenuCheckboxItem checked={prefs.outlines} onCheckedChange={(outlines) => onPrefs({ outlines })}>
              Outlines <DropdownMenuShortcut>⇧O</DropdownMenuShortcut>
            </DropdownMenuCheckboxItem>
            <DropdownMenuCheckboxItem checked={prefs.rulers} onCheckedChange={(rulers) => onPrefs({ rulers })}>
              Rulers <DropdownMenuShortcut>⇧R</DropdownMenuShortcut>
            </DropdownMenuCheckboxItem>
            <DropdownMenuCheckboxItem checked={prefs.grid} onCheckedChange={(grid) => onPrefs({ grid })}>
              Pixel grid from {percent(GRID_FROM_ZOOM)} <DropdownMenuShortcut>⇧G</DropdownMenuShortcut>
            </DropdownMenuCheckboxItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <ToolButton icon={Plus} label="Zoom in" keys="+" onClick={() => zoomTo("in")} />
        <ToolButton icon={Scan} label="Fit the page" keys="⇧1" onClick={() => zoomTo("fit")} />
      </div>
    </div>
  );
});
