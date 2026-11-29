// Extract to macro: move some lines of an event into a new macro and leave
// `call name` in their place.
//
// A macro is not tied to a page, so the names an event uses freely stop
// resolving there. What the 1.68.2 compiler accepts in a macro (checked):
//
//   loop0.aph=1          no   "Invalid Variables"
//   main.loop0.aph=1     only if loop0 on main has vscope global
//   p[dp].loop0.aph=1    yes  resolved when it runs, on the page being shown
//   vis loop0,0          no   "Invalid Component ID" (also click)
//
// So component names can be qualified in two ways: with the page name
// ("page", for global components) or with p[dp] ("current": whichever page is
// showing when the macro runs, which is what code shared by look-alike pages
// needs). A component used as a bare parameter can't be qualified at all.
//
// Pure, so it runs under Node for the tests.

import { macroNameProblem } from "../codeCheck";
import {
  CodeDoc,
  CodePlace,
  EventPlace,
  getCode,
  indexOfDoc,
  intValue,
  LABEL_LINE,
  objName,
  pageOfPlace,
  setCode,
  setCodes,
} from "./context";
import { referencesIn, significant, spliceLine, statementOf, tokenizeLine } from "./language";
import { COMPONENT_INSTRUCTIONS } from "./reference";
import { parseShared, propagateShared, stripMarkers } from "./shared";
import { TwinGroup } from "./twins";

export type LineRange = { fromLine: number; toLine: number };

export type LocalUse = {
  /** A component of the event's page that the lines use without a page name. */
  name: string;
  /** Lines of the event (from 1) that use it. */
  lines: number[];
  /** Its vscope is global, so page.name compiles in a macro. */
  global: boolean;
  /** Used as a bare parameter (vis name,0): can't be qualified. */
  asParameter: boolean;
};

export type Qualify = "current" | "page" | "none";

export type ExtractAnalysis = {
  /** The lines that would move, from 1, inclusive; blank edges trimmed. */
  range: LineRange;
  /** Those lines without their common indentation. */
  body: string[];
  locals: LocalUse[];
  /** Reasons the lines can't become a macro at all. */
  blockers: string[];
  /** Things that will behave differently in a macro. */
  warnings: string[];
  /** Ways of qualifying that give code the compiler accepts. */
  qualify: Qualify[];
};

const commonIndent = (lines: string[]) => {
  const indents = lines.filter((l) => l.trim() !== "").map((l) => /^\s*/.exec(l)![0].length);
  return indents.length ? Math.min(...indents) : 0;
};

export function analyseExtract(doc: CodeDoc, place: CodePlace, range?: LineRange): ExtractAnalysis {
  const lines = (getCode(doc, place) ?? "").split("\n");
  let from = Math.max(1, range?.fromLine ?? 1);
  let to = Math.min(lines.length, range?.toLine ?? lines.length);
  const trim = () => {
    while (from < to && lines[from - 1].trim() === "") from++;
    while (to > from && lines[to - 1].trim() === "") to--;
  };
  trim();
  // A linked block selected with its marker lines: what moves is its content,
  // so the call stays inside the markers and reaches the other copies.
  const markers: string[] = [];
  for (const block of parseShared(lines.join("\n")).blocks) {
    if (block.start === from - 1 && block.end === to - 1 && block.end > block.start + 1) {
      from++;
      to--;
      trim();
    } else if ((block.start >= from - 1 && block.start <= to - 1) || (block.end >= from - 1 && block.end <= to - 1)) {
      markers.push(block.name);
    }
  }
  const selected = lines.slice(from - 1, to);
  const indent = commonIndent(selected);
  const body = selected.filter((l) => l.trim() !== "").map((l) => l.slice(indent));
  const blockers: string[] = [];
  const warnings: string[] = [];

  if (doc.macros === null) {
    blockers.push("This project was saved by an editor without macros (before 1.68.2).");
  }
  if (body.length === 0 || body.every((l) => statementOf(l) === "")) {
    blockers.push("There is no code to move.");
  }
  for (const name of new Set(markers)) {
    blockers.push(`The lines include a //@shared or //@end line of the linked block ${name}. Select lines inside it, or the block alone.`);
  }

  // Braces must balance inside the selection, without dipping below zero.
  let depth = 0;
  let dipped = false;
  for (const line of selected) {
    for (const token of significant(tokenizeLine(line))) {
      if (token.type !== "punct") continue;
      if (token.text === "{") depth++;
      if (token.text === "}" && --depth < 0) dipped = true;
    }
  }
  if (depth !== 0 || dipped) blockers.push("The lines hold only part of a { } block. Select the whole block.");
  if (statementOf(selected[0] ?? "") === "{") {
    blockers.push("The lines start at the { of a block. Select its if, while or for line too.");
  }
  const following = lines.slice(to).map(statementOf).find((text) => text !== "");
  if (following === "{") {
    blockers.push(`Line ${to} opens a block that stays behind. Select the block too.`);
  }

  // Jumps can't cross the edge of the selection.
  const statements = lines.map(statementOf);
  const inside = (index: number) => index >= from - 1 && index <= to - 1;
  const labelLine = new Map<string, number>();
  statements.forEach((text, index) => {
    const label = LABEL_LINE.exec(text)?.[1];
    if (label !== undefined && !labelLine.has(label)) labelLine.set(label, index);
  });
  statements.forEach((text, index) => {
    const target = /^goto\s+(\S+)$/.exec(text)?.[1];
    if (target === undefined) return;
    const at = labelLine.get(target);
    if (at === undefined || inside(index) === inside(at)) return;
    blockers.push(
      inside(index)
        ? `Line ${index + 1} jumps to ${target}:, which stays behind.`
        : `Line ${index + 1} jumps to ${target}:, which would move away.`
    );
  });
  if (selected.some((l) => statementOf(l) === "return")) {
    warnings.push("return will end the macro only; the event carries on after the call.");
  }

  // Names that only mean something on the event's page.
  const locals = new Map<string, LocalUse>();
  const pageIndex = pageOfPlace(place);
  if (pageIndex !== null) {
    const index = indexOfDoc(doc);
    const here = index.pages[pageIndex];
    selected.forEach((line, offset) => {
      for (const reference of referencesIn(line)) {
        const first = reference.segments[0];
        if (first.indexed || first.name === here.name) continue;
        const component = here.byName.get(first.name);
        if (!component) continue;
        const bare = reference.segments.length === 1;
        // A bare name is a component only as the parameter of vis, click, ...
        if (bare && !(reference.instruction && COMPONENT_INSTRUCTIONS.has(reference.instruction))) continue;
        if (bare && index.globals.has(first.name)) continue;
        const use = locals.get(first.name) ?? {
          name: first.name,
          lines: [],
          global: intValue(component, "vscope") === 1,
          asParameter: false,
        };
        locals.set(first.name, use);
        if (!use.lines.includes(from + offset)) use.lines.push(from + offset);
        if (bare) use.asParameter = true;
      }
    });
  }
  const uses = [...locals.values()];
  for (const use of uses.filter((u) => u.asParameter)) {
    blockers.push(
      `${use.name} is passed as a parameter on line ${use.lines.join(", ")}. A macro can't name a component that way; leave that line out.`
    );
  }
  const qualify: Qualify[] =
    uses.length === 0 ? ["none"] : uses.every((u) => u.global) ? ["current", "page"] : ["current"];
  return { range: { fromLine: from, toLine: to }, body, locals: uses, blockers, warnings, qualify };
}

/** The lines with every component of the event's page qualified. */
export function qualifyLines(doc: CodeDoc, pageIndex: number, lines: string[], how: Qualify): string[] {
  if (how === "none") return lines;
  const here = indexOfDoc(doc).pages[pageIndex];
  const prefix = how === "page" ? `${here.name}.` : "p[dp].";
  return lines.map((line) => {
    const edits = referencesIn(line)
      .filter((r) => {
        const first = r.segments[0];
        return r.segments.length > 1 && !first.indexed && first.name !== here.name && here.byName.has(first.name);
      })
      .map((r) => ({ from: r.from, to: r.from, text: prefix }));
    return edits.length ? spliceLine(line, edits) : line;
  });
}

export type ExtractOptions = {
  /** Name of the new macro. */
  name: string;
  /** Lines to move (from 1, inclusive). The whole event if absent. */
  range?: LineRange;
  /** How to write the page's components in the macro. Default: the first way that compiles. */
  qualify?: Qualify;
};

export type ExtractResult<D> =
  | { ok: true; doc: D; macroIndex: number; analysis: ExtractAnalysis }
  | { ok: false; error: string; analysis: ExtractAnalysis };

/** Move lines of code into a new macro and call it instead. If the lines are
 *  inside a linked block, its other copies get the call too. */
export function extractToMacro<D extends CodeDoc>(
  doc: D,
  place: CodePlace,
  options: ExtractOptions
): ExtractResult<D> {
  const analysis = analyseExtract(doc, place, options.range);
  if (analysis.blockers.length) return { ok: false, error: analysis.blockers[0], analysis };
  const macros = doc.macros ?? [];
  const nameProblem = macroNameProblem(options.name, macros.map((m) => m.name));
  if (nameProblem) return { ok: false, error: nameProblem, analysis };
  const how = options.qualify ?? analysis.qualify[0];
  if (!analysis.qualify.includes(how) && analysis.locals.length > 0) {
    return {
      ok: false,
      error:
        how === "none"
          ? "The macro would use names that only exist on this page."
          : "Some components are local to this page; a macro can't reach them by page name.",
      analysis,
    };
  }
  const pageIndex = pageOfPlace(place);
  const body = pageIndex === null ? analysis.body : qualifyLines(doc, pageIndex, analysis.body, how);

  const lines = (getCode(doc, place) ?? "").split("\n");
  const { fromLine, toLine } = analysis.range;
  const indent = /^\s*/.exec(lines[fromLine - 1])![0];
  lines.splice(fromLine - 1, toLine - fromLine + 1, `${indent}call ${options.name}`);

  const withMacro = { ...doc, macros: [...macros, { name: options.name, code: body.join("\n") }] };
  const replaced = setCode(withMacro, place, lines.join("\n"));
  return { ok: true, doc: propagateShared(withMacro, replaced), macroIndex: macros.length, analysis };
}

/** Turn a group of twins into one macro: the chosen version becomes the
 *  macro (with p[dp]. before the page's components) and every member calls it. */
export function extractTwinsToMacro<D extends CodeDoc>(
  doc: D,
  group: TwinGroup,
  versionIndex: number,
  name: string
): ExtractResult<D> {
  const version = group.versions[versionIndex];
  const source = group.members.find((m) => m.version === versionIndex);
  if (!version || !source) {
    return { ok: false, error: "No such version.", analysis: analyseExtract(doc, group.members[0].place) };
  }
  // Without link markers: the events end up as a single call line.
  const plain = setCode(doc, source.place, stripMarkers(version.code));
  const result = extractToMacro(plain, source.place, { name, qualify: "current" });
  if (!result.ok) return result;
  const call = getCode(result.doc, source.place) ?? `call ${name}`;
  const places: EventPlace[] = group.members.map((m) => m.place);
  return { ...result, doc: setCodes(result.doc, places.map((place) => ({ place, code: call }))) };
}

/** A macro name for code taken from this place that no macro uses yet. */
export function suggestMacroName(doc: CodeDoc, place: CodePlace): string {
  let base = "macro";
  if (place.kind === "event") {
    const component = doc.pages[place.page]?.components[place.component];
    const owner = place.component === 0 ? doc.pages[place.page]?.name : component && objName(component);
    const word = { codesdown: "_dn", codesup: "_up" }[place.section] ?? "";
    base = `${(owner || "macro").replace(/[\s:"=]/g, "_").slice(0, 12 - word.length)}${word}`;
  }
  const taken = new Set((doc.macros ?? []).map((m) => m.name));
  if (!taken.has(base) && !/^\d+$/.test(base)) return base;
  for (let n = 2; ; n++) {
    const candidate = `${base.slice(0, 13 - String(n).length)}${n}`;
    if (!taken.has(candidate)) return candidate;
  }
}
