// Rename a component (or a page) and update the code that refers to it.
//
// What is rewritten, and only this:
//   on the component's own page   old.attr          -> new.attr
//                                 vis old,0  (ref, click, vis, tsw, move,
//                                 setlayer, cfgpio parameters)
//   anywhere                      page.old.attr     -> page.new.attr
//                                 p[N].old.attr     -> p[N].new.attr, N the page's number
// For a page:                     old.comp.attr, old.attr -> new...   and   page old -> page new
//
// Comments and text constants are never touched. Uses that can't be judged
// (p[dp].old..., a bare name outside those instructions) are left alone and
// listed as notes for the user to look at.
//
// Pure, so it runs under Node for the tests.

import type { DisplayComponent } from "../api";
import { CodeDoc, CodePlace, indexOfDoc, listCode, objName, pageOfPlace, setCodes } from "./context";
import { referencesIn, spliceLine } from "./language";
import { COMPONENT_INSTRUCTIONS, INSTRUCTION_NAMES, KEYWORD_NAMES } from "./reference";

export type RenameChange = { place: CodePlace; title: string; line: number; before: string; after: string };
export type RenameNote = { place: CodePlace; title: string; line: number; text: string; reason: string };

export type RenameResult<D> = {
  doc: D;
  /** Code lines that were rewritten. */
  changes: RenameChange[];
  /** Lines that mention the old name in a way that was not rewritten. */
  notes: RenameNote[];
};

const NAME_LIMIT = 14;

// Nextion Editor keeps keybdA, keybdB, ... for its own keyboard pages
// ("Illegal name" for any other page); keybdAP is the fourth of them.
const KEYBOARD_NAME = /^keybd[A-Z]$/;

/** True for the name of one of Nextion Editor's keyboard pages. The editor
 *  finds such a page by its name, so it can't be renamed. `templates` are the
 *  catalog's system pages, for the ones the pattern doesn't tell. */
export const isKeyboardPageName = (name: string, templates?: readonly string[]): boolean =>
  KEYBOARD_NAME.test(name) || name === "keybdAP" || (templates?.includes(name) ?? false);

/** Why a component or page can't have this name, or null if it can. The
 *  rules are the server's (1 to 14 bytes of Latin-1, no digit first, none of
 *  " % & ' * + , - . / = [ \ ], the keyboard pages' names) and, on top, what
 *  code can refer to: no spaces or operators, no word of the language.
 *  `keyboardPages` are the catalog's system page names. */
export function componentNameProblem(
  doc: CodeDoc,
  pageIndex: number,
  componentIndex: number,
  name: string,
  keyboardPages?: readonly string[]
): string | null {
  if (componentIndex === 0) {
    const current = doc.pages[pageIndex]?.name ?? "";
    if (name !== current && isKeyboardPageName(current, keyboardPages)) {
      return `Nextion Editor finds its keyboard pages by name, so ${current} can't be renamed.`;
    }
  }
  if (name === "") return "A name is needed.";
  if ([...name].some((ch) => ch.charCodeAt(0) > 255)) return "Only Latin-1 characters.";
  if (name.length > NAME_LIMIT) return `At most ${NAME_LIMIT} characters.`;
  if (/^\d/.test(name)) return "A name can't start with a digit.";
  if (/[\s=+\-*/%<>&|^!~,;:(){}[\].'"\\]/.test(name)) return "Letters, digits and _ only.";
  if (KEYWORD_NAMES.has(name) || INSTRUCTION_NAMES.has(name)) return `${name} is a word of the language.`;
  if (componentIndex === 0) {
    if (doc.pages.some((page, p) => p !== pageIndex && page.name === name)) {
      return "Another page has this name.";
    }
    if (KEYBOARD_NAME.test(name) && name !== doc.pages[pageIndex]?.name) {
      return `${name} is a name Nextion Editor keeps for its keyboard pages.`;
    }
    return null;
  }
  const page = doc.pages[pageIndex];
  if (page?.components.some((c, i) => i !== componentIndex && i !== 0 && objName(c) === name)) {
    return "Another component on this page has this name.";
  }
  return null;
}

const withObjName = (component: DisplayComponent, name: string): DisplayComponent => ({
  ...component,
  attributes: component.attributes.map((a) =>
    a.name === "objname" && a.kind === "text" ? { ...a, value: name } : a
  ),
});

type LineEdit = { from: number; to: number; text: string };

function rewrite<D extends CodeDoc>(
  doc: D,
  perLine: (line: string, unitPage: number | null) => { edits: LineEdit[]; note?: string }
): { doc: D; changes: RenameChange[]; notes: RenameNote[] } {
  const changes: RenameChange[] = [];
  const notes: RenameNote[] = [];
  const edits: { place: CodePlace; code: string }[] = [];
  for (const unit of listCode(doc)) {
    if (unit.code === "") continue;
    const unitPage = pageOfPlace(unit.place);
    let changed = false;
    const lines = unit.code.split("\n").map((line, index) => {
      const { edits: lineEdits, note } = perLine(line, unitPage);
      if (note) notes.push({ place: unit.place, title: unit.title, line: index + 1, text: line, reason: note });
      if (lineEdits.length === 0) return line;
      const after = spliceLine(line, lineEdits);
      changes.push({ place: unit.place, title: unit.title, line: index + 1, before: line, after });
      changed = true;
      return after;
    });
    if (changed) edits.push({ place: unit.place, code: lines.join("\n") });
  }
  return { doc: setCodes(doc, edits), changes, notes };
}

/** Rename a component and the references to it. Component 0 is the page
 *  itself: that renames the page. Check the name with `componentNameProblem`
 *  first; an unusable name returns the document unchanged. */
export function renameComponent<D extends CodeDoc>(
  doc: D,
  pageIndex: number,
  componentIndex: number,
  newName: string,
  keyboardPages?: readonly string[]
): RenameResult<D> {
  const page = doc.pages[pageIndex];
  const component = page?.components[componentIndex];
  const unchanged = { doc, changes: [], notes: [] };
  if (!page || !component) return unchanged;
  if (componentNameProblem(doc, pageIndex, componentIndex, newName, keyboardPages)) return unchanged;
  if (componentIndex === 0) return renamePage(doc, pageIndex, newName);
  const oldName = objName(component);
  if (oldName === "" || oldName === newName) return unchanged;

  const index = indexOfDoc(doc);
  const isGlobal = index.globals.has(oldName);
  const result = rewrite(doc, (line, unitPage) => {
    if (!line.includes(oldName)) return { edits: [] };
    const edits: LineEdit[] = [];
    let note: string | undefined;
    const own = unitPage === pageIndex;
    // On another page, a component called like our page hides the page name.
    const pageNameHidden = unitPage !== null && !own && index.pages[unitPage].byName.has(page.name);
    for (const reference of referencesIn(line)) {
      const [first, second] = reference.segments;
      const replace = (segment: { from: number; to: number }) =>
        edits.push({ from: segment.from, to: segment.to, text: newName });
      if (first.name === oldName && !first.indexed) {
        if (!own) continue;
        if (second) replace(first);
        else if (reference.instruction && COMPONENT_INSTRUCTIONS.has(reference.instruction) && !isGlobal) replace(first);
        else note = `${oldName} is used without an attribute; not changed`;
      } else if (second && second.name === oldName && !second.indexed) {
        if (first.name === page.name && !first.indexed) {
          if (pageNameHidden) note = `${page.name} is also a component on this page; not changed`;
          else replace(second);
        } else if (first.name === "p" && first.indexed) {
          if (first.index === pageIndex) replace(second);
          else if (first.index === undefined) note = `p[...].${oldName} may mean this component; not changed`;
        }
      }
    }
    return { edits, note };
  });

  const pages = result.doc.pages.map((p, i) =>
    i !== pageIndex
      ? p
      : { ...p, components: p.components.map((c, k) => (k === componentIndex ? withObjName(c, newName) : c)) }
  );
  return { ...result, doc: { ...result.doc, pages } };
}

function renamePage<D extends CodeDoc>(doc: D, pageIndex: number, newName: string): RenameResult<D> {
  const page = doc.pages[pageIndex];
  const oldName = page.name;
  if (oldName === newName) return { doc, changes: [], notes: [] };
  const index = indexOfDoc(doc);
  const result = rewrite(doc, (line, unitPage) => {
    if (!line.includes(oldName)) return { edits: [] };
    const edits: LineEdit[] = [];
    let note: string | undefined;
    const hidden =
      unitPage !== null && unitPage !== pageIndex && index.pages[unitPage].byName.has(oldName);
    for (const reference of referencesIn(line)) {
      const [first, second] = reference.segments;
      if (first.name !== oldName || first.indexed) continue;
      const replace = () => edits.push({ from: first.from, to: first.to, text: newName });
      if (hidden) note = `${oldName} is also a component on this page; not changed`;
      else if (second || reference.instruction === "page") replace();
      else note = `${oldName} is used without an attribute; not changed`;
    }
    return { edits, note };
  });
  const pages = result.doc.pages.map((p, i) =>
    i !== pageIndex
      ? p
      : { ...p, name: newName, components: p.components.map((c, k) => (k === 0 ? withObjName(c, newName) : c)) }
  );
  return { ...result, doc: { ...result.doc, pages } };
}
