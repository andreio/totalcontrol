// The document as the code tools see it: where code lives, how to read and
// replace it, and a per-document index of names.
//
// Pure (type-only imports), so it runs under Node for the tests.

import type { DisplayComponent, DisplayPage, Macro } from "../api";
import { declaredGlobals, statementOf } from "./language";

/** A statement that is a label: NAME: */
export const LABEL_LINE = /^([^\s:="(){}.,]+):$/;

/** The editable document. The shell's `Doc` has this shape; extra fields are kept. */
export type CodeDoc = {
  pages: DisplayPage[];
  program: string;
  macros: Macro[] | null;
};

/** What a code editor may know about its surroundings. */
export type CodeContext = {
  doc: CodeDoc;
  /** Index of the page the code belongs to; null for macros and Program.s. */
  pageIndex: number | null;
};

export type EventPlace = { kind: "event"; page: number; component: number; section: string };
export type MacroPlace = { kind: "macro"; macro: number };
export type ProgramPlace = { kind: "program" };
/** One block of code in the project. */
export type CodePlace = EventPlace | MacroPlace | ProgramPlace;

export const placeKey = (place: CodePlace): string =>
  place.kind === "event"
    ? `e/${place.page}/${place.component}/${place.section}`
    : place.kind === "macro"
      ? `m/${place.macro}`
      : "p";

export const samePlace = (a: CodePlace, b: CodePlace) => placeKey(a) === placeKey(b);

/** The page whose names the code at `place` can use unqualified. */
export const pageOfPlace = (place: CodePlace): number | null =>
  place.kind === "event" ? place.page : null;

export const objName = (component: DisplayComponent): string => {
  const attribute = component.attributes.find((a) => a.name === "objname");
  return attribute?.kind === "text" ? attribute.value : "";
};

export const intValue = (component: DisplayComponent, name: string): number | undefined => {
  const attribute = component.attributes.find((a) => a.name === name);
  return attribute?.kind === "int" ? attribute.value : undefined;
};

export type CodeUnit = {
  place: CodePlace;
  code: string;
  /** "main › loop0 › touch release", "Macro blink_all", "Program.s". */
  title: string;
};

export function placeTitle(doc: CodeDoc, place: CodePlace): string {
  if (place.kind === "program") return "Program.s";
  if (place.kind === "macro") return `Macro ${doc.macros?.[place.macro]?.name ?? "?"}`;
  const page = doc.pages[place.page];
  const component = page?.components[place.component];
  const event = component?.events.find((e) => e.section === place.section);
  const owner = place.component === 0 ? "page" : component ? objName(component) : "?";
  return `${page?.name ?? "?"} › ${owner} › ${event?.label ?? place.section}`;
}

/** Every block of code in the project, empty ones included, in a stable order. */
export function listCode(doc: CodeDoc): CodeUnit[] {
  const units: CodeUnit[] = [{ place: { kind: "program" }, code: doc.program, title: "Program.s" }];
  (doc.macros ?? []).forEach((macro, index) => {
    units.push({ place: { kind: "macro", macro: index }, code: macro.code, title: `Macro ${macro.name}` });
  });
  doc.pages.forEach((page, p) => {
    page.components.forEach((component, c) => {
      for (const event of component.events) {
        const place: EventPlace = { kind: "event", page: p, component: c, section: event.section };
        units.push({ place, code: event.code, title: placeTitle(doc, place) });
      }
    });
  });
  return units;
}

export function getCode(doc: CodeDoc, place: CodePlace): string | undefined {
  if (place.kind === "program") return doc.program;
  if (place.kind === "macro") return doc.macros?.[place.macro]?.code;
  return doc.pages[place.page]?.components[place.component]?.events.find(
    (e) => e.section === place.section
  )?.code;
}

/** A copy of the document with some blocks of code replaced. Untouched pages,
 *  components and events keep their identity. */
export function setCodes<D extends CodeDoc>(doc: D, edits: { place: CodePlace; code: string }[]): D {
  if (edits.length === 0) return doc;
  let program = doc.program;
  const macroEdits = new Map<number, string>();
  const eventEdits = new Map<number, Map<number, Map<string, string>>>();
  for (const { place, code } of edits) {
    if (place.kind === "program") program = code;
    else if (place.kind === "macro") macroEdits.set(place.macro, code);
    else {
      const page = eventEdits.get(place.page) ?? new Map<number, Map<string, string>>();
      eventEdits.set(place.page, page);
      const component = page.get(place.component) ?? new Map<string, string>();
      page.set(place.component, component);
      component.set(place.section, code);
    }
  }
  const macros =
    macroEdits.size && doc.macros
      ? doc.macros.map((m, i) => (macroEdits.has(i) ? { ...m, code: macroEdits.get(i)! } : m))
      : doc.macros;
  const pages = eventEdits.size
    ? doc.pages.map((page, p) => {
        const pageEdits = eventEdits.get(p);
        if (!pageEdits) return page;
        return {
          ...page,
          components: page.components.map((component, c) => {
            const sections = pageEdits.get(c);
            if (!sections) return component;
            return {
              ...component,
              events: component.events.map((e) =>
                sections.has(e.section) ? { ...e, code: sections.get(e.section)! } : e
              ),
            };
          }),
        };
      })
    : doc.pages;
  return { ...doc, program, macros, pages };
}

export const setCode = <D extends CodeDoc>(doc: D, place: CodePlace, code: string): D =>
  setCodes(doc, [{ place, code }]);

// ---- Names -------------------------------------------------------------------

export type PageNames = {
  name: string;
  /** Components by objname; the page itself is under its own name. */
  byName: Map<string, DisplayComponent>;
  indexByName: Map<string, number>;
};

export type DocIndex = {
  pages: PageNames[];
  pageByName: Map<string, number>;
  /** Names declared with `int` in Program.s. */
  globals: Set<string>;
  macroNames: Set<string>;
};

const indexes = new WeakMap<CodeDoc, DocIndex>();

/** Names in the document. Computed once per document object. */
export function indexOfDoc(doc: CodeDoc): DocIndex {
  const cached = indexes.get(doc);
  if (cached) return cached;
  const pages = doc.pages.map((page): PageNames => {
    const byName = new Map<string, DisplayComponent>();
    const indexByName = new Map<string, number>();
    page.components.forEach((component, index) => {
      const name = index === 0 ? page.name : objName(component);
      if (name && !byName.has(name)) {
        byName.set(name, component);
        indexByName.set(name, index);
      }
    });
    return { name: page.name, byName, indexByName };
  });
  const pageByName = new Map<string, number>();
  pages.forEach((page, index) => {
    if (!pageByName.has(page.name)) pageByName.set(page.name, index);
  });
  const index: DocIndex = {
    pages,
    pageByName,
    globals: declaredGlobals(doc.program),
    macroNames: new Set((doc.macros ?? []).map((m) => m.name)),
  };
  indexes.set(doc, index);
  return index;
}

/** The labels defined in a block of code, in order. */
export function labelsIn(code: string): string[] {
  const labels: string[] = [];
  for (const line of code.split("\n")) {
    const match = LABEL_LINE.exec(statementOf(line));
    if (match && !labels.includes(match[1])) labels.push(match[1]);
  }
  return labels;
}
