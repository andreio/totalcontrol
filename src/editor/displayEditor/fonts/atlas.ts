// A display font as the canvas uses it: one image holding the glyphs, where
// each sits, and how the pen moves. `GET /api/font` (hmi-server) provides it.

import { FontMetrics } from "./layout";

/**
 * Where one character sits in a glyph atlas, and how far the pen moves.
 * `left` is the number of the bitmap's columns that lie left of the pen: the
 * rectangle is drawn at pen - left.
 */
export type Glyph = { x: number; y: number; w: number; h: number; advance: number; left?: number };

/**
 * A decoded display font: one image with white glyphs whose alpha is the
 * coverage (eight levels), and a map from code point to glyph.
 *
 * `encoding`, `missingAdvance` and `codeMask` come with the server's answer;
 * an atlas without them is laid out with the best guess.
 */
export type GlyphAtlas = FontMetrics & {
  image: CanvasImageSource;
  glyphs: { [codePoint: number]: Glyph };
  /**
   * Called while drawing with a code point (already masked) that the atlas
   * has no glyph for. The font may still have one: an atlas holds only part
   * of a large font, and the store answers by fetching a fuller one.
   */
  request?: (codePoint: number) => void;
};

/** Gives the atlas of a project font, or nothing while it isn't available. */
export type FontProvider = (fontId: number) => GlyphAtlas | undefined;

/** Bits of a character's code point that find its glyph. */
export const codeMaskOf = (atlas: GlyphAtlas) => atlas.codeMask ?? 0x1fffff;

/** Pen movement for a character without a glyph: the advance of the font's first glyph. */
export const missingAdvanceOf = (atlas: GlyphAtlas) =>
  atlas.missingAdvance ?? atlas.glyphs[32]?.advance ?? 0;

/** How far the pen moves for a character, spacing aside. */
export const advanceIn = (atlas: GlyphAtlas) => {
  const mask = codeMaskOf(atlas);
  const missing = missingAdvanceOf(atlas);
  return (code: number) => atlas.glyphs[code & mask]?.advance ?? missing;
};

// Atlases hold white glyphs; a copy filled with the text colour is made once
// per colour and kept while the atlas lives.
const tintedAtlases = new WeakMap<object, Map<string, HTMLCanvasElement>>();

const sourceSize = (image: CanvasImageSource): [number, number] => {
  if (image instanceof HTMLImageElement) return [image.naturalWidth, image.naturalHeight];
  if (typeof VideoFrame !== "undefined" && image instanceof VideoFrame)
    return [image.displayWidth, image.displayHeight];
  const sized = image as { width: number | SVGAnimatedLength; height: number | SVGAnimatedLength };
  return [
    typeof sized.width === "number" ? sized.width : sized.width.baseVal.value,
    typeof sized.height === "number" ? sized.height : sized.height.baseVal.value,
  ];
};

const tintedAtlas = (atlas: GlyphAtlas, colour: string) => {
  let byColour = tintedAtlases.get(atlas.image as object);
  if (!byColour) {
    byColour = new Map();
    tintedAtlases.set(atlas.image as object, byColour);
  }
  let canvas = byColour.get(colour);
  if (!canvas) {
    if (byColour.size >= 24) byColour.clear();
    const [width, height] = sourceSize(atlas.image);
    canvas = document.createElement("canvas");
    canvas.width = Math.max(1, width);
    canvas.height = Math.max(1, height);
    const tint = canvas.getContext("2d");
    if (tint) {
      tint.drawImage(atlas.image, 0, 0);
      tint.globalCompositeOperation = "source-in";
      tint.fillStyle = colour;
      tint.fillRect(0, 0, canvas.width, canvas.height);
    }
    byColour.set(colour, canvas);
  }
  return canvas;
};

/**
 * Draws one line of characters with the pen starting at `x`, the line's top
 * at `y`. Each glyph goes at pen - left overhang and is blended over what is
 * there, with the atlas alpha as coverage; the pen then moves by the advance
 * plus `spacing`. A character without a glyph only moves the pen.
 *
 * Give whole-pixel coordinates. Glyphs are copied pixel for pixel while the
 * canvas is not scaled down; clipping is the caller's.
 */
export function drawGlyphs(
  context: CanvasRenderingContext2D,
  atlas: GlyphAtlas,
  codes: readonly number[],
  x: number,
  y: number,
  colour: string,
  spacing = 0
) {
  const image = tintedAtlas(atlas, colour);
  const mask = codeMaskOf(atlas);
  const missing = missingAdvanceOf(atlas);
  const smoothing = context.imageSmoothingEnabled;
  context.imageSmoothingEnabled = false;
  let pen = x;
  for (const code of codes) {
    const glyph = atlas.glyphs[code & mask];
    if (!glyph) {
      atlas.request?.(code & mask);
      pen += missing + spacing;
      continue;
    }
    if (glyph.w > 0 && glyph.h > 0) {
      context.drawImage(image, glyph.x, glyph.y, glyph.w, glyph.h, pen - (glyph.left ?? 0), y, glyph.w, glyph.h);
    }
    pen += glyph.advance + spacing;
  }
  context.imageSmoothingEnabled = smoothing;
}
