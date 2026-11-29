// Copying blocks: what a copy of a selection holds, and what pasting it makes.
//
// A block that is copied whole comes back as a block: under a name of its own
// (the same name where it is free, as on another page; else the same stem
// with the next free number, as copies of components are named), its parts
// appended to the page, its generated regions and the code among its parts
// following the new names, and the code the user wrote in its events along.
// A block the editor draws is then built for the page it lands on: that
// page's sheets (or pictures of its own, which the next save makes), that
// page's backdrop, its blink. A wrapped block keeps pointing at the pictures
// it pointed at. Components that are no block, and single parts picked out of
// an open block, are copied as the components they are.
//
// Nothing that exists is moved or renamed: everything pasted is new.
//
// Pure, so it runs under Node for the tests.

import type { DisplayComponent, DisplayPage } from "../api";
import { copiesFor, Doc, freeIds, NAME_LIMIT, withComponents } from "../document";
import { componentName, hasAttr, intAttr, isVisual, Rect, rectOf, withValues } from "../model";
import { BlockStatus, blockNameProblem, checkBlink, checkBlock, instanceRects, regenerateBlink, updateBlock } from "./blocks";
import { indexNamed, instancesOf, isPattern, KIND_TRAITS, partNames, pictureId, planInstance } from "./plan";
import { renamedPart, respecified, respecify } from "./rename";
import { BLOCK_NAME, readPageBlocks, writePageBlocks } from "./storage";
import { BlockContext, BlockError, BlockSpec, NO_PICTURE } from "./types";

const isDrawn = (spec: BlockSpec) => spec.art !== "wrap" && KIND_TRAITS[spec.kind] !== undefined;

/** A block as it was copied. */
export type ClippedBlock = {
  spec: BlockSpec;
  /** Its components as they were, in the page's order: its parts and its behaviours' timers. */
  components: DisplayComponent[];
  /**
   * How it stood. A block that was in step is built anew where it lands; one
   * that was changed by hand is taken as it is, and is "changed by hand" there too.
   */
  state: BlockStatus["state"];
};

/** What a copy holds. */
export type BlockClip = {
  /** The page it was copied from. */
  page: string;
  blocks: ClippedBlock[];
  /** Components that are copied as components. */
  loose: DisplayComponent[];
};

/**
 * What copying these components of a page takes. A block comes along whole
 * when it is picked as one: a single block or a grid by any of its parts;
 * copies that were placed one by one only when every copy is picked. While
 * only parts of `openBlock` are picked (the block whose parts are picked
 * singly), they are plain components; so are the parts of a block with a
 * missing part. Without `ctx` (blocks are off) everything is.
 */
export function clipOf(doc: Doc, pageIndex: number, indexes: number[], ctx: BlockContext | null, openBlock: string | null = null): BlockClip {
  const page = doc.pages[pageIndex];
  if (!page) return { page: "", blocks: [], loose: [] };
  const picked = new Set(indexes.filter((index) => index > 0 && index < page.components.length));
  const blocks: ClippedBlock[] = [];
  if (ctx) {
    const opened = openBlock === null ? undefined : readPageBlocks(page).blocks.find((spec) => spec.name === openBlock);
    const inside = new Set(opened ? partNames(opened).map((name) => indexNamed(page, name)) : []);
    // Working inside the open block: its parts are picked one by one.
    const within = opened !== undefined && [...picked].every((index) => inside.has(index));
    for (const spec of readPageBlocks(page).blocks) {
      if (spec === opened && within) continue;
      const own = partNames(spec).map((name) => indexNamed(page, name)).filter((index) => index > 0);
      if (!own.some((index) => picked.has(index))) continue;
      const grid = !spec.repeat || spec.repeat.cols !== undefined;
      const visual = own.filter((index) => isVisual(page.components[index]));
      // The open block, like copies placed one by one, is one thing only when all of it is picked.
      if ((!grid || spec === opened) && !visual.every((index) => picked.has(index))) continue;
      const state = checkBlock(doc, pageIndex, spec.name, ctx)?.state ?? "broken";
      if (state === "broken") continue;
      for (const index of own) picked.delete(index);
      blocks.push({ spec, components: [...own].sort((a, b) => a - b).map((index) => page.components[index]), state });
    }
  }
  const loose = [...picked].sort((a, b) => a - b).map((index) => page.components[index]);
  return { page: page.name, blocks, loose };
}

/** Everything in a copy that has a place on screen. */
export const clipRects = (clip: BlockClip): Rect[] =>
  [...clip.blocks.flatMap((block) => block.components), ...clip.loose].filter(isVisual).map(rectOf);

/** How many components a paste adds. */
export const clipCount = (clip: BlockClip): number => clip.loose.length + clip.blocks.reduce((sum, block) => sum + block.components.length, 0);

// ---- names ------------------------------------------------------------------------

const LETTERS = "BCDEFGHJKLMNPQRSTUVWXYZ";

/**
 * A name like `name` that passes `free`: the name itself, else the same stem
 * with the lowest free number (`save` → `save0`, `btn3` → `btn0`), cut short
 * where the result would not fit; for a pattern the stem with a letter
 * (`tile%d` → `tileB%d`). Null if nothing fits.
 */
function fresh(name: string, free: (candidate: string) => boolean): string | null {
  if (free(name)) return name;
  if (isPattern(name)) {
    const at = name.indexOf("%d");
    const head = name.slice(0, at);
    const tail = name.slice(at);
    for (let cut = head.length; cut >= 1; cut--) {
      for (const letter of LETTERS) {
        const candidate = head.slice(0, cut) + letter + tail;
        if (free(candidate)) return candidate;
      }
    }
    return null;
  }
  const stem = name.replace(/\d+$/, "") || "c";
  for (let cut = stem.length; cut >= 1; cut--) {
    for (let n = 0; n < 200; n++) {
      const candidate = stem.slice(0, cut) + n;
      if (free(candidate)) return candidate;
    }
  }
  return null;
}

const fits = (name: string) => new TextEncoder().encode(name).length <= NAME_LIMIT;

/**
 * The description of a copied block under names that are free on `page`: the
 * block's own name and the parts named after it by the rule above, parts with
 * names of their own (the user's components in a wrapped block) each as a
 * copied component is named. Throws `BlockError` if no such names can be made.
 */
export function freshSpec(page: DisplayPage, spec: BlockSpec): BlockSpec {
  const taken = new Set(page.components.map(componentName));
  const blocks = new Set(readPageBlocks(page).blocks.map((block) => block.name));
  const drawn = isDrawn(spec);
  const count = spec.repeat ? Math.max(1, Math.floor(spec.repeat.count)) : 1;
  const start = spec.repeat?.start ?? 0;
  /** Every component name a pattern stands for. */
  const filled = (pattern: string) => (isPattern(pattern) ? Array.from({ length: count }, (_, n) => pattern.replace("%d", String(start + n))) : [pattern]);
  const timers = [spec.behaviours?.longPress?.timer, spec.behaviours?.repeat?.timer].filter((timer): timer is string => timer !== undefined);
  const patterns = [...new Set([...Object.values(spec.parts), ...timers])];
  /** True for a part that is named after the block and so follows its name. */
  const follows = (part: string) => renamedPart(part, spec.name, `${spec.name}_`, drawn) !== part;
  // Parts the editor names after the block (btn0A, btn0T): nothing may start like that either.
  const shadowed = (candidate: string) =>
    !isPattern(candidate) && [...taken].some((other) => other.startsWith(candidate) && /^[A-Z]/.test(other.slice(candidate.length)));
  const namesUnder = (candidate: string) =>
    [candidate, ...patterns.filter(follows).map((part) => renamedPart(part, spec.name, candidate, drawn))].flatMap(filled);
  const name = fresh(spec.name, (candidate) => {
    if (!BLOCK_NAME.test(candidate) || blocks.has(candidate) || (drawn && shadowed(candidate))) return false;
    return namesUnder(candidate).every((one) => !taken.has(one) && fits(one));
  });
  if (name === null) throw new BlockError(`no free name could be made for a copy of ${spec.name}; rename something on the page first`);
  const used = new Set([...taken, ...namesUnder(name)]);
  const renamed = new Map<string, string>();
  const own = (pattern: string): string => {
    const known = renamed.get(pattern);
    if (known !== undefined) return known;
    const found = fresh(pattern, (candidate) => BLOCK_NAME.test(candidate) && filled(candidate).every((one) => !used.has(one) && fits(one)));
    if (found === null) throw new BlockError(`no free name could be made for a copy of ${pattern}; rename something on the page first`);
    for (const one of filled(found)) used.add(one);
    renamed.set(pattern, found);
    return found;
  };
  let next = respecified(spec, name);
  const parts: Record<string, string> = {};
  for (const [role, part] of Object.entries(spec.parts)) parts[role] = follows(part) ? next.parts[role] : own(part);
  next = { ...next, parts };
  const { longPress, repeat: held } = spec.behaviours ?? {};
  if (longPress && !follows(longPress.timer)) next = { ...next, behaviours: { ...next.behaviours, longPress: { ...longPress, timer: own(longPress.timer) } } };
  if (held && !follows(held.timer)) next = { ...next, behaviours: { ...next.behaviours, repeat: { ...held, timer: own(held.timer) } } };
  const problem = blockNameProblem(page, next);
  if (problem) throw new BlockError(problem);
  return next;
}

// ---- pasting ------------------------------------------------------------------------

const replacePage = (doc: Doc, pageIndex: number, page: DisplayPage): Doc =>
  page === doc.pages[pageIndex] ? doc : { ...doc, pages: doc.pages.map((p, i) => (i === pageIndex ? page : p)) };

const shifted = (component: DisplayComponent, offset: { x: number; y: number }): DisplayComponent =>
  hasAttr(component, "x") && (offset.x !== 0 || offset.y !== 0)
    ? withValues(component, { x: (intAttr(component, "x") ?? 0) + offset.x, y: (intAttr(component, "y") ?? 0) + offset.y })
    : component;

/** The bit (the first of a run of `need`) of a page's blink mask that no block listens to; null if the mask is full. */
function freeBlinkBit(page: DisplayPage, need: number): number | null {
  const used = new Set<number>();
  for (const spec of readPageBlocks(page).blocks) {
    const bit = spec.behaviours?.blink?.bit;
    if (bit === undefined) continue;
    for (let n = 0; n < (spec.repeat?.count ?? 1); n++) used.add(bit + n);
  }
  for (let bit = 0; bit + need <= 31; bit++) {
    if (Array.from({ length: need }, (_, n) => bit + n).every((b) => !used.has(b))) return bit;
  }
  return null;
}

/** A drawn block's components showing no picture where the page has not made the block's picture yet. */
function withPendingPictures(doc: Doc, pageIndex: number, name: string, ctx: BlockContext): Doc {
  const page = doc.pages[pageIndex];
  const { blocks, record } = readPageBlocks(page);
  const spec = blocks.find((block) => block.name === name);
  if (!spec) return doc;
  const rects = instanceRects(spec, page);
  const blank = new Map<string, Record<string, number>>();
  instancesOf(spec).forEach((instance, index) => {
    const rect = rects[index];
    if (!rect) return;
    for (const plan of planInstance(instance, rect, { ctx, page, record })) {
      for (const [attribute, ref] of Object.entries(plan.pictures)) {
        if (pictureId(ref, spec, record) === null) blank.set(plan.name, { ...blank.get(plan.name), [attribute]: NO_PICTURE });
      }
    }
  });
  if (blank.size === 0) return doc;
  const components = page.components.map((component, index) => {
    const values = index > 0 ? blank.get(componentName(component)) : undefined;
    return values && Object.entries(values).some(([attribute, value]) => intAttr(component, attribute) !== value) ? withValues(component, values) : component;
  });
  return components.every((component, index) => component === page.components[index]) ? doc : replacePage(doc, pageIndex, { ...page, components });
}

/** One copied block onto a page. Returns the document and the block's name there. */
function pasteBlock(doc: Doc, pageIndex: number, item: ClippedBlock, from: string, offset: { x: number; y: number }, ctx: BlockContext): { doc: Doc; name: string } {
  const page = doc.pages[pageIndex];
  const drawn = isDrawn(item.spec);
  let named = freshSpec(page, item.spec);
  // A page of its own for the copy: renaming it there rewrites the code among
  // its parts and its generated regions, and nothing else.
  const own = page.components[0];
  const bare: DisplayPage = {
    key: null,
    entry: "",
    name: from === page.name ? page.name : "_clip",
    components: [{ ...own, events: own.events.map((event) => ({ ...event, code: "" })) }, ...item.components],
  };
  const alone: Doc = { pages: [writePageBlocks(bare, { record: {}, blocks: [item.spec] })], program: "", macros: null };
  const moved = respecify(alone, 0, item.spec.name, named, ctx, false).doc.pages[0];
  const components = moved.components.slice(1).map((component) => shifted({ ...component, key: null }, offset));

  // Its blink: a bit of this page's mask that nobody has; none on a page that has no blink.
  if (named.behaviours?.blink) {
    const bit = readPageBlocks(page).record.blink ? freeBlinkBit(page, named.repeat?.count ?? 1) : null;
    const behaviours = { ...named.behaviours, blink: bit === null ? undefined : { bit } };
    named = { ...named, behaviours };
  }
  if (drawn) named = { ...named, pictures: undefined };

  const blinked = checkBlink(doc, pageIndex)?.state;
  const current = readPageBlocks(page);
  let next = withComponents(page, [...page.components, ...components]);
  next = writePageBlocks(next, { record: current.record, blocks: [...current.blocks, named] });
  let out = replacePage(doc, pageIndex, next);
  if (drawn) {
    // Built for this page: its sheets and backdrop, its keyboard page, its blink.
    const rebuild = item.state === "ok" || item.state === "pending";
    out = updateBlock(out, pageIndex, named.name, (spec) => spec, ctx, { force: rebuild });
    if (rebuild) out = withPendingPictures(out, pageIndex, named.name, ctx);
  }
  // The page's blink fades the copy too, if its code was the blocks' own before.
  if (named.behaviours?.blink && blinked === "ok") out = regenerateBlink(out, pageIndex, ctx);
  return { doc: out, name: named.name };
}

export type Pasted = {
  doc: Doc;
  /** The new components that have a place on screen, for selecting them. */
  selection: number[];
  /** The names of the blocks that were made. */
  blocks: string[];
};

/**
 * Paste a copy onto a page, `offset` pixels from where it was copied. Blocks
 * and their parts get new ids at the end of the page; with `intoFreeIds` the
 * plain components first take the ids that deleted components left free.
 * Throws `BlockError` when a block can't be made there (no name is free).
 */
export function pasteClip(
  doc: Doc,
  pageIndex: number,
  clip: BlockClip,
  offset: { x: number; y: number },
  ctx: BlockContext,
  options: { intoFreeIds?: boolean } = {}
): Pasted {
  if (!doc.pages[pageIndex]) return { doc, selection: [], blocks: [] };
  let out = doc;
  const names: string[] = [];
  for (const item of clip.blocks) {
    const pasted = pasteBlock(out, pageIndex, item, clip.page, offset, ctx);
    out = pasted.doc;
    names.push(pasted.name);
  }
  const selection: number[] = [];
  let page = out.pages[pageIndex];
  for (const name of names) {
    const spec = readPageBlocks(page).blocks.find((block) => block.name === name);
    for (const part of spec ? partNames(spec) : []) {
      const index = indexNamed(page, part);
      if (index > 0 && isVisual(page.components[index])) selection.push(index);
    }
  }
  if (clip.loose.length > 0) {
    const copies = copiesFor(page, clip.loose, offset);
    const slots = options.intoFreeIds ? freeIds(page).slice(0, copies.length) : [];
    const components = page.components.slice();
    slots.forEach((slot, i) => (components[slot] = copies[i]));
    const rest = copies.slice(slots.length);
    const at = components.length;
    page = withComponents(page, [...components, ...rest]);
    out = replacePage(out, pageIndex, page);
    selection.push(...slots, ...rest.map((_, i) => at + i));
  }
  return { doc: out, selection: selection.filter((index) => isVisual(page.components[index])).sort((a, b) => a - b), blocks: names };
}

/** The offset that keeps boxes on a screen when they are moved by `offset`; the offset itself where they can't all fit. */
export function onScreen(rects: Rect[], offset: { x: number; y: number }, screen: { w: number; h: number }): { x: number; y: number } {
  if (rects.length === 0) return offset;
  const left = Math.min(...rects.map((r) => r.x));
  const top = Math.min(...rects.map((r) => r.y));
  const right = Math.max(...rects.map((r) => r.x + r.w));
  const bottom = Math.max(...rects.map((r) => r.y + r.h));
  const clamp = (value: number, low: number, high: number) => (high < low ? value : Math.max(low, Math.min(high, value)));
  return { x: clamp(offset.x, -left, screen.w - right), y: clamp(offset.y, -top, screen.h - bottom) };
}
