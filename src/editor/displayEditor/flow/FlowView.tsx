// The flow view: a map of the project that answers "what happens when I touch
// this?". Pages are drawn as they look, in the order a user meets them; the
// firmware is the lane under them, because in most projects it is where the
// touches go. Lines are read out of the document (event code, attributes) and
// the firmware sources; dragging a control onto a page writes one line of
// code. Nothing is stored but where the user dragged the nodes.
//
// The props are the contract with displayPane.tsx (dev/CONTRACT.md, "Flow
// view" in the firmware repo); see README.md in this folder.

import React from "react";
import { Maximize, Minus, Play, Plus, Shuffle, TriangleAlert, Undo2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { DisplayPage, DisplayProject, FirmwareInfo, ServerStatus } from "../api";
import { CodePlace } from "../code/context";
import { Doc } from "../document";
import { FontProvider, PictureImages } from "../render";
import { linkToPage } from "../actions";
import { Edges } from "./Edges";
import { FirmwareNode } from "./FirmwareNode";
import { looseWire } from "./geometry";
import { buildFlow, computedOf, FIRMWARE, isFreeSlot, NodeId, nodeName, pageNode, pageOfNode, storyOf } from "./graph";
import { autoLayout, boundsOf, Box, GAP_X, perRow, Point, Size } from "./layout";
import { controlPoint, FIRMWARE_MAX_W, FIRMWARE_MIN_W, GHOST_W, NODE_W, pageNodeHeight } from "./metrics";
import { DropState, PageFacts, PageNode } from "./PageNode";
import { Panel, Selection } from "./Panel";
import { Preview } from "./Preview";
import { useFirmware } from "./useFirmware";
import { usePositions } from "./usePositions";
import { useRemembered } from "../inspector/hooks";
import { drawLinks, linksOf } from "./wires";
import { controlWords } from "./words";

export type FlowViewProps = {
  project: DisplayProject;
  doc: Doc;
  status: ServerStatus | null;
  images: PictureImages;
  /**
   * The pages as they are to be drawn, one per page of `doc`, where that
   * differs from the document: a block the editor draws has no pictures until
   * a save, so the pane hands over the pages it draws on the canvas (their
   * art on canvases that `images` holds). Left out, the document's pages are drawn.
   */
  drawn?: DisplayPage[];
  fontProvider?: FontProvider;
  /** Take a changed document as one undo step. */
  onApply: (doc: Doc) => void;
  onShowPage: (pageIndex: number) => void;
  onShowComponent: (pageIndex: number, index: number) => void;
  /** Open a piece of code, at a line (from 1) if given. */
  onJump: (place: CodePlace, line: number, from?: number, to?: number) => void;
  /**
   * What the server read from the firmware sources. Left out, the view asks
   * the server itself (GET /api/firmware) and does without when there is no
   * answer; null says there is none.
   */
  firmware?: FirmwareInfo | null;
};

type View = { x: number; y: number; zoom: number };

type Drag =
  | { kind: "pan"; view: View }
  | { kind: "node"; id: NodeId; key: string; from: Point }
  | { kind: "link"; page: number; component: number };

/** Lines that stay faint on a crowded map until something is picked. */
const QUIET_KINDS: ReadonlySet<string> = new Set(["keyboard", "return", "firmware"]);

const MIN_ZOOM = 0.2;
const MAX_ZOOM = 2;
const GHOST_H = 54;

const sameSize = (a: Size | undefined, b: Size) => a !== undefined && a.w === b.w && a.h === b.h;

/** The kinds of line the legend can hide, each a set of link kinds. */
const LINE_GROUPS = {
  page: ["page"],
  keyboard: ["keyboard", "return"],
  swipe: ["swipe"],
  report: ["report"],
  firmware: ["firmware"],
} as const;
type LineGroup = keyof typeof LINE_GROUPS;

/**
 * A line of the legend. With `onToggle` it is a switch: pressing it takes
 * that kind of line off the map and puts it back.
 */
const LegendLine = ({
  colour,
  dash,
  children,
  group,
  hidden,
  count,
  onToggle,
}: {
  colour: string;
  dash?: string;
  children: React.ReactNode;
  group?: LineGroup;
  hidden?: boolean;
  count?: number;
  onToggle?: () => void;
}) => {
  const body = (
    <>
      <svg width="26" height="6" className="shrink-0">
        <line x1="1" y1="3" x2="25" y2="3" stroke={colour} strokeWidth="1.75" strokeDasharray={dash} strokeLinecap="round" opacity={hidden ? 0.35 : 1} />
      </svg>
      <span className={hidden ? "text-slate-600 line-through" : undefined}>{children}</span>
      {count !== undefined && <span className="tabular-nums text-slate-600">{count}</span>}
    </>
  );
  if (!onToggle) return <span className="flex items-center gap-1.5 whitespace-nowrap">{body}</span>;
  return (
    <button
      type="button"
      data-legend={group}
      aria-pressed={!hidden}
      title={hidden ? "Hidden. Click to show these lines again" : "Click to hide these lines"}
      className="pointer-events-auto flex items-center gap-1.5 whitespace-nowrap rounded px-1 py-0.5 outline-none hover:bg-slate-800 hover:text-slate-200 focus-visible:ring-1 focus-visible:ring-sky-500"
      onPointerDown={(event) => event.stopPropagation()}
      onClick={onToggle}
    >
      {body}
    </button>
  );
};

export function FlowView({
  project,
  doc,
  images,
  drawn: drawnPages,
  fontProvider,
  onApply,
  onShowPage,
  onShowComponent,
  onJump,
  firmware: givenFirmware,
}: FlowViewProps) {
  const { info: firmwareInfo, reload } = useFirmware(givenFirmware);
  const graph = React.useMemo(() => buildFlow(doc, firmwareInfo), [doc, firmwareInfo]);
  const story = React.useMemo(() => storyOf(doc, graph), [doc, graph]);
  const stored = usePositions(project.name);

  // ---- where everything is ----------------------------------------------------------

  const [sizes, setSizes] = React.useState<Record<NodeId, Size>>({});
  const setSize = React.useCallback((id: NodeId, size: Size) => {
    setSizes((previous) => (sameSize(previous[id], size) ? previous : { ...previous, [id]: size }));
  }, []);
  const columns = Math.min(perRow(doc.pages.length + graph.ghosts.length), doc.pages.length + graph.ghosts.length);
  const firmwareWidth = Math.max(FIRMWARE_MIN_W, Math.min(FIRMWARE_MAX_W, columns * NODE_W + (columns - 1) * GAP_X));
  const sizeOf = React.useCallback(
    (id: NodeId): Size =>
      sizes[id] ??
      (id === FIRMWARE
        ? { w: firmwareWidth, h: 230 }
        : pageOfNode(id) !== null
          ? { w: NODE_W, h: pageNodeHeight(project.width, project.height) }
          : { w: GHOST_W, h: GHOST_H }),
    [sizes, firmwareWidth, project.width, project.height]
  );
  const auto = React.useMemo(() => autoLayout(graph, doc.pages.length, sizeOf), [graph, doc.pages.length, sizeOf]);
  const keyOf = React.useCallback(
    (id: NodeId) => {
      const page = pageOfNode(id);
      return page !== null ? `page/${doc.pages[page]?.name ?? page}` : id;
    },
    [doc.pages]
  );
  const { boxes, moved } = React.useMemo(() => {
    const out: Record<NodeId, Box> = {};
    let any = false;
    for (const id of Object.keys(auto)) {
      const kept = stored.positions[keyOf(id)];
      if (kept) any = true;
      out[id] = { ...(kept ?? auto[id]), ...sizeOf(id) };
    }
    return { boxes: out, moved: any };
  }, [auto, stored.positions, keyOf, sizeOf]);
  // Kinds of line the user took off the map (the legend's switches); the graph and what is wrong with it stay whole.
  const [hiddenList, setHiddenList] = useRemembered<LineGroup[]>("flowHiddenLines", []);
  const hiddenKinds = React.useMemo(() => new Set<string>(hiddenList.flatMap((group) => LINE_GROUPS[group] ?? [])), [hiddenList]);
  const allDrawn = React.useMemo(() => drawLinks(graph, boxes, project), [graph, boxes, project]);
  const drawn = React.useMemo(() => (hiddenKinds.size === 0 ? allDrawn : allDrawn.filter((d) => !hiddenKinds.has(d.link.kind))), [allDrawn, hiddenKinds]);
  const toggleLines = (group: LineGroup) => setHiddenList((now) => (now.includes(group) ? now.filter((g) => g !== group) : [...now, group]));
  const linesOf = (group: LineGroup) => allDrawn.filter((d) => (LINE_GROUPS[group] as readonly string[]).includes(d.link.kind)).length;

  // ---- the view onto it -------------------------------------------------------------

  const viewportRef = React.useRef<HTMLDivElement>(null);
  const [viewport, setViewport] = React.useState<Size>({ w: 0, h: 0 });
  React.useLayoutEffect(() => {
    const element = viewportRef.current;
    if (!element) return;
    const measure = () => setViewport({ w: element.clientWidth, h: element.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const [free, setFree] = React.useState<View | null>(null);
  const fitted = React.useMemo((): View => {
    // The nodes and the highest point of the lines over them.
    const lines = drawn.map((d): Box => ({ x: d.wire.label.x, y: d.wire.label.y - 24, w: 0, h: 0 }));
    const bounds = boundsOf([...Object.values(boxes), ...lines]);
    if (!bounds || viewport.w === 0) return { x: 0, y: 0, zoom: 1 };
    // Room all round, and under the map for the legend and the zoom buttons.
    const pad = 28;
    const foot = 44;
    const zoom = Math.max(MIN_ZOOM, Math.min(1, (viewport.w - pad * 2) / bounds.w, (viewport.h - pad * 2 - foot) / bounds.h));
    return {
      zoom,
      x: Math.round((viewport.w - bounds.w * zoom) / 2 - bounds.x * zoom),
      y: Math.round(Math.max(pad, (viewport.h - foot - bounds.h * zoom) / 2) - bounds.y * zoom),
    };
  }, [boxes, drawn, viewport]);
  const view = free ?? fitted;
  const viewRef = React.useRef(view);
  viewRef.current = view;

  const zoomAround = (zoom: number, at?: Point) => {
    const current = viewRef.current;
    const next = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, zoom));
    const centre = at ?? { x: viewport.w / 2, y: viewport.h / 2 };
    const scale = next / current.zoom;
    setFree({ zoom: next, x: centre.x - (centre.x - current.x) * scale, y: centre.y - (centre.y - current.y) * scale });
  };
  const wheel = React.useRef<(event: WheelEvent) => void>();
  wheel.current = (event) => {
    event.preventDefault();
    const box = viewportRef.current!.getBoundingClientRect();
    const current = viewRef.current;
    if (event.ctrlKey || event.metaKey) {
      zoomAround(current.zoom * Math.exp(-event.deltaY * 0.01), { x: event.clientX - box.left, y: event.clientY - box.top });
    } else {
      setFree({ ...current, x: current.x - event.deltaX, y: current.y - event.deltaY });
    }
  };
  React.useEffect(() => {
    const element = viewportRef.current;
    if (!element) return;
    const onWheel = (event: WheelEvent) => wheel.current?.(event);
    element.addEventListener("wheel", onWheel, { passive: false });
    return () => element.removeEventListener("wheel", onWheel);
  }, []);

  // ---- what is picked ---------------------------------------------------------------

  const [picked, setPicked] = React.useState<Selection>(null);
  const [hoverLink, setHoverLink] = React.useState<string | null>(null);
  const [hot, setHot] = React.useState<{ page: number; component: number } | null>(null);
  const [hotTouch, setHotTouch] = React.useState<number | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);
  const [trying, setTrying] = React.useState(false);
  // Link ids are positions in the list: after any change they mean something else.
  const graphRef = React.useRef(graph);
  if (graphRef.current !== graph) {
    graphRef.current = graph;
    if (picked?.kind === "link") setPicked(null);
    if (hoverLink !== null) setHoverLink(null);
  }
  const selection: Selection =
    picked === null
      ? null
      : picked.kind === "page"
        ? picked.page < doc.pages.length
          ? picked
          : null
        : picked.kind === "control"
          ? doc.pages[picked.page]?.components[picked.component] && !isFreeSlot(doc.pages[picked.page].components[picked.component])
            ? picked
            : null
          : picked.kind === "firmware"
            ? graph.firmware
              ? picked
              : null
            : graph.links.some((l) => l.id === picked.id)
              ? picked
              : null;

  const apply = (next: Doc, done: string) => {
    if (next === doc) return;
    setNotice(done);
    onApply(next);
  };
  React.useEffect(() => {
    if (notice === null) return;
    const timer = window.setTimeout(() => setNotice(null), 7000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const active = React.useMemo((): Set<string> | null => {
    if (hoverLink !== null) return new Set([hoverLink]);
    if (hot) {
      const mine = linksOf(graph, { control: hot });
      if (mine.size > 0) return mine;
    }
    if (selection === null) return null;
    if (selection.kind === "link") return new Set([selection.id]);
    if (selection.kind === "control") return linksOf(graph, { control: selection });
    if (selection.kind === "page") return linksOf(graph, { node: pageNode(selection.page) });
    return selection.touch === undefined ? linksOf(graph, { node: FIRMWARE }) : new Set(graph.links.filter((l) => l.kind === "report").map((l) => l.id));
  }, [graph, selection, hoverLink, hot]);
  const selectedLink = selection?.kind === "link" ? selection.id : null;
  // With something picked, the nodes that have nothing to do with it step back.
  const near = React.useMemo((): Set<NodeId> | null => {
    if (selection === null || active === null || active.size === 0) return null;
    const out = new Set<NodeId>();
    for (const link of graph.links) {
      if (active.has(link.id)) {
        out.add(link.from);
        out.add(link.to);
      }
    }
    if (selection.kind === "page" || selection.kind === "control") out.add(pageNode(selection.page));
    if (selection.kind === "firmware") out.add(FIRMWARE);
    return out;
  }, [graph, selection, active]);

  const litTouch =
    hotTouch ??
    (selection?.kind === "firmware" && selection.touch !== undefined
      ? selection.touch
      : hot && graph.controls[hot.page]?.[hot.component] && (graph.controls[hot.page][hot.component].reports.press || graph.controls[hot.page][hot.component].reports.release)
        ? hot.component
        : selection?.kind === "control" && graph.controls[selection.page]?.[selection.component]?.reports.press !== undefined &&
            (graph.controls[selection.page][selection.component].reports.press || graph.controls[selection.page][selection.component].reports.release)
          ? selection.component
          : null);
  const litOnPages = hotTouch ?? (selection?.kind === "firmware" && selection.touch !== undefined ? selection.touch : null);
  const lit = React.useMemo(() => (litOnPages === null ? null : new Set([litOnPages])), [litOnPages]);

  // ---- dragging: the view, a node, or a link out of a control -------------------------

  const [linking, setLinking] = React.useState<{ page: number; component: number; point: Point; over: number | null } | null>(null);
  const dragRef = React.useRef<(Drag & { startX: number; startY: number; moved: boolean }) | null>(null);
  const toMap = (clientX: number, clientY: number): Point => {
    const box = viewportRef.current!.getBoundingClientRect();
    const current = viewRef.current;
    return { x: (clientX - box.left - current.x) / current.zoom, y: (clientY - box.top - current.y) / current.zoom };
  };
  const pageAt = (point: Point, except: number): number | null => {
    for (let p = doc.pages.length - 1; p >= 0; p--) {
      const box = boxes[pageNode(p)];
      if (p !== except && box && point.x >= box.x && point.x <= box.x + box.w && point.y >= box.y && point.y <= box.y + box.h) return p;
    }
    return null;
  };

  const handlers = React.useRef<{ move: (event: PointerEvent) => void; up: (event: PointerEvent) => void }>({ move: () => undefined, up: () => undefined });
  handlers.current.move = (event) => {
    const drag = dragRef.current;
    if (!drag) return;
    const dx = event.clientX - drag.startX;
    const dy = event.clientY - drag.startY;
    if (!drag.moved && Math.hypot(dx, dy) < 4) return;
    drag.moved = true;
    if (drag.kind === "pan") {
      setFree({ ...drag.view, x: drag.view.x + dx, y: drag.view.y + dy });
    } else if (drag.kind === "node") {
      const zoom = viewRef.current.zoom;
      stored.move(drag.key, { x: Math.round(drag.from.x + dx / zoom), y: Math.round(drag.from.y + dy / zoom) }, false);
    } else {
      const point = toMap(event.clientX, event.clientY);
      setLinking({ page: drag.page, component: drag.component, point, over: pageAt(point, drag.page) });
    }
  };
  handlers.current.up = (event) => {
    const drag = dragRef.current;
    dragRef.current = null;
    if (!drag) return;
    if (drag.kind === "pan") {
      if (!drag.moved) setPicked(null);
    } else if (drag.kind === "node") {
      if (drag.moved) {
        const zoom = viewRef.current.zoom;
        stored.move(
          drag.key,
          { x: Math.round(drag.from.x + (event.clientX - drag.startX) / zoom), y: Math.round(drag.from.y + (event.clientY - drag.startY) / zoom) },
          true
        );
      } else {
        const page = pageOfNode(drag.id);
        setPicked(page !== null ? { kind: "page", page } : drag.id === FIRMWARE ? { kind: "firmware" } : null);
      }
    } else {
      const over = drag.moved ? pageAt(toMap(event.clientX, event.clientY), drag.page) : null;
      setLinking(null);
      setPicked({ kind: "control", page: drag.page, component: drag.component });
      if (over !== null) {
        const name = graph.controls[drag.page]?.[drag.component]?.name ?? "It";
        const linked = linkToPage(doc, { page: drag.page, component: drag.component }, over);
        if (!linked) setNotice(`${name} has no touch release event, so it can't change the page.`);
        else if (linked.outcome === "unchanged") setNotice(`${name} already goes to ${doc.pages[over].name}.`);
        else {
          apply(
            linked.doc,
            linked.outcome === "added"
              ? `${name} now goes to ${doc.pages[over].name} when released.`
              : `${name} now goes to ${doc.pages[over].name} instead (it said ${linked.was}).`
          );
        }
      }
    }
  };
  const begin = (event: React.PointerEvent, drag: Drag) => {
    if (event.button !== 0) return;
    event.stopPropagation();
    dragRef.current = { ...drag, startX: event.clientX, startY: event.clientY, moved: false };
    const move = (e: PointerEvent) => handlers.current.move(e);
    const up = (e: PointerEvent) => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      handlers.current.up(e);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
  };
  React.useEffect(() => {
    if (!linking) return;
    const cancel = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      dragRef.current = null;
      setLinking(null);
    };
    window.addEventListener("keydown", cancel);
    return () => window.removeEventListener("keydown", cancel);
  }, [linking]);

  const loose = React.useMemo(() => {
    if (!linking) return null;
    const box = boxes[pageNode(linking.page)];
    const rect = graph.controls[linking.page]?.[linking.component]?.rect;
    if (!box || !rect) return null;
    const start = controlPoint(rect, project.width, project.height);
    return looseWire({ x: box.x + start.x, y: box.y + start.y }, linking.point);
  }, [linking, boxes, graph, project.width, project.height]);

  // ---- what each page says under its picture ------------------------------------------

  const facts = React.useMemo(
    () =>
      doc.pages.map((_, p): PageFacts => {
        const node = pageNode(p);
        const out = graph.links.filter((l) => l.from === node);
        const sources = new Set(out.filter((l) => l.kind === "page" && computedOf(l.to) === null && l.source && l.source.component > 0 && graph.controls[p][l.source.component]?.rect).map((l) => l.source!.component));
        const unseen = new Map<number, string>();
        for (const link of out) {
          if (link.kind !== "page" || !link.source) continue;
          const control = graph.controls[p][link.source.component];
          if (control && !control.rect) unseen.set(control.component, control.component === 0 ? "the page itself" : control.name);
        }
        const problem = graph.problems.find((x) => x.node === node && (x.kind === "unreachable" || x.kind === "deadEnd" || x.kind === "firmwareOnly"));
        return {
          reports: out.find((l) => l.kind === "report")?.count ?? 0,
          swipes: out
            .filter((l) => l.kind === "swipe")
            .map((l) => {
              const to = pageOfNode(l.to);
              return { direction: l.swipe!, name: nodeName(doc, graph, l.to), missing: to === null };
            }),
          links: sources.size,
          keyboards: out.filter((l) => l.kind === "keyboard").length,
          returns: out.some((l) => l.kind === "return"),
          computed: [...new Set(out.flatMap((l) => computedOf(l.to) ?? []))],
          unseen: [...unseen.entries()].map(([component, name]) => ({ component, name })),
          problem: problem
            ? {
                tone: problem.severity,
                text: problem.kind === "unreachable" ? "nothing leads here" : problem.kind === "deadEnd" ? "no way out" : "only the firmware opens this",
              }
            : null,
        };
      }),
    [doc, graph]
  );

  const warnings = graph.problems.filter((p) => p.severity === "warn").length;
  const reported = graph.links.reduce((sum, l) => sum + (l.kind === "report" ? (l.count ?? 0) : 0), 0);
  const displayLinks = drawn.filter((d) => d.tone !== "emerald").length;

  return (
    <section data-view="flow" className="flex min-h-0 flex-1 overflow-hidden rounded-lg border border-slate-800 bg-slate-900">
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex shrink-0 items-start gap-4 border-b border-slate-800 px-4 py-2.5">
          <div className="min-w-0 flex-1">
            <h1 className="text-base font-semibold text-slate-50">Flow</h1>
            <p data-flow-story className="mt-0.5 max-w-4xl text-[13px] leading-relaxed text-slate-400">
              {story.join(" ")}
            </p>
          </div>
          <button
            type="button"
            data-action="try-flow"
            title="Touch the pages and follow the links"
            className="mt-0.5 flex h-7 shrink-0 items-center gap-1.5 rounded-md border border-slate-700 bg-slate-950 px-2 text-xs text-slate-200 outline-none hover:border-slate-600 hover:bg-slate-800 focus-visible:ring-1 focus-visible:ring-sky-500"
            onClick={() => setTrying(true)}
          >
            <Play className="size-3.5 text-sky-400" /> Try it
          </button>
          <button
            type="button"
            data-flow-warnings={warnings}
            className={cn(
              "mt-0.5 flex h-7 shrink-0 items-center gap-1.5 rounded-md border px-2 text-xs outline-none focus-visible:ring-1 focus-visible:ring-sky-500",
              warnings > 0 ? "border-amber-400/40 bg-amber-400/10 text-amber-200 hover:bg-amber-400/15" : "border-slate-700 text-slate-400 hover:bg-slate-800"
            )}
            onClick={() => setPicked(null)}
          >
            {warnings > 0 && <TriangleAlert className="size-3.5" />}
            {warnings > 0 ? `${warnings} to look at` : "Nothing wrong"}
          </button>
        </header>

        <div
          ref={viewportRef}
          data-flow-map
          data-linking={linking ? "" : undefined}
          className={cn("relative min-h-0 flex-1 overflow-hidden bg-slate-950", linking ? "cursor-crosshair" : "cursor-default")}
          style={{
            backgroundImage: "radial-gradient(circle, rgba(148,163,184,0.13) 1px, transparent 1px)",
            backgroundSize: `${24 * view.zoom}px ${24 * view.zoom}px`,
            backgroundPosition: `${view.x}px ${view.y}px`,
          }}
          onPointerDown={(event) => begin(event, { kind: "pan", view: viewRef.current })}
        >
          <div
            data-flow-world
            className="absolute left-0 top-0 origin-top-left"
            style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.zoom})` }}
          >
            {graph.firmware && boxes[FIRMWARE] && (
              <FirmwareNode
                model={graph.firmware}
                pages={doc.pages}
                reported={reported}
                position={boxes[FIRMWARE]}
                width={firmwareWidth}
                selected={selection?.kind === "firmware"}
                dimmed={near !== null && !near.has(FIRMWARE)}
                litTouch={litTouch}
                selectedTouch={selection?.kind === "firmware" ? (selection.touch ?? null) : null}
                onHeaderDown={(event) => begin(event, { kind: "node", id: FIRMWARE, key: FIRMWARE, from: boxes[FIRMWARE] })}
                onSelect={() => setPicked((current) => (current?.kind === "firmware" ? current : { kind: "firmware" }))}
                onTouch={(value) => setPicked({ kind: "firmware", touch: value })}
                onHotTouch={setHotTouch}
                onReload={reload}
                onSize={(size) => setSize(FIRMWARE, size)}
              />
            )}
            {doc.pages.map((page, p) => {
              const id = pageNode(p);
              const box = boxes[id];
              if (!box) return null;
              const drop: DropState = !linking || linking.page === p ? "none" : linking.over === p ? "over" : "target";
              return (
                <PageNode
                  key={page.key ?? `new-${p}`}
                  project={project}
                  page={page}
                  drawn={drawnPages?.[p]}
                  pageIndex={p}
                  images={images}
                  fontProvider={fontProvider}
                  position={box}
                  controls={graph.controls[p]}
                  facts={facts[p]}
                  start={graph.start === p}
                  selected={selection?.kind === "page" && selection.page === p}
                  dimmed={near !== null && !near.has(id) && !linking}
                  selectedControl={selection?.kind === "control" && selection.page === p ? selection.component : null}
                  lit={lit && graph.reportingPages.includes(p) ? lit : null}
                  drop={drop}
                  summaryOf={(component) => controlWords(doc, graph, firmwareInfo, p, component)}
                  onHeaderDown={(event) => begin(event, { kind: "node", id, key: keyOf(id), from: box })}
                  onControlDown={(event, component) => begin(event, { kind: "link", page: p, component })}
                  onHot={(component) => setHot(component === null ? null : { page: p, component })}
                  onOpen={() => onShowPage(p)}
                  onSize={(size) => setSize(id, size)}
                />
              );
            })}
            {graph.ghosts.map((ghost) => {
              const box = boxes[ghost.id];
              if (!box) return null;
              return (
                <div
                  key={ghost.id}
                  data-flow-node={ghost.id}
                  data-flow-handle
                  className={cn(
                    "absolute cursor-grab select-none rounded-lg border border-dashed border-amber-400/70 bg-amber-400/5 px-3 py-2 active:cursor-grabbing"
                  )}
                  style={{ left: box.x, top: box.y, width: GHOST_W, minHeight: GHOST_H }}
                  onPointerDown={(event) => begin(event, { kind: "node", id: ghost.id, key: ghost.id, from: box })}
                >
                  <p className="truncate font-mono text-[12px] text-amber-300">{ghost.label}</p>
                  <p className="text-[11px] leading-snug text-slate-500">does not exist</p>
                </div>
              );
            })}
            <Edges
              drawn={drawn}
              active={active}
              selected={selectedLink}
              labelAll={displayLinks <= 12}
              // On a crowded map what every page has in common steps back: the way to a keyboard and back, and the pages the firmware may open.
              quiet={doc.pages.length > 6 ? QUIET_KINDS : undefined}
              loose={loose}
              onPick={(id) => setPicked({ kind: "link", id })}
              onHover={setHoverLink}
            />
          </div>

          <div data-flow-legend className="pointer-events-none absolute bottom-3 left-3 flex max-w-[calc(100%-200px)] flex-wrap items-center gap-x-2 gap-y-0.5 rounded-md border border-slate-800 bg-slate-950/90 px-1.5 py-1 text-[11px] text-slate-400">
            <LegendLine colour="#38bdf8" group="page" hidden={hiddenList.includes("page")} count={linesOf("page")} onToggle={() => toggleLines("page")}>
              changes the page
            </LegendLine>
            <LegendLine colour="#38bdf8" dash="6 5">only sometimes</LegendLine>
            {linesOf("keyboard") > 0 && (
              <LegendLine colour="#38bdf8" dash="6 5" group="keyboard" hidden={hiddenList.includes("keyboard")} count={linesOf("keyboard")} onToggle={() => toggleLines("keyboard")}>
                to a keyboard and back
              </LegendLine>
            )}
            {linesOf("swipe") > 0 && (
              <LegendLine colour="#38bdf8" dash="1 6" group="swipe" hidden={hiddenList.includes("swipe")} count={linesOf("swipe")} onToggle={() => toggleLines("swipe")}>
                swipe
              </LegendLine>
            )}
            {graph.firmware && (
              <>
                <LegendLine colour="#34d399" group="report" hidden={hiddenList.includes("report")} count={linesOf("report")} onToggle={() => toggleLines("report")}>
                  touches told to the firmware
                </LegendLine>
                {graph.firmware.opens.length > 0 && (
                  <LegendLine colour="#34d399" dash="6 5" group="firmware" hidden={hiddenList.includes("firmware")} count={linesOf("firmware")} onToggle={() => toggleLines("firmware")}>
                    pages the firmware opens
                  </LegendLine>
                )}
              </>
            )}
          </div>

          <div className="absolute bottom-3 right-3 flex items-center gap-1 rounded-md border border-slate-800 bg-slate-950/90 p-0.5 text-slate-400" onPointerDown={(event) => event.stopPropagation()}>
            {moved && (
              <button
                type="button"
                data-action="tidy"
                title="Put every node back where the layout puts it"
                className="flex h-6 items-center gap-1 rounded px-1.5 text-[11px] outline-none hover:bg-slate-800 hover:text-slate-100 focus-visible:ring-1 focus-visible:ring-sky-500"
                onClick={() => {
                  stored.reset();
                  setFree(null);
                }}
              >
                <Shuffle className="size-3.5" /> Tidy up
              </button>
            )}
            <button type="button" aria-label="Zoom out" title="Zoom out" className="flex size-6 items-center justify-center rounded outline-none hover:bg-slate-800 hover:text-slate-100 focus-visible:ring-1 focus-visible:ring-sky-500" onClick={() => zoomAround(view.zoom / 1.25)}>
              <Minus className="size-3.5" />
            </button>
            <span data-flow-zoom className="w-9 text-center text-[11px] tabular-nums">{Math.round(view.zoom * 100)}%</span>
            <button type="button" aria-label="Zoom in" title="Zoom in" className="flex size-6 items-center justify-center rounded outline-none hover:bg-slate-800 hover:text-slate-100 focus-visible:ring-1 focus-visible:ring-sky-500" onClick={() => zoomAround(view.zoom * 1.25)}>
              <Plus className="size-3.5" />
            </button>
            <button type="button" data-action="fit" aria-label="Show everything" title="Show everything" className="flex size-6 items-center justify-center rounded outline-none hover:bg-slate-800 hover:text-slate-100 focus-visible:ring-1 focus-visible:ring-sky-500" onClick={() => setFree(null)}>
              <Maximize className="size-3.5" />
            </button>
          </div>

          {(notice || linking) && (
            <div
              data-flow-notice
              className="pointer-events-none absolute left-1/2 top-3 flex max-w-[80%] -translate-x-1/2 items-center gap-2 rounded-md border border-slate-700 bg-slate-900/95 px-3 py-1.5 text-[13px] text-slate-100 shadow-lg shadow-black/50"
            >
              {linking ? (
                linking.over !== null ? (
                  <>
                    Let go to make <span className="font-mono text-sky-300">{graph.controls[linking.page]?.[linking.component]?.name}</span> go to{" "}
                    <span className="font-mono text-sky-300">{doc.pages[linking.over]?.name}</span>
                  </>
                ) : (
                  <>
                    Drag <span className="font-mono text-sky-300">{graph.controls[linking.page]?.[linking.component]?.name}</span> onto the page it should open
                  </>
                )
              ) : (
                <>
                  {notice}
                  <span className="flex items-center gap-1 text-xs text-slate-400">
                    <Undo2 className="size-3" /> Undo takes it back
                  </span>
                </>
              )}
            </div>
          )}
        </div>
      </div>

      {trying && (
        <Preview project={project} doc={doc} drawn={drawnPages} graph={graph} firmwareInfo={firmwareInfo} images={images} fontProvider={fontProvider} onClose={() => setTrying(false)} />
      )}
      <Panel
        project={project}
        doc={doc}
        graph={graph}
        firmwareInfo={firmwareInfo}
        selection={selection}
        onSelect={setPicked}
        onApply={apply}
        onShowPage={onShowPage}
        onShowComponent={onShowComponent}
        onJump={onJump}
      />
    </section>
  );
}
