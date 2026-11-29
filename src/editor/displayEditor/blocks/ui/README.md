# Blocks: the views

What the user touches of blocks. The model and the translation are one folder up (`../README.md`), the drawing in `../art/`. Nothing here is imported by the engine.

## How it hangs together

`useBlockTools` (called once, in `displayPane.tsx`) is what the pane knows about blocks at any moment:

| | |
| --- | --- |
| `ctx` | the engine's `BlockContext` for the open project (null without a catalog: blocks are then off) |
| `blocks`, `statuses` | the blocks of the page being shown with the components each is made of (`PageBlock`, from `ops.ts`), and `checkPage`'s verdict per block |
| `preview`, `shown` | how the pages are drawn (below) |
| `picked` | the block the selection is, or null |
| `partOf` | the block a single selected component belongs to, while that block is open |
| `openBlock` | the block whose parts are picked one by one |
| `lit` | blocks shown in their other state on the canvas |
| `apply(change, { key, select })` | run an engine function on the document as one undo step; a `BlockError` becomes a notice |
| `setRects`, `select`, `selectBlock`, `selectPart`, `unit`, `unitLabel`, `textOf`, `commitText` | what the canvas, the layers list and the keyboard call |

Every change goes through `editor.applyDoc(doc, key?, place?)`: one undo step, or one per `key` until the edit ends.

## Selection: a block is one thing

The selection stays a list of component indexes. `unitOf(page, index, openBlock)` says which components are picked together: all visual parts of a single block or of a grid; one copy of a repeater whose copies were placed one by one (adopted ones). `DisplayCanvas` takes it as `unitOf` and uses it for clicks, Shift-clicks, the marquee, Alt-click and the hover frame; `unitLabel` gives the selection its name ("tile%d  tile  × 8  4, 100  476 × 84").

A double click on a block types its label (below); with ⌘, or where there is no label, it *opens* the block: `openBlock` is set and its parts are picked singly, with the ordinary inspector and a banner that leads back. The layers list does the same through a block's part rows. Selecting anything outside closes it; Esc goes from a part back to its block.

`placeParts` (in `ops.ts`) is what dragging, the handles, nudging and aligning end in. For a block the editor draws only the box counts: the first copy's anchor is placed and `updateBlock(..., { force: true })` makes the parts follow (a grid's cell is worked out from the bounds of its copies, `cellOf`). A block that was changed by hand is not followed. Components of wrapped blocks, of the open block and of no block are put where asked. Nothing gets smaller than 2 by 2 (`MIN_SIZE`), a block not smaller than 4 by 4.

Delete removes a selected block with its components (`removeBlocks`: each leaves a free id). Copy, cut, paste and duplicate carry blocks (`../clipboard.ts`, wired in `displayPane.tsx`): ⌘C takes a block that is picked as one thing as a block, ⌘V makes a new block of it under a name of its own (on any page), ⌘X is copy and delete, ⌘D is copy and paste beside it; each is one undo step. A part picked out of the open block, and anything that is no block, is copied as a component. With "into free ids" only the plain components take free ids; a block's parts always get new ones. Alt-drag does not copy blocks.

**Names.** A block is renamed in the inspector's title (the pencil beside its name) and in the layers list (double click or F2 on its row), with the same inline box components use; `useBlockNaming.tsx` judges the name while it is typed (`blockRenameProblem`), shows the firmware's lines that send the old name and what each has to send instead before anything changes (`firmwareNamings`, from `GET /api/firmware`), and says afterwards what was renamed. A single drawn block has "Give it copies" under Copies (`toRepeater`); a grid with one copy has "A single block again" (`toSingle`).

## Drawing: the page's twin

`preview.ts`. Until a save the pictures of a drawn block don't exist. For drawing, each page with such blocks gets a twin: `planPictures` for that page alone, each job drawn on a canvas with the art code (the same ops the save draws), and `applyPictureIds` with made-up ids (40000 and up) so that the components point at those canvases. `drawPage` then draws the twin as it draws any page (`PictureImages` accepts canvases), which gives live text, drawing order and detached blocks for free. `display` runs `quantise565(…, true)` over each canvas: the pixels the save stores.

The canvases are reused per id; a twin is cached per page object and is only valid while its canvases still hold its drawing (`heldBy`), which matters after an undo. `litPage(page, names | "all", ctx, specs?)` returns the page with blocks in their other state, by writing the lit sheet (or the block's own lit picture, or a wrapped block's pressed picture) into the components the block's plan names.

The project's own pictures are loaded with `crossOrigin = "anonymous"` (`displayPane.tsx`), because sheets are drawn over them and read back (`getImageData`), here and in `materialiseOnServer`.

After "Close the gaps" in the assets view (`AssetChange.moves`), `displayPane.tsx` makes what the blocks remember follow the pictures (`renumberPictures`) as an edit for the user to save. The flow view gets the twins too (`drawn`, and the merged `images`), so its pages show blocks before a save. `//@theme` is written by `applyTheme` only (the theme view): when a theme is chosen that is not the one the project has, or a field changes; never by adding a block.

## Saving

`shell/useBuild.tsx`, `save`: `materialiseOnServer(doc, project, catalog, { picture })` first, then `saveProject` with the document it returns, as `../README.md` says. Uploaded pictures are taken into the pane at once (`refreshed`) and mark the file as behind, also if the save itself then fails or is declined. A restarted server (410) starts over from the file. The notice after the save names new pictures with their ids; `build.saveStage` lets the pipeline say "drawing the blocks". `propagateLayouts` runs in the reducer (`useDisplayEditor.ts`) after `propagateShared`.

## The views

| File | What |
| --- | --- |
| `useBlockNaming.tsx` | `rename`, `problem`, `repeat`, `single` for the block inspector and the layers list (above). |
| `BlockInspector.tsx` | Replaces the property panel when `picked` is set. Tabs: **Look** (states side by side, with "On" of a One-of-several shown as one chosen segment; the art's `lookFields`; the fonts and room of the live texts; what a header's fields show at first; place, art, copies with their texts), **Touch** (report, who switches a toggle, the action list of every part the block's plan says is touched, per copy or piece and whether or not it reports; blink, long press, repeat, the last also for a stepper), **Firmware** (`pageInterface` for this block: touch ids with the firmware's names, what it can send as one line per pattern, how a segment is lit, `problem`s, and before a save the lines that will have to change; "Made of"). Detached and broken blocks say what differs and offer Regenerate / drop the block. |
| `LabelFonts.tsx` | The font rows of the Look tab, one per live text that can have a font of its own (the label; a dialog's message, a row's value, a banner's second text; a header's fields): which font, why ("the art's lettering is 16 px here, which a font about 20 px high matches, in a box 30 px high"), a better one to use if the project has one, a warning when the font is taller than the text's box, and "Make a font that matches this text…", which opens `FontGenerator` set for that label (`initial.match`), adds the font on the server and gives it to the text. `BlockInspector` takes `onFontAdded(project)` for that. |
| `Adopt.tsx` | `FindBlocksPanel` ("Find blocks on this page", in the inspector's place: `suggestBlocks`, each with a picture of itself normal and lit, accept all or some), `PageBlocksCard` (the page's summary above its properties), `BlockOffer` ("Make it a…" for components that are no block), `PartBanner`. |
| `ThemeView.tsx` | The view `theme`: built-in themes, `THEME_FIELDS`, the project's pages that have drawn blocks (or a sample board) redrawn live. `applyTheme` sets the theme and regenerates every drawn block that was in step. "Keyboard pages": each stock keyboard page with "Use these colours" (`themeKeyboard`, colours only). |
| `LayoutsView.tsx` | The view `layouts`: `suggestLayouts`, `setLayout`, `layoutStatus` as a table (id, name, state, what may differ, what differs), `syncLayout`. |
| `fields.tsx` | The controls for a `LookField` list (`LookFields`; a field with `variants` is shown only while the look's style is one of them), and `Row`, `Choice`, `Pills`, `HexColour`, `IconChoice`. |
| `palette.ts`, `ops.ts` | The insert palette's blocks (`BLOCK_PRESETS`, `paletteBlocks`), names and sizes of new blocks (`newBlockName`, `presetRect`, `addPreset`), `setReport`. |
| `kindIcon.tsx` | An icon per kind. |

Elsewhere: `canvas/insertPalette.tsx` shows the blocks above the components, `canvas/textEditor.tsx` is the box a double click opens on a text, `shell/layers.tsx` lists blocks with their parts under them, `canvas/stage.tsx` has "Lit" (⇧L) and "As on the display" (⇧D).

## Typing on the canvas

A double click on a component with a `txt` opens `CanvasTextEditor` on it (`canvas/textTarget.ts` says what is edited): Enter or a click elsewhere sets it as one undo step, Esc leaves it, `txt_maxl` is the limit (counter, and a sentence when it is reached), Shift+Enter is a line break where the component wraps (`isbr`), characters outside Latin-1 are refused. Locked and hidden layers are not edited this way. For a block the editor draws, the same gesture edits the block's label (`look.label`; the art or the live text component follows). A wrapped block's text is its component's own.

## Tests

`tools/nextion-hmi/dev/pane-tests/blockui/` in the firmware repo: `NEXTION_COMPILE_HOME=… ./run.sh [SHOT_DIR] [textedit adopt convert newpage kinds layout copyname fields fixes]`, in headless Chrome on copies of a frozen copy of the real project (`~/.local/share/nextion-hmi-dev/samples/total-20261129.HMI`, or `$HMI_REAL`). `copyname` drives copy, cut, paste, duplicate, renaming, copies of a single block, the flow view's pictures and the page record; `fields` the icon search, a grid's count and gaps, each colour of the theme, "Keep them, drop the block" and closing the gaps in the picture ids under a block. `fixes` goes through what the first real project showed: a caption on a tile and on a saved tile (asked first), a banner's texts, a settings row, a silent stepper and its repeat, a field, texts per copy, the "on" example, font rows and a font made to match, Esc in a list inside a dialog, `sendme` and a page by its number, Actions/Code per component, the Edited count, the keyboard's colours, the flow view's line switches; saved and compiled twice. `editor_page.py` puts Nextion Editor's own rendering of a page together from its per-component pictures; `compare_png.py` compares it with the canvas.

## Not done, or weak

- A wrapped block can be given a blink, but long press and repeat only come with blocks the editor draws.
- Drawn over the user's own background picture, a bare or outlined look lets the hand-drawn control underneath show through; the editor does not erase it.
- A wrapped block can't be given copies afterwards (its copies would have to exist; adopting numbered components together makes a repeater).
- Alt-drag copies components, not blocks.
- "Keep them, drop the block" on a block of a page with other blocks on its sheets costs two more full-screen pictures at the next save (the hint on the button says so; `../README.md`, "The page record").
- `pager` and `slider` are not offered (the engine can't translate them).

## A change the firmware would notice

`useBlockTools.apply` catches `BlockConsent` (`../README.md`, "The rules it lives under"): the notice says what would change ("the touch of tile1 would be reported as id 9 (tile1H) instead of id 7 (tile1)") and has a button "Change it anyway", which runs the same change with `ctx.allowMoves`. Nothing changes before that. It only ever comes up for a block that is in the saved file.
