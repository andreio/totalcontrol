// Pictures the editor drew for blocks, and the free slots deleted pictures
// leave. Both are told by the name of the file a picture was made from:
// `_gen.<page>.sheet.<normal|lit>.<hash>.png` and
// `_gen.<page>.<block>.<state>.<hash>.png` for generated ones (blocks/README.md,
// "At save time"), `_free.png` for a free slot (the server also says `free`).
//
// Pure, so it runs under Node for the tests.

import type { DisplayPage, Picture } from "../api";
import { readPageBlocks } from "../blocks/storage";

export const GENERATED_PREFIX = "_gen.";

export const isFreePicture = (picture: Picture) => picture.free === true;

export const isGeneratedPicture = (picture: Picture) =>
  !isFreePicture(picture) && picture.fileName?.startsWith(GENERATED_PREFIX) === true;

/** A picture by its file name, or by its size where the name is not known. */
export const pictureLabel = (picture: Picture) =>
  picture.fileName ?? (picture.width && picture.height ? `${picture.width}x${picture.height}` : "unnamed");

export type GeneratedOwner = {
  /** What the file name says: the page, the block (null for a page's sheet) and the state drawn. */
  page: string | null;
  block: string | null;
  state: string | null;
  /**
   * A block (or the page) of the document remembers this id as its picture,
   * so the next save draws it again. False: nothing does any more, and it
   * can go.
   */
  remembered: boolean;
  /** "the lit sheet of page main", "the pressed look of the block save on page main". */
  words: string;
};

const STATE_WORDS: Readonly<Record<string, string>> = {
  normal: "normal look",
  pressed: "pressed look",
  on: "lit look",
  lit: "lit look",
  disabled: "disabled look",
};

/** What the name of a generated picture says; null for any other name. */
export function generatedName(fileName: string | undefined): { page: string | null; block: string | null; state: string | null } | null {
  if (!fileName?.startsWith(GENERATED_PREFIX)) return null;
  const parts = fileName.slice(GENERATED_PREFIX.length).replace(/\.png$/i, "").split(".");
  // <page>.<block or "sheet">.<state>.<hash>
  if (parts.length !== 4) return { page: null, block: null, state: null };
  const [page, what, state] = parts;
  return { page, block: what === "sheet" ? null : what, state };
}

/**
 * For each generated picture: what it is and whether a block still draws it.
 * `pages` is the document as it is in the editor.
 */
export function generatedOwners(pages: DisplayPage[], pictures: Picture[]): Map<number, GeneratedOwner> {
  // What the blocks remember, by picture id.
  const remembered = new Map<number, { page: string; block: string | null; state: string }>();
  for (const page of pages) {
    const { record, blocks } = readPageBlocks(page);
    for (const [state, id] of Object.entries(record.sheets ?? {})) {
      if (typeof id === "number") remembered.set(id, { page: page.name, block: null, state });
    }
    for (const spec of blocks) {
      if (spec.art === "wrap") continue; // the user's own pictures
      for (const [state, id] of Object.entries(spec.pictures ?? {})) {
        if (typeof id === "number" && !remembered.has(id)) remembered.set(id, { page: page.name, block: spec.name, state });
      }
    }
  }
  const out = new Map<number, GeneratedOwner>();
  for (const picture of pictures) {
    if (!isGeneratedPicture(picture)) continue;
    const named = generatedName(picture.fileName)!;
    const owner = remembered.get(picture.id);
    const page = owner?.page ?? named.page;
    const block = owner ? owner.block : named.block;
    const state = owner?.state ?? named.state;
    const words =
      page === null || state === null
        ? "a block"
        : block === null
          ? `the ${state === "lit" ? "lit" : state} sheet of page ${page}: all of its blocks in their ${STATE_WORDS[state] ?? `${state} look`}`
          : `the ${STATE_WORDS[state] ?? `${state} look`} of the block ${block} on page ${page}`;
    out.set(picture.id, { page, block, state, remembered: owner !== undefined, words });
  }
  return out;
}
