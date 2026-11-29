// Search and replace across all the code of a project: every event, every
// macro and Program.s. Component names are searched too, so a component can
// be found by name, but they are never replaced here (see rename.ts).
//
// Pure, so it runs under Node for the tests.

import { CodeDoc, CodePlace, getCode, listCode, objName, placeKey, setCodes } from "./context";

export type SearchOptions = {
  query: string;
  /** The query is a JavaScript regular expression, matched within one line. */
  regex?: boolean;
  caseSensitive?: boolean;
  /** Only matches that are not part of a longer name. */
  wholeWord?: boolean;
  /** Also look in component names. Default true. */
  names?: boolean;
};

export type SearchPlace = CodePlace | { kind: "name"; page: number; component: number };

export type SearchMatch = {
  place: SearchPlace;
  /** From 1. 0 for a component name. */
  line: number;
  /** Columns of the match in the line. */
  from: number;
  to: number;
  /** The whole line (or the name). */
  text: string;
  /** For regular expressions: the match and its groups, for $1 in replacements. */
  groups?: string[];
};

export type SearchGroup = {
  place: SearchPlace;
  /** "main › loop0 › touch release", "Macro blink_all", "Program.s", "main › loop0 (name)". */
  title: string;
  matches: SearchMatch[];
};

export type SearchResult = {
  groups: SearchGroup[];
  count: number;
  /** Why the query can't be used, e.g. a broken regular expression. */
  error: string | null;
};

const WORD = /[A-Za-z0-9_\u0080-￿]/;

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function matcher(options: SearchOptions): RegExp | string {
  if (options.query === "") return "Type something to search for.";
  try {
    return new RegExp(
      options.regex ? options.query : escapeRegExp(options.query),
      options.caseSensitive ? "g" : "gi"
    );
  } catch (error) {
    return `Not a valid regular expression: ${(error as Error).message.replace(/^Invalid regular expression: (\/.*\/[a-z]*: )?/, "")}`;
  }
}

function matchesIn(text: string, pattern: RegExp, wholeWord: boolean) {
  const found: { from: number; to: number; groups: string[] }[] = [];
  pattern.lastIndex = 0;
  for (let match = pattern.exec(text); match; match = pattern.exec(text)) {
    if (match[0] === "") {
      pattern.lastIndex++;
      continue;
    }
    const from = match.index;
    const to = from + match[0].length;
    const inWord =
      wholeWord &&
      ((from > 0 && WORD.test(text[from - 1]) && WORD.test(text[from])) ||
        (to < text.length && WORD.test(text[to]) && WORD.test(text[to - 1])));
    if (!inWord) found.push({ from, to, groups: [...match].map((g) => g ?? "") });
  }
  return found;
}

export const searchPlaceKey = (place: SearchPlace): string =>
  place.kind === "name" ? `n/${place.page}/${place.component}` : placeKey(place);

export const matchKey = (match: SearchMatch): string =>
  `${searchPlaceKey(match.place)}:${match.line}:${match.from}`;

export function searchProject(doc: CodeDoc, options: SearchOptions): SearchResult {
  const pattern = matcher(options);
  if (typeof pattern === "string") return { groups: [], count: 0, error: options.query ? pattern : null };
  const groups: SearchGroup[] = [];
  let count = 0;
  const wholeWord = options.wholeWord ?? false;

  if (options.names ?? true) {
    doc.pages.forEach((page, p) => {
      page.components.forEach((component, c) => {
        const name = c === 0 ? page.name : objName(component);
        const found = matchesIn(name, pattern, wholeWord);
        if (found.length === 0) return;
        const place: SearchPlace = { kind: "name", page: p, component: c };
        groups.push({
          place,
          title: c === 0 ? `${page.name} (page name)` : `${page.name} › ${name} (name)`,
          matches: found.map((m) => ({ place, line: 0, text: name, ...m })),
        });
        count += found.length;
      });
    });
  }
  for (const unit of listCode(doc)) {
    if (unit.code === "") continue;
    const matches: SearchMatch[] = [];
    unit.code.split("\n").forEach((text, index) => {
      for (const m of matchesIn(text, pattern, wholeWord)) {
        matches.push({ place: unit.place, line: index + 1, text, ...m });
      }
    });
    if (matches.length) {
      groups.push({ place: unit.place, title: unit.title, matches });
      count += matches.length;
    }
  }
  return { groups, count, error: null };
}

/** The replacement for one match: $1..$9 and $& are filled in for regular
 *  expressions, and taken literally otherwise. */
export function expandReplacement(replacement: string, match: SearchMatch, regex: boolean): string {
  if (!regex || !match.groups) return replacement;
  const groups = match.groups;
  return replacement.replace(/\$([$&]|\d)/g, (whole, key: string) => {
    if (key === "$") return "$";
    if (key === "&") return groups[0];
    return groups[Number(key)] ?? whole;
  });
}

export type ReplaceChange = { place: CodePlace; title: string; line: number; before: string; after: string };

export type ReplaceResult<D> = {
  doc: D;
  /** Matches replaced. */
  count: number;
  /** One per changed line. */
  changes: ReplaceChange[];
};

/** Replace matches in code. `only` picks which matches (default: all).
 *  Component names are never changed. Returns the same document if nothing matched. */
export function replaceInProject<D extends CodeDoc>(
  doc: D,
  options: SearchOptions,
  replacement: string,
  only?: (match: SearchMatch) => boolean
): ReplaceResult<D> {
  const result = searchProject(doc, { ...options, names: false });
  const edits: { place: CodePlace; code: string }[] = [];
  const changes: ReplaceChange[] = [];
  let count = 0;
  for (const group of result.groups) {
    const place = group.place as CodePlace;
    const chosen = group.matches.filter((m) => !only || only(m));
    if (chosen.length === 0) continue;
    const lines = codeLines(doc, place);
    const byLine = new Map<number, SearchMatch[]>();
    for (const match of chosen) {
      byLine.set(match.line, [...(byLine.get(match.line) ?? []), match]);
    }
    for (const [line, matches] of byLine) {
      const before = lines[line - 1];
      let after = before;
      for (const match of [...matches].sort((a, b) => b.from - a.from)) {
        after = after.slice(0, match.from) + expandReplacement(replacement, match, options.regex ?? false) + after.slice(match.to);
        count++;
      }
      if (after !== before) {
        lines[line - 1] = after;
        changes.push({ place, title: group.title, line, before, after });
      }
    }
    edits.push({ place, code: lines.join("\n") });
  }
  return { doc: changes.length ? setCodes(doc, edits) : doc, count: changes.length ? count : 0, changes };
}

const codeLines = (doc: CodeDoc, place: CodePlace): string[] =>
  (getCode(doc, place) ?? "").split("\n");
