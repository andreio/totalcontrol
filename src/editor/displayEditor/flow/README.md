# Flow view

A map of the project that answers "what happens when I touch this?". Pages are drawn as they look, in the order a user meets them. The firmware is a lane under them, because in this project it is where almost every touch goes. Dragging a control onto a page writes one line of code.

## What it shows

- **Pages** as nodes with their live picture (`shell/pageThumb.tsx`). Every component that can be touched is a spot on the picture: point at it to read what it does, pick it to see and edit its actions, drag it onto another page to link it.
- **The firmware** as a node, when touches are reported to it or the server has read its sources (`GET /api/firmware`, `FirmwareInfo` in `api.ts`): the touches it names (by enum name and id; those a `case` acts on, those it only names, those nothing can send), the pages it opens (`page %d`) and its names for page ids, and the components it writes to (`loop%d.txt`), with the pages each name exists on.
- **Links**, read from the document each time it changes:

| Kind | From | Drawn |
| --- | --- | --- |
| `page` | `page X` in any event, also through a macro the event calls | sky; dashed when conditional; starts at the control's place on the picture |
| `swipe` | the page's `left`/`right`/`up`/`down` attributes | sky, dotted; a swipe and the swipe back are one line with two arrowheads |
| `keyboard` | a component's `key` attribute | sky, from the control to the keyboard page |
| `return` | `page loadpageid.val` on a keyboard page | sky, dashed, to each page that opens that keyboard |
| `report` | components with `sendkey`, one link per page | emerald, to the firmware |
| `firmware` | `page …` commands in the firmware | emerald, dashed, to the pages it can open |

- **What is wrong** (`graph.problems`): a page nothing leads to (or "only the firmware can open this" when a firmware command can), a page with no way out, a link or swipe to a page that does not exist, a keyboard page that is missing, a touch the firmware names that no component reports, a handled touch whose component is silent, a reported touch the firmware has no name for, firmware page ids and component names the project lacks.
- **Try it**: a click-through of the pages. Links written in the project are followed; where only the firmware decides, its possible answers are offered. Nothing is run.

A page number worked out at run time (`page sys0`, `page origin.val`) has no node: the page says "goes to the page numbered …".

## Editing

Every edit goes through `onApply(doc)` as one undo step.

- Drag a control onto a page, or choose a page under "Go to a page when released": `linkToPage` (see `actions/README.md`).
- Pick a link and "Remove link": removes that one statement (`dropAction`). Links from a macro or from a block's generated lines can't be removed here.
- The action list of each event of the picked control (`ActionList`).
- "Tell the firmware" on and off per touch event (`sendkey`), swipe targets of a page (its attributes).

## Layout

`autoLayout` needs nothing stored. Pages go in rows in reading order: breadth first from the start page along links made on the display, then the pages that were not reached. A keyboard page is a tool many pages borrow, not a step of the story, so the way to it does not count for the order: it comes last.

**Lines can be taken off.** Each kind of line in the legend is a switch with its count ("changes the page 38", "to a keyboard and back 22", "swipe", "touches told to the firmware", "pages the firmware opens"): pressing it hides those lines and puts them back (`localStorage["displayEditor.flowHiddenLines"]`). The graph, the panel and what is wrong stay whole. On a map of more than six pages the lines every page has in common (to a keyboard and back, the pages the firmware may open) are faint until something is picked (`quiet` of `Edges`). Up to five pages make one row; more wrap. The firmware lies under the rows. Links between pages of a row arc above it and the conversation with the firmware runs straight down, so the two do not cross.

Nodes can be dragged by their header. Positions are kept in `localStorage` under `displayEditor.flow.positions.<project name>`, keyed by page name. "Tidy up" forgets them.

## Files

| File | What |
| --- | --- |
| `graph.ts` | `buildFlow(doc, firmwareInfo): FlowGraph` (controls, links, ghosts, the firmware's side, problems), `storyOf`, `startPage`, `nodeName`. Pure. |
| `layout.ts` | `autoLayout`, `readingOrder`, `boundsOf`. Pure. |
| `geometry.ts` | `wire` (arc, drop, rise), `looseWire`, `arrowHead`. Pure. |
| `wires.ts` | `drawLinks`: every link as a line with tone and stroke; `linksOf`. Pure. |
| `firmwareFacts.ts` | `touchKnowledge`, `knowledgeWords`: what the firmware makes of one touch. Pure. |
| `metrics.ts` | Sizes the nodes and the lines agree on. |
| `useFirmware.ts` | The server's answer about the firmware, asked once and shared with the inspector. |
| `usePositions.ts` | Dragged positions, per project. |
| `FlowView.tsx` | The view: pan, zoom, selection, dragging nodes and links. |
| `PageNode.tsx`, `FirmwareNode.tsx`, `Edges.tsx` | What is drawn. |
| `Panel.tsx` | The side panel: a control, a page, a link, the firmware, or what is wrong. |
| `Preview.tsx` | "Try it". |
| `words.ts` | One line on what a control does. |

## Props

```ts
type FlowViewProps = {
  project: DisplayProject;
  doc: Doc;
  status: ServerStatus | null;
  images: PictureImages;
  drawn?: DisplayPage[];                                    // optional: the pages as they are to be drawn
  fontProvider?: FontProvider;
  onApply: (doc: Doc) => void;                              // one undo step
  onShowPage: (pageIndex: number) => void;
  onShowComponent: (pageIndex: number, index: number) => void;
  onJump: (place: CodePlace, line: number, from?: number, to?: number) => void;
  firmware?: FirmwareInfo | null;                           // new, optional
};
```

`firmware` is new and optional. Left out, the view asks the server itself: `GET /api/status`, and `GET /api/firmware` only if `status.firmware` is true. A server without the endpoint, or `available: false`, leaves the firmware node saying that touches are reported and that their handling can't be shown. Pass `firmware` only if the shell already holds the answer.

`drawn` is optional too: one page per page of `doc`, drawn in its place on the map and in "Try it" (everything else still reads `doc`). The pane hands over the pages it draws on the canvas (`tools.preview.pages`, with `tools.preview.images` as `images`), so a block the editor draws shows here before the save has made its pictures. Left out, the document's pages are drawn.

`displayPane.tsx` needs no change for the view to work.

## Tests

In the firmware repo, `tools/nextion-hmi/dev/pane-tests/flow/`:

- `./run.sh`: `flow.test.ts` (the graph of the real project against `firmware.fixture.json`, problems on changed copies, layout and lines on every sample) and `actions.test.ts`.
- `./pane.sh`: `drive.mjs` (headless Chrome on a copy of the real project: the story, drag to link, remove, link from the list, save, compile, undo, Try it, moving a node) and `inspector.mjs`.
