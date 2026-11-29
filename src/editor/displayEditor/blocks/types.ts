// The block model: what a block is, what a page and the project remember
// about blocks, and what the block code needs from its surroundings.
//
// A block is knowledge on top of ordinary components. Everything here is
// plain JSON, because it is stored in the project as comment lines (see
// storage.ts). Pure types and constants: no React, no DOM.

import type { Catalog, Font, Picture } from "../api";
import type {
  ArtRequest,
  BlockKind,
  BlockLook,
  BlockState,
  Ctx2D,
  LabelBox,
  NamedLabelBox,
  PartBox,
  Theme,
} from "./art/types";

export type { BlockKind, BlockLook, BlockState, Theme };

/**
 * Where a block's look comes from.
 * - "wrap": the user's own components and pictures; nothing is generated, the
 *   block only records what its parts are and what they mean.
 * - "sheet": drawn by the editor into the page's full-screen state pictures;
 *   the block's components show their part of a sheet (crop).
 * - "own": drawn by the editor into pictures of the block's own size.
 */
export type BlockArt = "wrap" | "sheet" | "own";

export const BLOCK_ARTS: BlockArt[] = ["wrap", "sheet", "own"];

/**
 * What a component does in a block. One component may fill several roles
 * (`r0` is both what is touched and what shows the state).
 * - "touch": the touch target; its id is what the display reports.
 * - "state": shows the block's state through a picture or a value.
 * - "label": live text.
 * - "art": shows art and nothing else.
 * Kinds with several texts or touch areas name more: "field0", "minus", ...
 */
export type PartRole = "touch" | "state" | "label" | "art" | (string & {});

/** The full-screen state pictures of a page with "sheet" blocks. */
export type SheetName = "normal" | "lit";

export const SHEET_NAMES: SheetName[] = ["normal", "lit"];

/** When the display tells the firmware about a touch (the `sendkey` attribute). */
export type TouchReport = "none" | "press" | "release" | "both";

/** N numbered copies of a block: `loop%d` with count 8 is loop0 … loop7. */
export type Repeat = {
  count: number;
  /** The number of the first copy; 0 when absent. */
  start?: number;
  /**
   * Copies per row. With it the copies form a grid that the block lays out
   * from the first copy's box; without it every copy is placed on its own
   * (adopted components that never formed an exact grid).
   */
  cols?: number;
  /** The space between the copies of a grid. */
  gapX?: number;
  gapY?: number;
  /**
   * A text of its own for each copy: a list, one entry per copy (an empty or
   * missing entry leaves that copy with the look's own text), ...
   */
  texts?: string[];
  /** ... or a pattern with `%d` for a number that counts up from `textStart` (1 when absent): "L%d" is L1, L2, ... */
  textPattern?: string;
  textStart?: number;
  /** Which text of the look the copies differ in; absent = the label, or the caption where the kind shows a number there (a tile's badge). */
  textOf?: "label" | "caption";
};

/** The block fades in and out while its bit of the page's blink mask is set. */
export type BlinkMember = {
  /** The bit of the mask (0 = value 1). A repeater's copy N uses bit + N. */
  bit: number;
};

/** A touch held for `ms` runs the code of the timer instead of the release code. */
export type LongPress = { timer: string; ms: number };

/** While held, the press code runs again: first after `delay` ms, then every `every` ms. */
export type RepeatHeld = { timer: string; delay: number; every: number };

export type Behaviours = {
  blink?: BlinkMember;
  longPress?: LongPress;
  repeat?: RepeatHeld;
};

/**
 * One block as stored. `name` is the name of its main part; for a repeater it
 * is the pattern (`loop%d`) and every name in `parts` is a pattern too.
 */
export type BlockSpec = {
  name: string;
  kind: BlockKind;
  art: BlockArt;
  /** Role → component name. Parts are named, never numbered. */
  parts: Record<string, string>;
  /** How it is drawn ("sheet" and "own"); for "wrap" only a note of what it shows. */
  look?: BlockLook;
  /**
   * Picture ids by state. "wrap": the user's pictures (`{normal: 2, pressed: 3}`).
   * "own": the generated pictures, written at save time. "sheet" blocks have
   * none: their pictures are the page's sheets.
   */
  pictures?: Partial<Record<BlockState, number>>;
  repeat?: Repeat;
  behaviours?: Behaviours;
  /** When touches are reported to the firmware. Absent = not decided by the block ("wrap") or "both". */
  report?: TouchReport;
  /** Toggle: what changes the state. "firmware": only a command from outside; "touch": the display flips it itself. */
  stateBy?: "touch" | "firmware";
  /** What it shows at first. Toggle: 1 = on. Segmented control: the chosen segment, from 0 (absent = none). */
  value?: number;
  /** What the firmware may set at run time: "state", "label", "value", "blink". */
  firmware?: string[];
  /** Live text: the longest text it must hold, in bytes (`txt_maxl`). */
  textLength?: number;
  /**
   * Live text: the project font it is drawn with. Absent = chosen when the
   * text component is made (the font that fits the art's lettering best) and
   * kept from then on: a label's font never changes by itself.
   */
  font?: number;
  /** Fonts of the other live texts where they differ from `font`, by part: `{ detail: 6 }`; `field` is every field of a header. */
  fonts?: Record<string, number>;
  /** Field: the keyboard page it opens ("keybdA"); absent = the first one the display has. */
  keyboard?: string;
};

/**
 * The page's blink: one timer fades every block whose bit of `mask` is set.
 * The names are components of the page.
 */
export type BlinkEngine = {
  timer: string;
  /** The variable the firmware or code sets (`blink.val=5` blinks copies 0 and 2). */
  mask: string;
  /** Helper variables: the current opacity, the bit test, the direction. */
  level: string;
  test: string;
  rising: string;
  /** Opacity change per tick, and where the fade turns round. */
  step: number;
  low: number;
  high: number;
  /** Opacity of a block that is not blinking. */
  rest: number;
  /** Timer interval in ms. */
  tim: number;
  /** True: the timer's code is the user's own and is never generated. */
  custom?: boolean;
};

/** What a page remembers beside its blocks. */
export type PageRecord = {
  /** Picture ids of the generated sheets, written at save time. */
  sheets?: Partial<Record<SheetName, number>>;
  /** The user's own pictures drawn under the blocks of each sheet; absent = the theme's backdrop. */
  backdrop?: Partial<Record<SheetName, number>>;
  blink?: BlinkEngine;
};

/**
 * Pages that keep the same components at the same ids, because the firmware
 * uses one set of ids for all of them.
 */
export type Layout = {
  name: string;
  /** Page names; the first is where new shared components are modelled on. */
  pages: string[];
  /** Names of the components every page has at the same id. */
  shared: string[];
  /** Attributes (or event sections) a shared component may differ in, per component name. */
  vary?: Record<string, string[]>;
};

export type MarkerProblem = {
  /** Line of the code it is in, from 1. */
  line: number;
  message: string;
};

/** Everything a page's marker lines say. */
export type PageBlocks = {
  record: PageRecord;
  blocks: BlockSpec[];
  problems: MarkerProblem[];
};

/** Everything the startup script's marker lines say. */
export type ProjectBlocks = {
  theme: Theme | null;
  layouts: Layout[];
  problems: MarkerProblem[];
};

/** One copy of a block: a repeater has `count`, any other block one. */
export type BlockInstance = {
  spec: BlockSpec;
  /** 0 for a single block; the position in the repeater otherwise. */
  index: number;
  /** The number in its names (`start + index`); null for a single block. */
  number: number | null;
  /** The block's name with the number filled in. */
  name: string;
  /** Role → component name, numbers filled in. */
  parts: Record<string, string>;
};

/** The part of the art code the block engine calls (dev/CONTRACT.md, "Block art"). */
export type ArtApi = {
  statesOf(kind: BlockKind): BlockState[];
  defaultLook(kind: BlockKind, theme: Theme): BlockLook;
  labelBox(request: ArtRequest): LabelBox | null;
  artHash(value: unknown): string;
  /** Beyond the contract, used when present: every live text area and every separately touched piece. */
  labelBoxes?(request: ArtRequest): NamedLabelBox[];
  partBoxes?(request: ArtRequest): PartBox[];
};

/** What the renderer needs on top of that; only the code that makes pictures uses it. */
export type ArtDrawApi = ArtApi & {
  drawBlock(ctx: Ctx2D, request: ArtRequest, x: number, y: number): void;
  drawBackdrop(ctx: Ctx2D, theme: Theme, width: number, height: number): void;
  quantise565(image: ImageData, dither: boolean): ImageData;
  encodePng(image: ImageData): Promise<Uint8Array>;
};

/** What translating a block needs to know about the project. */
export type BlockContext = {
  /** The server's catalog: what new components are made from. */
  catalog: Catalog;
  art: ArtApi;
  theme: Theme;
  /** The project's fonts, for choosing one for live text. */
  fonts?: Font[];
  /** The project's pictures, for telling generated ones from the user's. */
  pictures?: Picture[];
  /**
   * The user agreed that this change may alter what the firmware reaches a
   * saved block by (see `BlockConsent`). Without it such a change throws.
   */
  allowMoves?: boolean;
};

export class BlockError extends Error {}

/**
 * A change that would alter what the firmware reaches a saved block by: a
 * touch reported under another id, a text or a state under another name, a
 * saved component at another id. Nothing was changed. `changes` says what
 * would, one sentence each; running the same operation again with
 * `ctx.allowMoves` does it.
 */
export class BlockConsent extends BlockError {
  changes: string[];
  constructor(message: string, changes: string[]) {
    super(message);
    this.changes = changes;
  }
}

/** A picture or colour attribute that holds nothing. */
export const NO_PICTURE = 65535;

export const GEN_PREFIX = "_gen.";
