// Linked code: blocks of code that our editor keeps identical everywhere.
//
// The official editor has no way to share an event handler between pages, and
// macros can't use page-local names. So duplicated code stays duplicated in the
// file, and the link lives in two comment lines around each copy:
//
//     //@shared NAME
//     ...the shared lines...
//     //@end
//
// The rules, exactly:
//
// * A start marker is a line that holds nothing but `//@shared NAME` (spaces
//   around it are fine). NAME is letters, digits, `_`, `.` or `-`, starting
//   with a letter, digit or `_`. An end marker is a line that holds nothing but
//   `//@end` (anything after `//@end ` is ignored).
// * A block runs from a start marker to the next end marker in the same event,
//   macro or Program.s. Blocks do not nest. A start marker without an end, an
//   end without a start, and a start inside an open block are reported as
//   problems, and a start that is never closed links nothing.
// * All blocks with the same NAME, anywhere in the project, are copies of each
//   other. A block may be a whole event or a part of one, and an event may
//   hold several blocks.
// * Two copies are "the same" when their lines are equal after trimming each
//   line and dropping blank lines. (Nextion Editor drops blank lines and
//   re-indents, so those differences never count.)
// * `propagateShared(before, after)` is run by the shell on every code edit.
//   If the copies of a NAME were all the same before the edit and exactly one
//   new version appears among the copies that existed before, that version is
//   written to every copy that still has the old one. In every other case
//   (copies already differed, two were edited at once, a copy was just
//   created by typing the markers) nothing is changed: the block is reported
//   as "differs" until the user picks a version (`resolveShared`).
// * Each copy keeps its own indentation: the body is stored relative to the
//   indentation of its start marker.
// * Because the markers are comments, they are stored in the .HMI file, the
//   compiler ignores them, and Nextion Editor keeps them. Editing one copy in
//   Nextion Editor just makes the copies differ, which shows on the next load.
//
// Pure, so it runs under Node for the tests.

import {
  CodeDoc,
  CodePlace,
  getCode,
  listCode,
  placeKey,
  setCodes,
} from "./context";
import { SHARED_END, SHARED_START } from "./language";

export type SharedBlock = {
  name: string;
  /** Line indexes (from 0) of the two marker lines. */
  start: number;
  end: number;
  /** The lines between the markers, as written. */
  body: string[];
  /** Indentation of the start marker. */
  indent: string;
};

export type SharedProblem = { line: number; message: string };

export function parseShared(code: string): { blocks: SharedBlock[]; problems: SharedProblem[] } {
  const blocks: SharedBlock[] = [];
  const problems: SharedProblem[] = [];
  if (!code.includes("//@")) return { blocks, problems };
  const lines = code.split("\n");
  let open: { name: string; start: number; indent: string } | null = null;
  lines.forEach((line, index) => {
    const text = line.trim();
    const start = SHARED_START.exec(text);
    if (start) {
      if (open) {
        problems.push({
          line: open.start + 1,
          message: `//@shared ${open.name} has no //@end before the next //@shared`,
        });
      }
      open = { name: start[1], start: index, indent: /^\s*/.exec(line)![0] };
    } else if (SHARED_END.test(text)) {
      if (!open) {
        problems.push({ line: index + 1, message: "//@end without a //@shared line before it" });
      } else {
        blocks.push({ ...open, end: index, body: lines.slice(open.start + 1, index) });
        open = null;
      }
    }
  });
  const unclosed = open as { name: string; start: number } | null;
  if (unclosed) {
    problems.push({ line: unclosed.start + 1, message: `//@shared ${unclosed.name} has no //@end` });
  }
  return { blocks, problems };
}

/** Lines as they are compared: trimmed, blank lines dropped. */
export const normalLines = (lines: string[]): string[] =>
  lines.map((line) => line.trim()).filter((line) => line !== "");

export const normalCode = (code: string): string => normalLines(code.split("\n")).join("\n");

const dedent = (lines: string[], indent: string) =>
  lines.map((line) => (line.startsWith(indent) ? line.slice(indent.length) : line.trimStart()));

export type SharedCopy = {
  place: CodePlace;
  title: string;
  /** Which block of this name in its place, from 0. */
  ordinal: number;
  block: SharedBlock;
  normal: string;
};

export type SharedVersion = {
  normal: string;
  /** The body without the marker's indentation. */
  body: string[];
  /** Indexes into the group's copies. */
  copies: number[];
};

export type SharedGroup = {
  name: string;
  copies: SharedCopy[];
  /** Distinct bodies, the most common first. */
  versions: SharedVersion[];
  inSync: boolean;
};

const groupCache = new WeakMap<CodeDoc, SharedGroup[]>();

/** Every shared block in the project, grouped by name, in order of first appearance. */
export function sharedGroups(doc: CodeDoc): SharedGroup[] {
  const cached = groupCache.get(doc);
  if (cached) return cached;
  const byName = new Map<string, SharedGroup>();
  for (const unit of listCode(doc)) {
    if (!unit.code.includes("//@shared")) continue;
    const seen = new Map<string, number>();
    for (const block of parseShared(unit.code).blocks) {
      const ordinal = seen.get(block.name) ?? 0;
      seen.set(block.name, ordinal + 1);
      const group = byName.get(block.name) ?? { name: block.name, copies: [], versions: [], inSync: true };
      byName.set(block.name, group);
      group.copies.push({
        place: unit.place,
        title: unit.title,
        ordinal,
        block,
        normal: normalLines(block.body).join("\n"),
      });
    }
  }
  const groups = [...byName.values()];
  for (const group of groups) {
    const versions = new Map<string, SharedVersion>();
    group.copies.forEach((copy, index) => {
      const version = versions.get(copy.normal) ?? {
        normal: copy.normal,
        body: dedent(copy.block.body, copy.block.indent),
        copies: [],
      };
      versions.set(copy.normal, version);
      version.copies.push(index);
    });
    group.versions = [...versions.values()].sort((a, b) => b.copies.length - a.copies.length);
    group.inSync = group.versions.length <= 1;
  }
  groupCache.set(doc, groups);
  return groups;
}

export const sharedNames = (doc: CodeDoc): string[] => sharedGroups(doc).map((g) => g.name);

const copyKey = (copy: SharedCopy) => `${placeKey(copy.place)}#${copy.ordinal}`;

/** Write one body (lines without marker indentation) to some copies of a group. */
function writeBody<D extends CodeDoc>(doc: D, copies: SharedCopy[], body: string[]): D {
  const byPlace = new Map<string, SharedCopy[]>();
  for (const copy of copies) {
    const list = byPlace.get(placeKey(copy.place)) ?? [];
    byPlace.set(placeKey(copy.place), list);
    list.push(copy);
  }
  const edits: { place: CodePlace; code: string }[] = [];
  for (const list of byPlace.values()) {
    const place = list[0].place;
    const lines = (getCode(doc, place) ?? "").split("\n");
    // From the bottom up, so the line numbers of earlier blocks stay right.
    for (const copy of [...list].sort((a, b) => b.block.start - a.block.start)) {
      const { start, end, indent } = copy.block;
      lines.splice(start + 1, end - start - 1, ...body.map((line) => (line ? indent + line : line)));
    }
    edits.push({ place, code: lines.join("\n") });
  }
  return setCodes(doc, edits);
}

/** Carry an edit made inside one copy of a shared block over to its other
 *  copies. Call with the document before and after every code edit; returns
 *  `after` itself when there is nothing to carry over. */
export function propagateShared<D extends CodeDoc>(before: CodeDoc, after: D): D {
  if (before === after) return after;
  const groups = sharedGroups(after);
  if (groups.every((g) => g.inSync)) return after;
  const previous = new Map(sharedGroups(before).map((g) => [g.name, g]));
  let result = after;
  for (const group of groups) {
    const was = previous.get(group.name);
    if (group.inSync || !was || !was.inSync) continue;
    const old = was.versions[0].normal;
    const existed = new Set(was.copies.map(copyKey));
    const edited = new Map<string, SharedCopy>();
    for (const copy of group.copies) {
      if (copy.normal !== old && existed.has(copyKey(copy)) && !edited.has(copy.normal)) {
        edited.set(copy.normal, copy);
      }
    }
    if (edited.size !== 1) continue;
    const [winner] = edited.values();
    // Copies that are new and differ are left for the user to resolve.
    const stale = group.copies.filter((copy) => copy.normal === old);
    result = writeBody(result, stale, dedent(winner.block.body, winner.block.indent));
  }
  return result;
}

/** What `propagateShared` carried over, for telling the user: the blocks it
 *  rewrote and how many other copies of each. `typed` is the document it was
 *  given, `result` the one it returned. */
export function propagatedBlocks(typed: CodeDoc, result: CodeDoc): { name: string; copies: number }[] {
  if (typed === result) return [];
  const now = new Map(sharedGroups(result).map((g) => [g.name, g]));
  const out: { name: string; copies: number }[] = [];
  for (const group of sharedGroups(typed)) {
    const after = now.get(group.name);
    if (group.inSync || !after) continue;
    const copies = group.copies.filter((copy, index) => after.copies[index]?.normal !== copy.normal).length;
    if (copies > 0) out.push({ name: group.name, copies });
  }
  return out;
}

/** Make every copy of a shared block equal to one of its versions. */
export function resolveShared<D extends CodeDoc>(doc: D, name: string, versionIndex: number): D {
  const group = sharedGroups(doc).find((g) => g.name === name);
  const version = group?.versions[versionIndex];
  if (!group || !version) return doc;
  const others = group.copies.filter((copy) => copy.normal !== version.normal);
  return writeBody(doc, others, version.body);
}

/** Why a shared block can't have this name, or null if it can. */
export function sharedNameProblem(name: string): string | null {
  if (name === "") return "A linked block needs a name.";
  if (name.length > 24) return "At most 24 characters.";
  if (!/^[A-Za-z0-9_][A-Za-z0-9_.-]*$/.test(name)) return "Letters, digits, _ . and - only.";
  return null;
}

/** The name of the shared block that is the whole of this code, if it is one. */
export function wholeShared(code: string): string | null {
  const lines = code.split("\n").filter((line) => line.trim() !== "");
  if (lines.length < 2) return null;
  const start = SHARED_START.exec(lines[0].trim());
  if (!start || !SHARED_END.test(lines[lines.length - 1].trim())) return null;
  const { blocks } = parseShared(code);
  return blocks.length === 1 ? start[1] : null;
}

/** Code without the marker lines of some (or all) shared blocks. */
export function stripMarkers(code: string, name?: string): string {
  const drop = new Set<number>();
  for (const block of parseShared(code).blocks) {
    if (name === undefined || block.name === name) {
      drop.add(block.start);
      drop.add(block.end);
    }
  }
  if (drop.size === 0) return code;
  return code.split("\n").filter((_, index) => !drop.has(index)).join("\n");
}

/** Give several places the same code, wrapped as one shared block. */
export function linkPlaces<D extends CodeDoc>(
  doc: D,
  places: CodePlace[],
  name: string,
  code: string
): D {
  const body = stripMarkers(code).split("\n").filter((line) => line.trim() !== "");
  const linked = [`//@shared ${name}`, ...body, "//@end"].join("\n");
  return setCodes(doc, places.map((place) => ({ place, code: linked })));
}

/** Remove the markers of a shared block, everywhere or in some places. The
 *  code stays; it is just no longer kept the same. */
export function unlinkShared<D extends CodeDoc>(doc: D, name: string, places?: CodePlace[]): D {
  const group = sharedGroups(doc).find((g) => g.name === name);
  if (!group) return doc;
  const only = places && new Set(places.map(placeKey));
  const edits = new Map<string, { place: CodePlace; code: string }>();
  for (const copy of group.copies) {
    const key = placeKey(copy.place);
    if ((only && !only.has(key)) || edits.has(key)) continue;
    edits.set(key, { place: copy.place, code: stripMarkers(getCode(doc, copy.place) ?? "", name) });
  }
  return setCodes(doc, [...edits.values()]);
}
