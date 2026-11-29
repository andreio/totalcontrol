// The stock keyboard pages in the theme's colours.
//
// A keyboard page (keybdA, keybdB, ...) comes with Nextion Editor: grey keys
// on a grey page, and code that finds its components by name and by id. So a
// restyle touches colours only: the page's background, each key's two
// colours, lettering and border, and the text that shows what is typed. No
// component is added, removed, renamed, moved or resized, no font and no
// line of code changes. Two things therefore stay as they were: the font of
// the keys (the display's own key font), and the grey the keyboard's own
// code gives Shift and Caps Lock while they are on (`b220.bco=21330`).
//
// Pure, so it runs under Node for the tests.

import type { DisplayComponent } from "../api";
import { KEYBOARD_PAGES } from "../actions/model";
import type { Doc } from "../document";
import { intAttr, TYPE, withValues } from "../model";
import { darken, mix, to565 } from "./art/colour";
import { inkOnTone, resolveTheme, toneColour } from "./art/theme";
import type { Theme } from "./art/types";

const KEYBOARD_NAMES: ReadonlySet<string> = new Set(Object.values(KEYBOARD_PAGES));

/** The pages of a document that are stock keyboards, by index. */
export const keyboardPagesOf = (doc: Doc): number[] =>
  doc.pages.map((page, index) => (KEYBOARD_NAMES.has(page.name) ? index : -1)).filter((index) => index >= 0);

/** The colours a keyboard page gets from a theme, as the display's own numbers (RGB565). */
export function keyboardColours(theme: Theme) {
  const t = resolveTheme(theme);
  const accent = toneColour(t, "accent");
  return {
    page: to565(t.surface),
    key: to565(t.raised),
    keyPressed: to565(accent),
    ink: to565(t.text),
    inkPressed: to565(inkOnTone(t, accent)),
    border: to565(mix(t.raised, t.muted, 0.35)),
    close: to565(toneColour(t, "danger")),
    well: to565(t.light ? mix(t.surface, t.text, 0.06) : darken(t.surface, 0.3)),
    wellBorder: to565(accent),
  };
}

/** What one component of a keyboard page should show in a theme: only colour attributes it already has. */
function coloursFor(component: DisplayComponent, index: number, pageColour: number | undefined, theme: Theme): Record<string, number> {
  const c = keyboardColours(theme);
  const has = (name: string) => intAttr(component, name) !== undefined;
  const out: Record<string, number> = {};
  const put = (name: string, value: number) => {
    if (has(name)) out[name] = value;
  };
  // Only what is painted with plain colours; a keyboard somebody gave pictures keeps them.
  const plain = intAttr(component, "sta") === 1;
  if (component.type === TYPE.TEXT || component.type === TYPE.SCROLLING_TEXT) {
    // Lettering follows the theme whatever lies behind it (the text may be see-through over the page).
    put("pco", c.ink);
    if (plain) {
      put("bco", c.well);
      put("borderc", c.wellBorder);
    }
    return out;
  }
  if (!plain) return out;
  if (index === 0) {
    put("bco", c.page);
    return out;
  }
  if (component.type === TYPE.BUTTON || component.type === TYPE.DUAL_STATE_BUTTON) {
    // A key without a body of its own (the close cross) sits on the page's colour.
    const bare = pageColour !== undefined && intAttr(component, "bco") === pageColour;
    put("bco", bare ? c.page : c.key);
    // The close cross turns red while pressed, in any theme.
    const closes = bare && (intAttr(component, "bco2") === 63488 || intAttr(component, "bco2") === c.close);
    put("bco2", closes ? c.close : c.keyPressed);
    put("pco", c.ink);
    put("pco2", c.inkPressed);
    if ((intAttr(component, "style") ?? 0) !== 0 || (intAttr(component, "borderc") ?? 0) !== 0) put("borderc", bare ? c.keyPressed : c.border);
  }
  return out;
}

/**
 * The document with a keyboard page in the theme's colours. Only colour
 * attributes change: every component keeps its id, name, place, size, font
 * and code. The same object when there is nothing to change.
 */
export function themeKeyboard(doc: Doc, pageIndex: number, theme: Theme): Doc {
  const page = doc.pages[pageIndex];
  if (!page || !KEYBOARD_NAMES.has(page.name)) return doc;
  const pageColour = intAttr(page.components[0], "bco");
  let changed = false;
  const components = page.components.map((component, index) => {
    const values = coloursFor(component, index, pageColour, theme);
    if (Object.entries(values).every(([name, value]) => intAttr(component, name) === value)) return component;
    changed = true;
    return withValues(component, values);
  });
  if (!changed) return doc;
  return { ...doc, pages: doc.pages.map((p, i) => (i === pageIndex ? { ...page, components } : p)) };
}
