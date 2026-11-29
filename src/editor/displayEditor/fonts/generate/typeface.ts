// A typeface the browser can draw: a font file the user picked, a FontFace
// some other code loaded, or a family the page already has. This is the
// only part that needs a document.

import { FontFileInfo, parseFontFile } from "./sfnt";

/** What a glyph is drawn with. Make one with `loadTypeface`. */
export type Typeface = {
  /**
   * A CSS font-family value: one name, or a whole stack
   * (`"Avenir Next Condensed", "Arial Narrow", sans-serif`).
   */
  family: string;
  /** CSS font-weight, 1 to 1000. Default 400. */
  weight?: number;
  style?: "normal" | "italic";
  /** What the font file says about itself, when there is a readable one. */
  file?: FontFileInfo | null;
  /** The face `loadTypeface` registered with the document for a file. */
  face?: FontFace;
  /** A name for people: the file's family and style, or the first family of the stack. */
  label: string;
};

/** Anything `loadTypeface` can turn into a typeface. */
export type TypefaceSource =
  | Blob
  | ArrayBuffer
  | Uint8Array
  | FontFace
  | { family: string; weight?: number; style?: "normal" | "italic" };

const GENERIC = new Set([
  "serif", "sans-serif", "monospace", "cursive", "fantasy", "system-ui", "ui-serif", "ui-sans-serif",
  "ui-monospace", "ui-rounded", "math", "emoji", "fangsong", "-apple-system", "blinkmacsystemfont",
]);

/** A family as CSS wants it: a stack is taken as written, a single name is quoted unless it is a keyword. */
export function cssFamily(family: string): string {
  const trimmed = family.trim();
  if (trimmed.includes(",") || trimmed.includes('"') || trimmed.includes("'")) return trimmed;
  if (GENERIC.has(trimmed.toLowerCase())) return trimmed;
  return `"${trimmed.replace(/\\/g, "\\\\")}"`;
}

/** The first family of a stack, without quotes. */
export function firstFamily(family: string): string {
  return family.split(",")[0].trim().replace(/^["']|["']$/g, "");
}

/** The `font` shorthand for a canvas. */
export function cssFont(typeface: Typeface, pixels: number): string {
  const weight = Math.round(Math.min(1000, Math.max(1, typeface.weight ?? 400)));
  return `${typeface.style === "italic" ? "italic " : ""}${weight} ${pixels}px ${cssFamily(typeface.family)}`;
}

let loaded = 0;

const isFontFace = (source: TypefaceSource): source is FontFace =>
  typeof FontFace !== "undefined" && source instanceof FontFace;

/**
 * Makes a typeface usable for generating.
 *
 * - A file (Blob, File, ArrayBuffer, bytes) in TTF, OTF, TTC, WOFF or WOFF2:
 *   it is registered with the document under a private family name, and its
 *   tables are read for the metrics and the list of characters it has (not
 *   for WOFF2; then the canvas's measurements are used). Call
 *   `releaseTypeface` when done with it.
 * - A FontFace: loaded and added to the document if it isn't yet.
 * - A family (or stack) with weight and style: waits until the browser has
 *   it ready.
 *
 * Rejects if the browser can't use the file as a font.
 */
export async function loadTypeface(source: TypefaceSource): Promise<Typeface> {
  if (isFontFace(source)) {
    if (source.status !== "loaded") await source.load();
    if (!document.fonts.has(source)) document.fonts.add(source);
    const weight = Number(source.weight);
    return {
      family: source.family,
      weight: Number.isFinite(weight) ? weight : source.weight === "bold" ? 700 : 400,
      style: source.style === "italic" || source.style.startsWith("oblique") ? "italic" : "normal",
      label: firstFamily(source.family),
    };
  }
  if (source instanceof Blob || source instanceof ArrayBuffer || source instanceof Uint8Array) {
    const bytes =
      source instanceof Blob
        ? new Uint8Array(await source.arrayBuffer())
        : source instanceof Uint8Array
          ? source
          : new Uint8Array(source);
    const file = await parseFontFile(bytes);
    const family = `zi-source-${++loaded}-${Date.now().toString(36)}`;
    // Any weight and style asked for gets this one face as it is: the browser
    // must not thicken or slant it by itself. A variable font still follows
    // the weight.
    const face = new FontFace(family, bytes.slice(), { weight: "1 1000", style: "normal" });
    try {
      await face.load();
    } catch {
      throw new Error("The browser can't read this file as a font.");
    }
    document.fonts.add(face);
    const name = source instanceof File ? source.name.replace(/\.[^.]+$/, "") : "Font";
    const label = file?.family ? [file.family, file.subfamily].filter((part) => part && part !== "Regular").join(" ") : name;
    return { family, weight: file?.weight ?? 400, style: "normal", file, face, label };
  }
  const typeface: Typeface = {
    family: source.family,
    weight: source.weight ?? 400,
    style: source.style ?? "normal",
    label: firstFamily(source.family),
  };
  // Web fonts load on first use; a canvas would draw the fallback meanwhile.
  await document.fonts.load(cssFont(typeface, 32), "Hamburgefons 0123");
  return typeface;
}

/** Takes a file's face out of the document again. */
export function releaseTypeface(typeface: Typeface | null | undefined) {
  if (typeface?.face) document.fonts.delete(typeface.face);
}

// ---- measuring ------------------------------------------------------------------

/** Vertical proportions of a typeface, as fractions of its em. */
export type TypefaceMetrics = {
  /** Above and below the baseline; their sum is the line the editor's generator fits into the font height. */
  ascent: number;
  descent: number;
  /** Height of a capital H and of a lower-case x, measured from their drawn shapes. */
  capHeight: number;
  xHeight: number;
  /** Where ascent and descent come from: the file's Windows metrics, or what the canvas reports. */
  source: "file" | "canvas";
};

let scratch: CanvasRenderingContext2D | null = null;

export function scratchContext(width = 8, height = 8): CanvasRenderingContext2D {
  if (!scratch) {
    scratch = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
    if (!scratch) throw new Error("this browser has no 2D canvas");
  }
  if (scratch.canvas.width < width) scratch.canvas.width = width;
  if (scratch.canvas.height < height) scratch.canvas.height = height;
  return scratch;
}

/** Sets a context up to draw single glyphs the same way every time. */
export function prepareContext(context: CanvasRenderingContext2D, typeface: Typeface, pixels: number) {
  context.font = cssFont(typeface, pixels);
  context.textAlign = "left";
  context.textBaseline = "alphabetic";
  context.direction = "ltr";
  // Glyphs are set one by one: no kerning, no spacing, no size-dependent metrics.
  const extras = context as CanvasRenderingContext2D & {
    fontKerning?: string;
    letterSpacing?: string;
    wordSpacing?: string;
    textRendering?: string;
  };
  if ("fontKerning" in extras) extras.fontKerning = "none";
  if ("letterSpacing" in extras) extras.letterSpacing = "0px";
  if ("wordSpacing" in extras) extras.wordSpacing = "0px";
  if ("textRendering" in extras) extras.textRendering = "geometricPrecision";
}

const MEASURE_AT = 200;

export function measureTypeface(typeface: Typeface): TypefaceMetrics {
  const context = scratchContext();
  prepareContext(context, typeface, MEASURE_AT);
  const capital = context.measureText("H");
  const small = context.measureText("x");
  const file = typeface.file;
  const capHeight = capital.actualBoundingBoxAscent / MEASURE_AT || (file?.capHeight ?? 0) / (file?.unitsPerEm ?? 1) || 0.7;
  const xHeight = small.actualBoundingBoxAscent / MEASURE_AT || (file?.xHeight ?? 0) / (file?.unitsPerEm ?? 1) || 0.5;
  if (file) {
    return {
      ascent: file.ascent / file.unitsPerEm,
      descent: file.descent / file.unitsPerEm,
      capHeight,
      xHeight,
      source: "file",
    };
  }
  const ascent = capital.fontBoundingBoxAscent / MEASURE_AT;
  const descent = capital.fontBoundingBoxDescent / MEASURE_AT;
  return ascent + descent > 0
    ? { ascent, descent, capHeight, xHeight, source: "canvas" }
    : { ascent: 0.93, descent: 0.25, capHeight, xHeight, source: "canvas" };
}

// ---- families the page has -------------------------------------------------------

/** A family to offer without a file: what to call it and the CSS stack to draw with. */
export type BuiltInFamily = { label: string; family: string };

/**
 * Families a browser has without a download; the first name of each stack
 * is what macOS has, the rest stand in elsewhere. These are the stacks the
 * block art draws baked labels with (blocks/art/text.ts), so live text can
 * be given the same face.
 */
export const BUILT_IN_FAMILIES: BuiltInFamily[] = [
  { label: "Condensed", family: '"Avenir Next Condensed", "Roboto Condensed", "Arial Narrow", "Helvetica Neue", Arial, sans-serif' },
  { label: "DIN", family: '"DIN Alternate", "Bahnschrift", "Roboto Condensed", "Arial Narrow", Arial, sans-serif' },
  { label: "Grotesk", family: '"Helvetica Neue", Helvetica, "Segoe UI", Roboto, Arial, sans-serif' },
  { label: "Geometric", family: '"Avenir Next", "Century Gothic", "Segoe UI", Roboto, Arial, sans-serif' },
  { label: "System", family: 'system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif' },
  { label: "Rounded", family: '"Arial Rounded MT Bold", "Varela Round", "Nunito", system-ui, sans-serif' },
  { label: "Mono", family: 'Menlo, Consolas, "DejaVu Sans Mono", monospace' },
];

/**
 * True if the page can draw with a family of that name (installed, or
 * loaded as a web font): text set in it must differ from text set in the
 * fallback alone, against two different fallbacks.
 */
export function hasFamily(name: string): boolean {
  if (GENERIC.has(name.trim().toLowerCase())) return true;
  const context = scratchContext();
  const sample = "mmmmmmmmlli10Wg@";
  const width = (family: string) => {
    context.font = `72px ${family}`;
    return context.measureText(sample).width;
  };
  const quoted = cssFamily(name);
  return ["monospace", "serif"].some((fallback) => width(`${quoted}, ${fallback}`) !== width(fallback));
}

/** The family of a stack the browser will actually draw with. */
export function resolvedFamily(stack: string): string {
  for (const part of stack.split(",")) {
    const name = part.trim().replace(/^["']|["']$/g, "");
    if (name && hasFamily(name)) return name;
  }
  return firstFamily(stack);
}
