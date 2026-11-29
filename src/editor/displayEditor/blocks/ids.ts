// The rule every block operation lives under: nothing the firmware addresses
// moves. A page's id is its position, a component's id is its position in the
// page, a picture's id is its position in the picture list, and firmware
// hard-codes all three. `idViolations` says where a new document breaks that
// against the one before; the tests run it after every operation.
//
// Pure, so it runs under Node for the tests.

import type { Picture } from "../api";
import { Doc, isPlaceholder } from "../document";
import { componentName } from "../model";
import { GEN_PREFIX } from "./types";

export type IdViolation = {
  page: string;
  /** The component's id before; null when it is the page itself. */
  id: number | null;
  /** In words: "main.r0 was id 11, is now id 12". */
  text: string;
};

export type IdAllowance = {
  /** Components that were deleted on purpose, as "page.name": each must have left a free id (or been last). */
  deleted?: string[];
  /** Components that were renamed on purpose, "page.old" → the new name: each must be at the id it had. */
  renamed?: Record<string, string>;
};

/**
 * What moved between two versions of a document: every page that existed
 * before must be at the same position with the same name, and every component
 * that existed before must be at the same id with the same name. A free id
 * (`_free<N>`) may be taken; a deleted component must leave one unless it was
 * at the end of its page. Adding at the end is always fine. Empty = nothing moved.
 *
 * A component that was never saved (`key` null: made in the pane since the
 * file was opened or last saved) is not held to this: no firmware, no code
 * outside the document and no other tool has seen its id yet, so the block
 * engine may put it where the drawing order needs it.
 */
export function idViolations(before: Doc, after: Doc, allow: IdAllowance = {}): IdViolation[] {
  const out: IdViolation[] = [];
  const deleted = new Set(allow.deleted ?? []);
  before.pages.forEach((page, p) => {
    const now = after.pages[p];
    if (!now || now.name !== page.name) {
      const at = after.pages.findIndex((x) => x.name === page.name);
      out.push({
        page: page.name,
        id: null,
        text: at < 0 ? `page ${page.name} (id ${p}) is gone` : `page ${page.name} was id ${p}, is now id ${at}`,
      });
      return;
    }
    const where = new Map(now.components.map((c, index) => [componentName(c), index]));
    page.components.forEach((component, index) => {
      if (index === 0 || isPlaceholder(component) || component.key === null) return;
      const was = componentName(component);
      const name = allow.renamed?.[`${page.name}.${was}`] ?? was;
      const there = now.components[index];
      if (there && componentName(there) === name) return;
      if (deleted.has(`${page.name}.${was}`) && !where.has(name)) {
        // Deleted on purpose: fine if nothing took its place, or nothing came after it.
        if (!there || isPlaceholder(there)) return;
        out.push({ page: page.name, id: index, text: `${page.name}.${name} was deleted and ${componentName(there)} took id ${index}` });
        return;
      }
      const at = where.get(name);
      out.push({
        page: page.name,
        id: index,
        text:
          at === undefined
            ? `${page.name}.${name} (id ${index}) is gone`
            : `${page.name}.${name} was id ${index}, is now id ${at}`,
      });
    });
    const seen = new Set<string>();
    now.components.forEach((component, index) => {
      const name = componentName(component);
      if (index > 0 && seen.has(name)) out.push({ page: page.name, id: index, text: `${page.name} has two components called ${name}` });
      seen.add(name);
    });
  });
  return out;
}

/** Throws with the list if `idViolations` finds anything. For tests and for guarding an operation. */
export function assertIdsStable(before: Doc, after: Doc, allow: IdAllowance = {}): void {
  const found = idViolations(before, after, allow);
  if (found.length > 0) throw new Error("ids moved:\n" + found.map((v) => "  " + v.text).join("\n"));
}

/** A picture to be put on the server, as far as its id is concerned. */
export type PictureIdPlan = { replaceId: number | null; fileName: string };

/**
 * What is wrong with a plan to put pictures, as far as ids go: it may replace
 * only pictures the editor generated itself (or free slots), and everything
 * else must be appended. Empty = no existing picture is touched or moved.
 */
export function pictureIdViolations(pictures: Picture[], plan: PictureIdPlan[]): string[] {
  const out: string[] = [];
  const seen = new Set<number>();
  for (const put of plan) {
    if (put.replaceId === null) continue;
    const picture = pictures.find((p) => p.id === put.replaceId);
    if (!picture) out.push(`${put.fileName} would replace picture ${put.replaceId}, which doesn't exist`);
    else if (picture.fileName !== undefined && !picture.fileName.startsWith(GEN_PREFIX) && !picture.free) {
      out.push(`${put.fileName} would replace picture ${put.replaceId} (${picture.fileName}), which is the user's own`);
    }
    if (seen.has(put.replaceId)) out.push(`picture ${put.replaceId} would be replaced twice`);
    seen.add(put.replaceId);
  }
  return out;
}
