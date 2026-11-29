# Actions

What an event does, as a list that can be read and edited without typing code. Used by the inspector's Events section (`inspector/events.tsx`) and by the flow view (`flow/`).

## The model

An **action** is a statement of event code that the editor recognises and can write back as exactly that statement. Nothing is stored beside the code: the list is read out of the code every time, and every edit is an edit of the code. A project changed in Nextion Editor shows the same actions.

| Kind | Statement | Reads as |
| --- | --- | --- |
| `page` | `page main`, `page 2`, `page loadpageid.val` | Go to page main · Go back to the page that opened this one |
| `show` | `vis b0,0` | Hide b0 |
| `touch` | `tsw b0,0` | Stop b0 taking touches |
| `set` | `t0.txt="x"`, `main.n0.val=3`, `sys0=1`, `n0.val+=1`, `n0.val--` | Set t0 text to "x" · Add 1 to n0 value |
| `run` | `tm0.en=1` | Start tm0 |
| `call` | `call blink_all` | Run macro blink_all |
| `click` | `click b1,1` | Act as if b1 was pressed |
| `send` | `printh 65 01`, `prints t0.txt,0`, `print "x"`, `get n0.val`, `sendme` | Send bytes 65 01 to the firmware · Tell the firmware which page is showing |

Rules:

- **A statement is an action only if writing it back gives the same statement** (`statementFor(actionOf(s)) === s`). So reading and writing never normalise anything. Other spellings stay custom code; the compiler rejects most of them anyway (`page  1`: "extra space after instruction").
- **Everything else is custom code**: a stretch of statements shown as one row that leads to the code box. It is never rewritten.
- **Comments, blank lines, braces and `if`/`while`/`for` lines are not items.** They shape the items' standing: an item inside a block is `conditional`, with the line that opens the block as its `condition` (`if(sys0==1)`, `else`, `while(…)`). After a `return`, a `goto` or a label, everything that follows is conditional too ("after return").
- **After a page change that always runs**, later items carry `afterPage`. The UI warns softly ("may not run"). Checked with the compiler: statements after `page` compile without a message. The instruction set says only that `page` unloads the current page and that event code runs only while its page is loaded; it says "never return here" for `Program.s` alone. So the UI does not claim they never run.
- **`//@gen NAME` … `//@/gen`** (lines a block wrote): items inside carry `generated: NAME`. They are read (the flow view draws their links) and never edited: `removeAction` and `replaceAction` leave them alone, `insertAction` never puts a line inside a region, and the rows are locked.
- **A long press** (`blocks/README.md`): the block's first region opens `if(TIMER.en==1)` and a brace, and a second region at the bottom of the event, `//@gen NAME.end`, closes it. What stands between the two is the short press. Those items are read as always running (the `if` is the block's, not a condition of the user's) and carry `within: NAME`; the rows show "inside NAME". **A new action at the end of an event goes before a trailing `NAME.end` region**, never after it: a line after it would run after a long press too. A trailing region that is not a closing one is appended after.
- **Marker lines** (`//@block`, `//@page`, `//@theme`, `//@layout`, and `//@+` lines that continue one; `MARKER_LINE`) are where blocks keep their descriptions. They are never items and never part of a row of custom code (a marker ends the row, so no row reaches across one); no edit removes, replaces or moves one, and an insert never parts a marker from its `//@+` continuations.
- **`//@shared NAME` … `//@end`**: items inside carry `shared: NAME`. The document functions (`applyCode`, `addAction`, …) run `propagateShared`, so the other copies of a linked block follow an action edit as they follow typing.
- **Edits touch one line.** Removing an action removes its line. Replacing one keeps its indentation and trailing comment. A new action goes to the end of the event (before a block's closing region, see above), except that anything other than a page change goes before a page change that always runs. An `if` left empty by a removal still compiles (checked).
- **A link to a page is one statement**, `page NAME` (by name: the compiler rejects a name that no longer exists, while a stale number silently opens another page; `page 9` with four pages compiles). `linkToPage` adds it to the touch release event. If that event already has a page change that always runs, the statement is retargeted instead of adding a second one.

Two things a touch does without code are read from attributes (`resolve.ts`):

- `sendkey` (bit 1 release, bit 2 press): the display reports the touch to the firmware. Shown as the row "Tell the firmware (touch id N)".
- `key`: the component opens a keyboard page (1 `keybdA`, 2 `keybdB`, 3 `keybdC`, 4 `keybdAP`; 255 none).

A page's swipe targets are its own `left`, `right`, `up`, `down` attributes (page ids, 255 none).

## Files

| File | What |
| --- | --- |
| `model.ts` | The types: `Action`, `EventItem`, `EventModel`, `Standing`. |
| `parse.ts` | `readEvent`, `actionOf`, `statementFor`, `writeEvent`. |
| `edit.ts` | Edits of code (`insertAction`, `removeAction`, `replaceAction`) and of a document (`addAction`, `dropAction`, `changeAction`, `linkToPage`, `applyCode`, `setAttributes`). |
| `resolve.ts` | `resolvePage`, `reportsOf`, `keyboardOf`, `swipesOf`, `sendKeyWith`. |
| `words.ts` | `describeAction` (a `Phrase` of parts), `phraseText`, `describeCondition`, `ACTION_CHOICES`. |
| `picks.ts` | What the row editors offer: `namesOf`, `settableOf`, `defaultAction`. |
| `icons.ts` | `actionIcon`. |
| `ActionList.tsx` | The rows: `ActionList`, `AddActionMenu`, `PhraseText`, `ConditionChip`, `FactRow`. |
| `TouchFacts.tsx` | `ReportRow`, `KeyboardRow`: rows for what attributes do. |

Everything but the two `.tsx` files and `icons.ts` is pure and runs under Node. `index.ts` exports the pure API.

## API

```ts
readEvent(code: string): EventModel                    // { code, lines, items }
writeEvent(model: EventModel): string                  // every action line written from its action; the identity
actionOf(statement: string): Action | null
statementFor(action: Action): string

insertAction(code, action, where?: "end" | { before: line } | { after: line }): { code, line }
removeAction(code, line): string                       // lines count from 0
replaceAction(code, line, action): string

applyCode(doc, place: CodePlace, code): Doc            // setCode + linked copies follow
addAction(doc, place, action, where?): Doc
dropAction(doc, place, line): Doc
changeAction(doc, place, line, action): Doc
linkToPage(doc, from: { page, component }, target: number, section?): LinkOutcome | null
                                                       // outcome "added" | "retargeted" | "unchanged"
setAttributes(doc, page, component, values): Doc

resolvePage(target: PageTarget, doc): ResolvedPage     // page | missing | caller | computed
describeAction(action, { doc?, pageIndex?, self? }): Phrase
```

`<ActionList code doc pageIndex self onChange onOpenCode facts editing onEditing readOnly empty />` shows one block of code. `onChange(code)` is called once per change with the whole new code; the caller applies it as one undo step. `onOpenCode(line)` (from 1) asks for the code box.

## What the shell passes

`EventList` (`inspector/events.tsx`) works with the props it had. It finds the component its events belong to by identity (`component.events === events`) in `codeContext.doc`, which gives the row "Tell the firmware (touch id N)" its id and "its own" its name, and it asks the server for the firmware's names through `flow/useFirmware`.

One optional prop is new:

```ts
onAttributeChange?: (values: Record<string, number>) => void
```

With it, the "Tell the firmware" row has a remove button, which calls `onAttributeChange({ sendkey })`. Without it the row says where to change it. `inspector.tsx` can pass `onAttributeChange={(values) => onChange(values, "sendkey")}`.

Each event shows as Actions or as Code (the switch in its header). The choice is kept per event of one component (`page.component/section`) while the pane is open, and not beyond: showing one button's release event as code says nothing about the next button's. Events of more than 12 items open as code.

The add menu (`ACTION_CHOICES`) has an entry of its own for `sendme` ("Tell the firmware which page this is"; `make` holds the action, `id` tells it from "Send bytes"), and the editor of a `send` row offers "Which page this is". The editor of a `page` row lists the pages and "a page by its number…": that makes `page sys0` and shows a box for the variable or attribute that holds the number (`page loadpageid.val`, `page va0.val`); only what reads back as the same statement is taken. "Add code", a jump to a line, and "Show in the code" from a row always show the code.

## Tests

`tools/nextion-hmi/dev/pane-tests/flow/` in the firmware repo: `./run.sh` (Node: `actions.test.ts`, `flow.test.ts`; the groups "a long press: the block's closing region" and "marker lines" of the first hold the two rules above) and `./pane.sh` (headless Chrome: `drive.mjs`, `inspector.mjs`).
