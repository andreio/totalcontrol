// Making display fonts in the browser: a typeface the page can draw becomes a
// Nextion `.zi` bitmap font. README.md says what is known and what is verified.
export type { ZiEncoding, ZiFont, ZiGlyph, ZiRange } from "./zi";
export { coverageLevel, decodeGlyphData, encodeGlyphData, levelCoverage, readZi, writeZi } from "./zi";
export type { FontFileInfo } from "./sfnt";
export { parseFontFile } from "./sfnt";
export type { CharacterSet, ResolvedCharacters } from "./charsets";
export { codesOf, describeCharacters, resolveCharacters } from "./charsets";
export type { BuiltInFamily, Typeface, TypefaceMetrics, TypefaceSource } from "./typeface";
export { BUILT_IN_FAMILIES, cssFont, hasFamily, loadTypeface, measureTypeface, releaseTypeface, resolvedFamily } from "./typeface";
export type { GeneratedFont, GenerateOptions } from "./generate";
export { defaultFontName, editorBaseline, editorEmSize, generateFont, generateZi } from "./generate";
export type { FontSuggestion, FontWish } from "./suggest";
export { suggestFontOptions } from "./suggest";
export { atlasFromZi } from "./preview";
export type { FontGeneratorProps, FontGeneratorResult } from "./FontGenerator";
export { FontGenerator } from "./FontGenerator";
