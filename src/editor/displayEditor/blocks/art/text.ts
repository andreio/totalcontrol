// Baked text: the typefaces, and drawing one line into a box.
//
// The typefaces are ones a browser has without a download (the first name in
// each list is what macOS has; the rest stand in elsewhere). A baked label is
// therefore drawn by the machine the editor runs on: the same machine always
// gives the same pixels, another one may differ by a pixel here and there.

import { RGB, css } from "./colour";
import { Ctx2D } from "./types";

export const TYPEFACES: Record<string, string> = {
  condensed: '"Avenir Next Condensed", "Roboto Condensed", "Arial Narrow", "Helvetica Neue", Arial, sans-serif',
  din: '"DIN Alternate", "Bahnschrift", "Roboto Condensed", "Arial Narrow", Arial, sans-serif',
  grotesk: '"Helvetica Neue", Helvetica, "Segoe UI", Roboto, Arial, sans-serif',
  geometric: '"Avenir Next", "Century Gothic", "Segoe UI", Roboto, Arial, sans-serif',
  system: 'system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif',
  rounded: '"Arial Rounded MT Bold", "Varela Round", "Nunito", system-ui, sans-serif',
  mono: 'Menlo, Consolas, "DejaVu Sans Mono", monospace',
};

export type TextStyle = {
  /** A key of TYPEFACES. */
  typeface: string;
  weight: number;
  /** Font size in pixels. */
  size: number;
  colour: RGB;
  alpha?: number;
  align?: "left" | "center" | "right";
  caps?: boolean;
  /** Extra space between letters, in pixels. */
  tracking?: number;
  /** The smallest size shrinking to fit may reach; default 70% of size, never under 9. */
  minSize?: number;
};

export type Box = { x: number; y: number; w: number; h: number };

function fontOf(style: TextStyle, size: number): string {
  return `${Math.round(style.weight)} ${size}px ${TYPEFACES[style.typeface] ?? TYPEFACES.condensed}`;
}

type Spaced = { letterSpacing?: string };

function setFont(ctx: Ctx2D, style: TextStyle, size: number, tracking: number): void {
  ctx.font = fontOf(style, size);
  // Not every browser has canvas letter spacing; without it the text is only set a little tighter.
  if ("letterSpacing" in ctx) (ctx as Spaced).letterSpacing = `${tracking}px`;
}

/** The tracking a size gets when none is asked for: capitals a little open, more so when small. */
export function trackingFor(style: TextStyle, size: number): number {
  if (style.tracking !== undefined) return style.tracking;
  if (!style.caps) return 0;
  return size <= 11 ? 0.6 : size <= 14 ? 0.4 : 0.3;
}

function widthOf(ctx: Ctx2D, text: string, tracking: number): number {
  // Letter spacing adds its space after the last letter too; that is not part of the word.
  const w = ctx.measureText(text).width;
  return "letterSpacing" in ctx && text.length ? w - tracking : w;
}

export type Fitted = { text: string; size: number; width: number; tracking: number };

/** The text and size that fit a width: first smaller, then cut with an ellipsis. */
export function fitText(ctx: Ctx2D, raw: string, style: TextStyle, maxWidth: number): Fitted {
  const text = style.caps ? raw.toUpperCase() : raw;
  const min = Math.min(style.size, Math.max(9, style.minSize ?? Math.ceil(style.size * 0.7)));
  let size = style.size;
  let tracking = trackingFor(style, size);
  setFont(ctx, style, size, tracking);
  let width = widthOf(ctx, text, tracking);
  while (width > maxWidth && size > min) {
    size -= 1;
    tracking = trackingFor(style, size);
    setFont(ctx, style, size, tracking);
    width = widthOf(ctx, text, tracking);
  }
  if (width <= maxWidth) return { text, size, width, tracking };
  let cut = text;
  while (cut.length > 1) {
    cut = cut.slice(0, -1).trimEnd();
    width = widthOf(ctx, cut + "…", tracking);
    if (width <= maxWidth) return { text: cut + "…", size, width, tracking };
  }
  return { text: "", size, width: 0, tracking };
}

/** The height of a capital letter at a size, in whole pixels. */
export function capHeight(ctx: Ctx2D, style: TextStyle, size: number): number {
  setFont(ctx, style, size, 0);
  const m = ctx.measureText("H");
  const h = m.actualBoundingBoxAscent;
  return Math.round(h > 0 ? h : size * 0.72);
}

export function measure(ctx: Ctx2D, raw: string, style: TextStyle): number {
  const text = style.caps ? raw.toUpperCase() : raw;
  const tracking = trackingFor(style, style.size);
  setFont(ctx, style, style.size, tracking);
  return Math.ceil(widthOf(ctx, text, tracking));
}

/**
 * One line of text in a box: shrunk or cut to fit, the capitals centred
 * between top and bottom, the baseline on a whole pixel. Returns what was drawn.
 */
export function drawText(ctx: Ctx2D, raw: string, box: Box, style: TextStyle): Fitted {
  const fitted = fitText(ctx, raw, style, box.w);
  if (!fitted.text) return fitted;
  const cap = capHeight(ctx, style, fitted.size);
  setFont(ctx, style, fitted.size, fitted.tracking);
  const baseline = Math.round(box.y + (box.h + cap) / 2);
  const align = style.align ?? "center";
  const x =
    align === "left" ? box.x : align === "right" ? box.x + box.w - fitted.width : box.x + (box.w - fitted.width) / 2;
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = css(style.colour, style.alpha ?? 1);
  ctx.fillText(fitted.text, Math.round(x), baseline);
  if ("letterSpacing" in ctx) (ctx as Spaced).letterSpacing = "0px";
  return fitted;
}

/** Text broken into lines that fit a width; at most `maxLines`, the last one cut with an ellipsis. */
export function wrapText(ctx: Ctx2D, raw: string, style: TextStyle, maxWidth: number, maxLines: number): string[] {
  const text = style.caps ? raw.toUpperCase() : raw;
  const tracking = trackingFor(style, style.size);
  setFont(ctx, style, style.size, tracking);
  const lines: string[] = [];
  for (const paragraph of text.split("\n")) {
    let line = "";
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      const candidate = line ? line + " " + word : word;
      if (!line || widthOf(ctx, candidate, tracking) <= maxWidth) line = candidate;
      else {
        lines.push(line);
        line = word;
      }
    }
    lines.push(line);
  }
  if (lines.length <= maxLines) return lines;
  const kept = lines.slice(0, Math.max(1, maxLines));
  let last = kept[kept.length - 1];
  while (last.length > 1 && widthOf(ctx, last + "…", tracking) > maxWidth) last = last.slice(0, -1).trimEnd();
  kept[kept.length - 1] = last + "…";
  return kept;
}
