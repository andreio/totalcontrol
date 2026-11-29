// From a request to pixels: the job, the cache, sheets and the backdrop.

import { AnyCanvas, contextOf, makeCanvas, measureContext } from "./canvas";
import { css, darken, mix } from "./colour";
import { stableText } from "./hash";
import { KINDS } from "./looks";
import { Job, KindDef } from "./paint";
import { DitherMode, quantise565 } from "./quantise";
import { Resolved, resolveTheme } from "./theme";
import { ArtRequest, BlockKind, BlockLook, BlockState, Ctx2D, LabelBox, NamedLabelBox, PartBox, SheetItem, Theme, Tone } from "./types";

const MAX_SIDE = 4096;

const TONES: Tone[] = ["neutral", "accent", "positive", "warning", "danger"];

function sizeOf(v: number): number {
  return Number.isFinite(v) ? Math.max(1, Math.min(MAX_SIDE, Math.round(v))) : 1;
}

function jobOf(request: ArtRequest, def: KindDef): Job {
  const t = resolveTheme(request.theme);
  const w = sizeOf(request.width);
  const h = sizeOf(request.height);
  const look: BlockLook = request.look ?? {};
  // Small blocks give up their margin rather than their body.
  const margin = Math.max(0, Math.min(t.spacing, Math.floor((Math.min(w, h) - 10) / 2)));
  const body = { x: margin, y: margin, w: w - 2 * margin, h: h - 2 * margin };
  const radius = typeof look.radius === "number" && Number.isFinite(look.radius) ? look.radius : t.radius;
  const state: BlockState = request.state ?? "normal";
  const fallbackTone = def.defaults(t).tone ?? "neutral";
  return {
    look,
    t: margin === t.spacing ? t : { ...t, spacing: margin },
    state,
    w,
    h,
    value: typeof request.value === "number" && Number.isFinite(request.value) ? request.value : undefined,
    part: request.part,
    pressed: state === "pressed" || state === "onPressed",
    lit: state === "on" || state === "onPressed",
    disabled: state === "disabled",
    body,
    r: Math.max(0, Math.min(radius, body.w / 2, body.h / 2)),
    tone: look.tone && TONES.includes(look.tone) ? look.tone : fallbackTone,
  };
}

// Drawn blocks are kept, because a canvas that is being edited redraws the
// same blocks many times a second. The key is everything that decides the pixels.
const CACHE_LIMIT = 400;
const cache = new Map<string, AnyCanvas>();

function keyOf(request: ArtRequest): string {
  return stableText([request.kind, request.state, sizeOf(request.width), sizeOf(request.height), request.value, request.part, request.look, request.theme]);
}

/** The block alone on a transparent canvas of its own size; null for a kind that cannot be drawn. */
export function blockCanvas(request: ArtRequest): AnyCanvas | null {
  const def = KINDS[request.kind];
  if (!def) return null;
  const key = keyOf(request);
  const hit = cache.get(key);
  if (hit) {
    cache.delete(key);
    cache.set(key, hit);
    return hit;
  }
  const job = jobOf(request, def);
  const canvas = makeCanvas(job.w, job.h);
  const ctx = contextOf(canvas);
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, job.w, job.h);
  ctx.clip();
  def.draw(ctx, job);
  ctx.restore();
  cache.set(key, canvas);
  if (cache.size > CACHE_LIMIT) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  return canvas;
}

/** Forget every drawn block (after installing a font, for example). */
export function clearArtCache(): void {
  cache.clear();
}

export function statesOf(kind: BlockKind): BlockState[] {
  return [...(KINDS[kind]?.states ?? ["normal"])];
}

export function defaultLook(kind: BlockKind, theme: Theme): BlockLook {
  const def = KINDS[kind];
  return def ? def.defaults(resolveTheme(theme)) : {};
}

/**
 * Draw one block with its top left corner at x, y (whole pixels). The block is
 * painted on a canvas of its own size first, so nothing can land outside its
 * box, and one block pixel is one display pixel whatever the context's scale.
 */
export function drawBlock(ctx: Ctx2D, request: ArtRequest, x: number, y: number): void {
  const canvas = blockCanvas(request);
  if (canvas) ctx.drawImage(canvas, Math.round(x), Math.round(y));
}

/** A box cut down to what lies inside the block. */
function within<T extends { x: number; y: number; w: number; h: number }>(box: T, job: Job): T {
  const x = Math.max(0, Math.min(job.w, Math.round(box.x)));
  const y = Math.max(0, Math.min(job.h, Math.round(box.y)));
  const w = Math.max(0, Math.min(job.w - x, Math.round(box.x + box.w) - x));
  const h = Math.max(0, Math.min(job.h - y, Math.round(box.y + box.h) - y));
  return { ...box, x, y, w, h };
}

/** Every live text area of the block, named. */
export function labelBoxes(request: ArtRequest): NamedLabelBox[] {
  const def = KINDS[request.kind];
  if (!def) return [];
  const job = jobOf(request, def);
  return def.labels(measureContext(), job).map((b) => within(b, job));
}

export function labelBox(request: ArtRequest): LabelBox | null {
  const boxes = labelBoxes(request);
  const found = boxes.find((b) => b.part === "label") ?? boxes[0];
  if (!found) return null;
  const { x, y, w, h, colour, align, size } = found;
  return { x, y, w, h, colour, align, size };
}

/** The pieces of the block that are touched on their own (a stepper's minus and plus, each segment, ...). */
export function partBoxes(request: ArtRequest): PartBox[] {
  const def = KINDS[request.kind];
  if (!def?.parts) return [];
  const job = jobOf(request, def);
  return def.parts(measureContext(), job).map((b) => within(b, job));
}

function backdropPattern(ctx: Ctx2D, t: Resolved, width: number, height: number): void {
  if (t.backdrop === "fade") {
    const fade = ctx.createLinearGradient(0, 0, 0, height);
    fade.addColorStop(0, css(t.light ? mix(t.surface, t.raised, 0.5) : darken(t.surface, 0.3)));
    fade.addColorStop(1, css(t.light ? mix(t.surface, t.text, 0.08) : mix(t.surface, t.raised, 0.75)));
    ctx.fillStyle = fade;
    ctx.fillRect(0, 0, width, height);
  } else if (t.backdrop === "dots") {
    // A fine grid of dots, two pixels each, eight apart: texture without noise.
    ctx.fillStyle = css(mix(t.surface, t.light ? t.text : t.raised, t.light ? 0.09 : 0.42));
    for (let y = 3; y < height; y += 8) for (let x = 3; x < width; x += 8) ctx.fillRect(x, y, 2, 2);
  } else if (t.backdrop === "grid") {
    ctx.fillStyle = css(mix(t.surface, t.light ? t.text : t.raised, t.light ? 0.07 : 0.4));
    for (let y = 15; y < height; y += 16) ctx.fillRect(0, y, width, 1);
    for (let x = 15; x < width; x += 16) ctx.fillRect(x, 0, 1, height);
  }
}

/** The page behind the blocks, from 0, 0. */
export function drawBackdrop(ctx: Ctx2D, theme: Theme, width: number, height: number): void {
  const t = resolveTheme(theme);
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, width, height);
  ctx.clip();
  ctx.fillStyle = css(t.surface);
  ctx.fillRect(0, 0, width, height);
  backdropPattern(ctx, t, width, height);
  ctx.restore();
}

export type SheetOptions = {
  /** Paint this theme's backdrop first. */
  theme?: Theme;
  /** Or start from an existing picture (drawn at 0, 0), for blocks added to hand-made art. */
  base?: CanvasImageSource | null;
  width?: number;
  height?: number;
};

/**
 * Draw blocks over a backdrop or an existing image: a page's state sheet.
 * With neither `theme` nor `base` the blocks are drawn over what the context
 * already holds.
 */
export function drawSheet(ctx: Ctx2D, items: SheetItem[], options: SheetOptions = {}): void {
  const width = options.width ?? ctx.canvas.width;
  const height = options.height ?? ctx.canvas.height;
  if (options.theme) drawBackdrop(ctx, options.theme, width, height);
  if (options.base) ctx.drawImage(options.base, 0, 0);
  for (const item of items) drawBlock(ctx, item.request, item.x, item.y);
}

export type Finish = "none" | "plain" | "dither";

function finish(image: ImageData, how: Finish | undefined, origin?: { x: number; y: number }): ImageData {
  if (!how || how === "none") return image;
  const mode: DitherMode = how === "dither";
  return quantise565(image, mode, origin);
}

/** A whole sheet as pixels; `display` says whether and how it is brought to the display's colours. */
export function renderSheet(width: number, height: number, items: SheetItem[], options: SheetOptions & { display?: Finish } = {}): ImageData {
  const canvas = makeCanvas(width, height);
  const ctx = contextOf(canvas, true);
  drawSheet(ctx, items, { ...options, width, height });
  return finish(ctx.getImageData(0, 0, sizeOf(width), sizeOf(height)), options.display);
}

/**
 * One block as pixels, transparent around its shape. `at` is where it will
 * sit on the screen: with it a dithered block matches the dithered sheet.
 */
export function renderBlock(request: ArtRequest, options: { display?: Finish; at?: { x: number; y: number } } = {}): ImageData {
  const w = sizeOf(request.width);
  const h = sizeOf(request.height);
  const canvas = makeCanvas(w, h);
  const ctx = contextOf(canvas, true);
  drawBlock(ctx, request, 0, 0);
  return finish(ctx.getImageData(0, 0, w, h), options.display, options.at);
}
