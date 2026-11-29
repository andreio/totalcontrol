// Picture ids that moved: what the blocks remember follows.
//
// "Close the gaps" in the assets view (the server's `POST /api/picture/compact`)
// is the one thing that renumbers pictures. The server moves the attributes
// along; what blocks remember is in comment lines and generated code, which it
// does not read. This rewrites both by the server's own list of moves, so the
// next save finds every block's pictures where the block says they are and
// draws nothing again.
//
// What is rewritten: `sheets` and `backdrop` of `//@page`, `pictures` of every
// `//@block` (the user's pictures of a wrapped block as well: they moved too),
// and inside `//@gen` regions the numbers written to or compared with a
// picture attribute (`save.picc=5`, `if(sw0.picc==4)`). Code the user wrote is
// not touched; the server lists it for them.
//
// Pure, so it runs under Node for the tests.

import type { DisplayPage } from "../api";
import type { Doc } from "../document";
import { genRegions, readPageBlocks, writePageBlocks } from "./storage";
import { BlockSpec, PageRecord } from "./types";

/** A picture that got another id; the server answers these as `idChanges`. */
export type PictureMove = { from: number; to: number };

/** A number written to, or compared with, a picture attribute in code: `save.picc=5`, `if(sw0.picc==4)`. */
export const PICTURE_VALUE = /(\.(?:b?pic|ppic|picc)\d*\s*(?:==|!=|=)\s*)(\d+)(?![\w.])/g;

/**
 * The document with every picture id that blocks remember moved as `moves`
 * say. `gone` are ids that were free and are taken out: a block that still
 * remembered one forgets it (its picture is made anew at the next save)
 * instead of taking whatever has that number now. Returns the same document
 * when nothing remembers a moved id.
 */
export function renumberPictures(doc: Doc, moves: PictureMove[], gone: number[] = []): Doc {
  if (moves.length === 0 && gone.length === 0) return doc;
  const target = new Map(moves.map((move) => [move.from, move.to]));
  const lost = new Set(gone.filter((id) => !target.has(id)));
  const moved = <T extends Partial<Record<string, number>> | undefined>(ids: T): T => {
    if (!ids) return ids;
    let changed = false;
    const out: Record<string, number> = {};
    for (const [key, id] of Object.entries(ids)) {
      if (typeof id !== "number") continue;
      if (lost.has(id)) changed = true;
      else if (target.has(id)) {
        out[key] = target.get(id)!;
        changed = true;
      } else out[key] = id;
    }
    return changed ? (out as T) : ids;
  };
  const code = (text: string): string => {
    if (!text.includes("//@gen")) return text;
    const inside = new Set<number>();
    for (const region of genRegions(text)) for (let line = region.start + 1; line < region.end; line++) inside.add(line);
    if (inside.size === 0) return text;
    return text
      .split("\n")
      .map((line, index) =>
        inside.has(index) ? line.replace(PICTURE_VALUE, (whole, head: string, id: string) => (target.has(Number(id)) ? `${head}${target.get(Number(id))}` : whole)) : line
      )
      .join("\n");
  };
  let touched = false;
  const pages = doc.pages.map((page): DisplayPage => {
    const current = readPageBlocks(page);
    const record: PageRecord = { ...current.record, sheets: moved(current.record.sheets), backdrop: moved(current.record.backdrop) };
    const blocks: BlockSpec[] = current.blocks.map((spec) => {
      const pictures = moved(spec.pictures);
      return pictures === spec.pictures ? spec : { ...spec, pictures };
    });
    let next = current.blocks.length > 0 || Object.keys(current.record).length > 0 ? writePageBlocks(page, { record, blocks }) : page;
    if (current.blocks.length > 0) {
      let mine = false;
      const components = next.components.map((component) => {
        let own = false;
        const events = component.events.map((event) => {
          const text = code(event.code);
          if (text === event.code) return event;
          own = true;
          return { ...event, code: text };
        });
        if (!own) return component;
        mine = true;
        return { ...component, events };
      });
      if (mine) next = { ...next, components };
    }
    if (next !== page) touched = true;
    return next;
  });
  return touched ? { ...doc, pages } : doc;
}
