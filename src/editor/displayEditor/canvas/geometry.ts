// Rectangle arithmetic for the canvas: bounds, alignment, distribution and
// snapping. Rectangles are in display pixels; a rectangle covers the pixels
// x .. x + w - 1, so its right edge is the line at x + w.

import { Rect } from "../model";

export type Size = { w: number; h: number };

export const contains = (rect: Rect, x: number, y: number) =>
  x >= rect.x && x < rect.x + rect.w && y >= rect.y && y < rect.y + rect.h;

export const intersects = (a: Rect, b: Rect) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

export const sameRect = (a: Rect, b: Rect) =>
  a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;

/** The smallest rectangle around all of them; null for none. */
export function boundsOf(rects: Rect[]): Rect | null {
  if (rects.length === 0) return null;
  const x = Math.min(...rects.map((r) => r.x));
  const y = Math.min(...rects.map((r) => r.y));
  return {
    x,
    y,
    w: Math.max(...rects.map((r) => r.x + r.w)) - x,
    h: Math.max(...rects.map((r) => r.y + r.h)) - y,
  };
}

/** The rectangle between two corners, at least one pixel in size. */
export const rectBetween = (x0: number, y0: number, x1: number, y1: number): Rect => ({
  x: Math.min(x0, x1),
  y: Math.min(y0, y1),
  w: Math.max(1, Math.abs(x1 - x0)),
  h: Math.max(1, Math.abs(y1 - y0)),
});

// ---- align, distribute, match ---------------------------------------------------

export type Align = "left" | "centerX" | "right" | "top" | "centerY" | "bottom";

/** Align to the frame: the selection's bounds, or the page for a single component. */
export function alignRects(rects: Rect[], how: Align, frame: Rect): Rect[] {
  return rects.map((r) => {
    switch (how) {
      case "left":
        return { ...r, x: frame.x };
      case "centerX":
        return { ...r, x: frame.x + Math.round((frame.w - r.w) / 2) };
      case "right":
        return { ...r, x: frame.x + frame.w - r.w };
      case "top":
        return { ...r, y: frame.y };
      case "centerY":
        return { ...r, y: frame.y + Math.round((frame.h - r.h) / 2) };
      case "bottom":
        return { ...r, y: frame.y + frame.h - r.h };
    }
  });
}

/** Equal gaps between neighbours; the outermost two stay where they are. */
export function distributeRects(rects: Rect[], axis: "x" | "y"): Rect[] {
  if (rects.length < 3) return rects;
  const size = axis === "x" ? "w" : "h";
  const order = rects.map((_, i) => i).sort((a, b) => rects[a][axis] - rects[b][axis]);
  const first = rects[order[0]];
  const last = rects[order[order.length - 1]];
  const total = order.reduce((sum, i) => sum + rects[i][size], 0);
  const gap = (last[axis] + last[size] - first[axis] - total) / (rects.length - 1);
  const result = rects.slice();
  let position = first[axis];
  order.forEach((i, n) => {
    if (n > 0 && n < order.length - 1) result[i] = { ...rects[i], [axis]: Math.round(position) };
    position += rects[i][size] + gap;
  });
  return result;
}

// ---- snapping -----------------------------------------------------------------------

/** A line drawn while something is snapped to it. */
export type Guide = { axis: "x" | "y"; at: number; from: number; to: number };

type Line = { at: number; from: number; to: number };

/** The lines along one axis that things can snap to: edges and centres. */
function linesOf(others: Rect[], page: Size, axis: "x" | "y"): Line[] {
  const [size, cross, crossSize] = axis === "x" ? (["w", "y", "h"] as const) : (["h", "x", "w"] as const);
  const all: Rect[] = [{ x: 0, y: 0, ...page }, ...others];
  return all.flatMap((r) =>
    [r[axis], r[axis] + r[size] / 2, r[axis] + r[size]].map((at) => ({
      at,
      from: r[cross],
      to: r[cross] + r[crossSize],
    }))
  );
}

/** The smallest shift (within `threshold`) that puts one of `points` on a line. */
function nearest(points: number[], lines: Line[], threshold: number) {
  let best: number | null = null;
  for (const point of points) {
    for (const line of lines) {
      const delta = Math.round(line.at - point);
      if (Math.abs(delta) <= threshold && (best === null || Math.abs(delta) < Math.abs(best))) {
        best = delta;
      }
    }
  }
  return best ?? 0;
}

function guidesFor(rect: Rect, lines: Line[], axis: "x" | "y", points: number[]): Guide[] {
  const [cross, crossSize] = axis === "x" ? (["y", "h"] as const) : (["x", "w"] as const);
  const guides = new Map<number, Guide>();
  for (const line of lines) {
    if (!points.some((point) => Math.abs(point - line.at) < 0.5)) continue;
    const at = Math.round(line.at);
    const guide = guides.get(at) ?? { axis, at, from: rect[cross], to: rect[cross] + rect[crossSize] };
    guide.from = Math.min(guide.from, line.from);
    guide.to = Math.max(guide.to, line.to);
    guides.set(at, guide);
  }
  return [...guides.values()];
}

const pointsOf = (rect: Rect, axis: "x" | "y") => {
  const size = axis === "x" ? rect.w : rect.h;
  return [rect[axis], rect[axis] + size / 2, rect[axis] + size];
};

/**
 * Where a moved rectangle lands when its edges and centre snap to those of
 * `others` and of the page, with the lines to show for it.
 */
export function snapMove(rect: Rect, others: Rect[], page: Size, threshold: number) {
  const snapped = { ...rect };
  const guides: Guide[] = [];
  for (const axis of ["x", "y"] as const) {
    const lines = linesOf(others, page, axis);
    snapped[axis] += nearest(pointsOf(rect, axis), lines, threshold);
  }
  for (const axis of ["x", "y"] as const) {
    guides.push(...guidesFor(snapped, linesOf(others, page, axis), axis, pointsOf(snapped, axis)));
  }
  return { rect: snapped, guides };
}

/** Which edges a resize handle moves: [left, top, right, bottom]. */
export type Edges = [number, number, number, number];

/** A rectangle with some edges moved by (dx, dy); an edge stops a pixel short of its opposite. */
/**
 * The smallest width and height a component may have: Nextion Editor refuses
 * to open a project that holds one under 2 by 2, and so does the server's save.
 */
export const MIN_SIZE = 2;

export function resizeRect(rect: Rect, edges: Edges, dx: number, dy: number): Rect {
  const [left, top, right, bottom] = edges;
  // Nothing gets smaller than MIN_SIZE: Nextion Editor does not open a project with less.
  const moveLeft = left ? Math.min(dx, rect.w - MIN_SIZE) : 0;
  const moveTop = top ? Math.min(dy, rect.h - MIN_SIZE) : 0;
  return {
    x: rect.x + moveLeft,
    y: rect.y + moveTop,
    w: Math.max(MIN_SIZE, rect.w - moveLeft + (right ? dx : 0)),
    h: Math.max(MIN_SIZE, rect.h - moveTop + (bottom ? dy : 0)),
  };
}

/** Like snapMove, for the edges a resize is moving. */
export function snapResize(
  rect: Rect,
  edges: Edges,
  others: Rect[],
  page: Size,
  threshold: number
) {
  const [left, top, right, bottom] = edges;
  let { x, y, w, h } = rect;
  const xLines = linesOf(others, page, "x");
  const yLines = linesOf(others, page, "y");
  if (left) {
    const d = Math.min(nearest([x], xLines, threshold), w - 1);
    x += d;
    w -= d;
  } else if (right) {
    w = Math.max(1, w + nearest([x + w], xLines, threshold));
  }
  if (top) {
    const d = Math.min(nearest([y], yLines, threshold), h - 1);
    y += d;
    h -= d;
  } else if (bottom) {
    h = Math.max(1, h + nearest([y + h], yLines, threshold));
  }
  const snapped = { x, y, w, h };
  const guides = [
    ...(left || right ? guidesFor(snapped, xLines, "x", [left ? x : x + w]) : []),
    ...(top || bottom ? guidesFor(snapped, yLines, "y", [top ? y : y + h]) : []),
  ];
  return { rect: snapped, guides };
}

/** Each rectangle of a group after the group's bounds went from `from` to `to`. */
export function scaleRects(rects: Rect[], from: Rect, to: Rect): Rect[] {
  if (rects.length === 1) return [to];
  const sx = to.w / from.w;
  const sy = to.h / from.h;
  return rects.map((r) => {
    const x = Math.round(to.x + (r.x - from.x) * sx);
    const y = Math.round(to.y + (r.y - from.y) * sy);
    return {
      x,
      y,
      w: Math.max(1, Math.round(to.x + (r.x + r.w - from.x) * sx) - x),
      h: Math.max(1, Math.round(to.y + (r.y + r.h - from.y) * sy) - y),
    };
  });
}
