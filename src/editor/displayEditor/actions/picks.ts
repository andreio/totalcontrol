// What the editors of an action offer: the names on a page, the attributes
// worth setting, and a first version of each kind of action.
//
// Pure, so it runs under Node for the tests.

import type { DisplayComponent } from "../api";
import { CodeDoc, objName } from "../code/context";
import { Action } from "./model";

export type Choice = { value: string; label: string; help?: string };

const TIMER = 51;
const VARIABLE = 52;
const isFree = (component: DisplayComponent) => component.type === VARIABLE && /^_free\d+$/.test(objName(component));

/** Attributes code usually sets, in the order they are offered. */
const SETTABLE = ["txt", "val", "pic", "pic2", "picc", "picc2", "bco", "bco2", "pco", "pco2", "aph", "x", "y", "w", "h", "font", "tim", "en"];

export type Names = {
  pages: Choice[];
  components: DisplayComponent[];
  all: Choice[];
  touchable: Choice[];
  timers: Choice[];
  macros: Choice[];
};

export function namesOf(doc: CodeDoc, pageIndex: number | null): Names {
  const components = pageIndex === null ? [] : (doc.pages[pageIndex]?.components ?? []).filter((c, i) => i > 0 && !isFree(c));
  const choice = (component: DisplayComponent): Choice => ({ value: objName(component), label: objName(component), help: component.typeName });
  return {
    pages: doc.pages.map((page, index) => ({ value: page.name, label: page.name, help: `page ${index}` })),
    components,
    all: components.map(choice),
    touchable: components.filter((c) => c.events.some((e) => e.section === "codesup" || e.section === "codesdown")).map(choice),
    timers: components.filter((c) => c.type === TIMER).map(choice),
    macros: (doc.macros ?? []).filter((m) => m.name !== "").map((m) => ({ value: m.name, label: m.name })),
  };
}

export const settableOf = (component: DisplayComponent | undefined): string[] =>
  component ? SETTABLE.filter((name) => component.attributes.some((a) => a.name === name)) : [];

/** A first version of each kind of action that is valid as it stands; null
 *  when the page has nothing to make one from. */
export function defaultAction(kind: Action["kind"], doc: CodeDoc, pageIndex: number | null, self?: string): Action | null {
  const names = namesOf(doc, pageIndex);
  const own = names.components.find((c) => objName(c) === self);
  switch (kind) {
    case "page": {
      const other = doc.pages.find((_, index) => index !== pageIndex) ?? doc.pages[0];
      return other ? { kind, target: { by: "name", name: other.name } } : null;
    }
    case "show": {
      const first = names.components.find((c) => c.attributes.some((a) => a.name === "x") && objName(c) !== self) ?? own;
      return first ? { kind, component: objName(first), show: false } : null;
    }
    case "touch": {
      const first = names.touchable.find((c) => c.value !== self) ?? names.touchable[0];
      return first ? { kind, component: first.value, enable: false } : null;
    }
    case "click": {
      const first = names.touchable.find((c) => c.value !== self) ?? names.touchable[0];
      return first ? { kind, component: first.value, press: true } : null;
    }
    case "run":
      return names.timers[0] ? { kind, component: names.timers[0].value, start: true } : null;
    case "call":
      return names.macros[0] ? { kind, macro: names.macros[0].value } : null;
    case "send":
      return { kind, with: "printh", data: "00" };
    case "set": {
      const component = own && settableOf(own).length > 0 ? own : names.components.find((c) => settableOf(c).length > 0);
      if (!component) return null;
      const attribute = settableOf(component)[0];
      return { kind, target: `${objName(component)}.${attribute}`, operator: "=", value: currentValue(component, attribute) };
    }
  }
}

/** What an attribute holds now, written as code. */
export const currentValue = (component: DisplayComponent, attribute: string) => {
  const found = component.attributes.find((a) => a.name === attribute);
  if (!found) return "0";
  return found.kind === "text" ? `"${found.value.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/[\r\n]+/g, " ")}"` : String(found.value);
};
