// Changing code through its actions. Every edit touches only the lines it is
// about: the other lines of the event stay byte for byte what they were.
//
// Pure, so it runs under Node for the tests.

import type { DisplayComponent } from "../api";
import { CodeDoc, CodePlace, EventPlace, getCode, setCode } from "../code/context";
import { propagateShared } from "../code/shared";
import { Action, ActionItem, RELEASE } from "./model";
import { GEN_END, GEN_START, indentOf, isEndRegion, MARKER_LINE, readEvent, statementFor, tailOf } from "./parse";
import { resolvePage } from "./resolve";

const join = (lines: string[]) => lines.join("\n");

/** The code without lines `from`..`to` (from 0, inclusive). */
export function removeLines(code: string, from: number, to = from): string {
  const lines = code.split("\n");
  lines.splice(from, to - from + 1);
  return join(lines);
}

/** An action on `line` that may be changed: not one a block wrote. */
const editable = (model: ReturnType<typeof readEvent>, line: number) =>
  model.items.some((i) => i.kind === "action" && i.line === line && i.generated === null);

/** The code without the action on `line`: that one line goes, nothing else.
 *  Lines a block generated (`//@gen`) are the block's and stay. */
export function removeAction(code: string, line: number): string {
  return editable(readEvent(code), line) ? removeLines(code, line) : code;
}

/** The code with the action on `line` replaced; indentation and comment stay. */
export function replaceAction(code: string, line: number, action: Action): string {
  const model = readEvent(code);
  if (!editable(model, line)) return code;
  const lines = model.lines.slice();
  lines[line] = indentOf(lines[line]) + statementFor(action) + tailOf(lines[line]);
  return join(lines);
}

/**
 * The end of the code for a new line: after the last line that says
 * something, but before a block's closing region (`//@gen NAME.end` …
 * `//@/gen`) when the code ends with one. That region closes the brace a long
 * press wraps the short press in; a line after it would run after a long
 * press too.
 */
function endOf(lines: string[]): number {
  let at = lines.length;
  for (;;) {
    while (at > 0 && lines[at - 1].trim() === "") at--;
    if (at === 0 || !GEN_END.test(lines[at - 1].trim())) return at;
    let start = at - 2;
    while (start >= 0 && !GEN_START.test(lines[start].trim())) start--;
    if (start < 0 || !isEndRegion(GEN_START.exec(lines[start].trim())![1])) return at;
    at = start;
  }
}

/**
 * Where a new action goes. "end" is the end of the event (see `endOf`),
 * except that anything other than a page change is put before a page change
 * that always runs: once the display has left the page, what follows may
 * never run. Marker lines (`//@block …` and its `//@+` continuations) are
 * never parted.
 */
export type InsertWhere = "end" | { before: number } | { after: number };

export function insertAction(code: string, action: Action, where: InsertWhere = "end"): { code: string; line: number } {
  const model = readEvent(code);
  const lines = model.lines.slice();
  let at: number;
  let indent = "";
  if (where !== "end") {
    const near = "before" in where ? where.before : where.after;
    at = Math.max(0, Math.min(lines.length, "before" in where ? near : near + 1));
    indent = lines[near] !== undefined && !MARKER_LINE.test(lines[near].trim()) ? indentOf(lines[near]) : "";
  } else {
    const leaving =
      action.kind === "page"
        ? undefined
        : model.items.find((i): i is ActionItem => i.kind === "action" && i.action.kind === "page" && !i.conditional);
    if (leaving) {
      at = leaving.line;
      // Not into a block's generated lines: before the block.
      if (leaving.generated !== null) {
        while (at > 0 && !GEN_START.test(lines[at].trim())) at--;
      }
      indent = indentOf(lines[at]);
    } else {
      at = endOf(lines);
      const last = [...model.items].reverse().find((i) => !i.conditional && i.generated === null && i.line < at);
      indent = last ? indentOf(lines[last.line]) : "";
    }
  }
  // A marker line and the lines that continue it stay together.
  while (at > 0 && at < lines.length && /^\/\/@\+/.test(lines[at].trim())) at++;
  lines.splice(at, 0, indent + statementFor(action));
  return { code: join(lines), line: at };
}

// ---- in the document ------------------------------------------------------------

/** The document with one block of code replaced, linked copies following as
 *  they do when the code is typed. */
export function applyCode<D extends CodeDoc>(doc: D, place: CodePlace, code: string): D {
  const current = getCode(doc, place);
  if (current === undefined || current === code) return doc;
  return propagateShared(doc, setCode(doc, place, code));
}

export const eventOf = (component: DisplayComponent | undefined, section: string) =>
  component?.events.find((e) => e.section === section);

export type LinkOutcome = {
  doc: CodeDoc;
  place: EventPlace;
  /** Line of the `page` statement, from 0. */
  line: number;
  /** "added": a new line. "retargeted": the event already went to another
   *  page, always; that statement now names this one. "unchanged": it already
   *  went here. */
  outcome: "added" | "retargeted" | "unchanged";
  /** For "retargeted": the statement that was there. */
  was?: string;
};

/**
 * Make touching a component go to a page: `page NAME` in its touch release
 * event (or `section`). Null if the component has no such event or the page
 * does not exist.
 */
export function linkToPage<D extends CodeDoc>(
  doc: D,
  from: { page: number; component: number },
  target: number,
  section: string = RELEASE
): (Omit<LinkOutcome, "doc"> & { doc: D }) | null {
  const component = doc.pages[from.page]?.components[from.component];
  const event = eventOf(component, section);
  const targetPage = doc.pages[target];
  if (!event || !targetPage) return null;
  const place: EventPlace = { kind: "event", page: from.page, component: from.component, section };
  const action: Action = { kind: "page", target: { by: "name", name: targetPage.name } };
  const existing = readEvent(event.code).items.find(
    (i): i is ActionItem => i.kind === "action" && i.action.kind === "page" && !i.conditional && i.generated === null
  );
  if (existing && existing.action.kind === "page") {
    const now = resolvePage(existing.action.target, doc);
    if (now.kind === "page" && now.index === target) return { doc, place, line: existing.line, outcome: "unchanged" };
    return {
      doc: applyCode(doc, place, replaceAction(event.code, existing.line, action)),
      place,
      line: existing.line,
      outcome: "retargeted",
      was: statementFor(existing.action),
    };
  }
  const inserted = insertAction(event.code, action);
  return { doc: applyCode(doc, place, inserted.code), place, line: inserted.line, outcome: "added" };
}

/** The document with attribute values of one component replaced. */
export function setAttributes<D extends CodeDoc>(
  doc: D,
  page: number,
  component: number,
  values: Readonly<Record<string, number | string>>
): D {
  const target = doc.pages[page]?.components[component];
  if (!target) return doc;
  let changed = false;
  const attributes = target.attributes.map((a) => {
    if (!(a.name in values) || a.value === values[a.name]) return a;
    changed = true;
    return { ...a, value: values[a.name] } as typeof a;
  });
  if (!changed) return doc;
  return {
    ...doc,
    pages: doc.pages.map((p, i) =>
      i !== page ? p : { ...p, components: p.components.map((c, j) => (j !== component ? c : { ...c, attributes })) }
    ),
  };
}

/** The document with one action added to an event. */
export function addAction<D extends CodeDoc>(doc: D, place: CodePlace, action: Action, where?: InsertWhere): D {
  const code = getCode(doc, place);
  return code === undefined ? doc : applyCode(doc, place, insertAction(code, action, where).code);
}

/** The document without the action on `line` of an event. */
export function dropAction<D extends CodeDoc>(doc: D, place: CodePlace, line: number): D {
  const code = getCode(doc, place);
  return code === undefined ? doc : applyCode(doc, place, removeAction(code, line));
}

/** The document with the action on `line` of an event replaced. */
export function changeAction<D extends CodeDoc>(doc: D, place: CodePlace, line: number, action: Action): D {
  const code = getCode(doc, place);
  return code === undefined ? doc : applyCode(doc, place, replaceAction(code, line, action));
}
