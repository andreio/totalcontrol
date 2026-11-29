// Where the nodes go when nothing is stored: pages in reading order of the
// flow (the start page first, then what it leads to), in rows; the firmware
// as a lane under them. Arcs between pages of a row run above the row, the
// conversation with the firmware runs straight down, so the two never cross.
//
// Pure, so it runs under Node for the tests.

import { FIRMWARE, FlowGraph, NodeId, pageNode, pageOfNode } from "./graph";

export type Point = { x: number; y: number };
export type Size = { w: number; h: number };
export type Box = Point & Size;
export type Positions = Record<NodeId, Point>;

export const GAP_X = 64;
/** Between rows: room for the arcs of the row below. */
export const GAP_Y = 132;
/** Between the last row of pages and the firmware. */
export const LANE_GAP = 108;

/** Pages in the order a reader meets them: breadth first from the start page
 *  along links made on the display, then whatever was not reached. */
export function readingOrder(graph: FlowGraph, pageCount: number): number[] {
  const next = new Map<number, number[]>();
  for (const link of graph.links) {
    // A keyboard page is a tool many pages borrow, not a step of the story: it comes last, with whatever else nothing leads to.
    if (link.kind === "report" || link.kind === "firmware" || link.kind === "return" || link.kind === "keyboard") continue;
    const from = pageOfNode(link.from);
    const to = pageOfNode(link.to);
    if (from === null || to === null || from === to) continue;
    if (!next.has(from)) next.set(from, []);
    if (!next.get(from)!.includes(to)) next.get(from)!.push(to);
  }
  const order: number[] = [];
  const seen = new Set<number>();
  const walk = (root: number) => {
    if (seen.has(root) || root >= pageCount) return;
    const queue = [root];
    seen.add(root);
    while (queue.length > 0) {
      const page = queue.shift()!;
      order.push(page);
      for (const to of next.get(page) ?? []) {
        if (!seen.has(to) && to < pageCount) {
          seen.add(to);
          queue.push(to);
        }
      }
    }
  };
  // Keyboard pages: what a `key` opens, and what goes back to whoever opened it.
  const keyboards = new Set<number>();
  for (const link of graph.links) {
    const page = link.kind === "keyboard" ? pageOfNode(link.to) : link.kind === "return" ? pageOfNode(link.from) : null;
    if (page !== null) keyboards.add(page);
  }
  walk(graph.start);
  for (let p = 0; p < pageCount; p++) if (!keyboards.has(p)) walk(p);
  for (let p = 0; p < pageCount; p++) walk(p);
  return order;
}

/** How many nodes a row holds: one row while it stays readable, then rows
 *  that keep the whole about as wide as a screen. */
export const perRow = (count: number) => (count <= 5 ? Math.max(1, count) : Math.ceil(Math.sqrt(count * 1.6)));

export function autoLayout(graph: FlowGraph, pageCount: number, sizeOf: (id: NodeId) => Size): Positions {
  const positions: Positions = {};
  // Ghosts (a page that does not exist, a page chosen at run time) follow the
  // page that leads to them.
  const sequence: NodeId[] = [];
  for (const page of readingOrder(graph, pageCount)) {
    sequence.push(pageNode(page));
    for (const ghost of graph.ghosts) {
      const first = graph.links.find((l) => l.to === ghost.id);
      if (first && first.from === pageNode(page) && !sequence.includes(ghost.id)) sequence.push(ghost.id);
    }
  }
  for (const ghost of graph.ghosts) if (!sequence.includes(ghost.id)) sequence.push(ghost.id);

  const columns = perRow(pageCount + graph.ghosts.length);
  let y = 0;
  let right = 0;
  for (let i = 0; i < sequence.length; i += columns) {
    const row = sequence.slice(i, i + columns);
    let x = 0;
    let height = 0;
    for (const id of row) {
      const size = sizeOf(id);
      positions[id] = { x, y };
      x += size.w + GAP_X;
      height = Math.max(height, size.h);
    }
    right = Math.max(right, x - GAP_X);
    y += height + GAP_Y;
  }
  if (graph.firmware) {
    const size = sizeOf(FIRMWARE);
    const bottom = sequence.length > 0 ? y - GAP_Y : 0;
    positions[FIRMWARE] = { x: Math.round((right - size.w) / 2), y: bottom + LANE_GAP };
  }
  return positions;
}

/** The box around some boxes; null for none. */
export function boundsOf(boxes: Box[]): Box | null {
  if (boxes.length === 0) return null;
  const x = Math.min(...boxes.map((b) => b.x));
  const y = Math.min(...boxes.map((b) => b.y));
  return {
    x,
    y,
    w: Math.max(...boxes.map((b) => b.x + b.w)) - x,
    h: Math.max(...boxes.map((b) => b.y + b.h)) - y,
  };
}
