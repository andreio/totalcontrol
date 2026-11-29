// A generated font as the canvas draws fonts: the same glyph atlas the pane
// gets from hmi-server for a font that is already in the project, built here
// from the font itself. With it a font can be shown, by the pane's own text
// code (`drawGlyphs`, `layoutText`), before it has been added anywhere.

import { GlyphAtlas } from "../atlas";
import { levelCoverage, readZi, ZiFont } from "./zi";

/**
 * The atlas of a `.zi` font (its bytes, or the `font` of a `GeneratedFont`).
 * White glyphs whose alpha is the coverage, one clear pixel apart; the
 * metrics follow the rules of tools/nextion-hmi/nextion_hmi/fonts.py.
 */
export function atlasFromZi(source: Uint8Array | ZiFont): GlyphAtlas {
  const font = source instanceof Uint8Array ? readZi(source) : source;
  const { height } = font;
  const widthOf = (index: number) => font.glyphs[index].left + font.glyphs[index].advance + font.glyphs[index].right;
  let area = 0;
  let widest = 0;
  font.glyphs.forEach((_, index) => {
    area += (widthOf(index) + 1) * (height + 1);
    widest = Math.max(widest, widthOf(index));
  });
  const target = Math.max(widest + 1, Math.min(2048, Math.ceil(Math.sqrt(area)) + 1));

  // Place first, to know how tall the picture gets.
  const glyphs: GlyphAtlas["glyphs"] = {};
  let x = target;
  let y = -height - 1;
  font.glyphs.forEach((glyph, index) => {
    const width = widthOf(index);
    if (x + width > target) {
      x = 0;
      y += height + 1;
    }
    glyphs[glyph.code] = { x, y, w: width, h: height, advance: glyph.advance, left: glyph.left };
    x += width + 1;
  });
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, target);
  canvas.height = Math.max(1, y + height + 1);
  const context = canvas.getContext("2d");
  if (context) {
    const image = context.createImageData(canvas.width, canvas.height);
    const coverage = Array.from({ length: 8 }, (_, level) => levelCoverage(level));
    for (const glyph of font.glyphs) {
      const cell = glyphs[glyph.code];
      for (let row = 0; row < height; row++) {
        for (let column = 0; column < cell.w; column++) {
          const level = glyph.levels[row * cell.w + column];
          if (level === 0) continue;
          const at = ((cell.y + row) * canvas.width + cell.x + column) * 4;
          image.data[at] = 255;
          image.data[at + 1] = 255;
          image.data[at + 2] = 255;
          image.data[at + 3] = coverage[level];
        }
      }
    }
    context.putImageData(image, 0, 0);
  }
  const highest = font.glyphs.reduce((most, glyph) => Math.max(most, glyph.code), 0);
  return {
    image: canvas,
    glyphs,
    height,
    encoding: font.encoding,
    missingAdvance: font.glyphs[0]?.advance ?? 0,
    codeMask: font.encoding === "utf-8" ? (highest > 0xff ? 0xffff : 0xff) : 0x1fffff,
  };
}
