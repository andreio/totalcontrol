// Typeface in, `.zi` out: glyphs are drawn on a canvas at the size and place
// Nextion Editor's own generator would give them, their coverage becomes the
// format's eight levels, and zi.ts writes the file.
//
// How the editor sizes and places glyphs was measured on fonts made with its
// Font Creator (1.68.2); README.md has the numbers. In short, for a font
// `height` pixels high:
//
// - the em is the largest size, in steps of 0.1 pt (1 pt = 4/3 px), whose
//   Windows line (usWinAscent + usWinDescent) fits in height - 0.86 px;
// - the baseline is round(usWinAscent x em) rows from the top, or the font's
//   VDMX yMax for that size when it has such a table;
// - a glyph's advance is its design advance at that em, rounded up;
// - columns of ink left of the pen or beyond the advance are kept as the
//   left and right overhang.

import { CharacterSet, isControl, resolveCharacters } from "./charsets";
import { cssFont, firstFamily, measureTypeface, prepareContext, scratchContext, Typeface, TypefaceMetrics } from "./typeface";
import { coverageLevel, writeZi, ZI_SOLID, ZiEncoding, ZiFont, ZiGlyph } from "./zi";

export type GenerateOptions = {
  /** From `loadTypeface`; a family that is surely loaded can be given as `{ family, weight, label }`. */
  typeface: Typeface;
  /** The font's height in pixels, 1 to 255: every glyph and every line of text is this tall. */
  height: number;
  /** Default "ascii". */
  characters?: CharacterSet;
  /** Eight coverage levels (default), or black and white. */
  antialias?: boolean;
  /** Pixels added to every glyph's advance (may be negative). Default 0. */
  letterSpacing?: number;
  /** The name the editor lists the font under. Default: the typeface and the height. */
  name?: string;
  /** Force an encoding; by default it follows from the characters. */
  encoding?: ZiEncoding;
  /**
   * The em in pixels (the CSS font size). By default the size the editor's
   * generator would choose for `height`.
   */
  emSize?: number;
  /** Rows from the top of the line to the baseline. By default where the editor would put it. */
  baseline?: number;
  /**
   * Move the baseline by whole rows when that keeps glyphs from being cut at
   * the top or bottom (the editor cuts them). Default true.
   */
  keepInside?: boolean;
};

export type GeneratedFont = {
  /** The `.zi` file. */
  bytes: Uint8Array;
  /** A file name for it: the name made safe, plus ".zi". */
  fileName: string;
  name: string;
  /** The same font as data, for drawing a preview without reading the bytes back. */
  font: ZiFont;
  encoding: ZiEncoding;
  height: number;
  /** The em the glyphs were drawn at, in pixels. */
  emSize: number;
  /** Rows from the top of the line to the baseline, as drawn. */
  baseline: number;
  /** Rows the baseline was moved to keep glyphs inside (positive is down). */
  baselineShift: number;
  /** Height of a capital letter in pixels at this em (not rounded). */
  capHeight: number;
  /** Characters asked for that the typeface has no glyph for: left out of a list, blank in a full range. */
  missing: number[];
  /** Characters whose shape is cut at the top or bottom of the line. */
  clipped: number[];
};

/** Rows of margin the editor's generator leaves when it fits a typeface's line into the height. */
const EDITOR_MARGIN = 0.86;
const PX_PER_PT = 4 / 3;
/**
 * Added to a glyph's design advance before rounding up. The editor's sizes
 * are a hair above the round figure (they come out of steps of 0.1 in single
 * precision), so an advance that is a whole number of pixels on paper gets
 * one more there; this does the same.
 */
const ADVANCE_BIAS = 0.002;

/** The em, in pixels, Nextion Editor's generator draws a font of this height with. */
export function editorEmSize(height: number, metrics: TypefaceMetrics): number {
  const line = metrics.ascent + metrics.descent;
  const points = Math.floor(((height - EDITOR_MARGIN) / line / PX_PER_PT) * 10 + 1e-6) / 10;
  return Math.max(0.1, points) * PX_PER_PT;
}

/** The row of the baseline the editor's generator uses at an em size. */
export function editorBaseline(emSize: number, metrics: TypefaceMetrics, typeface: Typeface): number {
  const hinted = typeface.file?.vdmx?.get(Math.round(emSize));
  return hinted ? hinted.yMax : Math.round(metrics.ascent * emSize);
}

type Drawn = {
  code: number;
  advance: number;
  /** Levels of the padded drawing: `width` x `rows`, the pen at column `pad`. */
  levels: Uint8Array;
  width: number;
  /** First and last column and row holding ink, or -1 when blank. */
  firstColumn: number;
  lastColumn: number;
  firstRow: number;
  lastRow: number;
  /** First and last row holding ink that would be missed (see CLEAR_INK), or -1. */
  firstClearRow: number;
  lastClearRow: number;
};

/**
 * A row counts as cut off only if it held a pixel of at least this level:
 * an edge that grazes the next row with a tenth of a pixel is no loss.
 */
const CLEAR_INK = 3;

const safeFileName = (name: string) => {
  const cleaned = name.trim().replace(/[^A-Za-z0-9._ -]+/g, "_").replace(/\s+/g, " ").slice(0, 60);
  return `${cleaned || "font"}.zi`;
};

const latin1Name = (name: string) =>
  Array.from(name.trim(), (character) => ((character.codePointAt(0) ?? 0) <= 0xff ? character : "_"))
    .join("")
    .slice(0, 48);

/** The name a font gets when none is given: "Fira Sans 32", "Avenir Next Bold 20". */
export function defaultFontName(typeface: Typeface, height: number): string {
  const weight = typeface.weight ?? 400;
  const named = typeface.file ? typeface.label : firstFamily(typeface.label || typeface.family);
  const weightName = typeface.file || weight === 400 ? "" : weight === 700 ? " Bold" : ` ${weight}`;
  return latin1Name(`${named}${weightName} ${height}`);
}

/**
 * Generates a font. Synchronous: the typeface must be ready to draw with,
 * which `loadTypeface` sees to.
 */
export function generateFont(options: GenerateOptions): GeneratedFont {
  const { typeface } = options;
  const height = Math.round(options.height);
  if (!(height >= 1 && height <= 255)) throw new Error("A font is 1 to 255 pixels high.");
  const antialias = options.antialias ?? true;
  const spacing = Math.round(options.letterSpacing ?? 0);
  const metrics = measureTypeface(typeface);
  const emSize = options.emSize && options.emSize > 0 ? options.emSize : editorEmSize(height, metrics);
  const wantedBaseline = Math.round(options.baseline ?? editorBaseline(emSize, metrics, typeface));
  const { codes, encoding, range } = resolveCharacters(options.characters, options.encoding);

  // Each glyph is drawn alone into a strip with room around the line, so
  // that what sticks out to the sides becomes overhang and what sticks out
  // above or below is noticed.
  const pad = Math.ceil(emSize) + 2;
  const rows = height + 2 * pad;
  const context = scratchContext(Math.ceil(emSize * 3) + 2 * pad, rows);
  prepareContext(context, typeface, emSize);
  const has = typeface.file?.has;
  const full = range !== 2;
  const missing: number[] = [];
  const drawn: Drawn[] = [];
  const spaceAdvance = Math.max(1, Math.ceil(context.measureText(" ").width + ADVANCE_BIAS));

  for (const code of codes) {
    const absent = isControl(code) || (has ? !has(code) : false);
    if (absent) {
      missing.push(code);
      // A full range stays contiguous: the character is there, blank, as wide as a space.
      if (full) {
        const advance = Math.min(255, Math.max(1, spaceAdvance + spacing));
        drawn.push({ code, advance, levels: new Uint8Array(0), width: 0, firstColumn: -1, lastColumn: -1, firstRow: -1, lastRow: -1, firstClearRow: -1, lastClearRow: -1 });
      }
      continue;
    }
    const text = String.fromCodePoint(code);
    const natural = Math.max(0, Math.ceil(context.measureText(text).width + ADVANCE_BIAS));
    const width = natural + 2 * pad;
    if (context.canvas.width < width) {
      context.canvas.width = width;
      prepareContext(context, typeface, emSize);
    }
    context.clearRect(0, 0, width, rows);
    context.fillStyle = "#fff";
    context.fillText(text, pad, pad + wantedBaseline);
    const rgba = context.getImageData(0, 0, width, rows).data;
    const levels = new Uint8Array(width * rows);
    let firstColumn = -1;
    let lastColumn = -1;
    let firstRow = -1;
    let lastRow = -1;
    let firstClearRow = -1;
    let lastClearRow = -1;
    for (let y = 0, at = 0; y < rows; y++) {
      for (let x = 0; x < width; x++, at++) {
        const alpha = rgba[at * 4 + 3];
        const level = antialias ? coverageLevel(alpha) : alpha >= 128 ? ZI_SOLID : 0;
        if (level === 0) continue;
        levels[at] = level;
        if (firstRow < 0) firstRow = y;
        lastRow = y;
        if (level >= CLEAR_INK) {
          if (firstClearRow < 0) firstClearRow = y;
          lastClearRow = y;
        }
        if (firstColumn < 0 || x < firstColumn) firstColumn = x;
        if (x > lastColumn) lastColumn = x;
      }
    }
    const advance = Math.min(255, Math.max(1, natural + spacing));
    drawn.push({ code, advance, levels, width, firstColumn, lastColumn, firstRow, lastRow, firstClearRow, lastClearRow });
  }
  if (drawn.length === 0) throw new Error("None of the characters can be drawn.");

  // Where the ink of the whole font lies, in rows of the line (0 is its top).
  let top = Infinity;
  let bottom = -Infinity;
  for (const glyph of drawn) {
    if (glyph.firstClearRow < 0) continue;
    top = Math.min(top, glyph.firstClearRow - pad);
    bottom = Math.max(bottom, glyph.lastClearRow - pad);
  }
  let shift = 0;
  if (options.keepInside !== false && top !== Infinity) {
    const above = Math.max(0, -top);
    const below = Math.max(0, bottom - (height - 1));
    if (below > 0 && above === 0) shift = -Math.min(below, top);
    else if (above > 0 && below === 0) shift = Math.min(above, height - 1 - bottom);
  }
  // Never further than the room the strip has around the line.
  shift = Math.max(-pad, Math.min(pad, shift));

  const clipped: number[] = [];
  const glyphs: ZiGlyph[] = drawn.map((glyph) => {
    if (glyph.firstRow < 0) {
      return { code: glyph.code, advance: glyph.advance, left: 0, right: 0, levels: new Uint8Array(glyph.advance * height) };
    }
    const firstRow = pad - shift;
    if (glyph.firstClearRow >= 0 && (glyph.firstClearRow < firstRow || glyph.lastClearRow >= firstRow + height)) clipped.push(glyph.code);
    const left = Math.min(255, Math.max(0, pad - glyph.firstColumn));
    const right = Math.min(255, Math.max(0, glyph.lastColumn + 1 - (pad + glyph.advance)));
    const width = left + glyph.advance + right;
    const levels = new Uint8Array(width * height);
    const firstColumn = pad - left;
    const copy = Math.min(width, glyph.width - firstColumn);
    for (let y = 0; copy > 0 && y < height; y++) {
      const from = (firstRow + y) * glyph.width + firstColumn;
      levels.set(glyph.levels.subarray(from, from + copy), y * width);
    }
    return { code: glyph.code, advance: glyph.advance, left, right, levels };
  });

  const name = latin1Name(options.name?.trim() || defaultFontName(typeface, height)) || "font";
  const font: ZiFont = { name, encoding, height, antialias, range, glyphs };
  return {
    bytes: writeZi(font),
    fileName: safeFileName(name),
    name,
    font,
    encoding,
    height,
    emSize,
    baseline: wantedBaseline + shift,
    baselineShift: shift,
    capHeight: metrics.capHeight * emSize,
    missing,
    clipped,
  };
}

/** The bytes of a `.zi` font for a typeface; see `generateFont` for what else can be known about it. */
export function generateZi(options: GenerateOptions): Uint8Array {
  return generateFont(options).bytes;
}

/** A CSS `font` value for the typeface at the size a generated font was drawn with (for comparing by eye). */
export const cssFontOf = (typeface: Typeface, font: Pick<GeneratedFont, "emSize">) => cssFont(typeface, font.emSize);
