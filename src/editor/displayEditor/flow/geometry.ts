// The lines of the flow view. Three shapes cover everything:
//
//   arc   between two nodes of the same row: up, over, and down onto the
//         target's top edge;
//   drop  to a node below: down onto its top edge;
//   rise  to a node above: up onto its bottom edge.
//
// A line starts at a point given by the caller (a control's place on its
// page's thumbnail) or, without one, on the edge of the source that faces
// the way it goes.
//
// Pure, so it runs under Node for the tests.

import { Box, Point } from "./layout";

export type Wire = {
  d: string;
  /** Where the line ends, and the direction it arrives from (radians). */
  end: Point;
  angle: number;
  start: Point;
  /** The direction an arrowhead at the start points in, for a line that goes both ways. */
  startAngle: number;
  /** A place on the line for its label. */
  label: Point;
};

export type WireOptions = {
  /** Start here instead of on the source's edge. */
  from?: Point;
  /** Where on the target's edge to arrive, 0..1 along it. Default: the middle. */
  arrive?: number;
  /** Where on the source's edge to leave, 0..1 along it. Default: the middle. */
  leave?: number;
  /** A number that sets lines between the same nodes apart. */
  lane?: number;
};

const cubicAt = (p0: Point, p1: Point, p2: Point, p3: Point, t: number): Point => {
  const u = 1 - t;
  const a = u * u * u;
  const b = 3 * u * u * t;
  const c = 3 * u * t * t;
  const d = t * t * t;
  return { x: a * p0.x + b * p1.x + c * p2.x + d * p3.x, y: a * p0.y + b * p1.y + c * p2.y + d * p3.y };
};

const round = (n: number) => Math.round(n * 10) / 10;
const path = (p0: Point, p1: Point, p2: Point, p3: Point) =>
  `M${round(p0.x)},${round(p0.y)} C${round(p1.x)},${round(p1.y)} ${round(p2.x)},${round(p2.y)} ${round(p3.x)},${round(p3.y)}`;

/** True if the two boxes share most of their height: they stand in one row. */
export const sameRow = (a: Box, b: Box) => {
  const overlap = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return overlap > Math.min(a.h, b.h) * 0.4;
};

const along = (box: Box, t: number) => box.x + box.w * t;

export function wire(source: Box, target: Box, options: WireOptions = {}): Wire {
  const lane = options.lane ?? 0;
  const arrive = options.arrive ?? 0.5;
  const leave = options.leave ?? 0.5;
  let p0: Point;
  let p1: Point;
  let p2: Point;
  let p3: Point;
  let angle: number;
  let startAngle = Math.PI / 2;
  if (source === target || sameRow(source, target)) {
    p3 = { x: along(target, arrive), y: target.y };
    p0 = options.from ?? { x: along(source, leave), y: source.y };
    const top = Math.min(source.y, target.y);
    const lift = 30 + Math.min(74, Math.abs(p3.x - p0.x) * 0.1) + lane * 12;
    const apex = top - lift * 1.34;
    // A line to itself needs some width to be a loop.
    const spread = source === target ? 46 : 0;
    p1 = { x: p0.x - spread, y: apex };
    p2 = { x: p3.x + spread, y: apex };
    angle = Math.PI / 2;
  } else if (target.y >= source.y) {
    p3 = { x: along(target, arrive), y: target.y };
    p0 = options.from ?? { x: along(source, leave), y: source.y + source.h };
    const pull = Math.max(36, (p3.y - p0.y) * 0.5);
    p1 = { x: p0.x, y: p0.y + pull };
    p2 = { x: p3.x, y: p3.y - pull };
    angle = Math.PI / 2;
    startAngle = -Math.PI / 2;
  } else {
    p3 = { x: along(target, arrive), y: target.y + target.h };
    p0 = options.from ?? { x: along(source, leave), y: source.y };
    const pull = Math.max(36, (p0.y - p3.y) * 0.5);
    p1 = { x: p0.x, y: p0.y - pull };
    p2 = { x: p3.x, y: p3.y + pull };
    angle = -Math.PI / 2;
  }
  return { d: path(p0, p1, p2, p3), start: p0, end: p3, angle, startAngle, label: cubicAt(p0, p1, p2, p3, 0.5) };
}

/** A line from a point to wherever the pointer is, while a link is dragged. */
export function looseWire(from: Point, to: Point): Wire {
  const bend = Math.max(30, Math.abs(to.x - from.x) * 0.25);
  const p1 = { x: from.x, y: from.y - bend };
  const p2 = { x: to.x, y: to.y - bend };
  return { d: path(from, p1, p2, to), start: from, end: to, angle: Math.PI / 2, startAngle: Math.PI / 2, label: cubicAt(from, p1, p2, to, 0.5) };
}

/** The three corners of an arrowhead at the end of a wire. */
export function arrowHead(end: Point, angle: number, size = 7): string {
  const back = { x: end.x - Math.cos(angle) * size, y: end.y - Math.sin(angle) * size };
  const side = { x: Math.sin(angle) * size * 0.55, y: -Math.cos(angle) * size * 0.55 };
  return `M${round(back.x + side.x)},${round(back.y + side.y)} L${round(end.x)},${round(end.y)} L${round(back.x - side.x)},${round(back.y - side.y)}`;
}
