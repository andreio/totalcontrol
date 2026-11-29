// What the looks are painted with: bodies, lines, lamps, and the colours a
// variant takes in each state.

import { RGB, css, darken, mix, to565 } from "./colour";
import { drawIcon, hasIcon } from "./icons";
import { Box, TextStyle, drawText } from "./text";
import { Resolved, inkOnTone, lift, toneColour } from "./theme";
import { BlockLook, BlockState, Ctx2D, LabelBox, LookField, NamedLabelBox, PartBox, Tone } from "./types";

/** Everything one drawing is made from, worked out once. */
export type Job = {
  look: BlockLook;
  t: Resolved;
  state: BlockState;
  w: number;
  h: number;
  value: number | undefined;
  part: string | undefined;
  /** The states, taken apart. */
  pressed: boolean;
  lit: boolean;
  disabled: boolean;
  /** The body's box: the block's box less the theme's margin. */
  body: Box;
  /** Corner radius of the body. */
  r: number;
  tone: Tone;
};

export function roundRectPath(ctx: Ctx2D, x: number, y: number, w: number, h: number, r: number): void {
  const radius = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  if (radius <= 0) {
    ctx.rect(x, y, w, h);
    return;
  }
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

export function fillRound(ctx: Ctx2D, b: Box, r: number, colour: RGB, alpha = 1): void {
  if (b.w <= 0 || b.h <= 0) return;
  roundRectPath(ctx, b.x, b.y, b.w, b.h, r);
  ctx.fillStyle = css(colour, alpha);
  ctx.fill();
}

/**
 * The piece of a rounded shape that lies in an upright rectangle (whole
 * pixels): a bar's filled part, one pressed side of a body. The shape's own
 * outline keeps its smooth edge, which clipping to the round shape would not
 * (browsers clip without smoothing).
 */
export function fillRoundPart(ctx: Ctx2D, shape: Box, r: number, part: Box, colour: RGB): void {
  if (part.w <= 0 || part.h <= 0) return;
  ctx.save();
  ctx.beginPath();
  ctx.rect(Math.round(part.x), Math.round(part.y), Math.round(part.w), Math.round(part.h));
  ctx.clip();
  fillRound(ctx, shape, r, colour);
  ctx.restore();
}

/** A line of the given width just inside the edge of a box. */
export function strokeRound(ctx: Ctx2D, b: Box, r: number, colour: RGB, width: number, alpha = 1): void {
  if (b.w <= width || b.h <= width) return;
  const half = width / 2;
  roundRectPath(ctx, b.x + half, b.y + half, b.w - width, b.h - width, Math.max(0, r - half));
  ctx.strokeStyle = css(colour, alpha);
  ctx.lineWidth = width;
  ctx.stroke();
}

export function fillRect(ctx: Ctx2D, x: number, y: number, w: number, h: number, colour: RGB, alpha = 1): void {
  ctx.fillStyle = css(colour, alpha);
  ctx.fillRect(x, y, w, h);
}

export function fillCircle(ctx: Ctx2D, cx: number, cy: number, radius: number, colour: RGB, alpha = 1): void {
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.fillStyle = css(colour, alpha);
  ctx.fill();
}

export function strokeCircle(ctx: Ctx2D, cx: number, cy: number, radius: number, colour: RGB, width: number, alpha = 1): void {
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.strokeStyle = css(colour, alpha);
  ctx.lineWidth = width;
  ctx.stroke();
}

/** Light spilling past a lit body: a few one-pixel rings that fade out. Stays within `reach` pixels. */
export function halo(ctx: Ctx2D, b: Box, r: number, colour: RGB, reach: number, strength = 0.5): void {
  const rings = Math.max(0, Math.floor(reach));
  for (let i = 1; i <= rings; i++) {
    const alpha = strength * Math.pow(1 - (i - 1) / rings, 1.7);
    roundRectPath(ctx, b.x - i + 0.5, b.y - i + 0.5, b.w + 2 * i - 1, b.h + 2 * i - 1, r + i - 0.5);
    ctx.strokeStyle = css(colour, alpha);
    ctx.lineWidth = 1;
    ctx.stroke();
  }
}

export function haloCircle(ctx: Ctx2D, cx: number, cy: number, radius: number, colour: RGB, reach: number, strength = 0.5): void {
  const rings = Math.max(0, Math.floor(reach));
  for (let i = 1; i <= rings; i++) {
    strokeCircle(ctx, cx, cy, radius + i - 0.5, colour, 1, strength * Math.pow(1 - (i - 1) / rings, 1.7));
  }
}

/** The colours and manner of one body. */
export type Skin = {
  fill: RGB | null;
  border: RGB | null;
  borderWidth: number;
  /** The main text and icon colour. */
  ink: RGB;
  /** Secondary text on this body. */
  quiet: RGB;
  /** Has the lit top edge and the shadow line (when the theme's bodies are raised). */
  raised: boolean;
  /** Pressed in: no lift, a shaded top edge, content one pixel lower. */
  sunk: boolean;
  glow: RGB | null;
};

export type Variant = "filled" | "tonal" | "outline" | "ghost";

/** What the page looks like behind a body with no fill, for mixing. */
const ground = (t: Resolved) => t.surface;

/**
 * A ground coloured by a tone. On a light theme that is a plain mix. On a dark
 * one a bright colour mixed into the dark ground only turns it grey (amber on
 * navy most of all), so a faint tint is left out altogether and a stronger one
 * goes to a deep shade of the tone itself: a lamp seen dimmed.
 */
export function tintOn(t: Resolved, base: RGB, c: RGB, amount: number): RGB {
  if (t.light) return mix(base, c, amount);
  if (amount < 0.15) return base;
  return mix(base, darken(c, 0.66), Math.min(1, 0.5 + amount));
}

export const tint = (t: Resolved, c: RGB, amount: number) => tintOn(t, t.raised, c, amount);

/**
 * The skin of a body: `lit` is a toggle that is on (a filled body in its tone,
 * whatever the variant's idle look is).
 */
export function skinOf(
  t: Resolved,
  variant: Variant,
  tone: Tone,
  state: { pressed: boolean; lit: boolean; disabled: boolean },
): Skin {
  const neutral = tone === "neutral";
  const c = toneColour(t, tone);
  const borderWidth = 2;
  let skin: Skin;
  // What "pressed" does to a filled body: it dims towards the page.
  const dim = (fill: RGB) => mix(fill, t.light ? t.text : darken(t.surface, 0.3), t.light ? 0.22 : 0.28);
  if (state.lit) {
    const fill = neutral ? t.text : c;
    skin = { fill, border: null, borderWidth, ink: inkOnTone(t, fill), quiet: inkOnTone(t, fill), raised: true, sunk: false, glow: fill };
    if (state.pressed) skin = { ...skin, fill: dim(fill), raised: false, sunk: true, glow: null };
  } else if (variant === "filled") {
    // Neutral filled is the text colour itself: the strongest thing on the page without using a colour.
    const fill = neutral ? t.text : c;
    const ink = inkOnTone(t, fill);
    skin = { fill, border: null, borderWidth, ink, quiet: ink, raised: true, sunk: false, glow: null };
    if (state.pressed) skin = { ...skin, fill: dim(fill), raised: false, sunk: true };
  } else if (variant === "tonal") {
    // The body stays the theme's own; the colour is in the ink. Bodies tinted
    // with a bright colour turn to mud on a dark ground, so the tint is a breath.
    const fill = neutral ? t.raised : tint(t, c, t.light ? 0.12 : 0.08);
    const ink = neutral ? t.text : t.light ? mix(c, t.text, 0.35) : mix(c, t.text, 0.08);
    skin = { fill, border: null, borderWidth, ink, quiet: t.muted, raised: true, sunk: false, glow: null };
    if (state.pressed) {
      skin = { ...skin, fill: neutral ? lift(t, t.raised, 0.18) : tint(t, c, t.light ? 0.3 : 0.42), raised: false, sunk: true };
    }
  } else if (variant === "outline") {
    const border = neutral ? mix(ground(t), t.text, 0.4) : mix(ground(t), c, 0.62);
    const ink = neutral ? t.text : t.light ? mix(c, t.text, 0.25) : c;
    skin = { fill: null, border, borderWidth, ink, quiet: t.muted, raised: false, sunk: false, glow: null };
    if (state.pressed) {
      skin = { ...skin, fill: neutral ? mix(ground(t), t.text, 0.16) : tintOn(t, ground(t), c, 0.34), border: neutral ? t.text : c, sunk: true };
    }
  } else {
    const ink = neutral ? t.text : t.light ? mix(c, t.text, 0.25) : c;
    skin = { fill: null, border: null, borderWidth, ink, quiet: t.muted, raised: false, sunk: false, glow: null };
    if (state.pressed) skin = { ...skin, fill: neutral ? mix(ground(t), t.text, 0.14) : tintOn(t, ground(t), c, 0.3), sunk: true };
  }
  if (state.disabled) {
    const base = skin.fill ? mix(ground(t), t.raised, 0.72) : null;
    const on = base ?? ground(t);
    skin = {
      fill: base,
      border: skin.border ? mix(ground(t), t.muted, 0.3) : null,
      borderWidth,
      ink: mix(on, t.muted, 0.5),
      quiet: mix(on, t.muted, 0.4),
      raised: false,
      sunk: false,
      glow: null,
    };
  }
  return skin;
}

/** Paint a body. The glow and the shadow line use the margin around the box, never more than `margin` pixels. */
export function drawBody(ctx: Ctx2D, t: Resolved, b: Box, r: number, skin: Skin, margin: number): void {
  if (b.w <= 0 || b.h <= 0) return;
  const lifted = skin.raised && t.depth === "raised";
  if (skin.glow && t.glow && margin > 0) halo(ctx, b, r, skin.glow, Math.min(margin, 4), 0.42);
  if (lifted && skin.fill && margin > 0) {
    // The shadow line: the same shape one pixel lower, of which only the lower edge shows.
    roundRectPath(ctx, b.x, b.y + 1, b.w, b.h, r);
    ctx.fillStyle = css(t.shadow, skin.glow && t.glow ? 0.55 : 1);
    ctx.fill();
  }
  if (skin.fill) fillRound(ctx, b, r, skin.fill);
  if (skin.border) strokeRound(ctx, b, r, skin.border, Math.min(skin.borderWidth, b.w / 4, b.h / 4));
  if (skin.fill && (lifted || (skin.sunk && t.depth === "raised"))) {
    // A one-pixel line inside the top edge, fading down the sides: light on a raised body, shade on a pressed one.
    ctx.save();
    const fade = ctx.createLinearGradient(0, b.y, 0, b.y + Math.min(b.h, Math.max(r + 2, 8)));
    const [cr, cg, cb] = skin.sunk ? [0, 0, 0] : [255, 255, 255];
    const strength = skin.sunk ? 0.3 : t.light ? 0.6 : 0.17;
    fade.addColorStop(0, `rgba(${cr},${cg},${cb},${strength})`);
    fade.addColorStop(1, `rgba(${cr},${cg},${cb},0)`);
    roundRectPath(ctx, b.x + 0.5, b.y + 0.5, b.w - 1, b.h - 1, Math.max(0, r - 0.5));
    ctx.strokeStyle = fade;
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.restore();
  }
}

/** A round lamp: a dark well with a rim when off, a glowing disc when on. */
export function drawLamp(ctx: Ctx2D, t: Resolved, cx: number, cy: number, radius: number, colour: RGB, on: boolean, reach: number, dim = false): void {
  const rim = Math.max(2, Math.round(radius / 6));
  if (on) {
    if (t.glow) haloCircle(ctx, cx, cy, radius, colour, reach, 0.45);
    fillCircle(ctx, cx, cy, radius, t.light ? t.text : t.text);
    fillCircle(ctx, cx, cy, radius - rim, t.light ? t.raised : darken(t.surface, 0.35));
    fillCircle(ctx, cx, cy, Math.max(1, radius - rim - Math.max(2, Math.round(radius / 5))), colour);
  } else {
    const ring = dim ? mix(t.surface, t.muted, 0.4) : mix(t.surface, t.text, t.light ? 0.55 : 0.62);
    fillCircle(ctx, cx, cy, radius, ring);
    fillCircle(ctx, cx, cy, radius - rim, t.light ? t.raised : darken(t.surface, 0.35));
  }
}

export function inset(b: Box, by: number): Box {
  return { x: b.x + by, y: b.y + by, w: Math.max(0, b.w - 2 * by), h: Math.max(0, b.h - 2 * by) };
}

/** The text style of a block's main label. */
export function labelStyle(job: Job, size: number, colour: RGB, align: "left" | "center" | "right" = "center"): TextStyle {
  return { typeface: job.t.typeface, weight: job.t.weight, size, colour, align, caps: job.t.caps };
}

/** Small secondary text: one step lighter in weight unless that leaves it thin. */
export function captionStyle(job: Job, size: number, colour: RGB, align: "left" | "center" | "right" = "left"): TextStyle {
  return { typeface: job.t.typeface, weight: Math.max(500, job.t.weight - 100), size, colour, align, caps: job.t.caps, minSize: 9 };
}

/** The label size a body of this height gets when the look names none. */
export function autoTextSize(height: number): number {
  if (height >= 64) return 22;
  if (height >= 50) return 19;
  if (height >= 40) return 17;
  if (height >= 34) return 16;
  if (height >= 28) return 14;
  if (height >= 22) return 12;
  return 11;
}

/** The icon size a body gets when the look names none: 24 wherever it fits, as that is the sharpest. */
export function autoIconSize(width: number, height: number): number {
  const room = Math.min(width, height);
  if (room >= 76) return 40;
  if (room >= 48) return 32;
  if (room >= 34) return 24;
  if (room >= 26) return 20;
  if (room >= 20) return 16;
  return Math.max(8, room - 4);
}

export function textSizeOf(job: Job, height: number): number {
  const asked = job.look.textSize;
  return typeof asked === "number" && asked > 0 ? Math.max(8, Math.min(96, Math.round(asked))) : autoTextSize(height);
}

export function iconSizeOf(job: Job, width: number, height: number): number {
  const asked = job.look.iconSize;
  return typeof asked === "number" && asked > 0 ? Math.max(8, Math.min(96, Math.round(asked))) : autoIconSize(width, height);
}

export function iconOf(job: Job): string | null {
  return hasIcon(job.look.icon) ? job.look.icon : null;
}

/** The label to draw: none when it is live (the art leaves its place empty). */
export function bakedLabel(job: Job): string {
  return job.look.labelLive ? "" : (job.look.label ?? "");
}

export function named(part: string, box: Box, colour: RGB, align: LabelBox["align"], size: number): NamedLabelBox {
  return {
    part,
    x: Math.round(box.x),
    y: Math.round(box.y),
    w: Math.max(0, Math.round(box.w)),
    h: Math.max(0, Math.round(box.h)),
    colour: to565(colour),
    align,
    size,
  };
}

/**
 * Where an icon and a label go inside a box: the icon alone in the middle,
 * the label alone, the icon above the label, or the two side by side.
 */
export type Content = {
  icon: { x: number; y: number; size: number } | null;
  label: Box | null;
  align: "left" | "center" | "right";
  stacked: boolean;
};

/** Whether an icon and a label in this box go one above the other. */
export function isStacked(job: Job, area: Box): boolean {
  if (job.look.layout === "stack") return true;
  if (job.look.layout === "inline") return false;
  return area.h >= 40 && area.w < area.h * 1.9;
}

/**
 * `labelWidth` is the width the label needs, for centring the pair when they
 * are side by side; pass the whole width for a live label, whose text is not known.
 */
export function arrange(
  job: Job,
  area: Box,
  icon: string | null,
  hasLabel: boolean,
  textSize: number,
  labelWidth: number,
  alignAsked?: "left" | "center" | "right",
): Content {
  const align = alignAsked ?? job.look.align ?? "center";
  if (!icon && !hasLabel) return { icon: null, label: null, align, stacked: false };
  if (!icon) return { icon: null, label: area, align, stacked: false };
  let size = iconSizeOf(job, area.w, area.h);
  if (!hasLabel) {
    return {
      icon: { x: Math.round(area.x + (area.w - size) / 2), y: Math.round(area.y + (area.h - size) / 2), size },
      label: null,
      align,
      stacked: false,
    };
  }
  if (isStacked(job, area)) {
    const lineHeight = Math.max(9, Math.round(textSize * 0.8));
    const gap = area.h >= 50 ? 5 : 3;
    if (!job.look.iconSize) size = Math.min(size, area.h >= 70 ? 32 : 24, Math.max(12, area.h - lineHeight - gap - 2));
    const total = size + gap + lineHeight;
    const top = Math.round(area.y + (area.h - total) / 2);
    return {
      icon: { x: Math.round(area.x + (area.w - size) / 2), y: top, size },
      label: { x: area.x, y: top + size + gap, w: area.w, h: lineHeight },
      align: "center",
      stacked: true,
    };
  }
  if (!job.look.iconSize) size = Math.min(size, 24, Math.max(12, area.h - 8));
  const gap = Math.max(4, Math.round(size / 4));
  const width = Math.min(area.w, size + gap + labelWidth);
  const left = align === "left" ? area.x : align === "right" ? area.x + area.w - width : Math.round(area.x + (area.w - width) / 2);
  return {
    icon: { x: left, y: Math.round(area.y + (area.h - size) / 2), size },
    label: { x: left + size + gap, y: area.y, w: Math.max(0, width - size - gap), h: area.h },
    align: "left",
    stacked: false,
  };
}

/** Draw what `arrange` placed. */
export function drawContent(ctx: Ctx2D, job: Job, content: Content, icon: string | null, label: string, style: TextStyle, iconColour: RGB, dy = 0): void {
  if (content.icon && icon) drawIcon(ctx, icon, content.icon.x, content.icon.y + dy, content.icon.size, iconColour, { weight: job.t.weight });
  if (content.label && label) drawText(ctx, label, { ...content.label, y: content.label.y + dy }, { ...style, align: content.align });
}

/** One kind of block: what the registry in looks/index.ts holds. */
export type KindDef = {
  /** The states it is drawn in, "normal" first. */
  states: BlockState[];
  /** The look a new block of this kind starts with. */
  defaults: (t: Resolved) => BlockLook;
  /** What the inspector offers. */
  fields: LookField[];
  /** Draw at 0, 0 into a canvas of the job's size. */
  draw: (ctx: Ctx2D, job: Job) => void;
  /** The live text areas, whether or not the look uses them live. `ctx` is for measuring only. */
  labels: (ctx: Ctx2D, job: Job) => NamedLabelBox[];
  /** The pieces that are touched on their own, if the kind has any. */
  parts?: (ctx: Ctx2D, job: Job) => PartBox[];
};
