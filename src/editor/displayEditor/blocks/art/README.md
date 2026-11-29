# Block art

Pictures of buttons, toggles, tiles and the rest, drawn on a canvas from a description. Nextion's own components are flat rectangles with bitmap fonts, so everything that should look good on the display is a picture; this folder makes those pictures, and the same code draws the editor's preview.

Everything is exported from `index.ts`. The signatures other code relies on are in `dev/CONTRACT.md` (firmware repo), "Block art".

## The idea in a few lines

- **Colour is light.** On a dark theme a block's body is always the theme's own body colour; a tone shows as ink, as a lamp, or as a fully lit area. Bodies are not tinted with bright colours (amber mixed into navy is mud). Where a strong tint is wanted (pressed, a lit outline) it is a deep shade of the tone itself, like a lamp seen dimmed.
- **Idle is calm, on is unmistakable.** An idle toggle is a body with a quiet label. A toggle that is on is a filled area in its colour with dark lettering, because an area still reads from two metres away on a stage floor when a small mark no longer does. A chosen tile gets a two-pixel frame in the accent colour on top of its strip or badge.
- **Made for RGB565.** Every flat colour is first moved onto the display's colour grid (`snap` in `colour.ts`), so large areas need no dithering and compress to long runs. There are no long shallow gradients: depth is a one-pixel lit line inside the top edge and a one-pixel shadow line below, a glow is two to four one-pixel rings. Only edges, glows and the optional "fade" backdrop fall between two display colours.
- **Pixels, not vectors.** A block is painted at 1:1 on a canvas of its own size and then copied to the caller's. So nothing can land outside its box, and one block pixel is one display pixel at any zoom. Icons are drawn on a 24-unit grid with a 2-unit stroke: at 24 pixels every straight stroke sits on whole pixels (32 and 40 are used for large bodies and are smoothed).
- **States share their geometry.** Whatever the state, a block's body, marks and text sit on the same pixels, and what lies outside the body is identical. A page's "idle" sheet and its "lit" sheet therefore differ only inside block boxes, and a crop can switch between them without a seam. For kinds with several touchable pieces, the state `on` or `pressed` without a `value` means "every piece": the sheet then holds the lit look of each segment, and `partBoxes` says where to crop.
- **Live text gets a clean, constant place.** Where a text component will draw (`labelLive`, `detailLive`, a header's fields) the art is one flat colour, clear of edge lines, glows and corners. Except where the whole body lights up (tile "fill", toggle "fill"), the label keeps its colour in every state, so the live text needs no code of its own.

## The kinds

`DRAWABLE_KINDS` lists them; `statesOf(kind)` gives the states, `lookFields(kind)` what the inspector offers, `defaultLook(kind, theme)` what a new block starts with. Sizes in the examples are the real project's.

| Kind | Styles (`look.variant`) | States | Notes |
| --- | --- | --- | --- |
| `button` | `filled`, `tonal` (default), `outline`, `ghost` | normal, pressed, disabled | Label and/or icon. Stacked when the body is squarish (60×60), side by side when wide (120×40); `layout` overrides. Neutral `filled` is the text colour itself. |
| `toggle` | `fill` (default), `bar`, `lamp`, `outline`, `switch`, `choice` | normal, pressed, on, onPressed, disabled | `fill`: the whole body lights. `bar`: a light bar at the top, the label keeps its place and colour family. `lamp`: a ring that fills with a glowing disc (what the hand-drawn art did). `switch`: a sliding switch, label at the left. `choice`: two `options` side by side as a segmented control draws them, the first chosen while off and the second while on, with an optional `caption` above (beside on a low body); no live label. `outline` with `deep`: the lit body is a deeper shade, so a live label the firmware colours still reads on it. |
| `tile` | `plate` (default), `strip`, `badge`, `outline`, `fill` | normal, pressed, on, onPressed, disabled | A body around a live text. `caption` is a small fixed text above (or beside) the value; in `badge` it is the number in the badge. `ink` colours the label (text, quiet, the tone). `join` (`left`, `right`, `both`): on that side the body runs on to the box edge, square and without its edge lines, so two tiles that touch read as one; labels stay where they were. |
| `header` | `bar` (default, edge to edge, ignores the margin), `card`, `plain`, `filled` | normal | Title at the left, `options` as status fields. `"Tempo"` leaves the value to a live text (`field0`, `field1`, ...), `"Tempo:120"` bakes it. Captions go above the values from 36 pixels of height. |
| `pager` | `dots` (default), `pills`, `bars`, `count` | normal, on, disabled | `count` pages, `value` the current one (from 0). `arrows` adds chevrons (parts `left`, `right`). |
| `segmented` | `filled` (default), `tonal`, `outline`, `underline` | normal, on, disabled | `options` are the segments, `value` the chosen one (−1 none). An option `"icon:play"` shows an icon. Parts `segment0`... |
| `stepper` | `split` (default), `buttons`, `outline` | normal, pressed, disabled | Minus, a live value, plus. Pressed with `value` 0 or 1 presses minus or plus only. Parts `minus`, `plus`. `fixed`: the value is only shown; no minus and plus are drawn, the sides never look pressed (their parts stay), and value and caption take the body's width. |
| `slider` | `line` (default), `bar`, `steps` | normal, pressed, disabled | `value` 0 to 1. `readout` leaves room for a live value (`detail`). Upright when the box is tall. `part: "track"` draws it empty and without the knob, `part: "thumb"` the knob alone in the given box, for a slider component that takes two pictures. |
| `meter` | `bar` (default), `segments`, `arc` | normal, disabled | `value` 0 to 1; `zones` turns the top to warning and danger colours. The bar's filled end is a straight cut, so the drawings at value 0 and 1 are the two pictures a progress bar reveals between. Upright when tall. The arc has a live value in its middle. |
| `list` | `plain` (default, edge to edge with a line under it), `card` | normal, pressed, on, disabled | Icon, label, `detail` at the right, chevron (`arrows: false` removes it). `on` is the chosen row. |
| `dialog` | `panel` (default), `sheet` | normal, pressed | `label` the question, `detail` the message (wraps, never in capitals), `options` up to three buttons; the last is the proposed answer and takes the tone. Parts `button0`... |
| `banner` | `tonal` (default), `filled`, `outline`, `strip` | normal | A short message. Without `icon` the tone picks one (info, check, warning); `icon: "none"` leaves it out. |
| `field` | `well` (default), `outline`, `underline` | normal, pressed, disabled | A value typed on a keyboard page: `caption`, the live value, an icon at the right. `pressed` is "being edited". |

Tones (`look.tone`): `neutral`, `accent`, `positive`, `warning`, `danger`. Other look fields: `radius` (overrides the theme), `textSize`, `iconSize`, `align`, `layout`; see `types.ts`.

## The theme

A `Theme` is plain JSON; everything but `name` is optional and falls back to `DEFAULT_THEME`. `THEME_FIELDS` describes the fields for the inspector. Changing any of them changes every drawing (and every `artHash`).

| Field | Meaning |
| --- | --- |
| `surface`, `raised` | The page, and what a block's body is made of |
| `text`, `muted` | Text; quiet text and idle marks |
| `accent`, `positive`, `warning`, `danger` | The tones |
| `radius` | Corner radius in pixels |
| `spacing` | The margin a block keeps inside its box. Blocks whose boxes touch end up twice this apart, and glow and shadow line live in it |
| `typeface`, `weight`, `caps` | Baked labels: a key of `TYPEFACES`, 500 to 800, capitals or as typed |
| `depth` | `raised` (lit top edge, shadow line) or `flat` |
| `glow` | Lit states shine a little past their body |
| `backdrop` | `plain`, `dots`, `grid` or `fade` |

Built in (`THEMES`):

- **Night stage** (default). Ink-blue ground, amber for what is chosen, green for what is on; Avenir Next Condensed in capitals, as on a pedal. Navy, white and green are the real project's own colours.
- **Valve**. An amplifier's front panel: warm black, cream lettering, a hot orange lamp, DIN lettering, three-pixel corners.
- **Daylight**. For a stage in the sun: light ground, near-black lettering, flat white bodies, cobalt accent, no glow.

### Typefaces

Baked labels use typefaces a browser has without a download (`TYPEFACES` in `text.ts`): Avenir Next Condensed, DIN Alternate, Helvetica Neue, Avenir Next, the system face, Arial Rounded, Menlo, each with stand-ins for other systems. No font file is shipped: the faces that suit this display best (condensed, sturdy, clear at 12 pixels) come with macOS, where the editor runs, and their licences don't allow copying them into the repository. The cost: a baked label is drawn by the machine the editor runs on. The same machine always gives the same pixels; another system may substitute a face. Live labels are not affected (they use the project's `.zi` fonts).

## The display's colours

`quantise565(image, dither, origin?)` returns what the display shows: 5, 6 and 5 bits per channel, written as the 8-bit values the picture encoder maps back to exactly those bits (checked against `nextion_hmi/pictures.py`: the encoder leaves a quantised picture unchanged).

Dithering is **ordered** (a fixed 4×4 pattern), not error diffusion:

- a pixel's result depends only on its own colour and position. A block quantised alone (`origin` = its place on the page) is pixel-identical to the same block inside a quantised sheet, and two state sheets differ only where the blocks differ. Error diffusion carries every difference down and to the right, so crops would show seams;
- display colours pass through untouched, so the art's flat areas stay flat: on the composed main page 4% of the pixels change under dithering;
- at 128 pixels per inch the pattern is not visible from playing distance, and on this art's short gradients (glows, edges) it is cleaner than diffusion's worms.

Green's threshold runs opposite to red's and blue's, so greys step in half steps of brightness instead of flickering between a green and a magenta cast. `"diffusion"` (Floyd-Steinberg) is offered for photographs. Sizes of the 480×272 main page as a display picture: 59 KB undithered, 65 KB ordered, 64 KB diffusion; with the `fade` backdrop 75 KB (banded), 124 KB either way dithered. A full-screen gradient costs flash; the default backdrops don't.

## Using it

```ts
import { drawBlock, drawBackdrop, labelBox, renderSheet, encodePng, artHash } from "./art";

drawBackdrop(ctx, theme, 480, 272);
drawBlock(ctx, { kind: "toggle", look: { label: "Delay" }, theme, state: "on", width: 63, height: 49 }, 130, 113);
```

- `drawBlock(ctx, request, x, y)`: one block. Drawn blocks are cached by content, so redrawing a page while dragging is cheap. On a zoomed context set `ctx.imageSmoothingEnabled = false` to see true pixels.
- `drawSheet(ctx, items, { theme | base })`, `renderSheet(width, height, items, { theme, base, display })`: a whole page from `{ request, x, y }[]` over the theme's backdrop or over an existing picture; `display: "dither"` returns display colours.
- `renderBlock(request, { display, at })`: one block as `ImageData`, transparent around its shape, for a picture of its own.
- `labelBox(request)`: the main live text area; `labelBoxes(request)`: all of them with their names (`label`, `detail`, `field0`...); `partBoxes(request)`: the pieces touched on their own. All relative to the block, all inside it.
- `encodePng(image)`: our own PNG writer (fixed-code deflate), because the bytes end up in the `.HMI` and the browser's compressor promises no stable output. Same pixels, same bytes, in any browser.
- `artHash(value)`: twelve hex digits; key order doesn't matter, absent values don't count. `ART_VERSION` is part of it: raise it when the drawing code changes what an unchanged request looks like.
- `<BlockArt request scale? display? ground? sampleText? />`: a canvas for previews and palettes. By default it also draws the texts a live component would show, so a palette entry is not an empty body.
- `ICON_NAMES`, `drawIcon(ctx, name, x, y, size, [r, g, b])`: the icons (66).

## Adding a kind

1. Add the name to `BlockKind` in `types.ts` (the contract's list).
2. Write `looks/<kind>.ts` exporting a `KindDef` (`paint.ts`): `states`, `defaults`, `fields`, `draw(ctx, job)`, `labels(ctx, job)` and, if it has pieces, `parts`. Work the geometry out in one `plan()` function used by all three, so that the label boxes are exactly where the art leaves room. Draw at 0, 0 in `job.w` × `job.h`; `job.body` is the box less the theme's margin, `job.r` the corner radius, `job.t` the resolved theme.
3. Use the shared pieces: `skinOf` + `drawBody` for bodies (variants, pressed, disabled, lift and glow come with them), `arrange` for an icon with a label, `drawText` (fits, then cuts, centres on the capitals), `fillRoundPart` for part of a rounded shape (don't clip to a rounded path: browsers clip without smoothing), `tintOn` for tinted grounds.
4. List it in `looks/index.ts`.
5. Add it to the gallery (`tools/nextion-hmi/dev/pane-tests/art/gallery.tsx`), run `node run.mjs`, look at the pictures, and run the checks (`node run.mjs checks`): inside its box, same bytes twice, live areas flat, boxes inside the block, states distinguishable.

## Files

| File | What |
| --- | --- |
| `types.ts` | The shared vocabulary: kinds, states, `BlockLook`, `Theme`, `ArtRequest`, boxes, `LookField` |
| `theme.ts` | The built-in themes, `resolveTheme`, `THEME_FIELDS` |
| `colour.ts` | Parsing, mixing on the display's grid, contrast |
| `paint.ts` | Bodies, skins per variant and state, lamps, glows, icon-and-label layout, `KindDef` |
| `text.ts` | Typefaces, fitting, drawing and wrapping text |
| `icons.ts` | The icon set as path data, `drawIcon` |
| `looks/` | One file per kind, `index.ts` the registry |
| `render.ts` | Request to pixels: the cache, `drawBlock`, sheets, backdrop, boxes |
| `quantise.ts`, `png.ts`, `hash.ts` | RGB565, the PNG writer, `artHash` |
| `BlockArt.tsx` | The React component |

## Known limits

- Baked text depends on the fonts of the machine (see Typefaces).
- An upright slider or meter has no icon, caption or readout (they would lie on their side).
- A pager's arrows have no pressed look of their own; for touch feedback use two `ghost` buttons beside a pager without arrows.
- Text is one line everywhere except the dialog's message.
- Nothing here has been seen on the physical display: colours and the dither pattern are judged on a monitor.
