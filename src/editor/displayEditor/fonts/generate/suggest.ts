// "A font that matches this label": from the size a baked label is drawn at
// to the options that give live text the same size and the same place.

import { CharacterSet } from "./charsets";
import { defaultFontName, editorBaseline, editorEmSize, GenerateOptions } from "./generate";
import { measureTypeface, Typeface } from "./typeface";

export type FontWish = {
  /** The typeface the label is (or would be) drawn in; from `loadTypeface`. */
  typeface: Typeface;
  /** The wanted text size in pixels. */
  size: number;
  /**
   * What `size` measures:
   * - "em" (default): the CSS font size, as canvas text is drawn with
   *   (`TextStyle.size` and `LabelBox.size` of the block art);
   * - "cap": the height of a capital letter;
   * - "line": the whole line, which is the font height Nextion Editor's
   *   generator asks for.
   */
  measure?: "em" | "cap" | "line";
  /**
   * The height of the box the text will sit in, if known. A text component
   * centres the whole line (`ycen` 1), baked art centres the capitals; with
   * the box height the two land on the same row even when they would round
   * apart.
   */
  boxHeight?: number;
  characters?: CharacterSet;
  antialias?: boolean;
};

export type FontSuggestion = {
  /** Give these to `generateFont` / `generateZi`. */
  options: GenerateOptions;
  /** The font height: the text component must be at least this high or the text is cut. */
  height: number;
  /** The em in pixels the glyphs will be drawn at. */
  emSize: number;
  /** Rows from the top of the line to the baseline. */
  baseline: number;
  /** Height of a capital in whole pixels. */
  capHeight: number;
  /** Rows between the top of the line and the top of a capital. */
  capTop: number;
};

/**
 * Generation options for a wanted text size.
 *
 * For "em" and "cap" the line is built around the capitals: equal room above
 * and below them, enough for the typeface's ascenders and descenders, so a
 * text component with `ycen` 1 shows capitals centred in its box, which is
 * how the block art places a baked label. For "line" the result is what the
 * editor's own generator makes at that height.
 */
export function suggestFontOptions(wish: FontWish): FontSuggestion {
  const { typeface } = wish;
  const metrics = measureTypeface(typeface);
  const measure = wish.measure ?? "em";
  const shared = { typeface, characters: wish.characters, antialias: wish.antialias };

  if (measure === "line") {
    const height = Math.max(1, Math.min(255, Math.round(wish.size)));
    const emSize = editorEmSize(height, metrics);
    const baseline = editorBaseline(emSize, metrics, typeface);
    const capHeight = Math.round(metrics.capHeight * emSize);
    return {
      options: { ...shared, height, name: defaultFontName(typeface, height) },
      height,
      emSize,
      baseline,
      capHeight,
      capTop: baseline - capHeight,
    };
  }

  const emSize = Math.max(1, measure === "cap" ? wish.size / metrics.capHeight : wish.size);
  const capHeight = Math.max(1, Math.round(metrics.capHeight * emSize));
  const above = Math.max(0, Math.ceil(metrics.ascent * emSize) - capHeight);
  const below = Math.ceil(metrics.descent * emSize);
  let margin = Math.max(above, below);
  let height = capHeight + 2 * margin;
  // Never taller than the box the text sits in (a text component cuts what does not fit), nor than a font can be:
  // the room above and below the capitals gives way, and with it the ends of the longest descenders.
  const limit = Math.min(255, wish.boxHeight !== undefined ? Math.max(1, Math.floor(wish.boxHeight)) : 255);
  if (height > limit) {
    margin = Math.max(0, Math.floor((limit - capHeight) / 2));
    height = Math.min(limit, capHeight + 2 * margin);
  }
  // A text component puts the line at floor((box - height) / 2); baked art
  // puts the baseline at round((box + cap) / 2). They differ by one row when
  // box + cap is odd.
  const nudge = wish.boxHeight !== undefined && (Math.round(wish.boxHeight) + capHeight) % 2 !== 0 && margin > 0 ? 1 : 0;
  const baseline = margin + capHeight + nudge;
  return {
    options: {
      ...shared,
      height,
      emSize,
      baseline,
      keepInside: false,
      name: defaultFontName(typeface, Math.round(emSize)),
    },
    height,
    emSize,
    baseline,
    capHeight,
    capTop: baseline - capHeight,
  };
}
