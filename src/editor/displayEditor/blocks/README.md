# Blocks: the engine

A block is a button, a toggle, a tile, a grid of tiles: something the user places and configures once. The display knows no blocks, only Nextion's own components, pictures and event code. This folder is the model of a block, how it is stored in the project, and the translation in both directions. There is no UI and no drawing here: the art is in `art/`, and the views that use all this come on top.

Everything is exported from `index.ts`, except the two things that need a browser, the real art code or the server: `browser.ts`. All functions are pure: they take a document (`Doc` from `../document`) and return a new one, or the same object when nothing changes, so each call is one undo step.

```ts
import * as blocks from "./blocks";
import { blockContext, materialiseOnServer } from "./blocks/browser";

const ctx = blockContext(project, catalog, doc);      // what every function below calls `ctx`
```

## The rules it lives under

- **Nothing the firmware addresses moves.** No function here changes the id (the position) of an existing component or page, or touches a picture that it did not make, and none renames a part except the one that is asked to: `renameBlock` (and `toRepeater` for a name without a number), below. New parts are appended to the page. Deleted parts leave a `_free<N>` placeholder. `idViolations(before, after, { deleted?, renamed? })` says where a document breaks this; the tests run it after every operation, and the UI can run it before a save.
- **"Existing" means saved.** A component the pane made since the file was opened or last saved has `key: null`: no firmware, no tool and no code outside the document has seen its id. Such components are put where the drawing order needs them (below), and `idViolations` does not hold them to their place. Everything with a key is held to it.
- **What the firmware reaches a saved block by never changes unasked.** When a change of a block's make-up would report its touch under another id, give a text or a state another name, or move a saved component to another id, the operation throws `BlockConsent` (a `BlockError` with `changes`, one sentence each) and changes nothing. The same call with `ctx.allowMoves` does it. The pane shows the sentences with a button "Change it anyway".
- **A block is knowledge on top of ordinary components.** It is a comment line in the project. Take the line away and the project is exactly what it was.
- **Detached, never overwritten.** If a block's components were changed elsewhere (the official editor, the attribute pane), the block is reported as detached with what differs. Functions then change the description only; the components follow again after `regenerateBlock`.
- **The compiler is the judge.** Every shape and every line of generated code below was compiled in the headless Nextion Editor with 0 errors and 0 warnings (see "Tests").

## The model

```ts
type BlockSpec = {
  name: string;        // the name of its main part: "edit". A repeater: a pattern, "loop%d"
  kind: BlockKind;     // "button" | "toggle" | "tile" | ...            (art/types.ts)
  art: "wrap" | "sheet" | "own";
  parts: Record<string, string>;   // role → component name: { touch: "r0", state: "r0" }
  look?: BlockLook;                // how it is drawn (art/types.ts); for "wrap" a note only
  pictures?: { normal?: number; pressed?: number; on?: number };   // picture ids by state
  repeat?: { count: number; start?: number; cols?: number; gapX?: number; gapY?: number };
  behaviours?: { blink?: { bit: number }; longPress?: { timer: string; ms: number };
                 repeat?: { timer: string; delay: number; every: number } };
  report?: "none" | "press" | "release" | "both";   // when a touch is reported (sendkey)
  stateBy?: "touch" | "firmware";  // toggle: who changes the state
  value?: number;                  // toggle: 1 = on at first. Segmented: the segment chosen at first
  firmware?: string[];             // what the firmware may set: "state", "label", "value", "blink"
  textLength?: number;             // live text: txt_maxl
  font?: number;                   // live text: project font; absent = chosen when the text is made, then kept
  fonts?: Record<string, number>;  // other live texts whose font differs: { detail: 6 }; "field" = a header's fields
  keyboard?: string;               // field: the keyboard page ("keybdA")
};
// repeat also: texts?: string[]; textPattern?: string ("L%d"); textStart?: number (1); textOf?: "label" | "caption"
```

**Fonts of live text.** `fontOf` decides: `fonts[part]`, else `font`, else the font the text component has already, else (a text that is being made) `pickFont(fonts, { size, h })`: among the project's fonts no taller than the text's box, the one whose height is nearest to `fontHeightFor(size)` (the art's lettering size × 1.25, because a font's letters are about four fifths of its height); the smallest if none fits. So a font is chosen once and never changes by itself: adding a font to the project, or giving a text another font by hand, detaches nothing.

**A text of its own for each copy.** `repeat.texts` (a list, one per copy) and `repeat.textPattern` with `textStart` (`"L%d"` from 1: L1, L2, …) give each copy of a repeater its own text; an empty or missing list entry falls back to the pattern, then to the look's text (`copyText(spec, index)`). It replaces the label, or the caption where the kind shows a number there (a tile's badge; `repeat.textOf` says otherwise): `lookOf(spec, ctx, index)` and `artRequest(spec, state, size, ctx, index)` take the copy's index. On the page's sheets every copy is drawn with its text; a live label starts with it. Copies with pictures of their own share those pictures.


**Art.** `"wrap"`: the user's own components and pictures; nothing is generated, the block records what its parts are and mean. This is what adopting gives. `"sheet"`: the editor draws the block into the page's two full-screen pictures (the *normal* sheet, which is the page's background, and the *lit* sheet, which shows every button pressed and every toggle on) and the block's components crop them, as the real project does by hand. `"own"`: pictures of the block's own size.

**Parts and roles.** A role says what a component does in the block: `touch` (its id is what the display reports), `state` (shows the state through a picture or a value), `label` (live text), `art` (art only). One component may fill several: `r0` is `touch` and `state`. Kinds made of pieces name more: `minus`, `plus`, `segment0`, `field0`. The block's name is always the name of one of its parts.

**Repeater.** `repeat` makes N copies with numbered names: `loop%d` with `count: 8` is `loop0` … `loop7`, because that is how the firmware addresses them. Every name in `parts` is then a pattern too. With `cols` the copies form a grid that the block lays out from the first copy's box (`gapX`, `gapY` between them); without `cols` each copy is placed on its own, which is what adopted components are. `instancesOf(spec)` gives the copies with the numbers filled in.

**What a page remembers beside its blocks** (`PageRecord`): `sheets: { normal, lit }` (the picture ids of its generated sheets), `backdrop: { normal, lit }` (the user's own pictures that the sheets are drawn over, when the page had a background of its own), `blink` (the page's blink, below).

**What the project remembers** (`ProjectBlocks`): `theme` (the art code's `Theme`), `layouts` (pages that share components, below).

## Storage

Comment lines in event code. Checked in the official editor: they survive it opening and saving the project (also when it rewrites the event from its own text box), and the compiled `.tft` is the same with and without them.

```
//@page {"blink":{…},"sheets":{"lit":5,"normal":4}}            top of the page's first event (Preinitialize)
//@block edit button {"art":"wrap","parts":{"state":"edit","touch":"edit"},"pictures":{"normal":2,"pressed":3},"report":"both"}
//@block loop%d tile {"art":"wrap","behaviours":{"blink":{"bit":0}},…,"repeat":{"count":8
//@+ },"report":"both","textLength":8}                           a long line continues

//@theme {"name":"stage",…}                                      top of the startup script
//@layout shared {"pages":["main","performance","performance2"],"shared":["edit",…]}
```

No line is longer than 200 characters, none ends in a space (the official editor trims lines), the JSON is ASCII with sorted keys. Writing the same data twice gives the same bytes; writing data that is already there returns the same object. Every other line of code is kept byte for byte. A marker line that can't be read is reported (`problems`) and left exactly where it is. These lines mean nothing to `//@shared` (`code/shared.ts`).

Generated code sits between `//@gen NAME` and `//@/gen`; the editor owns what is between, the user everything outside. NAME is the block's (the copy's) name, `NAME.end` for a second region at the bottom of the same event, `blink` in a blink timer.

| Function | What it does |
| --- | --- |
| `readPageBlocks(page)` | `{ record, blocks, problems }` of a page. Cached per page object; don't change the result. |
| `writePageBlocks(page, { record?, blocks })` | The page with its marker lines saying that. Same object if nothing changes. |
| `updatePageBlocks(doc, pageIndex, change)` | The same for a document: `change` gets the current `{record, blocks}` and returns the new. |
| `readProjectBlocks(doc)` / `writeProjectBlocks(doc, { theme, layouts })` | The theme and layouts in the startup script. |
| `themeOf(doc)` / `setTheme(doc, theme \| null)` | The project's theme. |
| `genRegions(code)`, `genBody(code, name)`, `setGen(code, name, lines \| null, "top" \| "bottom")`, `removeGen(code, match)` | Generated regions of one event's code. |
| `userCode(code)` / `withoutGenerated(code)` | The code without marker lines and generated regions / without generated regions only: what the user wrote. |
| `stableJson(value)`, `markerLines(head, json)`, `normalSpec(spec)`, `LINE_LIMIT`, `BLOCK_NAME` | The pieces, for tests and tools. |

```ts
const { blocks, record, problems } = blocks.readPageBlocks(doc.pages[0]);
doc = blocks.updatePageBlocks(doc, 0, (now) => ({ record: now.record, blocks: now.blocks.filter((b) => b.name !== "edit") }));
doc = blocks.setTheme(doc, { ...THEME_STAGE, accent: "#ff8800" });
```

## Translation: what a block becomes

`planInstance(instance, rect, { ctx, page, record })` returns the components one copy of a drawn block should consist of (`PartPlan[]`: name, type, box, attribute values, pictures, generated code per event). `shapeParts(spec, rect, ctx)` gives the role → name map for a look and size. The operations below use both; the UI rarely needs them directly.

| Block | Components |
| --- | --- |
| sheet button, toggle, tile; no live label | one **Crop** (`picc` = normal sheet): touch and state |
| … live label, centred | one **Text** with a crop background (`sta` 0, `picc`, `txt`, font, colour, alignment): touch, state and label. The firmware sets `NAME.picc` and `NAME.txt` |
| … live label elsewhere (beside an icon) | **Crop** `NAMEA` (art) + **Text** `NAMET` over the label area (crop background too) + **Hotspot** on top (touch, one pixel larger all round). Which of them has the block's name depends on the kind: the touch (button), the art (toggle), the label (tile, field) |
| own button | **Button** with `pic` / `pic2`: the display shows the pressed look itself, no code |
| own toggle, `stateBy: "touch"` | **Dual-state button** with `pic` / `pic2`; state is `NAME.val` |
| own toggle by firmware, own tile, banner, field | **Text** over a picture (`sta` 2, live label) or a **Picture**; state is `NAME.pic` |
| meter | **Progress bar** with `bpic` / `ppic` (the art at level 0 and at level 1); level is `NAME.val`. Always own pictures |
| field | as a tile, with `key` (the keyboard page's number from the catalog) and `vscope` 1; the keyboard page is added to the project if it is missing |
| header, stepper, segmented, list, dialog | a **Crop** for the whole block, a **Crop** per separately touched piece (`partBoxes` of the art code) and a **Text** with a crop background per live text (`labelBoxes`): `gain`, `gainM`, `gainP`, `gainT`; `mode`, `modeS0` …; `top`, `topF0` …. Always on the sheets |
| list (a settings row) | touched as a whole: the block's **Crop** is the touch target (`sendkey` from `report`, "none" unless the block says otherwise); with a live text over it a **Hotspot** `NAMEH` goes on top instead, as for a tile |
| field | its **Text** is the touch target (that is what opens the keyboard): `report` sets its `sendkey` ("none" unless the block says otherwise), and its press and release events take actions |
| banner with `detailLive` | a second **Text** `NAMED` over the art for the second text (sheets only) |

**Drawing order.** The display draws a page's components in the order of their ids and gives a touch to the topmost. A plan lists a copy's parts bottom up (art, texts, touch area). When a change adds a part that has to lie under an existing one (a caption turns a tile's one text into art, text and hotspot), `updateBlock` puts the parts in that order: among parts that were never saved by rearranging them in the ids they hold; for a saved part by giving its id to the part that has to lie under it and making the saved part again at a later id under its own name, which needs the user's consent (`BlockConsent`). What the user wrote into the press and release events moves along when another component takes the touch. A header's field starts empty and its text is then the user's (a sample for the editor).

Generated code (all of it compiled):

- sheet button: press `NAME.picc=<lit>`, release `NAME.picc=<normal>`.
- sheet toggle with `stateBy: "touch"`: press flips `NAME.picc` between the two sheets. With `"firmware"` there is no code: the firmware sends `NAME.picc=<lit>`.
- a stepper's or dialog's piece: its pressed look. A segment: touching it lights it and puts the others out.
- `behaviours.repeat`: a timer; press starts it after `delay`, it then runs the press event again every `every` ms (`click NAME,1`), release stops it. The action to repeat is whatever else the press event holds. On a stepper the one timer serves minus and plus: it clicks the piece that shows its pressed look (`if(gainM.picc==<lit>)` …).
- `behaviours.longPress`: a timer of `ms`. Release runs what stands between the two generated regions only if the timer has not fired (the short press); what follows the generated region in the timer's event is the long press.
- `behaviours.blink` and the page's blink: below.

Kinds the engine can translate: `TRANSLATED_KINDS` (`KIND_TRAITS` says how). `pager` and `slider` can be drawn by the art code but not yet built from components; any kind can be wrapped.

Helpers: `instancesOf(spec)`, `partNames(spec)` (every component name a block refers to), `blockRect(instance, page)`, `instanceRects(spec, page)`, `repeatRect(spec, origin, index)`, `lookOf(spec, ctx)`, `artRequest(spec, state, size, ctx)`, `sheetState(kind, sheet, ctx)`, `hasLitState(kind, ctx)`, `ownStates(spec, ctx)`, `effectiveArt(spec)`, `mainRole(spec)`, `pickFont(fonts, size)`, `pictureId(ref, spec, record)`, `keyboardPage(spec, ctx)`, `reportOf(sendkey)`, `SENDKEY`, `MIN_SIDE`.

## Operations

```ts
// A button on the page's sheets. Its parts are appended; `parts` is worked out for you.
doc = blocks.addBlock(doc, pageIndex,
  { name: "save", kind: "button", art: "sheet", parts: {}, look: { label: "Save", icon: "check" } },
  { x: 8, y: 8, w: 100, h: 44 }, ctx);

// Eight tiles, four to a row, with live text and blink.
doc = blocks.setBlink(doc, pageIndex, blocks.DEFAULT_BLINK, ctx);
doc = blocks.addBlock(doc, pageIndex,
  { name: "slot%d", kind: "tile", art: "sheet", parts: {}, look: { labelLive: true },
    repeat: { count: 8, cols: 4, gapX: 4, gapY: 4 }, behaviours: { blink: { bit: 0 } } },
  { x: 8, y: 60, w: 113, h: 40 }, ctx);                    // the first copy's box

doc = blocks.updateBlock(doc, pageIndex, "save", { look: { label: "Store" } }, ctx);
doc = blocks.updateBlock(doc, pageIndex, "slot%d", (s) => ({ ...s, repeat: { ...s.repeat!, count: 6 } }), ctx);
doc = blocks.moveBlock(doc, pageIndex, "save", { x: 20, y: 8, w: 100, h: 44 }, ctx);
doc = blocks.deleteBlock(doc, pageIndex, "save", ctx);      // its component leaves _free<N>
```

| Function | What it does |
| --- | --- |
| `addBlock(doc, pageIndex, spec, rect, ctx, { useFree? })` | Adds a drawn block. Throws `BlockError` (a message for the user) for a taken or too long name, a kind that can't be drawn, a box under 4 by 4. `useFree: [5, 9]` puts new parts into those free ids instead of appending; only on request. |
| `updateBlock(doc, pageIndex, name, change, ctx, { force?, useFree? })` | Changes the description (an object to merge, or a function). The components of a drawn block follow if they were what the block described; a detached block keeps them unless `force`. A part the block no longer has leaves a free id; a part that must become another type of component is rebuilt at the same id under the same name (the user's code in its events is kept). The name never changes. |
| `regenerateBlock(doc, pageIndex, name, ctx)` | `updateBlock` with `force`: overwrite what was changed elsewhere. |
| `moveBlock(doc, pageIndex, name, rect, ctx)` | Moves or resizes. A drawn block's parts follow its box; a wrapped block's components are shifted together. |
| `deleteBlock(doc, pageIndex, name, ctx, { keepParts? })` | Removes the block. `keepParts` (default for "wrap"): the components and code stay as ordinary ones, generated regions lose their marker lines. Otherwise (default for drawn blocks) the components go, each leaving a free id. See "The page record" for what happens to the page's sheets. |
| `blockNameProblem(page, spec, own?)` | Why a block can't have this name here, or null. For validating while the user types. |
| `findBlock(page, name)`, `pageBlocksOf(doc, pageIndex)` | Looking up. |
| `blockOfComponent(page, componentName)` | `{ spec, instance, roles }` of the block a component belongs to, or null: for the inspector and the canvas selection. |
| `freeIdsOf(doc, pageIndex)` | The free ids a new block could take. |

### Renaming, and copies of a single block

A block's name is the name of its main part, which is what the firmware writes and what the Ids view and the C export list. So the user has to be able to call an inserted `btn3` `save`.

```ts
blocks.blockRenameProblem(doc, pageIndex, "btn3", "save")     // null, or why not (for validating while typing)
const { doc: next, renamed, changes, notes } = blocks.renameBlock(doc, pageIndex, "btn3", "save", ctx);
blocks.firmwareNamings(doc, pageIndex, "loop%d", "slot%d", firmware)
// [{ at: "ui.cpp:27", sends: 'loop%d.txt="%s"', becomes: 'slot%d.txt="%s"' }]
```

| Function | What it does |
| --- | --- |
| `renameBlock(doc, pageIndex, name, newName, ctx)` | Renames the block: its parts by the block's naming (the main part gets the name; parts the editor named after it, `btn3A`, `btn3T`, `btn3H`, `gainM`, the timers `btn3L` and `btn3R`, get the new name with the same ending; parts with names of their own, the user's components in a wrapped block, keep them), every reference in the project's code as `code/rename.ts` does for one component, the `//@block` marker, the `//@gen NAME` and `//@gen NAME.end` regions, and the names a shared layout lists. Pages that share the block's components through a layout get the same rename, so they stay alike. No id moves and the block remembers the same pictures (the next save puts them under the new file name at the same ids). A block that was in step is in step afterwards. Throws `BlockError` with the reason. A repeater's name is a pattern (`loop%d`). `renamed` lists the components per page, `changes` and `notes` are the code lines rewritten and those left for the user (`RenameChange`, `RenameNote`). |
| `blockRenameProblem(doc, pageIndex, name, newName)` | Why not, in words: the name rules (letters, digits, `_`; `%d` exactly when repeated; every component name it gives at most 14 bytes; no word of the language), a name taken on the page or on a page that shares the components, a name another part of the block has now. |
| `firmwareNamings(doc, pageIndex, name, newNameOrSpec, firmware)` | The firmware's `set` commands that address a part by a name the rename changes, each with what it has to send afterwards. Touches are not among them: they go by id. |
| `toRepeater(doc, pageIndex, name, ctx)` | A single drawn block becomes a repeater with one copy, which is the block as it was: `btn3` is copy 3 of `btn%d` (`repeat.start` 3; nothing is renamed, no component changes), `save` becomes copy 0 of `save%d` (its component is renamed `save0`, as `renameBlock` would). `repeaterName(name)` says which. More copies are then `updateBlock` with a higher count: appended, numbered on (`btn4`, `btn5`), refused when a name is taken. Wrapped blocks are not repeated this way (their copies would have to exist already; adopting numbered components together makes a repeater). |
| `toSingle(doc, pageIndex, name, ctx)` | A repeater with one copy becomes a single block named as that copy. Nothing is renamed. With more copies it throws: taking copies away is the count's job (their ids are left free). |

### Copy and paste

```ts
const clip = blocks.clipOf(doc, pageIndex, selection, ctx, openBlock);   // { page, blocks: [{ spec, components, state }], loose }
const pasted = blocks.pasteClip(doc, otherPage, clip, { x: 10, y: 10 }, ctx);   // { doc, selection, blocks: names }
```

`clipOf` takes a block whole when it is picked as one: a single block or a grid by any of its parts; copies that were placed one by one only when all are picked; the open block only when all of it is picked along with other things (a part picked out of the open block is a plain component, in `loose`). `pasteClip` makes each a new block: a name of its own (`freshSpec`: the same name where it is free, as on another page; else the same stem with the lowest free number, `save` → `save0`; a pattern gets a letter, `tile%d` → `tileB%d`), its components appended (plain components may take free ids with `intoFreeIds`), the code among its parts and its generated regions following the new names, the code the user wrote in its events along. A drawn block is then built for the page it lands on (`updateBlock` with `force`): that page's sheets, backdrop, keyboard page and blink (a free bit of that page's mask; none where the page has no blink), and no picture where the page has not made one yet, so it is "pending" until the next save. One that was changed by hand is taken as it is and is detached there too. A wrapped block keeps pointing at the same pictures. `onScreen(rects, offset, screen)` keeps a paste on the page.

### The page record

A page with a block on its sheets remembers `sheets` (after a save) and `backdrop` (the user's own picture under them). When the last such block goes (`deleteBlock`, or `updateBlock` moving it to pictures of its own) both are forgotten, so a page without drawn blocks carries no `//@page` line (a blink still keeps one). The page's own component goes back to what it showed before the sheets: the user's picture, or its plain colour (`sta` 1). `settleRecords(doc)` does the same for records nothing needs (older files); `materialise` runs it first. A block added later takes the old sheets back by their file names (below), so their ids stay.

Dropped but kept (`keepParts`), a sheet block leaves components that show a piece of the sheets. If no other block is on the sheets, the page simply stays as it looks. If others are, the page forgets its `sheets`: the remaining blocks get new sheets at the next save (two more pictures, other ids, which `pageInterface` reports where the firmware lights them by number), and the old ones stay what the kept components show. Drawing the old sheets again would wipe the kept components' art.

### Blink

One timer per page fades every block whose bit of a mask variable is set; the firmware sets the mask (`blink.val=5` blinks copies 0 and 2). The page holds the engine (`PageRecord.blink`: the names of the timer, the mask and three helper variables, and the fade's numbers), a block says which bit it listens to (`behaviours.blink.bit`; a repeater's copy N uses `bit + N`).

`blinkCode(engine, targets)` writes the timer's code. It is, line for line, the real project's hand-written 79-line `blink_timer` event, so that code is recognised as generated (`parseBlink(code)`) and adopted without being touched.

| Function | What it does |
| --- | --- |
| `setBlink(doc, pageIndex, engine \| null, ctx)` | Gives a page a blink: the timer and variables it lacks are appended, the code generated. `null` removes the description only. `DEFAULT_BLINK` uses the real project's names. |
| `blinkTargets(page)` | What blinks: per bit, the components that fade. |
| `checkBlink(doc, pageIndex)` | Whether the timer still does what the blocks describe. |
| `regenerateBlink(doc, pageIndex, ctx)` | Writes the code again, replacing what was changed by hand. |

The code follows the blocks by itself (adding a blinking block, changing a count) as long as it was what the blocks described. Code that someone changed by hand is left alone and reported as detached until `regenerateBlink`. An engine with `custom: true` is never generated.

## Adopt: existing components become blocks

```ts
const found = blocks.suggestBlocks(doc, pageIndex, firmware);   // firmware: GET /api/firmware, optional
// found.blocks: [{ spec, components, why, confidence }], found.blink: { engine, targets, equivalent, why } | null
doc = blocks.adoptBlock(doc, pageIndex, found.blocks[0].spec);   // one
doc = blocks.adoptPage(doc, pageIndex, found);                   // or all, with the blink

// "this is a toggle": the user selected r0 and said what it is
doc = blocks.adoptBlock(doc, pageIndex, blocks.wrapSpec(doc.pages[pageIndex], "r0", "toggle", 3 /* lit picture */));
```

Adopting writes marker lines and nothing else. On the real project's `main`, `suggestBlocks` finds: ten buttons (`edit` … `pageRight`, `q7`, `q13`, `m0`), the toggle `r%d` (nine copies, lit by the firmware with picture 3), the tiles `loop%d` (eight, live text, blink bit 0 and up) and `pInf%d` (three), and the blink with its code recognised as generated. What it looks at:

- a Crop or Picture whose own press and release code switch its picture: a button with those two pictures;
- a Crop that reports its touch and has no code: a toggle someone outside lights. Its lit picture is taken from the firmware's `NAME.picc=%d` command if given, else from what the page's buttons light up with;
- Text that is touched, numbered or filled by the firmware: a tile with live text; with a `key`: a field. Plain static text is nobody's block;
- Button, Dual-state button, Progress bar, Slider, Hotspot components: button, toggle, meter, slider, button;
- numbered names with the same make-up (`r0` … `r8`): one repeater;
- a timer whose code `parseBlink` reads: the page's blink, and `behaviours.blink` on the blocks it fades. If it fades things that are not all blocks, or is blink-like code of another shape, it is adopted with `custom: true` and never rewritten.

Components that already belong to a block, free ids and components placed off the screen are left out.

| Function | What it does |
| --- | --- |
| `suggestBlocks(doc, pageIndex, firmware?)` | See above. |
| `wrapSpec(page, name, kind, lit?)` | A wrapped block for one component as the kind the user names. |
| `adoptBlock(doc, pageIndex, spec)` | Records it. Throws `BlockError` if a part doesn't exist or is another block's. |
| `adoptBlink(doc, pageIndex, engine)` | Records the page's blink. The timer's code is not touched. |
| `adoptPage(doc, pageIndex, suggestions?)` | All of them. |

**From wrapped to drawn, in place.** An adopted block gets the editor's art by changing its `art`:

```ts
doc = blocks.updateBlock(doc, pageIndex, "edit", { art: "sheet", look: { label: "Edit" } }, ctx);
doc = blocks.updateBlock(doc, pageIndex, "r%d", { art: "sheet" }, ctx);
```

`edit` is still id 3 and still called `edit`, `r0` still id 11. The two lines its press and release code switched pictures with are replaced by generated ones; the page's own pictures (2 and 3) are remembered as what the new sheets are drawn over and stay untouched. What does change is which picture lights a toggle: the new lit sheet has a new id, and the firmware writes the old one as a literal. `pageInterface` says so (`problem`, below).

## Detached

```ts
const status = blocks.checkBlock(doc, pageIndex, "r%d", ctx);
// { name: "r%d", state: "detached",
//   differences: [{ part: "r4", what: "picture", where: "picc", actual: 7,
//                   text: "r4.picc is 7, which is neither its off picture nor its on picture (2, 3)" }] }
blocks.checkPage(doc, pageIndex, ctx);    // every block, then the blink (named after its timer)
```

`state` is `"ok"`, `"pending"` (drawn blocks before their pictures exist: fine, the next save makes them), `"detached"` (the components differ; `differences` says how, each with a sentence in `text`) or `"broken"` (a part the block is built on no longer exists). `what` is `missing`, `type`, `place`, `attribute`, `picture`, `code` or `order`: a part with a lower id than one that should lie under it where the two overlap ("valA (id 2) is drawn over val (id 1): on the display its text never shows"). `regenerateBlock` puts the parts in order.

What is compared: for a drawn block, exactly what the translation decides (type, the boxes of all parts but the first copy's main one, the attributes it sets, the pictures, the generated regions); everything else about the components is the user's. For a wrapped block: that its parts exist, that a button still switches between its two pictures, that a toggle shows one of its two, that a label can show text. A toggle the firmware has lit is not detached.

## Shared page layout

The firmware uses one table of component ids for several pages, so those pages must hold the same component under the same name at each of those ids. A `Layout` records which pages and which components (`shared`), and what a shared component may differ in from page to page (`vary`: attribute names and event sections per component).

```ts
const [layout] = blocks.suggestLayouts(doc);      // main, performance, performance2: 29 components at the same ids
doc = blocks.setLayout(doc, layout.name, layout);
blocks.layoutStatus(doc, layout);                 // { ok, slots: [{ name, id, state, differences }], missingPages }

// in the reducer, after every edit (beside propagateShared):
next = blocks.propagateLayouts(before, next);
```

| Function | What it does |
| --- | --- |
| `suggestLayouts(doc, least = 8)` | Groups of pages that already share components (same name and type at the same id). What differs today is recorded in `vary`, so adopting a suggestion changes and reports nothing. |
| `setLayout(doc, name, layout \| null)`, `layoutsOf(doc)`, `layoutOfPage(doc, pageName)` | Recording and looking up. Only marker lines in the startup script change. |
| `layoutStatus(doc, layout)` | Per shared component: `same`, `differs` (values or code), `misplaced` (another id on some page), `missing`. |
| `propagateLayouts(before, after)` | Carries an edit of a shared component to the other pages, if it was the same on all pages before and exactly one page changed it. Copies that already differed are never overwritten. |
| `syncLayout(doc, name, fromPage, names?)` | Makes the shared components of every page equal to one page's (the user picked a version). Also carries over the blocks made only of shared parts, and the blink. Never moves anything. |
| `addShared(doc, name, component, ctx)` | Adds a component to every page at the same new id; shorter pages are first padded with free ids. |
| `addSharedBlock(doc, name, spec, rect, ctx)` | The same for a drawn block: same components at the same new ids on each page, the block recorded on each. |
| `removeShared(doc, name, componentName, ctx)` | Deletes it from every page; each keeps a free id in its place. |

## The firmware interface

```ts
blocks.pageInterface(doc, pageIndex, firmware)   // firmware optional
// { page: "main", pageId: 0, unmatched: [...], lines: [
//   { block: "r%d", instance: "r3", part: "r3", id: 14, what: "touch", firmwareName: "L3", used: true,
//     text: "reports its touch as id 14, when pressed and when released" },
//   { block: "r%d", instance: "r3", part: "r3", id: 14, what: "state", command: "r3.picc=3", pattern: "r%d.picc=%d",
//     used: true, text: "lights up when the firmware sends r3.picc=3, goes dark with r3.picc=2" },
//   { block: "loop%d", instance: "loop2", part: "loop2", id: 23, what: "label", command: 'loop2.txt="…"', … },
//   { block: "loop%d", instance: "loop5", part: "blink", id: 2, what: "blink", command: "blink.val=32", … } ] }
```

`what` is `touch`, `state`, `label`, `value` or `blink`. `text` is ready to show. A state line also has `on` and `off` (the picture ids or values). `command` is what the firmware sends, `pattern` the same for all copies as a format string. With `firmware` (the server's reading of the controller's sources) a touch line gets the firmware's own name for that id (`firmwareName`) and every line says whether the firmware really uses it (`used`); `unmatched` lists touch ids the firmware names that no block of the page reports. A state line gets a `problem` when the firmware's sources write other numbers than the block needs, naming the line that has to change: `"rack.cpp:8 sends r%d.picc=%d with 3 or 2; this block is lit with 5 and dark with 4"`. `blockInterface(page, spec)` gives one block's lines (for the inspector), `interfaceByComponent(doc, pageIndex, firmware?)` the same lines by component name (for the Ids view).

## At save time: what the UI has to do

The document holds descriptions. Pictures exist only on the server, and their ids are known only after they are put there. Until then a new drawn block's components show no picture, its generated code says 65535, and `checkBlock` says `"pending"`. The canvas does not need pictures: draw `blockDrawings(page, ctx, lit?)` with the art code's `drawBlock` (the sheet blocks over `drawBackdrop`, or over the page's own picture when `record.backdrop` is set).

So the save is three steps:

```ts
import { materialiseOnServer } from "./blocks/browser";

// 1. make the pictures and write their ids into the document
const made = await materialiseOnServer(doc, project, catalog, { picture: (id) => images.get(id) });
//    made.doc      the document to save (same object if nothing was to do)
//    made.project  the server's project after the uploads: take its picture list
//    made.put      what was uploaded: [{ key, id, fileName, replaced }]
//    made.unused   ids of generated pictures nothing uses any more; delete them if the user agrees
//    made.notes    things to tell the user
// 2. save that document as today
const answer = await saveProject(project.session, pagesToSave(made.doc, catalog), made.doc.program, made.doc.macros);
// 3. take answer.project as the new document, as after every save
```

- The uploads change the working copy at once and are outside undo, like every picture call. If step 2 fails, the pictures are there and unused; the next save uses them (same file name, so nothing is uploaded twice).
- A picture replaces the one the block or page remembers, and only if that one is the block's own: a generated picture that carries this job's name (everything before the hash: page, block or `sheet`, state), a free id, or a generated picture under a name no other job of the plan calls its own (the page or the block was renamed since). The user's pictures, and generated pictures that by their name are another page's or block's, are never replaced, whatever a marker remembers (a copied page remembers the first page's sheets; a renumbering outside the editor leaves ids pointing at someone else's picture), and no picture is replaced twice. A job left without a picture takes one that carries its name and that nothing shows any more (no component attribute, no code line that sets a picture by number; a page's two sheets only together), so a block that was deleted and added again keeps its ids; else it is appended. `notes` say what was not trusted. `pictureIdViolations(project.pictures, plan.jobs)` double-checks a plan.
- **Picture ids that moved** ("Close the gaps" in the assets view): `renumberPictures(doc, moves, gone)` rewrites what blocks remember by the server's own list of moves: `sheets` and `backdrop` of `//@page`, `pictures` of every `//@block` (a wrapped block's too), and inside `//@gen` regions the numbers written to or compared with a picture attribute. Ids that were free and are taken out (`gone`) are forgotten, not followed. Afterwards every drawn block is in step and the next save draws nothing. Code the user wrote is not touched.
- File names are `_gen.<page>.sheet.<normal|lit>.<hash>.png` and `_gen.<page>.<block>.<state>.<hash>.png`. The hash covers everything that decides the drawing, so a second save uploads nothing. Not covered: the pixels of the user's own picture under a sheet. After replacing that picture, pass `force: true` once.
- When the page gets its first sheet block, the page's own component is set to show the normal sheet (`sta` 2, `pic`). If the page showed a picture of the user's, the sheets are drawn over it (and over its lit twin, taken from the page's wrapped buttons), and the user's two pictures stay what and where they are.
- Detached blocks keep their components here too.
- Run `idViolations(savedDoc, made.doc)` before step 2 if you want a guard in front of the server's own.

Without a browser (tests, scripts): `planPictures(doc, ctx)` gives the jobs (`ops`: backdrop or picture, then blocks), `materialise(doc, ctx, { render, put })` runs them with your own drawing and storing, `applyPictureIds(doc, jobs, ids, ctx)` writes ids in. `canvasRenderer(art, theme, options)` is the `render` for a browser. `setPictureIds` is the page-level piece underneath.

## What is not here, and what is not verified

- Nothing has run on the physical display. Every claim ends at the compiler and the official editor accepting the file.
- Own pictures are transparent around the block's shape (the art code draws them so). That needs the Intelligent series; whether the display shows them as the browser does is not checked.
- A hotspot over a crop, a text with a crop background over a crop, `click NAME,1` from a timer, and the long press wrap compile; how the display behaves with them is not checked.
- With own art a live label is placed by alignment only (the component draws it itself). On sheets the label box of the art is honoured exactly.
- `pager` and `slider` are not translated. A segmented control's choice lives in its pieces' pictures only; there is no variable holding the chosen index.
- A repeater with own art shares its pictures between the copies, taken at the first copy's size.
- A saved part that has to move for the drawing order is made again at a later id (the file sees the old component deleted and a new one of the same name); `hmi ids --diff` then reports that one move, which the user agreed to.
- `behaviours.repeat` on a stepper relies on `click` of a piece from a timer and on the pressed piece showing the lit sheet; it compiles, and has not run on a display.
- A part of a block is not renamed by itself: its name follows the block's.
- `hmi ids --diff` tells a renamed component as the old name removed and the new one added at the same id.
- A sheet block that is dropped but kept on a page with other sheet blocks costs two more full-screen pictures (see "The page record").

## Tests

In the firmware repo, `tools/nextion-hmi/dev/pane-tests/blocks/`:

```sh
./run.sh                      # storage, translate, adopt, layout, copy, fixes under Node (469 checks); no server, no editor
NEXTION_COMPILE_HOME=~/.local/share/nextion-compile-mine ./e2e.sh [adopt|new-page|browser]
```

- `fixes.test.ts`: drawing order and consent, a banner's second text, a settings row and a field that are touched, a stepper's repeat, texts per copy, fonts, `blockChanges`, `themeKeyboard`.
- `copy.test.ts`: copying, cutting and pasting blocks (drawn, grid, wrapped, changed by hand, onto other pages, with their pictures at the next save), renaming (code, markers, regions, layouts, blink, the firmware's lines), a single block as a repeater and back, picture ids that moved, never another's picture, and the page record.
- "The real project" in all of these is a frozen copy, `~/.local/share/nextion-hmi-dev/samples/total-20261129.HMI` (or `$HMI_REAL`), never the file the user works on.
- `e2e.sh adopt`: a copy of the real project; `main` adopted, the layout and a theme recorded, saved through a test server. `hmi ids --diff` reports nothing moved, it compiles to the same `.tft` as the original, and after the official editor opened and saved it the blocks read back unchanged. Then `edit` and `r%d` are redrawn in place (stand-in art): two pictures added, no id moved, 0 errors, and the firmware line that has to change is named.
- `e2e.sh new-page`: a page of 17 blocks (every translated kind, every shape, blink, long press, repeat) with stand-in art; pictures uploaded, saved, compiled with 0 errors and 0 warnings, opened and saved by the official editor, read back unchanged.
- `e2e.sh browser`: the same page with the real art code, drawn in headless Chrome through `browser.ts`, compiled with 0 errors and 0 warnings.

## Two small things beside the engine

- `changes.ts`: `blockChanges(saved, doc)` lists what a save would change about blocks, one line per block added, removed or described differently (the theme is in the startup script, which `describeChanges` names). The pane adds it to `describeChanges` (which no longer counts a change of marker lines alone as a change of the page's code), so the "Edited" count grows with block edits.
- `keyboardTheme.ts`: `themeKeyboard(doc, pageIndex, theme)` gives a stock keyboard page (`keybdA` …) the theme's colours: the page's background, each key's two colours, lettering and border, the text that shows what is typed. Colour attributes only; ids, names, places, fonts and code stay. `keyboardPagesOf(doc)`, `keyboardColours(theme)`.
