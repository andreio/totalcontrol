// Which characters a generated font holds, and the encoding that follows
// from them. No imports and no DOM.

import type { ZiEncoding, ZiRange } from "./zi";

/**
 * The characters of a font.
 *
 * - "ascii": U+0020 to U+007E, 95 glyphs.
 * - "latin1": U+0020 to U+00FF, 224 glyphs (ISO-8859-1; the codes 0x7F to
 *   0x9F are control characters and come out blank).
 * - `chars`: every character of this text ("0123456789:.").
 * - `ranges`: inclusive code point ranges, `codes`: single code points.
 *
 * A space is always included: the display uses the first glyph's advance
 * for characters the font lacks, and the editor's own fonts start with it.
 * Characters beyond U+FFFF can't be stored in a .zi and are dropped.
 */
export type CharacterSet =
  | "ascii"
  | "latin1"
  | { chars: string }
  | { ranges: readonly (readonly [number, number])[] }
  | { codes: readonly number[] };

export type ResolvedCharacters = {
  /** Code points, ascending, each once. */
  codes: number[];
  /** ascii if every code fits, else iso-8859-1 if every code fits one byte, else utf-8. */
  encoding: ZiEncoding;
  /** What the font header says about the set (see ZiRange). */
  range: ZiRange;
};

const ASCII_FIRST = 0x20;
const ASCII_LAST = 0x7e;
const LATIN1_LAST = 0xff;

const span = (first: number, last: number) => {
  const codes: number[] = [];
  for (let code = first; code <= last; code++) codes.push(code);
  return codes;
};

const isSpan = (codes: readonly number[], first: number, last: number) =>
  codes.length === last - first + 1 && codes[0] === first && codes[codes.length - 1] === last;

/** The code points a set names, without the rules of `resolveCharacters`. */
export function codesOf(set: CharacterSet): number[] {
  if (set === "ascii") return span(ASCII_FIRST, ASCII_LAST);
  if (set === "latin1") return span(ASCII_FIRST, LATIN1_LAST);
  if ("chars" in set) return Array.from(set.chars, (character) => character.codePointAt(0) ?? 0);
  if ("ranges" in set) return set.ranges.flatMap(([first, last]) => span(Math.min(first, last), Math.max(first, last)));
  return [...set.codes];
}

/**
 * The glyph list and encoding for a character set. `encoding` forces one
 * (for a font that must be UTF-8 although ASCII would do, say); characters
 * it can't hold are dropped.
 */
export function resolveCharacters(set: CharacterSet = "ascii", encoding?: ZiEncoding): ResolvedCharacters {
  const wanted = new Set<number>([ASCII_FIRST]);
  for (const code of codesOf(set)) {
    // No control characters, no surrogates, nothing a 16-bit code can't say.
    if (!Number.isInteger(code) || code < ASCII_FIRST || code > 0xffff || (code >= 0xd800 && code <= 0xdfff)) continue;
    if (code === 0x7f && set !== "latin1") continue;
    wanted.add(code);
  }
  let codes = [...wanted].sort((a, b) => a - b);
  const highest = codes[codes.length - 1];
  const natural: ZiEncoding = highest <= ASCII_LAST ? "ascii" : highest <= LATIN1_LAST ? "iso-8859-1" : "utf-8";
  const chosen = encoding ?? natural;
  const limit = chosen === "ascii" ? ASCII_LAST : chosen === "iso-8859-1" ? LATIN1_LAST : 0xffff;
  codes = codes.filter((code) => code <= limit);
  const all = chosen === "ascii" ? isSpan(codes, ASCII_FIRST, ASCII_LAST) : chosen === "iso-8859-1" && isSpan(codes, ASCII_FIRST, LATIN1_LAST);
  const range: ZiRange = all ? 1 : isSpan(codes, ASCII_FIRST, ASCII_LAST) ? 0 : 2;
  return { codes, encoding: chosen, range };
}

/** True for the codes of a full range that no typeface draws: C1 controls and DEL. */
export const isControl = (code: number) => code === 0x7f || (code >= 0x80 && code <= 0x9f);

/** "95 characters", for telling the user what a set costs. */
export function describeCharacters(set: CharacterSet): string {
  const count = resolveCharacters(set).codes.length;
  return `${count} character${count === 1 ? "" : "s"}`;
}
