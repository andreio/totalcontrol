// What an action's names mean in a document: which page `page X` opens, and
// what a component does by its attributes alone (no code): reporting touches
// to the firmware, opening a keyboard, the page's swipe targets.
//
// Pure, so it runs under Node for the tests.

import type { DisplayComponent, DisplayPage } from "../api";
import { CodeDoc, indexOfDoc, intValue } from "../code/context";
import { SYSTEM_VARIABLE_NAMES } from "../code/reference";
import { KEYBOARD_PAGES, NO_KEYBOARD, NO_SWIPE, PageTarget, PRESS, RELEASE, SENDKEY_BIT, Swipe, SWIPES } from "./model";

export type ResolvedPage =
  | { kind: "page"; index: number }
  /** A name or number no page has: `page 9` (which the compiler accepts) or
   *  `page nosuch` (which it rejects with "Invalid Page ID"). */
  | { kind: "missing"; label: string }
  /** `page loadpageid.val`: back to the page that opened this keyboard. */
  | { kind: "caller" }
  /** Any other value computed at run time. */
  | { kind: "computed"; expression: string };

const CALLER = /^(?:[A-Za-z_]\w*\.)?loadpageid\.val$/;

export function resolvePage(target: PageTarget, doc: CodeDoc): ResolvedPage {
  if (target.by === "number") {
    return target.number < doc.pages.length
      ? { kind: "page", index: target.number }
      : { kind: "missing", label: String(target.number) };
  }
  if (target.by === "name") {
    const index = indexOfDoc(doc).pageByName.get(target.name);
    if (index !== undefined) return { kind: "page", index };
    // `page sys0` compiles when sys0 is a global: the page with that number.
    if (indexOfDoc(doc).globals.has(target.name) || SYSTEM_VARIABLE_NAMES.has(target.name)) {
      return { kind: "computed", expression: target.name };
    }
    return { kind: "missing", label: target.name };
  }
  return CALLER.test(target.expression) ? { kind: "caller" } : { kind: "computed", expression: target.expression };
}

// ---- what attributes do -----------------------------------------------------------

/** Which touches the display reports to the firmware by itself (`sendkey`);
 *  null for a component that has no such attribute. */
export function reportsOf(component: DisplayComponent): { press: boolean; release: boolean } | null {
  const sendkey = intValue(component, "sendkey");
  if (sendkey === undefined) return null;
  return { press: (sendkey & SENDKEY_BIT[PRESS]) !== 0, release: (sendkey & SENDKEY_BIT[RELEASE]) !== 0 };
}

export const reportsAny = (component: DisplayComponent) => ((intValue(component, "sendkey") ?? 0) & 3) !== 0;

/** The `sendkey` value with the report of one touch event turned on or off. */
export const sendKeyWith = (sendkey: number, section: string, on: boolean) => {
  const bit = SENDKEY_BIT[section] ?? 0;
  return on ? sendkey | bit : sendkey & ~bit;
};

/** The keyboard a component opens when touched: its number and the page the
 *  editor looks for; null when none is bound. */
export function keyboardOf(component: DisplayComponent): { number: number; page: string | null } | null {
  const key = intValue(component, "key");
  if (key === undefined || key === NO_KEYBOARD) return null;
  return { number: key, page: KEYBOARD_PAGES[key] ?? null };
}

/** Where swiping a page leads, by its `left`, `right`, `up`, `down` attributes
 *  (Intelligent series): page ids. */
export function swipesOf(page: DisplayPage): { direction: Swipe; target: number }[] {
  const own = page.components[0];
  if (!own) return [];
  return SWIPES.flatMap((direction) => {
    const target = intValue(own, direction);
    return target === undefined || target === NO_SWIPE ? [] : [{ direction, target }];
  });
}

/** True if the page component has the swipe attributes at all. */
export const canSwipe = (page: DisplayPage) =>
  page.components[0] !== undefined && intValue(page.components[0], "left") !== undefined;

/** True if a touch on the component can run code: it has a release event. */
export const hasTouchEvents = (component: DisplayComponent) =>
  component.events.some((e) => e.section === RELEASE || e.section === PRESS);

export const canLinkFrom = (component: DisplayComponent) => component.events.some((e) => e.section === RELEASE);
