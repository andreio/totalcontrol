// The built-in icons: line drawings on a 24 by 24 grid, two units thick with
// round ends, so that at 24 pixels every straight stroke lands on whole pixels.
// Each icon is path data in SVG syntax: `s` is stroked, `b` is stroked and
// filled (solid shapes with soft corners), `f` is filled only (dots).

import { RGB, css } from "./colour";
import { Ctx2D } from "./types";

type IconDef = { s?: string; b?: string; f?: string };

const n2 = (v: number) => String(Math.round(v * 100) / 100);

/** A filled dot, as a path. */
function dot(x: number, y: number, r: number): string {
  return `M${n2(x - r)} ${n2(y)}a${n2(r)} ${n2(r)} 0 1 0 ${n2(2 * r)} 0a${n2(r)} ${n2(r)} 0 1 0 ${n2(-2 * r)} 0z`;
}

const circle = dot;

/** A rectangle with round corners, as a path. */
function rect(x: number, y: number, w: number, h: number, r: number): string {
  return (
    `M${n2(x + r)} ${n2(y)}h${n2(w - 2 * r)}a${n2(r)} ${n2(r)} 0 0 1 ${n2(r)} ${n2(r)}v${n2(h - 2 * r)}` +
    `a${n2(r)} ${n2(r)} 0 0 1 ${n2(-r)} ${n2(r)}h${n2(-(w - 2 * r))}a${n2(r)} ${n2(r)} 0 0 1 ${n2(-r)} ${n2(-r)}` +
    `v${n2(-(h - 2 * r))}a${n2(r)} ${n2(r)} 0 0 1 ${n2(r)} ${n2(-r)}z`
  );
}

/** A closed outline through points given as [angle in degrees, radius] around the centre. */
function polar(points: [number, number][]): string {
  return (
    points
      .map(([angle, radius], i) => {
        const a = (angle * Math.PI) / 180;
        return `${i ? "L" : "M"}${n2(12 + radius * Math.sin(a))} ${n2(12 - radius * Math.cos(a))}`;
      })
      .join("") + "z"
  );
}

function gear(): string {
  const points: [number, number][] = [];
  for (let i = 0; i < 8; i++) {
    const a = i * 45;
    points.push([a - 14, 7], [a - 8.5, 9.6], [a + 8.5, 9.6], [a + 14, 7]);
  }
  return polar(points) + circle(12, 12, 3);
}

function star(): string {
  const points: [number, number][] = [];
  for (let i = 0; i < 5; i++) points.push([i * 72, 9.5], [i * 72 + 36, 4.3]);
  return polar(points);
}

function rays(count: number, from: number, to: number): string {
  let d = "";
  for (let i = 0; i < count; i++) {
    const a = (i * 2 * Math.PI) / count;
    d += `M${n2(12 + from * Math.sin(a))} ${n2(12 - from * Math.cos(a))}L${n2(12 + to * Math.sin(a))} ${n2(12 - to * Math.cos(a))}`;
  }
  return d;
}

const SPEAKER = "M3.5 9.5h3.5l5-4.5v14l-5-4.5H3.5z";

const ICONS: Record<string, IconDef> = {
  // Editing
  edit: { s: "M4 20l1-4.5L16 4.5a2.12 2.12 0 0 1 3 0l.5.5a2.12 2.12 0 0 1 0 3L8.5 19 4 20zM14 6.5l3.5 3.5" },
  copy: { s: rect(9, 9, 12, 12, 2) + "M5 15h-.5A1.5 1.5 0 0 1 3 13.5v-9A1.5 1.5 0 0 1 4.5 3h9A1.5 1.5 0 0 1 15 4.5V5" },
  paste: { s: "M8 5H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2" + rect(8, 3, 8, 4, 1) },
  save: { s: "M5 3h11l5 5v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM8 3v5h7V3M7 21v-7h10v7" },
  // A stack of three discs: stored data (the pedal's "save the loops" button).
  database: { s: "M5 6a7 2.5 0 1 0 14 0a7 2.5 0 1 0-14 0zM5 6v12a7 2.5 0 0 0 14 0V6M5 12a7 2.5 0 0 0 14 0" },
  trash: {
    s: "M4 6.5h16M9.5 6.5v-2a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1v2M6 6.5l1 13A1.5 1.5 0 0 0 8.5 21h7a1.5 1.5 0 0 0 1.5-1.5l1-13M10 11v5.5M14 11v5.5",
  },
  undo: { s: "M3.5 5v5h5M4.6 14a8 8 0 1 0 1.9-7.6L3.5 10" },
  backspace: { s: "M9 5h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9l-6.5-7L9 5zM12 9.5l5 5M17 9.5l-5 5" },
  keyboard: {
    s: rect(2, 6, 20, 12, 2) + "M8.5 14.5h7",
    f: dot(6, 10, 1) + dot(10, 10, 1) + dot(14, 10, 1) + dot(18, 10, 1) + dot(5.5, 14.5, 1) + dot(18.5, 14.5, 1),
  },

  // Directions
  up: { s: "M12 19V5M5 12l7-7 7 7" },
  down: { s: "M12 5v14M19 12l-7 7-7-7" },
  left: { s: "M19 12H5M12 19l-7-7 7-7" },
  right: { s: "M5 12h14M12 5l7 7-7 7" },
  chevronUp: { s: "M6 15l6-6 6 6" },
  chevronDown: { s: "M6 9l6 6 6-6" },
  chevronLeft: { s: "M15 6l-6 6 6 6" },
  chevronRight: { s: "M9 6l6 6-6 6" },
  back: { s: "M9 14L4 9l5-5M4 9h10.5a5.5 5.5 0 0 1 0 11H11" },
  home: { s: "M3.5 11L12 3.5l8.5 7.5M5.5 9.5V20h13V9.5M10 20v-5.5h4V20" },
  swap: { s: "M7 4L3 8l4 4M3 8h14M17 12l4 4-4 4M21 16H7" },
  sync: { s: "M19.5 9.5A8 8 0 0 0 5.2 7.8M4.5 14.5a8 8 0 0 0 14.3 1.7M20 4.5v5h-5M4 19.5v-5h5" },
  upload: { s: "M12 16V5M7 9.5l5-5 5 5M4.5 20h15" },
  download: { s: "M12 4v11M7 10.5l5 5 5-5M4.5 20h15" },

  // Signs
  close: { s: "M6 6l12 12M18 6L6 18" },
  check: { s: "M4.5 12.5l5 5L19.5 7" },
  plus: { s: "M12 5v14M5 12h14" },
  minus: { s: "M5 12h14" },
  warning: { s: "M12 3.5L2.5 20h19L12 3.5zM12 10v4.5", f: dot(12, 17.2, 1.15) },
  info: { s: circle(12, 12, 9) + "M12 11v5.5", f: dot(12, 7.7, 1.15) },
  lock: { s: rect(5, 11, 14, 10, 2) + "M8 11V7.5a4 4 0 0 1 8 0V11" },
  unlock: { s: rect(5, 11, 14, 10, 2) + "M8 11V7.5a4 4 0 0 1 7.7-1.5" },
  star: { s: star() },
  bolt: { s: "M13 2.5L5 13.5h6l-1 8 8-11h-6l1-8z" },
  search: { s: circle(10.5, 10.5, 6.5) + "M15.5 15.5l5 5" },
  eye: { s: "M2.5 12s3.5-6.5 9.5-6.5 9.5 6.5 9.5 6.5-3.5 6.5-9.5 6.5S2.5 12 2.5 12z" + circle(12, 12, 3) },

  // The device
  settings: { s: gear() },
  mixer: { s: "M6 4v5M6 15v5M12 4v2M12 12v8M18 4v8M18 18v2M3.5 12h5M9.5 9h5M15.5 15h5" },
  menu: { s: "M4 6.5h16M4 12h16M4 17.5h16" },
  more: { f: dot(12, 5, 1.9) + dot(12, 12, 1.9) + dot(12, 19, 1.9) },
  list: { s: "M9 6.5h11M9 12h11M9 17.5h11", f: dot(4.5, 6.5, 1.3) + dot(4.5, 12, 1.3) + dot(4.5, 17.5, 1.3) },
  grid: { s: rect(4, 4, 6.5, 6.5, 1.5) + rect(13.5, 4, 6.5, 6.5, 1.5) + rect(4, 13.5, 6.5, 6.5, 1.5) + rect(13.5, 13.5, 6.5, 6.5, 1.5) },
  folder: { s: "M3 7a2 2 0 0 1 2-2h4l2.5 2.5H19a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7z" },
  bank: {
    s: "M4 6c0-1.66 3.58-3 8-3s8 1.34 8 3-3.58 3-8 3-8-1.34-8-3zM4 6v12c0 1.66 3.58 3 8 3s8-1.34 8-3V6M4 12c0 1.66 3.58 3 8 3s8-1.34 8-3",
  },
  preset: { s: "M6 4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v17l-6-4.5L6 21V4z" },
  switch: { s: rect(4, 4, 16, 16, 3.5) + circle(12, 12, 4) },
  amp: { s: rect(3, 4, 18, 16, 2) + "M3 8.5h18" + circle(12, 14.2, 3), f: dot(6.5, 6.3, 0.8) + dot(9.5, 6.3, 0.8) + dot(12.5, 6.3, 0.8) },
  power: { s: "M12 3v9M17.66 6.34A8 8 0 1 1 6.34 6.34" },
  bluetooth: { s: "M7 7l10 10-5 5V2l5 5L7 17" },
  usb: {
    s: "M12 18V4M9.5 6L12 3l2.5 3M12 16l-5-3v-2.5M12 13l5-3V8.5",
    f: dot(12, 19.5, 2) + dot(7, 9.5, 1.6) + rect(15.4, 5.4, 3.2, 3.2, 0.4),
  },
  midi: {
    s: circle(12, 12, 9) + "M10.5 20.6V18h3v2.6",
    f: dot(7, 12, 1.2) + dot(8.46, 8.46, 1.2) + dot(12, 7, 1.2) + dot(15.54, 8.46, 1.2) + dot(17, 12, 1.2),
  },

  // Sound and time
  play: { b: "M8 5.5v13l10.5-6.5L8 5.5z" },
  pause: { b: rect(6.5, 5.5, 3, 13, 0.5) + rect(14.5, 5.5, 3, 13, 0.5) },
  stop: { b: rect(6.5, 6.5, 11, 11, 1) },
  record: { s: circle(12, 12, 9), f: dot(12, 12, 4.5) },
  previous: { b: "M18 5.5v13L8.5 12 18 5.5z", s: "M6 5.5v13" },
  next: { b: "M6 5.5v13l9.5-6.5L6 5.5z", s: "M18 5.5v13" },
  loop: { s: "M17 2l4 4-4 4M3 11v-1a4 4 0 0 1 4-4h14M7 22l-4-4 4-4M21 13v1a4 4 0 0 1-4 4H3" },
  tap: { s: "M10 21v-10a2 2 0 0 1 4 0v10M6.2 12.6a6 6 0 1 1 11.6 0" },
  metronome: { s: "M9.5 3h5L19 21H5L9.5 3zM12 16.5l5.5-9.5M7 15.5h10" },
  clock: { s: circle(12, 12, 9) + "M12 7v5l3.5 2" },
  volume: { s: SPEAKER + "M15.5 9a4.2 4.2 0 0 1 0 6M18 6.2a8 8 0 0 1 0 11.6" },
  mute: { s: SPEAKER + "M16 9.5l5 5M21 9.5l-5 5" },
  tuner: { s: "M3.5 17a8.5 8.5 0 0 1 17 0M12 17l4-7.5M12 5.5v2M5.2 10.2l1.6 1.2", f: dot(12, 17, 1.6) },
  wave: { s: "M2.5 12c1.6-5.3 4.7-5.3 6.3 0s4.7 5.3 6.4 0 4.7-5.3 6.3 0" },
  note: { s: "M9 18V5.5l10-2V16", b: dot(6.5, 18, 2.2) + dot(16.5, 16, 2.2) },
  sun: { s: circle(12, 12, 4) + rays(8, 7.5, 9.5) },
};

export const ICON_NAMES: string[] = Object.keys(ICONS);

type Parsed = { s?: Path2D; b?: Path2D; f?: Path2D };
const parsed = new Map<string, Parsed>();

function pathsOf(name: string): Parsed | undefined {
  let p = parsed.get(name);
  if (!p) {
    const def = ICONS[name];
    if (!def) return undefined;
    p = {};
    if (def.s) p.s = new Path2D(def.s);
    if (def.b) p.b = new Path2D(def.b);
    if (def.f) p.f = new Path2D(def.f);
    parsed.set(name, p);
  }
  return p;
}

export function hasIcon(name: string | undefined): name is string {
  return typeof name === "string" && Object.prototype.hasOwnProperty.call(ICONS, name);
}

/** The stroke width, in pixels, an icon of this size is drawn with. */
export function iconStroke(size: number, weight = 600): number {
  const base = 1 + size / 24;
  return Math.round((base + (weight - 600) / 800) * 4) / 4;
}

/**
 * Draw an icon in the square of `size` pixels whose top left corner is x, y.
 * Whole numbers for x, y and a size of 24 give the sharpest lines.
 */
export function drawIcon(
  ctx: Ctx2D,
  name: string,
  x: number,
  y: number,
  size: number,
  colour: RGB,
  options: { alpha?: number; weight?: number } = {},
): void {
  const p = pathsOf(name);
  if (!p || size <= 0) return;
  const scale = size / 24;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  const paint = css(colour, options.alpha ?? 1);
  ctx.strokeStyle = paint;
  ctx.fillStyle = paint;
  ctx.lineWidth = iconStroke(size, options.weight) / scale;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  if (p.b) {
    ctx.fill(p.b);
    ctx.stroke(p.b);
  }
  if (p.s) ctx.stroke(p.s);
  if (p.f) ctx.fill(p.f);
  ctx.restore();
}
