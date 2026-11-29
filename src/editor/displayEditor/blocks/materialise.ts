// Materialise at save: turn the blocks' art into project pictures and write
// the picture ids into the components.
//
// The document holds descriptions; pictures exist only on the server. So a
// save goes: `planPictures` says which pictures are needed (and which of them
// the project already has), the caller draws and uploads the missing ones,
// `applyPictureIds` writes the ids in. `materialise` does all three with a
// way to draw and a way to upload, so it runs in the browser with the real
// ones and in tests with fakes.
//
// Picture ids never move: a picture replaces the one the block (or the page)
// had before, and only if that one is the block's own generated picture;
// anything else is appended. A generated picture is recognisable by its file
// name, `_gen.<page>.<what>.<state>.<hash>.png`: everything before the hash
// says whose it is, and the hash covers everything that decides the drawing,
// so an unchanged block uploads nothing. A remembered id that holds something
// else by now (the user's picture, another block's, another page's) is not
// trusted: see `settle` below.
//
// Pure, so it runs under Node for the tests.

import type { DisplayPage } from "../api";
import type { Doc } from "../document";
import { rectOf } from "../model";
import type { ArtRequest, BlockState } from "./art/types";
import { instanceRects, PictureIds, setPictureIds, settleRecords } from "./blocks";
import { artRequest, effectiveArt, hasLitState, instancesOf, KIND_TRAITS, ownStates, sheetState } from "./plan";
import { PICTURE_VALUE } from "./renumber";
import { readPageBlocks } from "./storage";
import { BlockContext, GEN_PREFIX, NO_PICTURE, SHEET_NAMES, SheetName } from "./types";

/** One step of drawing a picture, in order. */
export type DrawOp =
  /** The theme's page background over the whole picture. */
  | { op: "backdrop" }
  /** One of the project's own pictures at 0, 0 (art the user made, under the blocks). */
  | { op: "picture"; id: number }
  /** One block in one state. */
  | { op: "block"; request: ArtRequest; x: number; y: number };

export type PictureJob = {
  /** What it is for: "main/sheet/normal", "main/edit/pressed". Stable from save to save. */
  key: string;
  pageIndex: number;
  /** The block it belongs to; null for a sheet. */
  block: string | null;
  /** The sheet ("normal", "lit") or the block's state. */
  state: string;
  fileName: string;
  width: number;
  height: number;
  ops: DrawOp[];
  /** The picture to replace; null = add a new one at the end. */
  replaceId: number | null;
  /** True: the picture with `replaceId` already is this drawing. Nothing to do. */
  upToDate: boolean;
};

export type PicturePlan = {
  jobs: PictureJob[];
  /** Generated pictures nothing uses any more; deleting them is the caller's choice. */
  unused: number[];
  /** Things the user should know: a recorded picture that turned out not to be a generated one, ... */
  notes: string[];
};

const PICTURE_ATTRIBUTE = /^(b?pic|ppic|picc)\d*$/;

const usable = (id: number | undefined): id is number => typeof id === "number" && id >= 0 && id < NO_PICTURE;

const safe = (text: string) => text.replace(/%d/g, "N").replace(/[^A-Za-z0-9_-]/g, "_");

/** Whose a generated picture is, by its file name: everything before the hash. Null for any other name. */
const ownerOf = (fileName: string | undefined): string | null => {
  const match = fileName?.startsWith(GEN_PREFIX) ? /^(.*\.)[^.]+\.png$/i.exec(fileName) : null;
  return match ? match[1] : null;
};

type Wanted = { job: PictureJob; remembered: number | undefined; what: string };

/**
 * Where each job's picture goes: which existing picture it replaces, or none
 * (it is added at the end). An id is only replaced when the picture there is
 * this job's own:
 *
 * - a generated picture with this job's name (page, block and state), or a
 *   free id the block still remembers, or
 * - a generated picture under another name that no other job of the plan
 *   calls its own (the page or the block was renamed since it was drawn).
 *
 * The user's pictures, and generated pictures that by their name belong to
 * another page or block of this document, are never replaced, whatever a
 * marker remembers (ids are remembered in comment lines, and a copied page, a
 * hand edit or a renumbering outside the editor can leave them pointing at
 * someone else's picture). No picture is replaced twice. A job left without
 * a picture takes one that carries its name and that nothing shows any more
 * (it was drawn for this very block before its record was lost), so that its
 * id is kept; otherwise it is added.
 */
function settle(wanted: Wanted[], doc: Doc, ctx: BlockContext, notes: string[]): void {
  const pictures = ctx.pictures;
  if (!pictures) {
    // The server doesn't say what its pictures are: what the blocks remember is all there is to go by.
    const seen = new Set<number>();
    for (const { job, remembered } of wanted) {
      if (!usable(remembered) || seen.has(remembered)) continue;
      seen.add(remembered);
      job.replaceId = remembered;
    }
    return;
  }
  const owners = new Set(wanted.map(({ job }) => ownerOf(job.fileName)));
  const taken = new Set<number>();
  const take = (job: PictureJob, id: number, fileName: string | undefined) => {
    taken.add(id);
    job.replaceId = id;
    job.upToDate = fileName === job.fileName;
  };
  // 1. The pictures that carry the job's own name, at the id it remembers.
  const open: Wanted[] = [];
  for (const entry of wanted) {
    const { job, remembered } = entry;
    const picture = usable(remembered) ? pictures.find((p) => p.id === remembered) : undefined;
    if (picture && !picture.free && !taken.has(picture.id) && ownerOf(picture.fileName) === ownerOf(job.fileName)) take(job, picture.id, picture.fileName);
    else open.push(entry);
  }
  // 2. What else a job remembers, if it can be the job's.
  const later: Wanted[] = [];
  for (const entry of open) {
    const { job, remembered, what } = entry;
    later.push(entry);
    if (!usable(remembered)) continue;
    const picture = pictures.find((p) => p.id === remembered);
    if (!picture) {
      notes.push(`${what}: picture ${remembered} no longer exists; a new one is added`);
      continue;
    }
    if (taken.has(picture.id)) {
      notes.push(`${what}: picture ${remembered} is another block's by now; a new one is added`);
      continue;
    }
    const owner = ownerOf(picture.fileName);
    if (picture.free || picture.fileName === undefined) {
      later.pop();
      take(job, picture.id, picture.fileName);
    } else if (owner === null) {
      notes.push(`${what}: picture ${remembered} is not one the editor made (${picture.fileName}); a new one is added`);
    } else if (owners.has(owner)) {
      notes.push(`${what}: picture ${remembered} is the picture of something else by now (${picture.fileName}); a new one is added`);
    } else {
      later.pop();
      take(job, picture.id, picture.fileName);
    }
  }
  if (later.length === 0) return;
  // 3. A picture drawn for this very block that nothing shows any more: no
  // component, and no line of code that sets a picture by number.
  const shown = new Set<number>();
  const said = (code: string) => {
    for (const match of code.matchAll(PICTURE_VALUE)) shown.add(Number(match[2]));
  };
  said(doc.program);
  for (const macro of doc.macros ?? []) said(macro.code);
  for (const page of doc.pages) {
    page.components.forEach((component, index) => {
      for (const event of component.events) said(event.code);
      // The page's own background follows its sheet; every other component that shows a picture keeps it.
      if (index === 0) return;
      for (const attribute of component.attributes) {
        if (attribute.kind === "int" && PICTURE_ATTRIBUTE.test(attribute.name)) shown.add(attribute.value);
      }
    });
  }
  const found = later.map(({ job }) => {
    const owner = ownerOf(job.fileName);
    return { job, lost: pictures.find((p) => !p.free && !taken.has(p.id) && !shown.has(p.id) && ownerOf(p.fileName) === owner) };
  });
  for (const { job, lost } of found) {
    if (!lost) continue;
    // A page's sheets belong together: if one of them is still shown somewhere, the other is left alone too
    // (what shows the normal one is lit with the other, by a command that names its number).
    if (job.block === null && found.some((other) => other.job.block === null && other.job.pageIndex === job.pageIndex && !other.lost)) continue;
    take(job, lost.id, lost.fileName);
  }
}

/** The pictures the document's blocks need, and what to do about each. */
export function planPictures(doc: Doc, ctx: BlockContext, options: { force?: boolean } = {}): PicturePlan {
  const jobs: PictureJob[] = [];
  const wanted: Wanted[] = [];
  const notes: string[] = [];
  const used = new Set<number>();
  const add = (job: Omit<PictureJob, "replaceId" | "upToDate">, remembered: number | undefined, what: string) => {
    const full: PictureJob = { ...job, replaceId: null, upToDate: false };
    jobs.push(full);
    wanted.push({ job: full, remembered, what });
  };
  doc.pages.forEach((page, pageIndex) => {
    const { blocks, record } = readPageBlocks(page);
    const drawn = blocks.filter((spec) => spec.art !== "wrap" && KIND_TRAITS[spec.kind]);
    const screen = rectOf(page.components[0]);
    const onSheet = drawn.filter((spec) => effectiveArt(spec) === "sheet");
    if (onSheet.length > 0) {
      const sheets: SheetName[] = onSheet.some((spec) => hasLitState(spec.kind, ctx)) ? SHEET_NAMES : ["normal"];
      for (const sheet of sheets) {
        const under = record.backdrop?.[sheet];
        const ops: DrawOp[] = [usable(under) ? { op: "picture", id: under } : { op: "backdrop" }];
        if (usable(under)) used.add(under);
        for (const spec of onSheet) {
          const rects = instanceRects(spec, page);
          instancesOf(spec).forEach((_, index) => {
            const rect = rects[index];
            if (!rect) return;
            ops.push({
              op: "block",
              // Each copy with its own text, where the copies have texts of their own.
              request: artRequest(spec, sheetState(spec.kind, sheet, ctx), rect, ctx, spec.repeat ? index : undefined),
              x: rect.x,
              y: rect.y,
            });
          });
        }
        const under_ = usable(under) ? ctx.pictures?.find((p) => p.id === under) : undefined;
        const hash = ctx.art.artHash({ width: screen.w, height: screen.h, ops, under: under_ ? [under_.fileName, under_.width, under_.height] : null });
        const fileName = `${GEN_PREFIX}${safe(page.name)}.sheet.${sheet}.${hash}.png`;
        const key = `${page.name}/sheet/${sheet}`;
        add({ key, pageIndex, block: null, state: sheet, fileName, width: screen.w, height: screen.h, ops }, record.sheets?.[sheet], `${page.name}, ${sheet} sheet`);
      }
    }
    for (const spec of drawn) {
      if (effectiveArt(spec) !== "own") continue;
      const rect = instanceRects(spec, page).find((r) => r !== null);
      if (!rect) continue;
      for (const state of ownStates(spec, ctx)) {
        const ops: DrawOp[] = [{ op: "block", request: artRequest(spec, state, rect, ctx), x: 0, y: 0 }];
        const hash = ctx.art.artHash({ width: rect.w, height: rect.h, ops });
        const fileName = `${GEN_PREFIX}${safe(page.name)}.${safe(spec.name)}.${state}.${hash}.png`;
        const key = `${page.name}/${spec.name}/${state}`;
        add({ key, pageIndex, block: spec.name, state, fileName, width: rect.w, height: rect.h, ops }, spec.pictures?.[state], `${page.name}.${spec.name}, ${state}`);
      }
    }
  });
  settle(wanted, doc, ctx, notes);
  for (const job of jobs) {
    if (options.force) job.upToDate = false;
    if (job.replaceId !== null) used.add(job.replaceId);
  }
  // Whatever a component still shows is in use, whoever put it there.
  for (const page of doc.pages) {
    for (const component of page.components) {
      for (const attribute of component.attributes) {
        if (attribute.kind === "int" && PICTURE_ATTRIBUTE.test(attribute.name)) used.add(attribute.value);
      }
    }
  }
  const unused = (ctx.pictures ?? [])
    .filter((p) => p.fileName?.startsWith(GEN_PREFIX) && !p.free && !used.has(p.id))
    .map((p) => p.id);
  return { jobs, unused, notes };
}

/** One copy of a drawn block as the canvas should show it. */
export type BlockDrawing = {
  block: string;
  /** The copy's own name (`slot3`). */
  instance: string;
  x: number;
  y: number;
  /** Hand this to the art code's `drawBlock`. */
  request: ArtRequest;
};

/**
 * What to draw to preview a page's drawn blocks without any picture: every
 * copy of every "sheet" and "own" block at its place, in its normal state or,
 * for the names in `lit`, in its lit one (pressed, on).
 */
export function blockDrawings(page: DisplayPage, ctx: BlockContext, lit: ReadonlySet<string> = new Set()): BlockDrawing[] {
  const out: BlockDrawing[] = [];
  for (const spec of readPageBlocks(page).blocks) {
    if (spec.art === "wrap" || !KIND_TRAITS[spec.kind]) continue;
    const rects = instanceRects(spec, page);
    instancesOf(spec).forEach((instance, index) => {
      const rect = rects[index];
      if (!rect) return;
      const state = lit.has(instance.name) || lit.has(spec.name) ? (KIND_TRAITS[spec.kind]?.level ? "on" : sheetState(spec.kind, "lit", ctx)) : "normal";
      out.push({ block: spec.name, instance: instance.name, x: rect.x, y: rect.y, request: artRequest(spec, state, rect, ctx, spec.repeat ? index : undefined) });
    });
  }
  return out;
}

/** The ids of the pictures that were made, by job key. */
export type PictureResults = Record<string, number>;

/**
 * The document with picture ids written in: `ids` maps each job's key to the
 * id its picture has now. Blocks that are detached keep their components.
 */
export function applyPictureIds(doc: Doc, jobs: PictureJob[], ids: PictureResults, ctx: BlockContext): Doc {
  const perPage = new Map<number, PictureIds>();
  for (const job of jobs) {
    const id = ids[job.key] ?? (job.upToDate ? job.replaceId : null);
    if (id === null || id === undefined) continue;
    const entry = perPage.get(job.pageIndex) ?? {};
    perPage.set(job.pageIndex, entry);
    if (job.block === null) entry.sheets = { ...entry.sheets, [job.state as SheetName]: id };
    else {
      entry.own = { ...entry.own, [job.block]: { ...entry.own?.[job.block], [job.state as BlockState]: id } };
    }
  }
  let next = doc;
  for (const [pageIndex, entry] of perPage) next = setPictureIds(next, pageIndex, entry, ctx);
  return next;
}

/** A drawn picture: the pixels the display will show, and the same as a PNG file. */
export type RenderedPicture = {
  width: number;
  height: number;
  /** width * height * 4 bytes, straight alpha. */
  rgba: Uint8Array | Uint8ClampedArray;
  png: Uint8Array;
};

export type PictureIo = {
  /** Draw a job. In the browser: `canvasRenderer` (renderer.ts). */
  render(job: PictureJob): Promise<RenderedPicture>;
  /**
   * Store a picture in the project and answer its id: replace `id`, or add at
   * the end when `id` is null. In the browser: `POST /api/picture`.
   */
  put(picture: { id: number | null; fileName: string; rendered: RenderedPicture; job: PictureJob }): Promise<number>;
};

export type Materialised = {
  doc: Doc;
  /** What was uploaded. Empty when every picture was up to date. */
  put: { key: string; id: number; fileName: string; replaced: boolean }[];
  unused: number[];
  notes: string[];
};

/**
 * Make the pictures the blocks need and write their ids into the document.
 * Call it before saving the document; `ctx.pictures` must be the project's
 * current picture list.
 */
export async function materialise(
  doc: Doc,
  ctx: BlockContext,
  io: PictureIo,
  options: { force?: boolean } = {}
): Promise<Materialised> {
  // Pages that have no block on their sheets any more forget their sheets first.
  doc = settleRecords(doc);
  const plan = planPictures(doc, ctx, options);
  const ids: PictureResults = {};
  const put: Materialised["put"] = [];
  for (const job of plan.jobs) {
    if (job.upToDate) continue;
    const rendered = await io.render(job);
    const id = await io.put({ id: job.replaceId, fileName: job.fileName, rendered, job });
    ids[job.key] = id;
    put.push({ key: job.key, id, fileName: job.fileName, replaced: job.replaceId !== null });
  }
  return { doc: applyPictureIds(doc, plan.jobs, ids, ctx), put, unused: plan.unused, notes: plan.notes };
}
