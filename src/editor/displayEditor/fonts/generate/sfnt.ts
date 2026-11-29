// The few facts a font file itself can tell that a browser does not hand out:
// the Windows line metrics (which Nextion Editor's generator sizes and places
// glyphs by), which characters the typeface really has, and its name.
//
// Reads TrueType and OpenType (.ttf, .otf), the first face of a collection
// (.ttc) and WOFF. WOFF2 is compressed with Brotli, which a page can't
// undo without a library: for it (and for anything unreadable) the answer is
// null and the generator falls back on what the canvas measures.
// No imports and no DOM, so it also runs under Node.

export type FontFileInfo = {
  format: "ttf" | "otf" | "ttc" | "woff";
  /** Family and style names from the file, when it has them. */
  family?: string;
  subfamily?: string;
  /** usWeightClass, 100 to 900. */
  weight?: number;
  italic: boolean;
  unitsPerEm: number;
  /**
   * Ascent and descent in font units, both positive: OS/2 usWinAscent and
   * usWinDescent (what GDI calls the cell), or the hhea values if the font
   * has no OS/2 table.
   */
  ascent: number;
  descent: number;
  /** Height of a capital and of a lower-case x in font units, when the font says. */
  capHeight?: number;
  xHeight?: number;
  /** For a variable font with a weight axis: the weights it can take. */
  weightRange?: readonly [number, number];
  /** True if the typeface has a glyph for the code point. */
  has: (codePoint: number) => boolean;
  /** How many code points the typeface covers. */
  coverage: number;
  /**
   * VDMX: for a pixels-per-em size, the hinted yMax and yMin Windows uses as
   * ascent and descent. Fonts with hinting made for Windows (Arial, Verdana,
   * ...) have it; Nextion Editor's baseline follows it.
   */
  vdmx?: ReadonlyMap<number, { yMax: number; yMin: number }>;
};

type Table = { offset: number; length: number };

const tag = (view: DataView, at: number) =>
  String.fromCharCode(view.getUint8(at), view.getUint8(at + 1), view.getUint8(at + 2), view.getUint8(at + 3));

type Inflater = { new (format: "deflate"): { readable: ReadableStream<Uint8Array>; writable: WritableStream<Uint8Array> } };

async function inflate(data: Uint8Array): Promise<Uint8Array> {
  const Stream = (globalThis as { DecompressionStream?: Inflater }).DecompressionStream;
  if (!Stream) throw new Error("this browser can't unpack WOFF");
  const stream = new Stream("deflate");
  const writer = stream.writable.getWriter();
  void writer.write(data).catch(() => undefined);
  void writer.close().catch(() => undefined);
  const parts: Uint8Array[] = [];
  const reader = stream.readable.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
  }
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

/** The wanted tables of a font file, each as its own view. */
async function tablesOf(
  bytes: Uint8Array,
  wanted: readonly string[]
): Promise<{ format: FontFileInfo["format"]; tables: Map<string, DataView> } | null> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 12) return null;
  let signature = tag(view, 0);
  const tables = new Map<string, DataView>();

  if (signature === "wOFF") {
    const count = view.getUint16(12);
    for (let i = 0; i < count; i++) {
      const entry = 44 + i * 20;
      const name = tag(view, entry);
      if (!wanted.includes(name)) continue;
      const offset = view.getUint32(entry + 4);
      const packed = view.getUint32(entry + 8);
      const length = view.getUint32(entry + 12);
      if (offset + packed > bytes.length) return null;
      const raw = bytes.subarray(offset, offset + packed);
      const data = packed < length ? await inflate(raw) : raw;
      tables.set(name, new DataView(data.buffer, data.byteOffset, data.byteLength));
    }
    return { format: "woff", tables };
  }

  let directory = 0;
  let format: FontFileInfo["format"] = "ttf";
  if (signature === "ttcf") {
    if (view.getUint32(8) < 1) return null;
    directory = view.getUint32(12);
    format = "ttc";
    if (directory + 12 > bytes.length) return null;
    signature = tag(view, directory);
  }
  if (signature === "OTTO") format = format === "ttc" ? "ttc" : "otf";
  else if (signature !== "\u0000\u0001\u0000\u0000" && signature !== "true") return null;
  const count = view.getUint16(directory + 4);
  const found = new Map<string, Table>();
  for (let i = 0; i < count; i++) {
    const entry = directory + 12 + i * 16;
    if (entry + 16 > bytes.length) return null;
    found.set(tag(view, entry), { offset: view.getUint32(entry + 8), length: view.getUint32(entry + 12) });
  }
  for (const name of wanted) {
    const table = found.get(name);
    if (!table || table.offset + table.length > bytes.length) continue;
    tables.set(name, new DataView(bytes.buffer, bytes.byteOffset + table.offset, table.length));
  }
  return { format, tables };
}

/** The code points a cmap table maps to a glyph (formats 4 and 12, the Unicode subtables). */
function codePointsOf(cmap: DataView): Set<number> {
  const codes = new Set<number>();
  const count = cmap.getUint16(2);
  let best = -1;
  let bestRank = -1;
  for (let i = 0; i < count; i++) {
    const record = 4 + i * 8;
    const platform = cmap.getUint16(record);
    const encoding = cmap.getUint16(record + 2);
    const offset = cmap.getUint32(record + 4);
    if (offset + 4 > cmap.byteLength) continue;
    const format = cmap.getUint16(offset);
    const unicode = platform === 0 || (platform === 3 && (encoding === 1 || encoding === 10));
    if (!unicode || (format !== 4 && format !== 12)) continue;
    const rank = format === 12 ? 2 : 1;
    if (rank > bestRank) {
      best = offset;
      bestRank = rank;
    }
  }
  if (best < 0) return codes;
  if (cmap.getUint16(best) === 12) {
    const groups = cmap.getUint32(best + 12);
    for (let i = 0; i < groups; i++) {
      const group = best + 16 + i * 12;
      if (group + 12 > cmap.byteLength) break;
      const first = cmap.getUint32(group);
      const last = Math.min(cmap.getUint32(group + 4), 0x10ffff);
      const glyph = cmap.getUint32(group + 8);
      for (let code = first; code <= last; code++) if (glyph + (code - first) !== 0) codes.add(code);
    }
    return codes;
  }
  const segments = cmap.getUint16(best + 6) / 2;
  const ends = best + 14;
  const starts = ends + segments * 2 + 2;
  const deltas = starts + segments * 2;
  const offsets = deltas + segments * 2;
  for (let i = 0; i < segments; i++) {
    const first = cmap.getUint16(starts + i * 2);
    const last = cmap.getUint16(ends + i * 2);
    const delta = cmap.getUint16(deltas + i * 2);
    const rangeOffset = cmap.getUint16(offsets + i * 2);
    for (let code = first; code <= last && code < 0xffff; code++) {
      let glyph: number;
      if (rangeOffset === 0) glyph = (code + delta) & 0xffff;
      else {
        const at = offsets + i * 2 + rangeOffset + (code - first) * 2;
        if (at + 2 > cmap.byteLength) continue;
        glyph = cmap.getUint16(at);
        if (glyph !== 0) glyph = (glyph + delta) & 0xffff;
      }
      if (glyph !== 0) codes.add(code);
    }
  }
  return codes;
}

/** Names 1/2 (or 16/17 when present): family and style, from the Windows or Unicode records. */
function namesOf(name: DataView): { family?: string; subfamily?: string } {
  const count = name.getUint16(2);
  const strings = name.getUint16(4);
  const found = new Map<number, string>();
  for (let i = 0; i < count; i++) {
    const record = 6 + i * 12;
    if (record + 12 > name.byteLength) break;
    const platform = name.getUint16(record);
    const language = name.getUint16(record + 4);
    const id = name.getUint16(record + 6);
    const length = name.getUint16(record + 8);
    const offset = strings + name.getUint16(record + 10);
    if (![1, 2, 16, 17].includes(id) || offset + length > name.byteLength) continue;
    const utf16 = platform === 0 || platform === 3;
    if (!utf16 && platform !== 1) continue;
    // English (US) Windows names win; anything else fills gaps.
    const preferred = platform === 3 && language === 0x409;
    if (found.has(id) && !preferred) continue;
    let text = "";
    if (utf16) for (let at = 0; at + 1 < length; at += 2) text += String.fromCharCode(name.getUint16(offset + at));
    else for (let at = 0; at < length; at++) text += String.fromCharCode(name.getUint8(offset + at));
    if (text) found.set(id, text);
  }
  return { family: found.get(16) ?? found.get(1), subfamily: found.get(17) ?? found.get(2) };
}

function vdmxOf(table: DataView): FontFileInfo["vdmx"] {
  if (table.byteLength < 6) return undefined;
  const ratios = table.getUint16(4);
  // The group for square pixels: the first ratio record that is 1:1 or "all".
  let group = -1;
  for (let i = 0; i < ratios; i++) {
    const record = 6 + i * 4;
    if (record + 4 > table.byteLength) return undefined;
    const x = table.getUint8(record + 1);
    const yStart = table.getUint8(record + 2);
    const yEnd = table.getUint8(record + 3);
    if ((x === 0 && yStart === 0 && yEnd === 0) || (x === 1 && yStart <= 1 && yEnd >= 1)) {
      group = table.getUint16(6 + ratios * 4 + i * 2);
      break;
    }
  }
  if (group < 0 || group + 4 > table.byteLength) return undefined;
  const records = table.getUint16(group);
  const sizes = new Map<number, { yMax: number; yMin: number }>();
  for (let i = 0; i < records; i++) {
    const record = group + 4 + i * 6;
    if (record + 6 > table.byteLength) break;
    sizes.set(table.getUint16(record), { yMax: table.getInt16(record + 2), yMin: table.getInt16(record + 4) });
  }
  return sizes.size > 0 ? sizes : undefined;
}

/** The range of the weight axis of a variable font. */
function weightRangeOf(fvar: DataView): FontFileInfo["weightRange"] {
  if (fvar.byteLength < 16) return undefined;
  const axes = fvar.getUint16(4);
  const count = fvar.getUint16(8);
  const size = fvar.getUint16(10);
  for (let i = 0; i < count; i++) {
    const axis = axes + i * size;
    if (axis + 16 > fvar.byteLength) break;
    if (tag(fvar, axis) === "wght") return [fvar.getInt32(axis + 4) / 65536, fvar.getInt32(axis + 12) / 65536];
  }
  return undefined;
}

/** What a font file says about itself, or null if it can't be read here (WOFF2, damaged, not a font). */
export async function parseFontFile(bytes: Uint8Array): Promise<FontFileInfo | null> {
  try {
    const read = await tablesOf(bytes, ["head", "hhea", "OS/2", "cmap", "name", "VDMX", "fvar"]);
    if (!read) return null;
    const { format, tables } = read;
    const head = tables.get("head");
    const hhea = tables.get("hhea");
    const cmap = tables.get("cmap");
    if (!head || !hhea || !cmap || head.byteLength < 54 || hhea.byteLength < 8) return null;
    const unitsPerEm = head.getUint16(18);
    if (unitsPerEm === 0) return null;
    let ascent = hhea.getInt16(4);
    let descent = -hhea.getInt16(6);
    let weight: number | undefined;
    let italic = (head.getUint16(44) & 2) !== 0;
    let capHeight: number | undefined;
    let xHeight: number | undefined;
    const os2 = tables.get("OS/2");
    if (os2 && os2.byteLength >= 78) {
      weight = os2.getUint16(4);
      italic = italic || (os2.getUint16(62) & 1) !== 0;
      const winAscent = os2.getUint16(74);
      const winDescent = os2.getUint16(76);
      if (winAscent + winDescent > 0) {
        ascent = winAscent;
        descent = winDescent;
      }
      if (os2.getUint16(0) >= 2 && os2.byteLength >= 90) {
        xHeight = os2.getInt16(86) || undefined;
        capHeight = os2.getInt16(88) || undefined;
      }
    }
    if (ascent + descent <= 0) return null;
    const codes = codePointsOf(cmap);
    const nameTable = tables.get("name");
    const names = nameTable ? namesOf(nameTable) : {};
    const vdmxTable = tables.get("VDMX");
    const fvar = tables.get("fvar");
    return {
      format,
      ...names,
      weight,
      italic,
      unitsPerEm,
      ascent,
      descent,
      capHeight,
      xHeight,
      weightRange: fvar ? weightRangeOf(fvar) : undefined,
      has: (codePoint) => codes.has(codePoint),
      coverage: codes.size,
      vdmx: vdmxTable ? vdmxOf(vdmxTable) : undefined,
    };
  } catch {
    return null;
  }
}
