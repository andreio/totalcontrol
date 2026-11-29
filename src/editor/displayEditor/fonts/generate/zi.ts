// The display's bitmap font file (`.zi`, format version 6): writing it and
// reading it back. No canvas and no imports here, so the same code runs in
// the pane and under Node (dev/pane-tests/fonts in the firmware repo).
//
// The layout is the one tools/nextion-hmi/nextion_hmi/fonts.py reads; what
// that file does not say (which header byte means what, how the editor's own
// generator packs glyphs) was worked out from fonts made with Nextion Editor
// 1.68.2 and is written down in README.md next to this file.

/** How a font maps the bytes of a `txt` to glyphs. */
export type ZiEncoding = "ascii" | "iso-8859-1" | "utf-8";

/**
 * Which characters a font holds, as the editor's Font Creator names the
 * choice (header byte 0x05): 0 "ASCII Character" (U+0020 to U+007E, in an
 * encoding that has more), 1 "All characters" of the encoding, 2 "Specified
 * character" (any list).
 */
export type ZiRange = 0 | 1 | 2;

/** One glyph: its metrics and its pixels. */
export type ZiGlyph = {
  /** The character's value in the font's encoding; for all three encodings here that is the code point. */
  code: number;
  /** How far the pen moves. */
  advance: number;
  /** Columns of the bitmap left of the pen. */
  left: number;
  /** Columns of the bitmap beyond pen + advance. */
  right: number;
  /**
   * (left + advance + right) x height coverage levels in reading order,
   * 0 clear to 7 solid.
   */
  levels: Uint8Array;
};

export type ZiFont = {
  /** The name shown in the editor's font list. Latin-1. */
  name: string;
  encoding: ZiEncoding;
  /** Line height: every glyph is this tall. */
  height: number;
  /** Header flag: the font was made with anti-aliasing. */
  antialias: boolean;
  range: ZiRange;
  /** Sorted by code, no code twice. */
  glyphs: ZiGlyph[];
};

export const ZI_HEADER_SIZE = 0x2c;
export const ZI_RECORD_SIZE = 10;
/** The highest coverage level. */
export const ZI_SOLID = 7;

const ENCODING_ID: Record<ZiEncoding, number> = { ascii: 0x01, "iso-8859-1": 0x03, "utf-8": 0x18 };
// Header bytes 0x08..0x0b as the editor writes them for each encoding.
const ENCODING_RANGE: Record<ZiEncoding, readonly number[]> = {
  ascii: [0x00, 0x00, 0x20, 0x7e],
  "iso-8859-1": [0x00, 0x00, 0x20, 0xff],
  "utf-8": [0xff, 0xff, 0x00, 0xff],
};

/** The 8-bit coverage a level stands for, as the decoder (fonts.py) hands it out. */
export const levelCoverage = (level: number) => Math.round((level * 255) / ZI_SOLID);

/** The level an 8-bit coverage becomes; `levelCoverage` of it gives back the nearest of the eight. */
export const coverageLevel = (coverage: number) => Math.round((coverage * ZI_SOLID) / 255);

// ---- glyph data ---------------------------------------------------------------

const runAt = (pixels: Uint8Array, start: number) => {
  const value = pixels[start];
  let end = start + 1;
  while (end < pixels.length && pixels[end] === value) end++;
  return end - start;
};

/**
 * Mode 0x03, eight levels. The choices between codes that could say the same
 * pixels are the editor's: this gives, byte for byte, the data of every
 * glyph in the reference fonts (see README.md).
 *
 *   000nnnnn  n clear                 001nnnnn  n solid
 *   010nnnnn  n clear, 1 solid        011nnnnn  n clear, 2 solid
 *   10nnnaaa  n clear, 1 of level a   11aaabbb  2 pixels, levels a and b
 */
function encodeGrey(pixels: Uint8Array): Uint8Array {
  const out: number[] = [0x03];
  const count = pixels.length;
  let at = 0;
  while (at < count) {
    const level = pixels[at];
    if (level === 0) {
      let clear = runAt(pixels, at);
      while (clear > 31) {
        out.push(31);
        clear -= 31;
        at += 31;
      }
      const next = at + clear;
      if (next >= count) {
        out.push(clear);
        at = next;
        continue;
      }
      const follows = pixels[next];
      const run = runAt(pixels, next);
      if (follows === ZI_SOLID) {
        if (run === 1) {
          out.push(0x40 | clear);
          at = next + 1;
        } else if (run === 2) {
          out.push(0x60 | clear);
          at = next + 2;
        } else {
          out.push(clear);
          at = next;
        }
      } else if (run === 1 && clear <= 7) {
        out.push(0x80 | (clear << 3) | follows);
        at = next + 1;
      } else {
        out.push(clear);
        at = next;
      }
      continue;
    }
    if (level === ZI_SOLID) {
      const run = runAt(pixels, at);
      if (run >= 2 || at + 1 >= count || pixels[at + 1] === 0) {
        const solid = Math.min(run, 31);
        out.push(0x20 | solid);
        at += solid;
        continue;
      }
    }
    if (at + 1 < count) {
      out.push(0xc0 | (level << 3) | pixels[at + 1]);
      at += 2;
    } else {
      out.push(0x80 | level);
      at += 1;
    }
  }
  return Uint8Array.from(out);
}

/**
 * Mode 0x01, clear and solid only.
 *
 *   000nnnnn  n clear                 001nnnnn  n solid
 *   010nnnnn  n clear, 1 solid        011nnnnn  n clear, 2 solid
 *   100nnnnn  n clear, 3 solid        101nnnnn  n clear, 4 solid
 *   11nnnsss  n clear, s solid
 */
function encodeMono(pixels: Uint8Array): Uint8Array {
  const out: number[] = [0x01];
  const count = pixels.length;
  let at = 0;
  while (at < count) {
    if (pixels[at] === 0) {
      let clear = runAt(pixels, at);
      while (clear > 31) {
        out.push(31);
        clear -= 31;
        at += 31;
      }
      const next = at + clear;
      const solid = next < count ? runAt(pixels, next) : 0;
      if (solid === 0) {
        out.push(clear);
        at = next;
      } else if (solid <= 4) {
        out.push((0x20 + solid * 0x20) | clear);
        at = next + solid;
      } else if (solid <= 7 && clear <= 7) {
        out.push(0xc0 | (clear << 3) | solid);
        at = next + solid;
      } else {
        out.push(clear);
        at = next;
      }
    } else {
      const solid = Math.min(runAt(pixels, at), 31);
      out.push(0x20 | solid);
      at += solid;
    }
  }
  return Uint8Array.from(out);
}

/**
 * The data of one glyph: a mode byte, then run-length codes. Black and white
 * (mode 1) when no pixel has an in-between level, as the editor does even in
 * an anti-aliased font; eight levels (mode 3) otherwise. `mode` forces one
 * (mode 1 can't hold in-between levels).
 */
export function encodeGlyphData(levels: Uint8Array, mode?: 1 | 3): Uint8Array {
  let grey = false;
  for (let i = 0; i < levels.length; i++) {
    const level = levels[i];
    if (level > ZI_SOLID) throw new Error(`a glyph pixel has level ${level}; levels are 0 to ${ZI_SOLID}`);
    if (level !== 0 && level !== ZI_SOLID) grey = true;
  }
  if (mode === 1 && grey) throw new Error("a black and white glyph can't hold in-between levels");
  return (mode ?? (grey ? 3 : 1)) === 3 ? encodeGrey(levels) : encodeMono(levels);
}

/** The pixels of one glyph's data, as levels. Throws if the data does not fill exactly `pixelCount` pixels. */
export function decodeGlyphData(data: Uint8Array, pixelCount: number): Uint8Array {
  const mode = data[0];
  if (mode !== 0x01 && mode !== 0x03) throw new Error(`unsupported glyph mode 0x${(mode ?? 0).toString(16)}`);
  const pixels = new Uint8Array(pixelCount);
  let at = 0;
  const put = (level: number, count: number) => {
    if (at + count > pixelCount) throw new Error("glyph data runs past its bitmap");
    if (level !== 0) pixels.fill(level, at, at + count);
    at += count;
  };
  for (let i = 1; i < data.length; i++) {
    const code = data[i];
    const low = code & 31;
    if (code < 0x20) put(0, low);
    else if (code < 0x40) put(ZI_SOLID, low);
    else if (code < 0x80) {
      put(0, low);
      put(ZI_SOLID, code < 0x60 ? 1 : 2);
    } else if (mode === 0x03) {
      if (code < 0xc0) {
        put(0, (code >> 3) & 7);
        put(code & 7, 1);
      } else {
        put((code >> 3) & 7, 1);
        put(code & 7, 1);
      }
    } else if (code < 0xc0) {
      put(0, low);
      put(ZI_SOLID, code < 0xa0 ? 3 : 4);
    } else {
      put(0, (code >> 3) & 7);
      put(ZI_SOLID, code & 7);
    }
  }
  if (at !== pixelCount) throw new Error(`glyph data holds ${at} pixels, expected ${pixelCount}`);
  return pixels;
}

// ---- the file ------------------------------------------------------------------

const latin1Bytes = (text: string) => {
  const bytes = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code > 0xff) throw new Error(`the font name can hold Latin-1 characters only (${JSON.stringify(text[i])})`);
    bytes[i] = code;
  }
  return bytes;
};

/**
 * The bytes of a `.zi` file.
 *
 * Header (0x2c bytes, little-endian), as the editor writes it:
 *
 *   0x00  04 ff 00 0a
 *   0x04  encoding id (01 ascii, 03 iso-8859-1, 18 utf-8)
 *   0x05  range (see ZiRange)        0x06  00        0x07  height
 *   0x08  code range of the encoding (00 00 20 7e / 00 00 20 ff / ff ff 00 ff)
 *   0x0c  uint32 glyph count         0x10  06 (version)
 *   0x11  length of both names       0x12  00 00
 *   0x14  uint32 bytes after the header
 *   0x18  uint32 header size         0x1c  ff 00 AA 01, AA = 1 anti-aliased, 0 not
 *   0x20  uint32 length of the font name
 *   0x24  uint32 glyph count again   0x28  00 00 00 00
 *
 * Then the font name and the encoding name, one 10-byte record per glyph
 * (code, advance, left, right, 24-bit offset from the table's start, 16-bit
 * length), zero bytes up to the next multiple of 8 from the table's start,
 * and the glyph data.
 */
export function writeZi(font: ZiFont): Uint8Array {
  const { height, glyphs } = font;
  if (!Number.isInteger(height) || height < 1 || height > 255) throw new Error("a font is 1 to 255 pixels high");
  if (glyphs.length === 0) throw new Error("a font needs at least one glyph");
  const name = latin1Bytes(font.name);
  const encodingName = latin1Bytes(font.encoding);
  if (name.length === 0) throw new Error("the font needs a name");
  if (name.length + encodingName.length > 255) throw new Error("the font name is too long");
  const highest = font.encoding === "ascii" ? 0x7e : font.encoding === "iso-8859-1" ? 0xff : 0xffff;

  const data: Uint8Array[] = [];
  let previous = -1;
  for (const glyph of glyphs) {
    const { code, advance, left, right } = glyph;
    const label = `glyph U+${code.toString(16).toUpperCase().padStart(4, "0")}`;
    if (!Number.isInteger(code) || code < 0 || code > highest) throw new Error(`${label} is outside ${font.encoding}`);
    if (code <= previous) throw new Error("glyphs must be sorted by code, each code once");
    previous = code;
    for (const [what, value] of [["advance", advance], ["left overhang", left], ["right overhang", right]] as const) {
      if (!Number.isInteger(value) || value < 0 || value > 255) throw new Error(`${label}: ${what} ${value} is not 0 to 255`);
    }
    if (glyph.levels.length !== (left + advance + right) * height) {
      throw new Error(`${label} has ${glyph.levels.length} pixels, expected ${left + advance + right} x ${height}`);
    }
    const encoded = encodeGlyphData(glyph.levels);
    if (encoded.length > 0xffff) throw new Error(`${label} needs ${encoded.length} bytes; a glyph can take 65535`);
    data.push(encoded);
  }

  const tableSize = glyphs.length * ZI_RECORD_SIZE;
  const dataStart = Math.ceil(tableSize / 8) * 8;
  const dataSize = data.reduce((sum, bytes) => sum + bytes.length, 0);
  if (dataStart + dataSize > 0xffffff) throw new Error("the font is larger than the 16 MB a .zi can address");
  const namesSize = name.length + encodingName.length;
  const bodySize = namesSize + dataStart + dataSize;
  const bytes = new Uint8Array(ZI_HEADER_SIZE + bodySize);
  const view = new DataView(bytes.buffer);

  bytes.set([0x04, 0xff, 0x00, 0x0a, ENCODING_ID[font.encoding], font.range, 0x00, height], 0);
  bytes.set(ENCODING_RANGE[font.encoding], 0x08);
  view.setUint32(0x0c, glyphs.length, true);
  bytes[0x10] = 0x06;
  bytes[0x11] = namesSize;
  view.setUint32(0x14, bodySize, true);
  view.setUint32(0x18, ZI_HEADER_SIZE, true);
  bytes.set([0xff, 0x00, font.antialias ? 0x01 : 0x00, 0x01], 0x1c);
  view.setUint32(0x20, name.length, true);
  view.setUint32(0x24, glyphs.length, true);
  bytes.set(name, ZI_HEADER_SIZE);
  bytes.set(encodingName, ZI_HEADER_SIZE + name.length);

  const table = ZI_HEADER_SIZE + namesSize;
  let offset = dataStart;
  glyphs.forEach((glyph, index) => {
    const record = table + index * ZI_RECORD_SIZE;
    const encoded = data[index];
    view.setUint16(record, glyph.code, true);
    bytes[record + 2] = glyph.advance;
    bytes[record + 3] = glyph.left;
    bytes[record + 4] = glyph.right;
    view.setUint16(record + 5, offset & 0xffff, true);
    bytes[record + 7] = offset >>> 16;
    view.setUint16(record + 8, encoded.length, true);
    bytes.set(encoded, table + offset);
    offset += encoded.length;
  });
  return bytes;
}

/** A `.zi` file read back. Throws on anything but the format `writeZi` writes (version 5 or 6, the three encodings). */
export function readZi(bytes: Uint8Array): ZiFont {
  if (bytes.length < ZI_HEADER_SIZE || bytes[0] !== 0x04) throw new Error("not a .zi font of the current format");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const version = bytes[0x10];
  if (version !== 5 && version !== 6) throw new Error(`unsupported font file version ${version}`);
  const height = bytes[0x07];
  const count = view.getUint32(0x0c, true);
  const namesSize = bytes[0x11];
  const bodySize = view.getUint32(0x14, true);
  const nameSize = view.getUint32(0x20, true);
  const table = ZI_HEADER_SIZE + namesSize;
  if (
    view.getUint32(0x18, true) !== ZI_HEADER_SIZE ||
    nameSize > namesSize ||
    height === 0 ||
    ZI_HEADER_SIZE + bodySize > bytes.length ||
    table + count * ZI_RECORD_SIZE > bytes.length
  ) {
    throw new Error("unexpected font header");
  }
  const text = (from: number, to: number) => String.fromCharCode(...bytes.subarray(from, to));
  const name = text(ZI_HEADER_SIZE, ZI_HEADER_SIZE + nameSize);
  const encoding = text(ZI_HEADER_SIZE + nameSize, table).trim().toLowerCase();
  if (encoding !== "ascii" && encoding !== "iso-8859-1" && encoding !== "utf-8") {
    throw new Error(`unsupported font encoding ${JSON.stringify(encoding)}`);
  }
  const glyphs: ZiGlyph[] = [];
  for (let index = 0; index < count; index++) {
    const record = table + index * ZI_RECORD_SIZE;
    const advance = bytes[record + 2];
    const left = bytes[record + 3];
    const right = bytes[record + 4];
    const offset = view.getUint16(record + 5, true) | (bytes[record + 7] << 16);
    const length = view.getUint16(record + 8, true);
    if (length < 1 || table + offset + length > bytes.length) throw new Error("a glyph lies outside the file");
    const data = bytes.subarray(table + offset, table + offset + length);
    glyphs.push({
      code: view.getUint16(record, true),
      advance,
      left,
      right,
      levels: decodeGlyphData(data, (left + advance + right) * height),
    });
  }
  const range = bytes[0x05];
  return {
    name,
    encoding,
    height,
    antialias: bytes[0x1e] !== 0,
    range: range === 0 || range === 1 ? range : 2,
    glyphs,
  };
}
