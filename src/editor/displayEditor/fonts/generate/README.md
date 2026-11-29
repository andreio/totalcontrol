# Font generator

Turns a typeface the browser can draw (a TTF/OTF/TTC/WOFF/WOFF2 file, or a family the page has) into a Nextion `.zi` bitmap font, in the browser. The official editor's Font Creator is no longer needed to get live text in the face of the baked art.

Everything here was worked out from files: fonts made with Nextion Editor 1.68.2's own Font Creator (52 of them, made for this purpose through `dev/nxed`), the fonts in the sample projects, and the decoder in `tools/nextion-hmi/nextion_hmi/fonts.py` (firmware repo), which stays the reference for reading.

## What is here

| File | What |
| --- | --- |
| `zi.ts` | The file format: `writeZi`, `readZi`, `encodeGlyphData`, `decodeGlyphData`. No DOM, no imports; runs under Node. |
| `sfnt.ts` | `parseFontFile`: the Windows line metrics, the characters a font file has, its names, VDMX, the weight axis. No DOM. |
| `charsets.ts` | `CharacterSet`, `resolveCharacters`: which glyphs, which encoding. |
| `typeface.ts` | `loadTypeface`, `releaseTypeface`, `measureTypeface`, `BUILT_IN_FAMILIES`, `hasFamily`, `resolvedFamily`. |
| `generate.ts` | `generateFont` (bytes plus what is known about them), `generateZi` (bytes only), `editorEmSize`, `editorBaseline`. |
| `suggest.ts` | `suggestFontOptions`: options for "a font that matches this label". |
| `preview.ts` | `atlasFromZi`: a generated font as the `GlyphAtlas` the canvas draws with, without the server. |
| `FontGenerator.tsx` | The dialog body. Mounted by the Pictures and fonts view (`assets/AssetsManager.tsx`): "Make a font", beside "Add font". |

```ts
import { FontGenerator, generateFont, loadTypeface, suggestFontOptions } from "../fonts/generate";

const typeface = await loadTypeface(file);                        // or { family: '"Avenir Next", sans-serif', weight: 600 }
const made = generateFont({ typeface, height: 32, characters: "ascii" });
await addFont(session, made.fileName, base64(made.bytes));       // api.ts; then invalidateFonts(session)
```

`generateFont` is synchronous (about 10 ms for 95 glyphs at 32 px); only `loadTypeface` waits. A family that is not loaded yet would be drawn with the browser's fallback, so go through `loadTypeface`.

### The component

```tsx
<FontGenerator
  onAdd={async ({ fileName, bytes }) => { /* addFont, invalidateFonts, onProjectChanged, close */ }}
  onCancel={close}
  takenNames={project.fonts.map((f) => f.name)}
  initial={{ height: 24 }}
/>
```

It is about 520 px wide at its best and grows with the font height (two preview lines, three times as tall at 3x), so the dialog around it needs `overflow-y-auto` and more than the default `max-w-md`. A rejected `onAdd` promise is shown as the error under the preview. `families` replaces the built-in list (`BUILT_IN_FAMILIES` holds the same stacks as `blocks/art/text.ts` `TYPEFACES`, copied, not imported).

### Matching a label

`suggestFontOptions({ typeface, size, measure, boxHeight })` answers the options and what the engine needs to place the text: `height` (the text component must be at least this high), `baseline`, `capHeight`, `capTop`.

- `measure: "em"` (default): `size` is the CSS font size the baked label is drawn with (`TextStyle.size`, `LabelBox.size`). The glyphs are drawn at exactly that size. The line is built around the capitals, with the same room above and below, so a text component with `ycen` 1 over the label box shows capitals centred, as `drawText` in `blocks/art/text.ts` places them. With `boxHeight` the one-row difference between the display's `floor` and the art's `round` is taken out, and the line is never taller than the box: the room above and below the capitals gives way (the longest descenders may lose their ends).

`<FontGenerator initial={{ family, weight, sample, match: { size, boxHeight, what } }} />` starts in this mode: the font is made through `suggestFontOptions` for that label until the user types another height, and a line under the height says so. The block inspector's font row opens it that way ("Make a font that matches this text…", `blocks/ui/LabelFonts.tsx`).
- `measure: "cap"`: `size` is the capital height.
- `measure: "line"`: `size` is the font height; the result is what the editor's generator makes.

Fractional tracking of the art (0.3 to 0.6 px) has no equivalent: `letterSpacing` and the component's `spax` are whole pixels.

## Format facts established here

Beyond what `fonts.py` documents. "Editor" means the Font Creator of 1.68.2.

**Header** (0x2c bytes):

| Offset | Meaning |
| --- | --- |
| 0x05 | The Font Creator's "Range": 0 "ASCII Character" (U+0020..007E in an encoding that has more), 1 "All characters" of the encoding, 2 "Specified character". Seen in editor-made fonts for every combination. (`fonts.py` calls it "perhaps the size of a code".) |
| 0x08..0x0b | `00 00 20 7e` ascii, `00 00 20 ff` iso-8859-1, `ff ff 00 ff` utf-8, whatever the range. |
| 0x1e | 1 with "Anti-aliasing of fonts" ticked, 0 without (the header's `ff 00 01 01` is `ff 00 AA 01`). |
| 0x24 | The glyph count again (the 54880-glyph sample's 0x10000 is not from this editor's generator). |

- With "Specified character" the editor adds the space itself and sorts by code; a utf-8 font then holds code points above 0xFF as 16-bit codes.
- **Padding**: the glyph data starts at the next multiple of 8 bytes from the start of the glyph table (2 zero bytes after 95 records, 6 after 5 or 9, none after 224).
- **Mode per glyph**: mode 1 (black and white) when the glyph has no in-between level, even in an anti-aliased font (the space, always); mode 3 otherwise.
- **The run-length choices** (which code when several say the same pixels) are in `zi.ts` as code. Mode 3: clear runs go out in 31s; a remaining clear run takes the next pixel with it when that is one solid pixel (`010`), exactly two (`011`), or a single grey pixel after at most 7 clear ones (`10`), and stands alone otherwise (also before two equal greys); two or more solid pixels are a solid run, as is a single one before a clear pixel; anything else is paired with the pixel after it (`11`), whatever that is. Mode 1: a clear run takes up to 4 solid pixels with it, or 5 to 7 if it is itself at most 7 long.
- **Missing characters in a full range**: the editor draws the typeface's "missing glyph" box for them (0x7F..0x9F in an iso-8859-1 font). This generator writes them blank, as wide as a space.

**How the editor sizes and places glyphs** (measured on Fira Sans and Arial, heights 16 to 96):

- The glyph advance is the design advance at the font size, rounded up; the sizes that fit all 95 advances of each font are multiples of 0.1 pt (1 pt = 4/3 px).
- The size is, as a rule, the largest such step whose Windows line (OS/2 `usWinAscent + usWinDescent`) is at most `height - 0.86` px: a "32" font is drawn at 19.4 pt = 25.87 px for Fira Sans. 33 of the 46 anti-aliased ASCII reference fonts follow it. **Exception not reproduced**: in the other 13 the editor took a whole-point size up to 0.5 pt larger (Fira Sans 20, 21, 26, 31, 36 at 12, 13, 16, 19, 22 pt; Arial 17, 18, 23, 24, 29, 30, 35, 36 at 11, 12, 15, 16, 19, 20, 23, 24 pt). Nothing in the metrics says which heights; it probably depends on hinted measurements. There our text is 1 to 4 % narrower.
- The baseline is `round(usWinAscent x size)` rows from the top (all 25 Fira Sans fonts), or, for a font with a VDMX table, that table's `yMax` for `round(size)` pixels per em (20 of 21 Arial fonts; that is why Arial 30 sits two rows lower than its metrics say, and loses the bottom row of its descenders in the editor's own font).
- Left and right overhang are the columns of ink left of the pen and beyond the advance, as rendered.
- The editor rasterises with hinting and its own filtering (solid stems come out at level 6 next to an edge); the browser does not hint. The pixels therefore differ, the metrics mostly do not: see below.

## What is verified

Scripts are in `tools/nextion-hmi/dev/pane-tests/fonts/` (firmware repo). Numbers are from the last run, on macOS with Chrome.

1. **The writer reproduces the editor's files.** `zi_roundtrip.mjs`: `readZi` then `writeZi` gives back the identical bytes for 64 of 67 reference fonts (all 52 made with the editor for this work, the catalog's two ASCII fonts, 8 of 9 project fonts, 2 of 3 from the Nextion2Text sample). Glyph by glyph, 69590 of 69667 glyph datas re-encode to the same bytes, including all 54879 readable glyphs of the 7.7 MB font and the 8273 of the gb2312 keyboard font. The three exceptions: gb2312 (not an encoding written here), the 7.7 MB font (one glyph damaged in the file; it was not made by this editor's generator), and `SF_Pro_20iso-8859-1` from the Nextion2Text sample, whose 77 differing glyphs follow other run-length choices (another tool or editor version).
2. **Round trip.** `generate_test.mjs`: six generated fonts (ASCII, Latin-1, a list with the euro sign in utf-8, black and white, Arial with VDMX, a browser family through `suggestFontOptions` with letter spacing). `fonts.py` decodes each to exactly the rasterised, quantised pixels (SHA-256 over all metrics and coverage; 629 glyphs, 172108 pixels). The server's `GET /api/font` atlas: 0 pixels differ, and `atlasFromZi` gives the same `missingAdvance` and `codeMask`.
3. **The editor accepts them.** The six fonts added to a copy of a sample project through `POST /api/font`, a new page with eight text components using them: `nextion-compile` answers `0 Errors, 0 Warnings`.
4. **The editor draws them as the pane does.** The editor's own rendering of each of the eight components (`nxed`, `saveimg ...|mybm`) against `drawComponent` of `render.ts` with the server's atlases: 0 of 78160 pixels differ, in all eight cases (centred, left/top, right, wrapped over three lines with `spay`, `spax`, Latin-1 bytes, UTF-8 bytes, a character the font lacks, dark on light).
5. **Against the editor's own fonts from the same typeface** (`reference_test.mjs`, 51 of the editor-made fonts, 4851 glyphs): the advance is equal for 94.0 % of glyphs and one pixel off for the rest (nearly all in the whole-point fonts above); left overhang equal for 98.6 %, right for 99.2 %; the capital H ends on the same row in 43 of 51 fonts (the others: five of the whole-point sizes; Arial 28, the one size where the editor's baseline is not the VDMX value; and Arial 31 and Latin-1 Fira Sans 32, where this generator moved the line one row to keep descenders or the ring of Å whole). Pixels, where the size agrees: Fira Sans 32, 46 % of ink pixels equal, 88 % within one of the eight levels; Fira Sans 96, 77 % and 94 %; Arial 32, 18 % and 60 % (Arial is hinted in the editor, not here). Side by side they read as the same font: `reference-*.png`.
6. **The component**: `ui_test.mjs` drives it in headless Chrome (family, height, a font file, Latin-1, a list with a character the file lacks, black and white, spacing) and checks that the previews are drawn from the glyphs, that the size shown is the size of the file handed to `onAdd`, and that `fonts.py` reads that file.
7. **In the pane**: `tools/nextion-hmi/dev/pane-tests/assets/run.sh` opens "Make a font" in the Pictures and fonts view on a copy of the real project, adds the default font (Condensed 24, ASCII), gives it to `main.loop0` and compiles: 0 errors.

## Not verified, and limits

- **Nothing was run on the physical display.** All of the above ends at the editor's compiler and the editor's own rendering. In particular the header's range byte (0x05) is written as the editor writes it, but what the display's firmware does with it is not known.
- Encodings: ascii, iso-8859-1 and utf-8 only. Code points above U+FFFF can't be stored. A space is always included and comes first unless a lower code is listed (none can be: codes below 0x20 are dropped).
- Height 1 to 255; advance and overhangs at most 255 pixels; a glyph's data at most 65535 bytes (`writeZi` throws beyond).
- The em and baseline follow the editor's rule from the font file's own tables. For a browser family without a file, and for WOFF2 (Brotli; the tables can't be read here), they follow the canvas's `fontBoundingBox` metrics instead, which are the hhea ones on macOS and can differ from the Windows ones; which characters the typeface really has is then not known either, and the browser's fallback font fills in.
- WOFF: the table reader was tried on a WOFF made from Fira Sans under Node only; loading a WOFF or WOFF2 through the component was not tried. TTF through the component was.
- The same typeface gives slightly different pixels on another machine or browser (as the baked art does). A generated font is not reproducible bit for bit across machines; on one machine it is.
- `keepInside` (default on) moves the whole font up or down by whole rows when a glyph would lose a clearly inked row at the top or bottom and there is room on the other side. The editor cuts instead. `baselineShift` in the result says by how much; `keepInside: false` gives the editor's placement.
- Variable fonts follow the weight asked for (`weightRange` from `fvar`); other axes stay at their defaults. A static font file is one weight: the browser is kept from faking bold.
- Not built: picking from the fonts installed on the computer with their files (`queryLocalFonts()` would give them, with a permission prompt), kerning (the display has none), a gamma or weight adjustment for thin faces at small sizes.

## Running the tests

```sh
export NEXTION_COMPILE_HOME=~/.local/share/nextion-compile-mine NEXTION_HMI_HOME=/scratch/hmi-home
tools/nextion-hmi/hmi-server --port 8405 &
(cd ~/projects/totalcontrol && VITE_HMI_SERVER=http://127.0.0.1:8405 npx vite --port 5205 --strictPort) &
cd tools/nextion-hmi/dev/pane-tests/fonts
./reference_fonts.py /scratch/refs && node zi_roundtrip.mjs /scratch/refs     # 1
node generate_test.mjs --out /scratch/proof                                    # 2, 3, 4 (about a minute; starts the headless editor)
node ui_test.mjs --out /scratch/proof                                          # 6
./editor_font.py /scratch/edgen/fira32_ascii_aa.zi --font "Fira Sans" --height 32   # a reference, with `nxed start` running
node reference_test.mjs /scratch/edgen --out /scratch/proof                    # 5
```

The browser tests copy `harness.html` into the web app's root as `zz-fontgen-harness.html` while they run and remove it afterwards.
