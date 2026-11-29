// How blocks are stored: comment lines in event code.
//
//     //@block NAME KIND {json}      a block of a page
//     //@page {json}                 what the page remembers beside its blocks
//     //@theme {json}                the project's theme
//     //@layout NAME {json}          pages that share components
//     //@+ more json                 continues the line before it
//
// Page lines sit at the top of the page's first event (Preinitialize), project
// lines at the top of the startup script. They are ordinary comments: the
// official editor keeps them and the compiled .tft is the same with and
// without them (both checked in the editor, see blocks/README.md).
//
// The rules, exactly:
//
// * A marker line starts with `//@block `, `//@page `, `//@theme ` or
//   `//@layout ` after any indentation, and holds its words and then JSON
//   starting at the first `{`. Lines that follow and start with `//@+` continue
//   the JSON: the text after `//@+ ` is appended as it is.
// * No line is longer than 200 characters. A line never ends in a space and a
//   continuation never starts with one, because the official editor trims
//   lines. The JSON is ASCII only (other characters as \uXXXX), has sorted keys
//   and no spaces between tokens, so writing the same data always gives the
//   same lines.
// * Reading finds marker lines anywhere in the event. Writing leaves the code
//   untouched if the lines already say the same; otherwise it removes the old
//   marker lines and puts the new ones at the top. Every other line is kept
//   byte for byte.
// * A marker line that can't be read (damaged JSON, missing name) is reported
//   and left exactly where it is.
//
// Generated code that the editor owns sits between two more comment lines:
//
//     //@gen NAME
//     ...
//     //@/gen
//
// Everything between is rewritten by the editor; everything outside is the
// user's. `//@/gen` is not `//@end`, which closes `//@shared`.
//
// Pure, so it runs under Node for the tests.

import type { DisplayPage } from "../api";
import type { Doc } from "../document";
import type { Theme } from "./art/types";
import {
  BLOCK_ARTS,
  BlockArt,
  BlockKind,
  BlockSpec,
  Layout,
  MarkerProblem,
  PageBlocks,
  PageRecord,
  ProjectBlocks,
} from "./types";

export const LINE_LIMIT = 200;

const CONTINUE = "//@+";

type Tag = "block" | "page" | "theme" | "layout";

const PAGE_TAGS: Tag[] = ["block", "page"];
const PROJECT_TAGS: Tag[] = ["theme", "layout"];

const MARKER = /^\/\/@(block|page|theme|layout)(?=\s|$)/;

/** A block name: a component name, or a pattern with one %d for a repeater. */
export const BLOCK_NAME = /^[A-Za-z_][A-Za-z0-9_]*(%d[A-Za-z0-9_]*)?$/;

const WORD = /^[A-Za-z0-9_.%-]+$/;

// ---- JSON that is always written the same way ---------------------------------

const sorted = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(sorted);
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value as object).sort()) {
      const item = (value as Record<string, unknown>)[key];
      if (item !== undefined) out[key] = sorted(item);
    }
    return out;
  }
  return value;
};

/** JSON with sorted keys, no spaces and only ASCII: the same data always gives the same text. */
export function stableJson(value: unknown): string {
  return JSON.stringify(sorted(value)).replace(/[\u007f-￿]/g, (ch) =>
    "\\u" + ch.charCodeAt(0).toString(16).padStart(4, "0")
  );
}

/** The value without members that say nothing: undefined, empty objects, empty arrays. */
function compact<T>(value: T): T {
  if (Array.isArray(value)) return value.map(compact) as unknown as T;
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value as object)) {
      if (item === undefined || item === null) continue;
      const kept = compact(item);
      if (kept && typeof kept === "object" && !Array.isArray(kept) && Object.keys(kept).length === 0) continue;
      out[key] = kept;
    }
    return out as T;
  }
  return value;
}

// ---- lines --------------------------------------------------------------------

/** One record as marker lines, none longer than the limit. */
export function markerLines(head: string, json: string): string[] {
  const lines: string[] = [];
  let rest = json;
  let prefix = head + " ";
  for (;;) {
    let take = Math.min(rest.length, LINE_LIMIT - prefix.length);
    // The official editor trims lines: never cut next to a space.
    while (take > 1 && take < rest.length && (rest[take - 1] === " " || rest[take] === " ")) take--;
    lines.push(prefix + rest.slice(0, take));
    rest = rest.slice(take);
    if (rest === "") return lines;
    prefix = CONTINUE + " ";
  }
}

type RawRecord = {
  tag: Tag;
  words: string[];
  value: unknown;
  /** Line indexes, from 0: the marker line and one past its last continuation. */
  start: number;
  end: number;
};

type Parsed = { records: RawRecord[]; problems: MarkerProblem[]; lines: string[] };

function parseMarkers(code: string, tags: Tag[]): Parsed {
  const lines = code.split("\n");
  const records: RawRecord[] = [];
  const problems: MarkerProblem[] = [];
  if (!code.includes("//@")) return { records, problems, lines };
  for (let i = 0; i < lines.length; i++) {
    const text = lines[i].trim();
    const match = MARKER.exec(text);
    if (!match || !tags.includes(match[1] as Tag)) continue;
    const tag = match[1] as Tag;
    let end = i + 1;
    let body = text.slice(match[0].length).trim();
    while (end < lines.length && lines[end].trim().startsWith(CONTINUE)) {
      const more = lines[end].trim().slice(CONTINUE.length);
      body += more.startsWith(" ") ? more.slice(1) : more;
      end++;
    }
    const brace = body.indexOf("{");
    const words = (brace < 0 ? body : body.slice(0, brace)).trim().split(/\s+/).filter(Boolean);
    let value: unknown;
    let problem: string | null = null;
    if (brace < 0) problem = `//@${tag} has no {…} description`;
    else {
      try {
        value = JSON.parse(body.slice(brace));
      } catch {
        problem = `//@${tag} ${words.join(" ")}: its description is damaged and can't be read`;
      }
    }
    if (!problem && (typeof value !== "object" || value === null || Array.isArray(value))) {
      problem = `//@${tag} ${words.join(" ")}: its description is not an object`;
    }
    if (!problem && words.some((word) => !WORD.test(word))) problem = `//@${tag}: a name it can't read`;
    const expected = tag === "block" ? 2 : tag === "layout" ? 1 : 0;
    if (!problem && words.length !== expected) {
      problem =
        tag === "block"
          ? "//@block needs a name and a kind before its description"
          : tag === "layout"
            ? "//@layout needs a name before its description"
            : `//@${tag} takes no name`;
    }
    if (!problem && tag === "block" && !BLOCK_NAME.test(words[0])) {
      problem = `//@block ${words[0]}: not a name a block can have`;
    }
    if (problem) problems.push({ line: i + 1, message: problem });
    else records.push({ tag, words, value, start: i, end });
    i = end - 1;
  }
  return { records, problems, lines };
}

/**
 * The code with its marker records replaced. Untouched if they already say
 * the same; otherwise the old lines go and the new ones are put at the top.
 */
function rewriteMarkers(code: string, tags: Tag[], wanted: string[]): string {
  const { records, lines } = parseMarkers(code, tags);
  const existing: string[] = [];
  const drop = new Set<number>();
  for (const record of records) {
    for (let i = record.start; i < record.end; i++) {
      existing.push(lines[i].trim());
      drop.add(i);
    }
  }
  if (existing.length === wanted.length && existing.every((line, i) => line === wanted[i])) return code;
  const kept = lines.filter((_, index) => !drop.has(index));
  // An event that held nothing but markers is one empty line now.
  const rest = kept.length === 1 && kept[0] === "" && drop.size > 0 ? [] : code === "" ? [] : kept;
  return [...wanted, ...rest].join("\n");
}

// ---- blocks of a page -----------------------------------------------------------

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function specFrom(name: string, kind: string, value: Record<string, unknown>): BlockSpec {
  const parts: Record<string, string> = {};
  if (isRecord(value.parts)) {
    for (const [role, part] of Object.entries(value.parts)) if (typeof part === "string") parts[role] = part;
  }
  const art = BLOCK_ARTS.includes(value.art as BlockArt) ? (value.art as BlockArt) : "wrap";
  // Members this version doesn't know are kept, so a newer editor's data survives.
  return { ...(value as object), name, kind: kind as BlockKind, art, parts } as BlockSpec;
}

/** A spec as it is stored: no empty members, so that equal blocks give equal lines. */
export const normalSpec = (spec: BlockSpec): BlockSpec => ({
  ...compact(spec),
  name: spec.name,
  kind: spec.kind,
  art: spec.art,
  parts: { ...spec.parts },
});

const blockLines = (spec: BlockSpec): string[] => {
  const { name, kind, ...rest } = normalSpec(spec);
  return markerLines(`//@block ${name} ${kind}`, stableJson(rest));
};

const pageRecordLines = (record: PageRecord): string[] => {
  const kept = compact(record);
  return Object.keys(kept).length === 0 ? [] : markerLines("//@page", stableJson(kept));
};

/** The code of the event that holds a page's marker lines: its first event. */
const pageCode = (page: DisplayPage): string | null => page.components[0]?.events[0]?.code ?? null;

const pageCache = new WeakMap<DisplayPage, PageBlocks>();

const EMPTY_PAGE: PageBlocks = { record: {}, blocks: [], problems: [] };

/** The blocks of a page and what else the page remembers. Don't change the result. */
export function readPageBlocks(page: DisplayPage): PageBlocks {
  const cached = pageCache.get(page);
  if (cached) return cached;
  const code = pageCode(page);
  let result = EMPTY_PAGE;
  if (code && code.includes("//@")) {
    const { records, problems } = parseMarkers(code, PAGE_TAGS);
    const blocks: BlockSpec[] = [];
    let record: PageRecord = {};
    const seen = new Set<string>();
    for (const raw of records) {
      if (raw.tag === "page") record = { ...record, ...(raw.value as PageRecord) };
      else if (seen.has(raw.words[0])) {
        problems.push({ line: raw.start + 1, message: `//@block ${raw.words[0]} is there twice; the first one counts` });
      } else {
        seen.add(raw.words[0]);
        blocks.push(specFrom(raw.words[0], raw.words[1], raw.value as Record<string, unknown>));
      }
    }
    result = { record, blocks, problems: problems.sort((a, b) => a.line - b.line) };
  }
  pageCache.set(page, result);
  return result;
}

/**
 * The page with its marker lines saying `blocks` and `record`. Returns the
 * same page object when nothing changes. Lines that could not be read stay.
 */
export function writePageBlocks(
  page: DisplayPage,
  data: { record?: PageRecord; blocks: BlockSpec[] }
): DisplayPage {
  const code = pageCode(page);
  if (code === null) {
    if (data.blocks.length === 0) return page;
    throw new Error(`page ${page.name} has no event to keep blocks in`);
  }
  const wanted = [...pageRecordLines(data.record ?? readPageBlocks(page).record), ...data.blocks.flatMap(blockLines)];
  const next = rewriteMarkers(code, PAGE_TAGS, wanted);
  if (next === code) return page;
  const section = page.components[0].events[0].section;
  return {
    ...page,
    components: page.components.map((component, index) =>
      index === 0
        ? { ...component, events: component.events.map((e) => (e.section === section ? { ...e, code: next } : e)) }
        : component
    ),
  };
}

/** The document with one page's blocks changed by `change`. Same document if nothing changes. */
export function updatePageBlocks(
  doc: Doc,
  pageIndex: number,
  change: (current: PageBlocks) => { record?: PageRecord; blocks: BlockSpec[] }
): Doc {
  const page = doc.pages[pageIndex];
  if (!page) return doc;
  const next = writePageBlocks(page, change(readPageBlocks(page)));
  return next === page ? doc : { ...doc, pages: doc.pages.map((p, i) => (i === pageIndex ? next : p)) };
}

// ---- theme and layouts (startup script) ------------------------------------------

function layoutFrom(name: string, value: Record<string, unknown>): Layout {
  const strings = (list: unknown) => (Array.isArray(list) ? list.filter((x): x is string => typeof x === "string") : []);
  const vary: Record<string, string[]> = {};
  if (isRecord(value.vary)) for (const [key, list] of Object.entries(value.vary)) vary[key] = strings(list);
  return {
    ...(value as object),
    name,
    pages: strings(value.pages),
    shared: strings(value.shared),
    ...(Object.keys(vary).length > 0 ? { vary } : {}),
  } as Layout;
}

const programCache = new Map<string, ProjectBlocks>();

/** The theme and the shared layouts the startup script records. Don't change the result. */
export function readProjectBlocks(doc: Pick<Doc, "program">): ProjectBlocks {
  const cached = programCache.get(doc.program);
  if (cached) return cached;
  const { records, problems } = parseMarkers(doc.program, PROJECT_TAGS);
  let theme: Theme | null = null;
  const layouts: Layout[] = [];
  for (const raw of records) {
    const value = raw.value as Record<string, unknown>;
    if (raw.tag === "theme") {
      if (theme) problems.push({ line: raw.start + 1, message: "//@theme is there twice; the first one counts" });
      else theme = { ...(value as object), name: typeof value.name === "string" ? value.name : "custom" } as Theme;
    } else if (layouts.some((l) => l.name === raw.words[0])) {
      problems.push({ line: raw.start + 1, message: `//@layout ${raw.words[0]} is there twice; the first one counts` });
    } else layouts.push(layoutFrom(raw.words[0], value));
  }
  const result = { theme, layouts, problems };
  if (programCache.size > 16) programCache.clear();
  programCache.set(doc.program, result);
  return result;
}

/** The document with its theme and layouts recorded. Same document if nothing changes. */
export function writeProjectBlocks<D extends Pick<Doc, "program">>(
  doc: D,
  data: { theme: Theme | null; layouts: Layout[] }
): D {
  const wanted = [
    ...(data.theme ? markerLines("//@theme", stableJson(compact(data.theme))) : []),
    ...data.layouts.flatMap((layout) => {
      const { name, ...rest } = layout;
      return markerLines(`//@layout ${name}`, stableJson(compact(rest)));
    }),
  ];
  // The server may hand the script over with either kind of line end.
  const crlf = doc.program.includes("\r\n");
  const program = crlf ? doc.program.replace(/\r\n/g, "\n") : doc.program;
  const next = rewriteMarkers(program, PROJECT_TAGS, wanted);
  if (next === program) return doc;
  return { ...doc, program: crlf ? next.replace(/\n/g, "\r\n") : next };
}

export const themeOf = (doc: Pick<Doc, "program">): Theme | null => readProjectBlocks(doc).theme;

export const setTheme = <D extends Pick<Doc, "program">>(doc: D, theme: Theme | null): D =>
  writeProjectBlocks(doc, { theme, layouts: readProjectBlocks(doc).layouts });

// ---- generated code ---------------------------------------------------------------

const GEN_START = /^\/\/@gen\s+([A-Za-z0-9_][A-Za-z0-9_.%-]*)\s*$/;
const GEN_END = /^\/\/@\/gen(\s.*)?$/;

export type GenRegion = {
  name: string;
  /** Line indexes (from 0) of the two marker lines. */
  start: number;
  end: number;
  /** The lines between, as written. */
  body: string[];
};

/** The generated regions of a piece of code. A start without an end is not a region. */
export function genRegions(code: string): GenRegion[] {
  if (!code.includes("//@gen")) return [];
  const regions: GenRegion[] = [];
  const lines = code.split("\n");
  let open: { name: string; start: number } | null = null;
  lines.forEach((line, index) => {
    const text = line.trim();
    const start = GEN_START.exec(text);
    if (start) open = { name: start[1], start: index };
    else if (open && GEN_END.test(text)) {
      regions.push({ ...open, end: index, body: lines.slice(open.start + 1, index) });
      open = null;
    }
  });
  return regions;
}

/** The lines of one generated region, or null if the code has none of that name. */
export const genBody = (code: string, name: string): string[] | null =>
  genRegions(code).find((region) => region.name === name)?.body ?? null;

/**
 * The code with a generated region holding `body`. An existing region is
 * rewritten in place; a new one goes to the top (below any marker lines) or
 * to the bottom. `body` null removes the region. Other lines are untouched.
 */
export function setGen(code: string, name: string, body: string[] | null, where: "top" | "bottom" = "top"): string {
  const lines = code === "" ? [] : code.split("\n");
  const region = genRegions(code).find((r) => r.name === name);
  if (region) {
    if (body === null) lines.splice(region.start, region.end - region.start + 1);
    else {
      if (region.body.length === body.length && region.body.every((line, i) => line === body[i])) return code;
      lines.splice(region.start + 1, region.end - region.start - 1, ...body);
    }
    return lines.join("\n");
  }
  if (body === null) return code;
  const block = [`//@gen ${name}`, ...body, "//@/gen"];
  if (where === "bottom") return [...lines, ...block].join("\n");
  // Below the marker lines that lead the code, so those stay at the top.
  let at = 0;
  while (at < lines.length && (MARKER.test(lines[at].trim()) || lines[at].trim().startsWith(CONTINUE))) at++;
  lines.splice(at, 0, ...block);
  return lines.join("\n");
}

/** The code without the generated regions whose name passes `match` (marker lines and body). */
export function removeGen(code: string, match: (name: string) => boolean): string {
  const regions = genRegions(code).filter((region) => match(region.name));
  if (regions.length === 0) return code;
  const lines = code.split("\n");
  for (const region of regions.reverse()) lines.splice(region.start, region.end - region.start + 1);
  return lines.join("\n");
}

/** The code with every generated region and every block marker line taken out: what the user wrote. */
export function userCode(code: string): string {
  const drop = new Set<number>();
  for (const region of genRegions(code)) for (let i = region.start; i <= region.end; i++) drop.add(i);
  const lines = code.split("\n");
  lines.forEach((line, index) => {
    const text = line.trim();
    if (MARKER.test(text) || text.startsWith(CONTINUE)) drop.add(index);
  });
  return lines.filter((_, index) => !drop.has(index)).join("\n");
}
