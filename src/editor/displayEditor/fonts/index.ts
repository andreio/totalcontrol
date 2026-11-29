// Display fonts: glyph atlases from hmi-server, and the display's own rules
// for setting text with them. The React hooks are in shell/useFonts.ts.
export type { FontProvider, Glyph, GlyphAtlas } from "./atlas";
export { advanceIn, codeMaskOf, drawGlyphs, missingAdvanceOf } from "./atlas";
export type { FontMetrics, TextBlock, TextLine } from "./layout";
export { breakLines, layoutText, textCodes } from "./layout";
export type { FontAtlasAnswer, FontState } from "./fontStore";
export { FontStore, fontStoreFor, getFontAtlasWith, invalidateFonts } from "./fontStore";
