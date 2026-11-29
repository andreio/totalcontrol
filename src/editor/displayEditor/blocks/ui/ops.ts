// What the block views do to a document, on top of the engine: which
// components are picked together, moving and sizing blocks with the rest of a
// selection, a theme change that redraws every block, new blocks with
// sensible names and sizes. Pure functions: a document in, a document out.

import type { DisplayComponent, DisplayPage } from "../../api";
import { boundsOf, MIN_SIZE } from "../../canvas/geometry";
import type { Doc } from "../../document";
import { componentName, hasAttr, intAttr, isVisual, Rect, rectOf, withValues } from "../../model";
import { DEFAULT_THEME } from "../art";
import type { Theme } from "../art/types";
import { addBlock, checkBlock, deleteBlock, updateBlock } from "../blocks";
import { instanceName, instancesOf, KIND_TRAITS, MIN_SIDE, SENDKEY } from "../plan";
import { readPageBlocks, setTheme, stableJson, themeOf } from "../storage";
import type { BlockContext, BlockInstance, BlockKind, BlockSpec, TouchReport } from "../types";

/** True for a block the editor draws (and builds the components of); false for one that wraps the user's own. */
export const isDrawn = (spec: BlockSpec) => spec.art !== "wrap" && KIND_TRAITS[spec.kind] !== undefined;

/** True if the copies are laid out by the block; false if each was placed on its own (adopted ones). */
export const isGrid = (spec: BlockSpec) => spec.repeat?.cols !== undefined;

export type BlockCopy = {
  instance: BlockInstance;
  /** Every component of this copy by index: its parts, then its behaviours' timers. */
  indexes: number[];
  /** Those of them that have a place on screen. */
  visual: number[];
  /** The component whose box is the copy's box; -1 if it is gone. */
  anchor: number;
};

/** A block of a page with where its components are. */
export type PageBlock = {
  spec: BlockSpec;
  copies: BlockCopy[];
  indexes: number[];
  visual: number[];
};

const infoCache = new WeakMap<DisplayPage, PageBlock[]>();

/** The blocks of a page and the components each is made of. Cached per page object; don't change the result. */
export function pageBlocksInfo(page: DisplayPage): PageBlock[] {
  const cached = infoCache.get(page);
  if (cached) return cached;
  const byName = new Map<string, number>();
  page.components.forEach((component, index) => index > 0 && byName.set(componentName(component), index));
  const out: PageBlock[] = readPageBlocks(page).blocks.map((spec) => {
    const copies = instancesOf(spec).map((instance): BlockCopy => {
      const names = new Set(Object.values(instance.parts));
      for (const timer of [spec.behaviours?.longPress?.timer, spec.behaviours?.repeat?.timer]) {
        if (timer) names.add(instanceName(timer, instance));
      }
      const indexes = [...names].map((name) => byName.get(name) ?? -1).filter((index) => index > 0).sort((a, b) => a - b);
      return {
        instance,
        indexes,
        visual: indexes.filter((index) => isVisual(page.components[index])),
        anchor: byName.get(instance.parts.art ?? instance.name) ?? -1,
      };
    });
    const indexes = copies.flatMap((copy) => copy.indexes);
    return { spec, copies, indexes, visual: copies.flatMap((copy) => copy.visual) };
  });
  infoCache.set(page, out);
  return out;
}

/** The block a component belongs to and which copy of it, or null. */
export function blockAt(page: DisplayPage, index: number): { block: PageBlock; copy: BlockCopy } | null {
  for (const block of pageBlocksInfo(page)) {
    for (const copy of block.copies) if (copy.indexes.includes(index)) return { block, copy };
  }
  return null;
}

/**
 * The components picked together with one: the block it belongs to. A grid
 * and a single block are one thing; copies that were placed one by one are
 * picked one by one. Inside the block that is open, every part is its own.
 */
export function unitOf(page: DisplayPage, index: number, openBlock: string | null): number[] {
  const found = blockAt(page, index);
  if (!found || found.block.spec.name === openBlock) return [index];
  const { block, copy } = found;
  const unit = !block.spec.repeat || isGrid(block.spec) ? block.visual : copy.visual;
  return unit.includes(index) ? unit : [index];
}

const sameRect = (a: Rect, b: Rect) => a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;

const atLeast = (rect: Rect): Rect => ({ ...rect, w: Math.max(MIN_SIDE, rect.w), h: Math.max(MIN_SIDE, rect.h) });

/** The box of the first copy of a grid whose copies' boxes together are `bounds`. */
export function cellOf(spec: BlockSpec, bounds: Rect): Rect {
  const repeat = spec.repeat;
  if (!repeat) return bounds;
  const cols = Math.max(1, Math.min(repeat.cols ?? repeat.count, repeat.count));
  const rows = Math.max(1, Math.ceil(repeat.count / cols));
  const w = Math.round((bounds.w - (cols - 1) * (repeat.gapX ?? 0)) / cols);
  const h = Math.round((bounds.h - (rows - 1) * (repeat.gapY ?? 0)) / rows);
  return atLeast({ x: bounds.x, y: bounds.y, w, h });
}

/**
 * Place components, as dragging, nudging and aligning do. A block the editor
 * draws moves and sizes as one thing: only its box counts, its parts follow
 * (a grid lays itself out again). Components of the block that is open, of
 * wrapped blocks and of no block are simply put where asked.
 */
export function placeParts(
  doc: Doc,
  pageIndex: number,
  rects: { index: number; rect: Rect }[],
  ctx: BlockContext | null,
  openBlock: string | null = null
): Doc {
  const page = doc.pages[pageIndex];
  if (!page) return doc;
  const wanted = new Map(rects.map((entry) => [entry.index, entry.rect]));
  const follow: string[] = [];
  if (ctx) {
    for (const block of pageBlocksInfo(page)) {
      const { spec } = block;
      if (!isDrawn(spec) || spec.name === openBlock) continue;
      const touched = block.indexes.filter((index) => wanted.has(index));
      if (touched.length === 0) continue;
      const boxes = block.copies.map((copy) => (copy.anchor > 0 ? wanted.get(copy.anchor) : undefined));
      for (const index of touched) wanted.delete(index);
      if (!spec.repeat || isGrid(spec)) {
        const first = block.copies[0]?.anchor ?? -1;
        if (first <= 0) continue;
        const all = boxes.filter((box): box is Rect => box !== undefined);
        const bounds = spec.repeat && all.length === boxes.length ? boundsOf(all) : null;
        const box = bounds ? cellOf(spec, bounds) : boxes[0];
        if (!box) continue;
        wanted.set(first, atLeast(box));
      } else {
        block.copies.forEach((copy, n) => {
          const box = boxes[n];
          if (copy.anchor > 0 && box) wanted.set(copy.anchor, atLeast(box));
        });
      }
      const state = checkBlock(doc, pageIndex, spec.name, ctx)?.state;
      // Parts that were changed by hand stay where they are: the block is detached.
      if (state === "ok" || state === "pending") follow.push(spec.name);
    }
  }
  let changed = false;
  const components = page.components.map((component, index) => {
    const asked = wanted.get(index);
    // No component under 2 by 2: neither Nextion Editor nor the server's save takes one.
    const rect = asked && { ...asked, w: Math.max(MIN_SIZE, asked.w), h: Math.max(MIN_SIZE, asked.h) };
    if (!rect || index === 0 || !hasAttr(component, "x") || sameRect(rectOf(component), rect)) return component;
    changed = true;
    return withValues(component, rect);
  });
  if (!changed) return doc;
  let next: Doc = { ...doc, pages: doc.pages.map((p, i) => (i === pageIndex ? { ...page, components } : p)) };
  for (const name of follow) {
    try {
      next = updateBlock(next, pageIndex, name, (spec) => spec, ctx!, { force: true });
    } catch {
      // A box the block can't have (too small for its parts): this step is left out.
      return doc;
    }
  }
  return next;
}

/** The box of a block on the page: all its copies together. Null if it is gone. */
export function boxOf(page: DisplayPage, block: PageBlock): Rect | null {
  const rects = block.copies.filter((copy) => copy.anchor > 0).map((copy) => rectOf(page.components[copy.anchor]));
  return boundsOf(rects);
}

/**
 * The document with another theme (null: the built-in one). Every block the
 * editor draws follows: label colours, fonts and label areas come from the
 * theme. Blocks that were changed by hand stay as they are.
 */
export function applyTheme(doc: Doc, theme: Theme | null, base: Omit<BlockContext, "theme">): Doc {
  // The theme the project has already (the built-in one when it records none): nothing to write.
  // So `//@theme` only appears once a theme is chosen or changed.
  if (stableJson(theme ?? DEFAULT_THEME) === stableJson(themeOf(doc) ?? DEFAULT_THEME) && (theme !== null || themeOf(doc) === null)) return doc;
  const before: BlockContext = { ...base, theme: themeOf(doc) ?? DEFAULT_THEME };
  const follow: [number, string][] = [];
  doc.pages.forEach((page, pageIndex) => {
    for (const spec of readPageBlocks(page).blocks) {
      if (!isDrawn(spec)) continue;
      const state = checkBlock(doc, pageIndex, spec.name, before)?.state;
      if (state === "ok" || state === "pending") follow.push([pageIndex, spec.name]);
    }
  });
  let next = setTheme(doc, theme);
  if (next === doc) return doc;
  const after: BlockContext = { ...base, theme: theme ?? DEFAULT_THEME };
  for (const [pageIndex, name] of follow) {
    try {
      next = updateBlock(next, pageIndex, name, (spec) => spec, after, { force: true });
    } catch {
      // It keeps its components; the inspector then shows it as detached.
    }
  }
  return next;
}

// ---- new blocks ---------------------------------------------------------------------

/** What new blocks of a kind are named with, before a number. Short: parts add letters, and names hold 14 bytes. */
const PREFIX: Record<BlockKind, string> = {
  button: "btn",
  toggle: "sw",
  tile: "tile",
  header: "head",
  pager: "pager",
  segmented: "seg",
  stepper: "step",
  slider: "slide",
  meter: "meter",
  list: "row",
  dialog: "dlg",
  banner: "note",
  field: "field",
};

/**
 * A name for a new block that nothing on the page has: `btn0`, `btn1`; for a
 * repeater a pattern whose every copy is free, `tile%d` or `tileB%d`.
 */
export function newBlockName(page: DisplayPage, kind: BlockKind, repeated: boolean): string {
  const taken = new Set(page.components.map(componentName));
  const blocks = new Set(readPageBlocks(page).blocks.map((block) => block.name));
  const prefix = PREFIX[kind] ?? "blk";
  if (repeated) {
    for (const letter of ["", ..."BCDEFGHJKLMNPQRSTUVWXYZ"]) {
      const stem = prefix + letter;
      const numbered = new RegExp(`^${stem}\\d`);
      if (![...taken].some((name) => numbered.test(name)) && !blocks.has(`${stem}%d`)) return `${stem}%d`;
    }
    return `${prefix}Z%d`;
  }
  for (let n = 0; ; n++) {
    const name = `${prefix}${n}`;
    // Parts are named after the block (btn0A, btn0T): nothing may start with it either.
    if (![...taken].some((other) => other === name || (other.startsWith(name) && /^[A-Z]/.test(other.slice(name.length)))) && !blocks.has(name)) {
      return name;
    }
  }
}

/** Something the insert palette offers: a kind of block with a start. */
export type BlockPreset = {
  id: string;
  title: string;
  /** What it is for, in a few words. */
  says: string;
  kind: BlockKind;
  /** The size a click places; a grid's is one copy's. */
  size: { w: number; h: number };
  /** What the palette draws, when the default look at `size` would not fit its card. */
  shown?: { w: number; h: number };
  spec: Partial<Omit<BlockSpec, "name" | "kind" | "parts">>;
  /** More words to find it by. */
  keywords?: string;
};

export const BLOCK_PRESETS: BlockPreset[] = [
  {
    id: "button",
    title: "Button",
    says: "Does something when touched",
    kind: "button",
    size: { w: 96, h: 44 },
    spec: { look: { label: "Button" } },
    keywords: "press touch action",
  },
  {
    id: "icon-button",
    title: "Icon button",
    says: "A toolbar button",
    kind: "button",
    size: { w: 56, h: 48 },
    spec: { look: { label: "", icon: "settings", variant: "ghost" } },
    keywords: "toolbar tool",
  },
  {
    id: "toggle",
    title: "Toggle",
    says: "Stays lit until switched off",
    kind: "toggle",
    size: { w: 72, h: 48 },
    spec: { look: { label: "Delay" }, stateBy: "touch" },
    keywords: "switch on off lit state loop",
  },
  {
    id: "tile",
    title: "Tile",
    says: "A text the firmware fills in",
    kind: "tile",
    size: { w: 116, h: 40 },
    spec: { look: { label: "Preset", labelLive: true }, firmware: ["label"] },
    keywords: "preset live text label name",
  },
  {
    id: "tile-grid",
    title: "Tile grid",
    says: "Eight numbered tiles, 4 × 2",
    kind: "tile",
    size: { w: 116, h: 40 },
    shown: { w: 56, h: 26 },
    spec: {
      look: { label: "Preset", labelLive: true },
      repeat: { count: 8, cols: 4, gapX: 4, gapY: 4 },
      firmware: ["label"],
    },
    keywords: "repeat repeater presets loop%d copies numbered",
  },
  {
    id: "toggle-row",
    title: "Toggle row",
    says: "Five toggles the firmware lights",
    kind: "toggle",
    size: { w: 72, h: 48 },
    shown: { w: 44, h: 30 },
    spec: {
      look: { label: "FX" },
      repeat: { count: 5, cols: 5, gapX: 4, gapY: 4 },
      stateBy: "firmware",
      firmware: ["state"],
    },
    keywords: "repeat repeater loops r%d copies numbered",
  },
  {
    id: "header",
    title: "Status header",
    says: "A title and fields the firmware fills",
    kind: "header",
    size: { w: 480, h: 40 },
    shown: { w: 236, h: 36 },
    spec: { look: { label: "Total Control", options: ["Bank", "Tempo"] } },
    keywords: "status bar title info top",
  },
  {
    id: "segmented",
    title: "One of several",
    says: "A row of choices; one is chosen",
    kind: "segmented",
    size: { w: 240, h: 40 },
    shown: { w: 236, h: 36 },
    spec: {},
    keywords: "segmented radio choice tabs mode",
  },
  {
    id: "stepper",
    title: "Stepper",
    says: "Minus, a value, plus",
    kind: "stepper",
    size: { w: 160, h: 44 },
    shown: { w: 114, h: 40 },
    spec: {},
    keywords: "number value plus minus up down",
  },
  {
    id: "meter",
    title: "Meter",
    says: "A level the firmware sets",
    kind: "meter",
    size: { w: 160, h: 20 },
    shown: { w: 114, h: 20 },
    spec: { firmware: ["value"] },
    keywords: "progress bar level volume",
  },
  {
    id: "field",
    title: "Text field",
    says: "Opens a keyboard page to type",
    kind: "field",
    size: { w: 200, h: 40 },
    shown: { w: 114, h: 40 },
    spec: {},
    keywords: "input keyboard type name number",
  },
  {
    id: "list",
    title: "Settings row",
    says: "A label, a value and a chevron",
    kind: "list",
    size: { w: 480, h: 44 },
    shown: { w: 236, h: 40 },
    spec: {},
    keywords: "list row settings menu",
  },
  {
    id: "banner",
    title: "Banner",
    says: "A short message",
    kind: "banner",
    size: { w: 240, h: 32 },
    shown: { w: 236, h: 32 },
    spec: {},
    keywords: "message note toast status",
  },
  {
    id: "dialog",
    title: "Dialog",
    says: "A question with buttons",
    kind: "dialog",
    size: { w: 300, h: 160 },
    shown: { w: 236, h: 126 },
    spec: {},
    keywords: "confirm question modal popup",
  },
];

/** What a kind is called. */
export const KIND_NAMES: Record<BlockKind, string> = {
  button: "Button",
  toggle: "Toggle",
  tile: "Tile",
  header: "Status header",
  pager: "Page dots",
  segmented: "One of several",
  stepper: "Stepper",
  slider: "Slider",
  meter: "Meter",
  list: "Settings row",
  dialog: "Dialog",
  banner: "Banner",
  field: "Text field",
};

const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));

/** The box a new block gets: where the user clicked or what they drew, kept on the page. */
export function presetRect(preset: BlockPreset, drawn: Partial<Rect>, screen: { w: number; h: number }): Rect {
  const repeat = preset.spec.repeat;
  const cols = repeat ? Math.max(1, repeat.cols ?? repeat.count) : 1;
  const rows = repeat ? Math.ceil(repeat.count / cols) : 1;
  const gapX = repeat?.gapX ?? 0;
  const gapY = repeat?.gapY ?? 0;
  if (drawn.w !== undefined && drawn.h !== undefined) {
    // A drawn box is the whole block: a grid's copies share it.
    const w = Math.max(MIN_SIDE, Math.round((drawn.w - (cols - 1) * gapX) / cols));
    const h = Math.max(MIN_SIDE, Math.round((drawn.h - (rows - 1) * gapY) / rows));
    return { x: drawn.x ?? 0, y: drawn.y ?? 0, w, h };
  }
  let { w, h } = preset.size;
  // A grid placed with a click fills the width it has, down to cells half as wide.
  const totalW = cols * w + (cols - 1) * gapX;
  if (totalW > screen.w) w = Math.max(MIN_SIDE, Math.floor((screen.w - (cols - 1) * gapX) / cols));
  w = Math.min(w, screen.w);
  h = Math.min(h, screen.h);
  const fullW = cols * w + (cols - 1) * gapX;
  const fullH = rows * h + (rows - 1) * gapY;
  // Wide things (a header, a settings row) start at the left edge.
  const wide = fullW >= screen.w;
  return {
    x: wide ? 0 : clamp(drawn.x ?? 0, 0, Math.max(0, screen.w - fullW)),
    y: clamp(drawn.y ?? 0, 0, Math.max(0, screen.h - fullH)),
    w,
    h,
  };
}

/** Add a block from the palette. Returns the document and the block's name. Throws `BlockError`. */
export function addPreset(
  doc: Doc,
  pageIndex: number,
  preset: BlockPreset,
  rect: Rect,
  ctx: BlockContext,
  options: { art?: "sheet" | "own" } = {}
): { doc: Doc; name: string } {
  const page = doc.pages[pageIndex];
  const name = newBlockName(page, preset.kind, preset.spec.repeat !== undefined);
  const spec: BlockSpec = { ...preset.spec, name, kind: preset.kind, art: options.art ?? "sheet", parts: {} };
  return { doc: addBlock(doc, pageIndex, spec, rect, ctx), name };
}

/** The name of a behaviour's timer for a block: `menuL`, and `loop%dL` for a repeater. */
export const timerName = (blockName: string, letter: "L" | "R") => `${blockName}${letter}`;

/** Remove blocks with their components; each component leaves a free id. */
export function removeBlocks(doc: Doc, pageIndex: number, names: string[], ctx: BlockContext): Doc {
  let next = doc;
  for (const name of names) next = deleteBlock(next, pageIndex, name, ctx, { keepParts: false });
  return next;
}

// ---- touch reports ---------------------------------------------------------------------

/** The component whose touch a copy of a block reports. */
export function touchPart(page: DisplayPage, copy: BlockCopy): { component: DisplayComponent; index: number } | null {
  const name = copy.instance.parts.touch ?? copy.instance.name;
  const index = page.components.findIndex((c, i) => i > 0 && componentName(c) === name);
  return index > 0 ? { component: page.components[index], index } : null;
}

/**
 * Change when a block's touches are reported. A drawn block's components
 * follow its description; a wrapped block's touch components are changed
 * themselves, every copy alike.
 */
export function setReport(doc: Doc, pageIndex: number, name: string, report: TouchReport, ctx: BlockContext): Doc {
  const page = doc.pages[pageIndex];
  const block = page && pageBlocksInfo(page).find((entry) => entry.spec.name === name);
  if (!page || !block) return doc;
  if (isDrawn(block.spec)) return updateBlock(doc, pageIndex, name, { report }, ctx);
  const touches = new Set(block.copies.map((copy) => touchPart(page, copy)?.index ?? -1));
  const components = page.components.map((component, index) =>
    touches.has(index) && intAttr(component, "sendkey") !== undefined ? withValues(component, { sendkey: SENDKEY[report] }) : component
  );
  const next: Doc = { ...doc, pages: doc.pages.map((p, i) => (i === pageIndex ? { ...page, components } : p)) };
  return updateBlock(next, pageIndex, name, { report }, ctx);
}
