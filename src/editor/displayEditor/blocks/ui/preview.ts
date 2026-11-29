// Showing blocks as they will look, before any picture exists.
//
// The art of a block the editor draws becomes project pictures only at a
// save. Until then its components show nothing. So for drawing (the canvas,
// the page thumbnails) each page with such blocks is given a twin: the same
// page with its pictures made here, on canvases, exactly as the save would
// make them (the same jobs, the same art code), and with their ids written in
// the way the save writes them. The ordinary page renderer then draws the
// twin, live text and drawing order included.
//
// The twin is for drawing only; nothing of it reaches the document.

import type { DisplayPage } from "../../api";
import type { Doc } from "../../document";
import { componentName, intAttr, TYPE, withValues } from "../../model";
import type { PictureImages } from "../../render";
import { instanceRects, stateAttribute } from "../blocks";
import { ART } from "../browser";
import { applyPictureIds, planPictures } from "../materialise";
import { effectiveArt, instancesOf, KIND_TRAITS, planInstance, sheetState } from "../plan";
import { readPageBlocks, stableJson } from "../storage";
import { BlockContext, BlockSpec, NO_PICTURE } from "../types";
import { isDrawn } from "./ops";

/** Ids the pictures made here go by: far above any real picture, below "none" (65535). */
const FIRST_ID = 40000;
const IDS_PER_PAGE = 400;

type Twin = { key: string; page: DisplayPage; ids: number[]; stamp: number };

const twins = new WeakMap<DisplayPage, Twin>();
/** The canvases the pictures are drawn on, by id; reused from one drawing to the next. */
const canvases = new Map<number, HTMLCanvasElement>();
/**
 * Which drawing each canvas holds right now. A twin is only good while its
 * canvases still hold its drawing: after an undo the page is an older object
 * again, whose twin was drawn over in the meantime.
 */
const heldBy = new Map<number, number>();
let lastStamp = 0;

const serials = new WeakMap<object, number>();
let lastSerial = 0;
/** A number that stands for one object, to tell "the same list as before" cheaply. */
const serial = (value: object | null | undefined) => {
  if (!value) return 0;
  let known = serials.get(value);
  if (known === undefined) serials.set(value, (known = ++lastSerial));
  return known;
};

function canvasFor(id: number, width: number, height: number) {
  let canvas = canvases.get(id);
  if (!canvas) canvases.set(id, (canvas = document.createElement("canvas")));
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  return canvas;
}

function twinOf(
  page: DisplayPage,
  pageIndex: number,
  doc: Doc,
  ctx: BlockContext,
  images: PictureImages,
  display: boolean,
  shared: string
): Twin | null {
  const { blocks, record } = readPageBlocks(page);
  if (!blocks.some(isDrawn) || pageIndex * IDS_PER_PAGE + FIRST_ID + IDS_PER_PAGE >= NO_PICTURE) return null;
  // The user's own pictures under the sheets come in when they have loaded.
  const under = [record.backdrop?.normal, record.backdrop?.lit].map((id) => (id === undefined ? "" : `${id}:${serial(images.get(id))}`));
  const key = `${pageIndex}|${shared}|${under.join(",")}`;
  const cached = twins.get(page);
  if (cached && cached.key === key && cached.ids.every((id) => heldBy.get(id) === cached.stamp)) return cached;
  const stamp = ++lastStamp;

  const alone: Doc = { pages: [page], program: doc.program, macros: null };
  const { jobs } = planPictures(alone, ctx);
  const ids: Record<string, number> = {};
  const used: number[] = [];
  jobs.slice(0, IDS_PER_PAGE).forEach((job, n) => {
    const id = FIRST_ID + pageIndex * IDS_PER_PAGE + n;
    ids[job.key] = id;
    used.push(id);
    heldBy.set(id, stamp);
    const canvas = canvasFor(id, job.width, job.height);
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) return;
    context.clearRect(0, 0, job.width, job.height);
    for (const op of job.ops) {
      if (op.op === "backdrop") ART.drawBackdrop(context, ctx.theme, job.width, job.height);
      else if (op.op === "picture") {
        const image = images.get(op.id);
        if (image) context.drawImage(image, 0, 0);
      } else ART.drawBlock(context, op.request, op.x, op.y);
    }
    // What the display makes of it: its 65536 colours, dithered as the save dithers.
    if (display) context.putImageData(ART.quantise565(context.getImageData(0, 0, job.width, job.height), true), 0, 0);
  });
  let drawn: DisplayPage;
  try {
    drawn = applyPictureIds(alone, jobs, ids, ctx).pages[0];
  } catch {
    return null;
  }
  // Always a new object: the canvases were drawn on again, so whatever shows this page must draw again.
  const twin: Twin = { key, page: { ...drawn }, ids: used, stamp };
  twins.set(page, twin);
  return twin;
}

export type Preview = {
  /** One per page of the document, in its order: the page itself, or its twin for drawing. */
  pages: DisplayPage[];
  /** The project's pictures and the ones made here. */
  images: PictureImages;
};

let lastImages: { base: PictureImages; ids: string; merged: PictureImages } | null = null;

/**
 * The document's pages as they are to be drawn. `display` shows the colours
 * the display has (RGB565, dithered) instead of the drawing as it is.
 */
export function buildPreview(doc: Doc, ctx: BlockContext | null, images: PictureImages, display: boolean): Preview {
  if (!ctx) return { pages: doc.pages, images };
  const shared = `${display}|${stableJson(ctx.theme)}|${serial(ctx.fonts)}|${serial(ctx.pictures)}|${serial(ctx.catalog)}`;
  const ids: number[] = [];
  const pages = doc.pages.map((page, pageIndex) => {
    const twin = twinOf(page, pageIndex, doc, ctx, images, display, shared);
    if (!twin) return page;
    ids.push(...twin.ids);
    return twin.page;
  });
  if (ids.length === 0) return { pages, images };
  // The same map as long as it would hold the same canvases, so that pages
  // nothing changed on are not drawn again.
  const idKey = ids.join(",");
  if (!lastImages || lastImages.base !== images || lastImages.ids !== idKey) {
    const merged: PictureImages = new Map(images);
    for (const id of ids) merged.set(id, canvases.get(id)!);
    lastImages = { base: images, ids: idKey, merged };
  }
  return { pages, images: lastImages.merged };
}

const usable = (id: number | undefined): id is number => typeof id === "number" && id >= 0 && id < NO_PICTURE;

/**
 * A page with some blocks shown in their other state: a button pressed, a
 * toggle on, a tile chosen. `names` are block names or names of single
 * copies; "all" lights everything. `specs` are the blocks to look at (the
 * page's own when absent), so that suggestions can be shown lit before they
 * are recorded. `pressed` lists components that show it by being drawn pressed.
 */
export function litPage(
  page: DisplayPage,
  names: ReadonlySet<string> | "all",
  ctx: BlockContext,
  specs: BlockSpec[] = readPageBlocks(page).blocks
): { page: DisplayPage; pressed: number[] } {
  const { record } = readPageBlocks(page);
  const values = new Map<string, Record<string, number>>();
  const pressedNames = new Set<string>();
  const set = (name: string, change: Record<string, number>) => values.set(name, { ...values.get(name), ...change });
  const named = (name: string) => page.components.find((c, i) => i > 0 && componentName(c) === name);
  for (const spec of specs) {
    const copies = instancesOf(spec);
    const rects = isDrawn(spec) ? instanceRects(spec, page) : [];
    copies.forEach((instance, index) => {
      if (names !== "all" && !names.has(spec.name) && !names.has(instance.name)) return;
      if (isDrawn(spec)) {
        const rect = rects[index];
        if (!rect) return;
        const traits = KIND_TRAITS[spec.kind]!;
        const litState = sheetState(spec.kind, "lit", ctx);
        const plans = planInstance(instance, rect, { ctx, page, record });
        if (effectiveArt(spec) === "sheet") {
          const lit = record.sheets?.lit;
          if (!usable(lit)) return;
          const pieces = plans.filter((plan) => plan.piece);
          // One of several: one piece is lit, not all of them.
          const chosen = traits.composite && litState === "on" ? pieces[Math.max(0, spec.value ?? 0)] : null;
          for (const plan of plans) {
            if (!("picc" in plan.pictures)) continue;
            if (plan.piece ? chosen === null || plan === chosen : plan.roles.includes("state")) set(plan.name, { picc: lit });
          }
          return;
        }
        for (const plan of plans) {
          if (plan.type === TYPE.BUTTON) pressedNames.add(plan.name);
          else if (plan.type === TYPE.DUAL_STATE_BUTTON) set(plan.name, { val: 1 });
          else if (plan.type === TYPE.PROGRESS_BAR) set(plan.name, { val: 70 });
          else if ("pic" in plan.pictures && usable(spec.pictures?.[litState])) set(plan.name, { pic: spec.pictures![litState]! });
        }
        return;
      }
      // A wrapped block: the user's own pictures.
      const state = named(instance.parts.state ?? instance.name);
      if (!state) return;
      const name = componentName(state);
      if (state.type === TYPE.BUTTON) pressedNames.add(name);
      else if (state.type === TYPE.DUAL_STATE_BUTTON) set(name, { val: 1 });
      else {
        const attribute = stateAttribute(state);
        const lit = spec.pictures?.pressed ?? spec.pictures?.on;
        if (attribute && usable(lit) && intAttr(state, attribute) !== lit) set(name, { [attribute]: lit });
      }
    });
  }
  const pressed: number[] = [];
  let changed = false;
  const components = page.components.map((component, index) => {
    if (index === 0) return component;
    const name = componentName(component);
    if (pressedNames.has(name)) pressed.push(index);
    const change = values.get(name);
    if (!change) return component;
    changed = true;
    return withValues(component, change);
  });
  return { page: changed ? { ...page, components } : page, pressed };
}
