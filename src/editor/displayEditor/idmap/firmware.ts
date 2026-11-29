// What the firmware calls each id and does with it, and where the firmware
// and the project no longer agree. The firmware's side is what hmi-server read
// from the controller's sources (`GET /api/firmware`, `FirmwareInfo` in
// api.ts): enum names for page ids and component ids, the places that react
// to a touch, and the commands it sends to the display.
//
// The "expects" mismatches are the ones `hmi ids FILE --firmware` prints
// (`compare` in nextion_hmi/firmware.py, firmware repo), in the same words;
// the "note" ones are the project's side of the story, which that command
// does not look at.
//
// Pure, so it runs under Node for the tests.

import type { DisplayComponent, DisplayPage, FirmwareCommand, FirmwareId, FirmwareInfo, FirmwareTouch, Picture, SourceRef } from "../api";
import { isPlaceholder } from "../document";
import { componentName, intAttr, isVisual } from "../model";

/** What the firmware calls a touch from one component, and whether it acts on it. */
export type TouchFact = {
  touch: FirmwareTouch;
  /**
   * "handled": a `case` reacts to it. "elsewhere": one does, but only for
   * touches from other pages. "named": the enum names the id and nothing
   * reacts. "silent": the firmware names it (and may react), but the
   * component does not report its touch.
   */
  state: "handled" | "elsewhere" | "named" | "silent";
};

/** A command that sets an attribute of a component: `r%d.picc=%d`. */
export type SetFact = { command: FirmwareCommand; target: string; attribute: string; values: number[] };

export type ComponentFacts = {
  touch?: TouchFact;
  sets: SetFact[];
  /** It reports its touch and the firmware has no name for its id. */
  unnamed: boolean;
};

export type PageFacts = {
  /** The firmware's names for this page id (`MAIN_PAGE`). */
  names: FirmwareId[];
  /** The firmware hears from this page: a component of it reports a touch. */
  reports: boolean;
  /** By component index; undefined where the firmware has nothing to say. */
  components: (ComponentFacts | undefined)[];
};

export type Mismatch = {
  kind:
    | "noPage"
    | "noComponent"
    | "freeId"
    | "neverReports"
    | "silent"
    | "setsNothing"
    | "noPicture"
    | "freePicture"
    | "unnamedTouch"
    | "somePages";
  /** "expects": the firmware relies on something the project does not have.
   *  "note": the two differ in a way that may be meant. */
  severity: "expects" | "note";
  text: string;
  /** The firmware line it is about. */
  at?: SourceRef;
  /** Where to look in the project. */
  page?: number;
  component?: number;
  picture?: number;
};

export type FirmwareFacts = {
  /** The folder the server read. */
  root?: string;
  pages: PageFacts[];
  /** By picture id: the commands that send that number to a picture attribute. */
  pictures: Map<number, SetFact[]>;
  mismatches: Mismatch[];
  counts: { pages: number; touches: number; commands: number };
};

const PICTURE_ATTRIBUTE = /^[bp]?picc?\d*$/;
const FORMAT_SPEC = /%[-+0 #]*\d*(?:\.\d+)?(?:hh|h|ll|l|z)?[diuxXcs]/g;

/** The component names a target such as `loop%d` stands for, or null if it
 *  is not a plain component name (as `_name_pattern` of firmware.py). */
export function namePattern(target: string): RegExp | null {
  if (target.includes(".") || !/^(?:[A-Za-z0-9_]|%[-+0 #]*\d*(?:\.\d+)?(?:hh|h|ll|l|z)?[diuxXcs])+$/.test(target)) return null;
  let out = "";
  let position = 0;
  for (const spec of target.matchAll(FORMAT_SPEC)) {
    out += target.slice(position, spec.index).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const kind = spec[0][spec[0].length - 1];
    out += "diu".includes(kind) ? "\\d+" : kind === "c" ? "." : ".+";
    position = spec.index! + spec[0].length;
  }
  out += target.slice(position).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`^${out}$`);
}

const reports = (component: DisplayComponent) => ((intAttr(component, "sendkey") ?? 0) & 3) !== 0;

const listed = (names: string[]) =>
  names.length <= 1 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;

/** "r0 to r8" for a run of numbered names, else the names. */
function span(names: string[]): string {
  if (names.length <= 2) return listed(names);
  return `${names[0]} to ${names[names.length - 1]}`;
}

export const sourceText = (at: SourceRef) => `${at.file}:${at.line}`;

/**
 * The firmware's side of every id, for the pages and pictures given. Null
 * when the server has no firmware sources to read.
 */
export function firmwareFacts(
  pages: DisplayPage[],
  pictures: Picture[] | undefined,
  info: FirmwareInfo | null | undefined
): FirmwareFacts | null {
  if (!info || !info.available) return null;
  const mismatches: Mismatch[] = [];
  const enumPages = new Map(info.pages.map((entry) => [entry.name, entry.value]));
  const facts: PageFacts[] = pages.map((page, index) => ({
    names: info.pages.filter((entry) => entry.value === index),
    reports: page.components.some((component, c) => c > 0 && !isPlaceholder(component) && reports(component)),
    components: [],
  }));
  const fact = (page: number, component: number): ComponentFacts =>
    (facts[page].components[component] ??= { sets: [], unnamed: false });

  // ---- page ids ----
  for (const entry of info.pages) {
    if (entry.value < 0 || entry.value >= pages.length) {
      mismatches.push({
        kind: "noPage",
        severity: "expects",
        at: entry.at,
        text: `${entry.name} = ${entry.value}: the project has no page ${entry.value} (it has ${pages.length > 1 ? `0 to ${pages.length - 1}` : "one page"})`,
      });
    }
  }

  // ---- touch ids ----
  // The pages an entry is used for: the ones its handlers are limited to,
  // else every page the page enum names (every page, if there is none).
  const named = [...new Set(info.pages.map((entry) => entry.value))].filter((value) => value >= 0 && value < pages.length).sort((a, b) => a - b);
  const everywhere = named.length > 0 ? named : pages.map((_, index) => index);
  const namedIds = new Set<number>();
  for (const touch of info.touches) {
    namedIds.add(touch.value);
    const limited = touch.pages.flatMap((name) => (enumPages.has(name) ? [enumPages.get(name)!] : []));
    const handled = touch.handledAt.length > 0;
    for (const p of limited.length > 0 ? limited : everywhere) {
      const page = pages[p];
      if (!page) continue; // reported above
      const head = `${touch.name} = ${touch.value}`;
      const component = touch.value > 0 ? page.components[touch.value] : undefined;
      if (!component) {
        mismatches.push({ kind: "noComponent", severity: "expects", at: touch.at, page: p, text: `${head}: page ${page.name} has no component with id ${touch.value}` });
      } else if (isPlaceholder(component)) {
        mismatches.push({
          kind: "freeId",
          severity: "expects",
          at: touch.at,
          page: p,
          component: touch.value,
          text: `${head}: id ${touch.value} is free on page ${page.name} (its component was deleted)`,
        });
      } else if (!isVisual(component)) {
        mismatches.push({
          kind: "neverReports",
          severity: "expects",
          at: touch.at,
          page: p,
          component: touch.value,
          text: `${head}: on page ${page.name} id ${touch.value} is ${componentName(component)}, a ${component.typeName}, which never reports a touch`,
        });
      }
    }
    // Beside the components: where one reports under this id, and where the
    // firmware waits for a touch that the component keeps to itself.
    pages.forEach((page, p) => {
      const component = touch.value > 0 ? page.components[touch.value] : undefined;
      if (!component || isPlaceholder(component) || !isVisual(component)) return;
      const here = limited.length === 0 || limited.includes(p);
      if (reports(component)) {
        if (fact(p, touch.value).touch) return; // the first enum that names the id
        fact(p, touch.value).touch = { touch, state: !handled ? "named" : here ? "handled" : "elsewhere" };
      } else if (handled && here && (limited.length > 0 || facts[p].reports)) {
        if (fact(p, touch.value).touch) return;
        fact(p, touch.value).touch = { touch, state: "silent" };
        mismatches.push({
          kind: "silent",
          severity: "expects",
          at: touch.handledAt[0],
          page: p,
          component: touch.value,
          text: `${touch.name} = ${touch.value}: the firmware acts on this touch, but ${page.name}.${componentName(component)} does not report its touch`,
        });
      }
    });
  }

  // ---- touches the firmware has no name for ----
  if (info.touches.length > 0) {
    const unnamed = new Map<number, { page: number; name: string }[]>();
    pages.forEach((page, p) => {
      page.components.forEach((component, c) => {
        if (c === 0 || isPlaceholder(component) || !reports(component) || namedIds.has(c)) return;
        fact(p, c).unnamed = true;
        unnamed.set(c, [...(unnamed.get(c) ?? []), { page: p, name: componentName(component) }]);
      });
    });
    for (const [id, on] of [...unnamed.entries()].sort((a, b) => a[0] - b[0])) {
      const names = [...new Set(on.map((o) => o.name))];
      mismatches.push({
        kind: "unnamedTouch",
        severity: "note",
        page: on[0].page,
        component: id,
        text: `${listed(names)} (id ${id}) ${names.length === 1 ? "reports its touch" : "report their touches"} on ${listed(on.map((o) => pages[o.page].name))}, but the firmware has no name for id ${id}`,
      });
    }
  }

  // ---- commands ----
  const byPicture = new Map<number, SetFact[]>();
  const reporting = facts.flatMap((page, index) => (page.reports ? [index] : []));
  const seenPattern = new Set<string>();
  for (const command of info.commands) {
    if (command.kind !== "set" || !command.target || !command.attribute) continue;
    const set: SetFact = { command, target: command.target, attribute: command.attribute, values: command.values ?? [] };
    const pattern = namePattern(command.target);
    if (pattern) {
      const matches = pages.map((page, p) =>
        page.components.flatMap((component, c) => {
          if (c > 0 && isPlaceholder(component)) return [];
          const name = c === 0 ? page.name : componentName(component);
          if (!pattern.test(name)) return [];
          fact(p, c).sets.push(set);
          return [name];
        })
      );
      const on = matches.flatMap((names, p) => (names.length > 0 ? [p] : []));
      const key = command.target;
      if (on.length === 0) {
        mismatches.push({ kind: "setsNothing", severity: "expects", at: command.at, text: `${command.format}: no page has a component called ${command.target}` });
      } else if (!seenPattern.has(key)) {
        // Pages the firmware talks with: the ones that report touches to it.
        const lacking = reporting.filter((p) => !on.includes(p));
        if (lacking.length > 0 && reporting.some((p) => on.includes(p))) {
          mismatches.push({
            kind: "somePages",
            severity: "note",
            at: command.at,
            page: lacking[0],
            text: `${command.format}: ${span(matches[on[0]])} ${matches[on[0]].length === 1 ? "is" : "are"} on ${listed(on.map((p) => pages[p].name))} only; ${listed(lacking.map((p) => pages[p].name))} ${lacking.length === 1 ? "has" : "have"} no component called ${command.target}`,
          });
        }
      }
      seenPattern.add(key);
    }
    if (!PICTURE_ATTRIBUTE.test(command.attribute)) continue;
    for (const value of set.values) {
      byPicture.set(value, [...(byPicture.get(value) ?? []), set]);
      if (!pictures) continue;
      const picture = pictures[value];
      if (value < 0 || !picture) {
        mismatches.push({
          kind: "noPicture",
          severity: "expects",
          at: command.at,
          text: `${command.format}: there is no picture ${value} (the project has ${pictures.length > 0 ? `0 to ${pictures.length - 1}` : "none"})`,
        });
      } else if (picture.free) {
        mismatches.push({
          kind: "freePicture",
          severity: "expects",
          at: command.at,
          picture: value,
          text: `${command.format}: picture ${value} is a free id (the picture was deleted)`,
        });
      }
    }
  }

  return {
    root: info.root,
    pages: facts,
    pictures: byPicture,
    mismatches,
    counts: { pages: info.pages.length, touches: info.touches.length, commands: info.commands.length },
  };
}

/** One line on a touch, for a tooltip. */
export function touchWords({ touch, state }: TouchFact): string {
  const where = sourceText(touch.at);
  const handled = touch.handledAt.map(sourceText).join(", ");
  switch (state) {
    case "handled":
      return `The firmware calls this id ${touch.name} (${where}) and acts on it (${handled})${touch.pages.length > 0 ? `, for touches from ${listed(touch.pages)}` : ""}.`;
    case "elsewhere":
      return `The firmware calls this id ${touch.name} (${where}), but acts on it only for touches from ${listed(touch.pages)} (${handled}).`;
    case "named":
      return `The firmware calls this id ${touch.name} (${where}) and does nothing with it yet.`;
    case "silent":
      return `The firmware acts on ${touch.name} (${handled}), but this component does not report its touch.`;
  }
}

/** One line on a command that sets something, for a tooltip. */
export const setWords = (set: SetFact): string =>
  `The firmware sends ${set.command.format} (${sourceText(set.command.at)})${set.values.length > 0 ? `, with ${set.values.join(" or ")}` : ""}.`;
