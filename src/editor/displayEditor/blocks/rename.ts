// Renaming a block, and turning a single block into a repeater and back.
//
// A block's name is the name of its main part: what the firmware writes
// (`save.txt="…"`), what the Ids view and the C export list. Renaming a block
// therefore renames components, which is the one thing no other block
// operation does, so it is its own function and never happens as a side
// effect. What follows the new name:
//
//   the parts        by the block's naming: the main part gets the name, parts
//                    the editor named after it (`saveA`, `saveT`, `saveH`,
//                    `gainM`, the timers `saveL`, `saveR`) get the new name
//                    with the same ending. Parts with names of their own (the
//                    user's components in a wrapped block) keep them.
//   the code         every reference in the project, as renaming a component
//                    by hand does (code/rename.ts): `old.attr`, `click old,1`,
//                    `page.old.attr`. Generated regions included.
//   the markers      `//@block`, `//@gen NAME` and `//@gen NAME.end`, and the
//                    names a shared layout lists (`//@layout`).
//   pages that share the block's components (blocks/layout.ts): the same
//                    rename there, so the pages stay alike.
//
// No id moves and no picture id changes: every component stays where it is,
// and the block remembers the same pictures.
//
// Pure, so it runs under Node for the tests.

import type { DisplayPage, FirmwareInfo } from "../api";
import { componentNameProblem, renameComponent, RenameChange, RenameNote } from "../code/rename";
import type { Doc } from "../document";
import { rectOf } from "../model";
import { blockNameProblem, checkBlink, checkBlock, regenerateBlink, updateBlock } from "./blocks";
import { pageInterface } from "./firmware";
import { blockRect, indexNamed, instanceName, instancesOf, isPattern, KIND_TRAITS, partNames } from "./plan";
import { BLOCK_NAME, readPageBlocks, readProjectBlocks, writePageBlocks, writeProjectBlocks } from "./storage";
import { BlockContext, BlockError, BlockSpec, Repeat } from "./types";

const isDrawn = (spec: BlockSpec) => spec.art !== "wrap" && KIND_TRAITS[spec.kind] !== undefined;

/** What the editor adds to a block's name for a part: "A", "T", "H", "M", "S0", "F1", "L". */
const ENDING = /^[A-Z][A-Za-z]*\d*$/;

/**
 * A part's (or a behaviour's timer's) name under the block's new name. Parts
 * that were named after the block follow it; any other name stays.
 */
export function renamedPart(part: string, oldName: string, newName: string, drawn: boolean): string {
  if (part === oldName) return newName;
  const ending = part.startsWith(oldName) ? part.slice(oldName.length) : "";
  return drawn && ENDING.test(ending) ? newName + ending : part;
}

/** A block's description under another name (and, where given, with or without copies). */
export function respecified(spec: BlockSpec, newName: string, repeat: Repeat | undefined = spec.repeat): BlockSpec {
  const drawn = isDrawn(spec);
  const map = (part: string) => renamedPart(part, spec.name, newName, drawn);
  const parts: Record<string, string> = {};
  for (const [role, part] of Object.entries(spec.parts)) parts[role] = map(part);
  const { longPress, repeat: held } = spec.behaviours ?? {};
  const next: BlockSpec = { ...spec, name: newName, parts };
  if (spec.behaviours) {
    next.behaviours = {
      ...spec.behaviours,
      ...(longPress ? { longPress: { ...longPress, timer: map(longPress.timer) } } : {}),
      ...(held ? { repeat: { ...held, timer: map(held.timer) } } : {}),
    };
  }
  if (repeat) next.repeat = repeat;
  else delete next.repeat;
  return next;
}

type Pairs = {
  /** Component names: old → new, for every copy. Also those that stay. */
  names: Map<string, string>;
  /** Names of generated regions: old → new. */
  regions: Map<string, string>;
};

/** Which component and which generated region gets which name when `old` becomes `next`. */
function pairsOf(old: BlockSpec, next: BlockSpec): Pairs {
  const before = instancesOf(old);
  const after = instancesOf(next);
  const names = new Map<string, string>();
  const regions = new Map<string, string>();
  before.forEach((instance, index) => {
    const other = after[index];
    if (!other) return;
    for (const role of Object.keys(instance.parts)) {
      if (other.parts[role] !== undefined) names.set(instance.parts[role], other.parts[role]);
    }
    for (const key of ["longPress", "repeat"] as const) {
      const was = old.behaviours?.[key]?.timer;
      const now = next.behaviours?.[key]?.timer;
      if (was && now) names.set(instanceName(was, instance), instanceName(now, other));
    }
    regions.set(instance.name, other.name);
    regions.set(`${instance.name}.end`, `${other.name}.end`);
  });
  return { names, regions };
}

const changed = (pairs: Map<string, string>) => [...pairs].filter(([from, to]) => from !== to);

/** The pages that hold the same components as this one for a shared layout, where the rename touches one of them. */
function sharingPages(doc: Doc, pageIndex: number, names: Map<string, string>): { layout: string; pages: number[] } | null {
  const page = doc.pages[pageIndex];
  const layout = readProjectBlocks(doc).layouts.find((entry) => entry.pages.includes(page.name));
  if (!layout || !changed(names).some(([from]) => layout.shared.includes(from))) return null;
  const pages = layout.pages
    .map((name) => doc.pages.findIndex((other) => other.name === name))
    .filter((index) => index >= 0 && index !== pageIndex);
  return { layout: layout.name, pages };
}

/** What a page of the same layout renames: its own copy of the block, or just the shared components. */
function pairsOn(page: DisplayPage, name: string, next: BlockSpec, shared: ReadonlySet<string>, main: Pairs): { pairs: Pairs; spec: BlockSpec | null } {
  const own = readPageBlocks(page).blocks.find((block) => block.name === name);
  if (own) {
    const spec = respecified(own, next.name, own.repeat);
    return { pairs: pairsOf(own, spec), spec };
  }
  return { pairs: { names: new Map([...main.names].filter(([from]) => shared.has(from))), regions: new Map() }, spec: null };
}

function specProblem(doc: Doc, pageIndex: number, old: BlockSpec, next: BlockSpec): string | null {
  const page = doc.pages[pageIndex];
  if (next.name === "") return "A name is needed.";
  if (!BLOCK_NAME.test(next.name)) {
    return old.repeat ? "Letters, digits and _ only, with %d where the number goes: loop%d." : "Letters, digits and _ only, not starting with a digit.";
  }
  if (next.repeat && !isPattern(next.name)) return "A repeated block needs %d in its name: loop%d.";
  if (!next.repeat && isPattern(next.name)) return "Only a repeated block has %d in its name.";
  const own = new Set([...partNames(old), old.name]);
  const taken = blockNameProblem(page, next, own);
  if (taken) return taken;
  const pairs = pairsOf(old, next);
  const moving = changed(pairs.names);
  for (const [from, to] of moving) {
    // One of the block's own parts has that name now, and is another component.
    if (pairs.names.has(to) && pairs.names.get(to) !== to) return `${to} is the name another part of this block has now. Choose a name that isn't one of its parts'.`;
    if (pairs.names.has(to)) return `${to} is the name of another part of this block.`;
    const index = indexNamed(page, from);
    if (index <= 0) continue;
    const problem = componentNameProblem(doc, pageIndex, index, to);
    if (problem) return moving.length > 1 && !problem.startsWith(to) ? `${to}: ${problem}` : problem;
  }
  const sharing = sharingPages(doc, pageIndex, pairs.names);
  if (sharing) {
    const layout = readProjectBlocks(doc).layouts.find((entry) => entry.name === sharing.layout)!;
    const shared = new Set(layout.shared);
    for (const other of sharing.pages) {
      const there = doc.pages[other];
      const here = pairsOn(there, old.name, next, shared, pairs).pairs;
      const leaving = new Set(changed(here.names).map(([from]) => from));
      for (const [from, to] of changed(here.names)) {
        if (indexNamed(there, from) <= 0) continue;
        if (indexNamed(there, to) > 0 && !leaving.has(to)) {
          return `${there.name} already has a component called ${to}. It shares this block's components (layout ${layout.name}), so the name has to be free there too.`;
        }
      }
    }
  }
  return null;
}

/**
 * Why the block `name` of a page can't be called `newName`, or null if it
 * can. For validating while the user types. A repeater's name is a pattern
 * (`loop%d`); every name it gives a component holds at most 14 characters.
 */
export function blockRenameProblem(doc: Doc, pageIndex: number, name: string, newName: string): string | null {
  const page = doc.pages[pageIndex];
  const spec = page && readPageBlocks(page).blocks.find((block) => block.name === name);
  if (!page || !spec) return `The page has no block called ${name}.`;
  if (newName === name) return null;
  return specProblem(doc, pageIndex, spec, respecified(spec, newName));
}

export type BlockRename = {
  doc: Doc;
  /** The block's name now. */
  name: string;
  /** The components that got another name, page by page. */
  renamed: { page: string; from: string; to: string }[];
  /** Code lines that were rewritten, and lines that mention an old name in a way that was not. */
  changes: RenameChange[];
  notes: RenameNote[];
};

const GEN_LINE = /^(\s*\/\/@gen\s+)(\S+)(\s*)$/;

/** The page with its generated regions named anew. */
function withRegionNames(page: DisplayPage, regions: Map<string, string>): DisplayPage {
  if (changed(regions).length === 0) return page;
  let touched = false;
  const components = page.components.map((component) => {
    let mine = false;
    const events = component.events.map((event) => {
      if (!event.code.includes("//@gen")) return event;
      const code = event.code
        .split("\n")
        .map((line) => {
          const match = GEN_LINE.exec(line);
          const to = match ? regions.get(match[2]) : undefined;
          return match && to !== undefined && to !== match[2] ? `${match[1]}${to}${match[3]}` : line;
        })
        .join("\n");
      if (code === event.code) return event;
      mine = true;
      return { ...event, code };
    });
    if (!mine) return component;
    touched = true;
    return { ...component, events };
  });
  return touched ? { ...page, components } : page;
}

const replacePage = (doc: Doc, pageIndex: number, page: DisplayPage): Doc =>
  page === doc.pages[pageIndex] ? doc : { ...doc, pages: doc.pages.map((p, i) => (i === pageIndex ? page : p)) };

/**
 * Make the block `name` what `next` describes, where `next` is the same block
 * under other names: components renamed (with the code that refers to them),
 * regions and markers following. `settle` false leaves out the last look at
 * whether the block is still in step (for a block that is on no real page).
 */
export function respecify(doc: Doc, pageIndex: number, name: string, next: BlockSpec, ctx: BlockContext, settle = true): BlockRename {
  const page = doc.pages[pageIndex];
  const spec = page && readPageBlocks(page).blocks.find((block) => block.name === name);
  if (!page || !spec) throw new BlockError(`the page has no block called ${name}`);
  const problem = specProblem(doc, pageIndex, spec, next);
  if (problem) throw new BlockError(problem);
  const main = pairsOf(spec, next);
  const sharing = sharingPages(doc, pageIndex, main.names);
  const layout = sharing ? readProjectBlocks(doc).layouts.find((entry) => entry.name === sharing.layout) : undefined;
  const shared = new Set(layout?.shared ?? []);
  const targets = [pageIndex, ...(sharing?.pages ?? [])];
  const stood = settle ? checkBlock(doc, pageIndex, name, ctx)?.state : undefined;
  const blinked = new Map(targets.map((index) => [index, settle ? checkBlink(doc, index)?.state : undefined]));

  let out = doc;
  const renamed: BlockRename["renamed"] = [];
  const changes: RenameChange[] = [];
  const notes: RenameNote[] = [];
  for (const target of targets) {
    const { pairs, spec: theirs } = target === pageIndex ? { pairs: main, spec: next } : pairsOn(out.pages[target], name, next, shared, main);
    for (const [from, to] of changed(pairs.names)) {
      const index = indexNamed(out.pages[target], from);
      if (index <= 0) continue;
      const result = renameComponent(out, target, index, to);
      if (result.doc === out) throw new BlockError(`${from} can't be called ${to}`);
      out = result.doc;
      renamed.push({ page: out.pages[target].name, from, to });
      changes.push(...result.changes);
      notes.push(...result.notes);
    }
    let there = withRegionNames(out.pages[target], pairs.regions);
    if (theirs) {
      const current = readPageBlocks(there);
      there = writePageBlocks(there, { record: current.record, blocks: current.blocks.map((block) => (block.name === name ? theirs : block)) });
    }
    out = replacePage(out, target, there);
  }
  if (layout) {
    const to = (old: string) => main.names.get(old) ?? old;
    const vary = layout.vary && Object.fromEntries(Object.entries(layout.vary).map(([key, list]) => [to(key), list]));
    const project = readProjectBlocks(out);
    out = writeProjectBlocks(out, {
      theme: project.theme,
      layouts: project.layouts.map((entry) => (entry.name === layout.name ? { ...entry, shared: entry.shared.map(to), ...(vary ? { vary } : {}) } : entry)),
    });
  }
  if (settle) {
    // The blink's code names the parts it fades; it was rewritten with the rest. Written again only if it was the blocks' own.
    for (const target of targets) if (blinked.get(target) === "ok") out = regenerateBlink(out, target, ctx);
    // A block that was in step stays in step: its generated code is the block's to write.
    if ((stood === "ok" || stood === "pending") && checkBlock(out, pageIndex, next.name, ctx)?.state === "detached") {
      out = updateBlock(out, pageIndex, next.name, (now) => now, ctx, { force: true });
    }
  }
  return { doc: out, name: next.name, renamed, changes, notes };
}

/**
 * Rename a block. Throws `BlockError` with the reason when the name can't be
 * used (ask `blockRenameProblem` first). Ids don't move.
 */
export function renameBlock(doc: Doc, pageIndex: number, name: string, newName: string, ctx: BlockContext): BlockRename {
  const page = doc.pages[pageIndex];
  const spec = page && readPageBlocks(page).blocks.find((block) => block.name === name);
  if (!page || !spec) throw new BlockError(`the page has no block called ${name}`);
  if (newName === name) return { doc, name, renamed: [], changes: [], notes: [] };
  return respecify(doc, pageIndex, name, respecified(spec, newName), ctx);
}

/**
 * The name a single block gets as a repeater, and the number its one copy
 * has: `btn3` is copy 3 of `btn%d` (nothing is renamed); `save` becomes copy 0
 * of `save%d`, so its component is renamed `save0`.
 */
export function repeaterName(name: string): { pattern: string; start: number } {
  const digits = /(\d+)$/.exec(name)?.[1];
  if (digits !== undefined && digits.length < name.length && String(Number(digits)) === digits) {
    return { pattern: `${name.slice(0, -digits.length)}%d`, start: Number(digits) };
  }
  return { pattern: `${name}%d`, start: 0 };
}

/**
 * Turn a single block the editor draws into a repeater with one copy, which
 * is the block as it was. More copies are then a matter of the count
 * (`updateBlock`): they are appended, numbered on from this one. Throws
 * `BlockError` if a part has a name that can't be numbered.
 */
export function toRepeater(doc: Doc, pageIndex: number, name: string, ctx: BlockContext): BlockRename {
  const page = doc.pages[pageIndex];
  const spec = page && readPageBlocks(page).blocks.find((block) => block.name === name);
  if (!page || !spec) throw new BlockError(`the page has no block called ${name}`);
  if (spec.repeat) throw new BlockError(`${name} is repeated already`);
  if (!isDrawn(spec)) {
    throw new BlockError("only a block the editor draws can be given copies; components of your own become a repeater when they are adopted together");
  }
  const { pattern, start } = repeaterName(name);
  const first = instancesOf(spec)[0];
  const rect = first ? blockRect(first, page) : null;
  const gap = 4;
  // As many to a row as fit beside the first one.
  const room = rect ? Math.floor((rectOf(page.components[0]).w - rect.x + gap) / (rect.w + gap)) : 4;
  const repeat: Repeat = { count: 1, cols: Math.max(1, Math.min(16, room)), gapX: gap, gapY: gap, ...(start > 0 ? { start } : {}) };
  const next = respecified(spec, pattern, repeat);
  for (const part of [...Object.values(next.parts), next.behaviours?.longPress?.timer, next.behaviours?.repeat?.timer]) {
    if (part !== undefined && !isPattern(part)) {
      throw new BlockError(`${part} has a name of its own, so its copies can't be numbered; rename the block first`);
    }
  }
  return respecify(doc, pageIndex, name, next, ctx);
}

/**
 * Turn a repeater with one copy back into a single block, named as that copy
 * is (`btn%d` from 3 is `btn3`): nothing is renamed. With more copies it
 * throws: the others would have to be deleted, which is the count's job.
 */
export function toSingle(doc: Doc, pageIndex: number, name: string, ctx: BlockContext): BlockRename {
  const page = doc.pages[pageIndex];
  const spec = page && readPageBlocks(page).blocks.find((block) => block.name === name);
  if (!page || !spec) throw new BlockError(`the page has no block called ${name}`);
  if (!spec.repeat) throw new BlockError(`${name} is a single block already`);
  const copies = instancesOf(spec);
  if (copies.length !== 1) throw new BlockError("set the number of copies to 1 first: a single block is one copy, and the others would have to be deleted");
  const only = copies[0];
  const next: BlockSpec = { ...spec, name: only.name, parts: { ...only.parts } };
  delete next.repeat;
  const { longPress, repeat: held } = spec.behaviours ?? {};
  if (spec.behaviours) {
    next.behaviours = {
      ...spec.behaviours,
      ...(longPress ? { longPress: { ...longPress, timer: instanceName(longPress.timer, only) } } : {}),
      ...(held ? { repeat: { ...held, timer: instanceName(held.timer, only) } } : {}),
    };
  }
  return respecify(doc, pageIndex, name, next, ctx);
}

/** A line of the firmware that names a part of a block, and what it has to say once the part is renamed. */
export type FirmwareNaming = {
  /** Where the firmware sends it: "ui.cpp:27". */
  at: string;
  /** What it sends today (`loop%d.txt="%s"`) and what it has to send after (`slot%d.txt="%s"`). */
  sends: string;
  becomes: string;
};

/**
 * The firmware lines that address a block's parts by a name the rename
 * changes. Touches are not among them: they are reported by id, and ids stay.
 * Empty without the firmware's sources.
 */
export function firmwareNamings(doc: Doc, pageIndex: number, name: string, next: BlockSpec | string, firmware?: FirmwareInfo | null): FirmwareNaming[] {
  const page = doc.pages[pageIndex];
  const spec = page && readPageBlocks(page).blocks.find((block) => block.name === name);
  if (!page || !spec || !firmware?.available) return [];
  const after = typeof next === "string" ? respecified(spec, next) : next;
  const pairs = pairsOf(spec, after);
  // By pattern too: the firmware writes `loop%d`, not `loop3`.
  const targets = new Map(pairs.names);
  for (const role of Object.keys(spec.parts)) if (after.parts[role] !== undefined) targets.set(spec.parts[role], after.parts[role]);
  const lines = (pageInterface(doc, pageIndex, firmware)?.lines ?? []).filter((line) => line.block === name && line.what !== "touch" && line.what !== "blink");
  const head = (text: string | undefined) => text?.split("=")[0];
  const out: FirmwareNaming[] = [];
  for (const command of firmware.commands) {
    if (command.kind !== "set" || !command.target) continue;
    const to = targets.get(command.target);
    if (to === undefined || to === command.target) continue;
    if (!lines.some((line) => head(line.pattern) === head(command.format) || head(line.command) === head(command.format))) continue;
    const at = `${command.at.file}:${command.at.line}`;
    if (out.some((entry) => entry.at === at && entry.sends === command.format)) continue;
    out.push({ at, sends: command.format, becomes: to + command.format.slice(command.target.length) });
  }
  return out;
}
