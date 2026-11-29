// How the display sets text: the rules of `Font.lines` and `Font.layout` in
// tools/nextion-hmi/nextion_hmi/fonts.py (firmware repo), which were checked
// pixel for pixel against Nextion Editor. Nothing here touches a canvas, so
// the same code places real glyphs and the stand-in font.

/** What laying text out needs to know about a font. */
export type FontMetrics = {
  /** Line height; every glyph is this tall. */
  height: number;
  /** "utf-8", or a single-byte encoding ("ascii", "iso-8859-1"). */
  encoding?: string;
  /** Pen movement for a character the font has no glyph for. */
  missingAdvance?: number;
  /** Bits of a code point that take part in finding its glyph. */
  codeMask?: number;
};

const CR = 13;
const LF = 10;

const bytesOf = (raw: string) => {
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
};

const decoders = new Map<string, TextDecoder | null>();

const decoderFor = (encoding: string) => {
  let decoder = decoders.get(encoding);
  if (decoder === undefined) {
    try {
      decoder = new TextDecoder(encoding);
    } catch {
      decoder = null;
    }
    decoders.set(encoding, decoder);
  }
  return decoder;
};

/**
 * The characters a font draws for a `txt`, as code points.
 *
 * The pane holds text as the file's bytes, one JS character per byte. A
 * UTF-8 font reads those bytes as UTF-8; an ASCII or ISO-8859-1 font draws
 * one character per byte, whatever the rest of the project uses. Text that
 * already holds characters beyond U+00FF is taken as it is.
 */
export function textCodes(raw: string, encoding: string | undefined): number[] {
  let text = raw;
  const name = (encoding ?? "").trim().toLowerCase();
  const single = name === "" || name === "ascii" || name === "iso-8859-1" || name === "latin-1";
  let isBytes = true;
  for (let i = 0; i < raw.length && isBytes; i++) isBytes = raw.charCodeAt(i) <= 0xff;
  if (!single && isBytes) {
    // TextDecoder reads "iso-8859-1" as windows-1252, hence the test above.
    const decoder = decoderFor(name);
    if (decoder) text = decoder.decode(bytesOf(raw));
  }
  const codes: number[] = [];
  for (const character of text) codes.push(character.codePointAt(0) ?? 0);
  return codes;
}

/** One line of text and the pen's travel over it, without the last spacing. */
export type TextLine = { codes: number[]; width: number };

/**
 * Breaks text into lines as the display does: at every CR LF, and, when
 * `width` is given (the component has `isbr` set), before a character whose
 * advance would pass the right edge. Words are not kept together. A lone CR
 * or LF stays in its line as a character without a glyph.
 */
export function breakLines(
  codes: readonly number[],
  advanceOf: (code: number) => number,
  width: number | null,
  spax: number
): TextLine[] {
  const lines: TextLine[] = [];
  let line: number[] = [];
  let pen = 0;
  const endLine = () => {
    lines.push({ codes: line, width: line.length > 0 ? Math.max(pen - spax, 0) : 0 });
    line = [];
    pen = 0;
  };
  for (let position = 0; position < codes.length; position++) {
    const code = codes[position];
    if (code === CR && codes[position + 1] === LF) {
      position++;
      endLine();
      continue;
    }
    const advance = advanceOf(code);
    if (width !== null && line.length > 0 && pen + advance > width) endLine();
    line.push(code);
    pen += advance + spax;
  }
  endLine();
  return lines;
}

export type TextBlock = {
  lines: TextLine[];
  /** Where the block starts, relative to the text area's top left corner. */
  left: number;
  top: number;
  width: number;
  height: number;
  /** Distance from one line's top to the next. */
  pitch: number;
};

const aligned = (mode: number, area: number, block: number) =>
  Math.max(0, mode === 1 ? Math.floor((area - block) / 2) : mode === 2 ? area - block : 0);

/**
 * Places a text in its area. The block is as wide as its widest line and is
 * placed as a whole by `xcen` / `ycen` (0 start, 1 centre, 2 end), never left
 * of or above the area's start; every line starts at the block's left edge.
 */
export function layoutText(
  codes: readonly number[],
  advanceOf: (code: number) => number,
  lineHeight: number,
  area: { w: number; h: number },
  attributes: { xcen?: number; ycen?: number; spax?: number; spay?: number; isbr?: number }
): TextBlock {
  const spax = attributes.spax ?? 0;
  const spay = attributes.spay ?? 0;
  const lines = breakLines(codes, advanceOf, attributes.isbr ? area.w : null, spax);
  const width = lines.reduce((widest, line) => Math.max(widest, line.width), 0);
  const height = lines.length * lineHeight + (lines.length - 1) * spay;
  return {
    lines,
    left: aligned(attributes.xcen ?? 0, area.w, width),
    top: aligned(attributes.ycen ?? 0, area.h, height),
    width,
    height,
    pitch: lineHeight + spay,
  };
}
