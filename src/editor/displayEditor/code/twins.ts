// Twins: the same event of a component with the same name on several pages,
// holding the same or nearly the same code. Typical of projects with pages
// that are variations of one layout. Twins can be made equal, and can be
// linked so they stay equal (see shared.ts).
//
// Pure, so it runs under Node for the tests.

import { CodeDoc, EventPlace, objName, placeKey, setCodes } from "./context";
import { linkPlaces, normalCode, sharedGroups, sharedNameProblem, stripMarkers, wholeShared } from "./shared";

export type TwinMember = {
  place: EventPlace;
  pageName: string;
  code: string;
  /** Index into the group's versions. */
  version: number;
};

export type TwinVersion = {
  /** The code as compared: markers removed, lines trimmed, blank lines dropped. */
  normal: string;
  /** The code as written in the first member that has this version. */
  code: string;
  members: number[];
  /** Likeness to the most common version, 0 to 1. */
  similarity: number;
};

export type TwinGroup = {
  /** Stable while the names and the event stay the same. */
  key: string;
  /** "" for the page's own events. */
  componentName: string;
  section: string;
  /** The event's label, e.g. "touch release". */
  label: string;
  members: TwinMember[];
  /** The most common first. */
  versions: TwinVersion[];
  identical: boolean;
  /** The shared block that every member is wholly wrapped in, if they are linked. */
  linkedAs: string | null;
};

export type TwinOptions = {
  /** How alike code must be to count as a twin of the most common version. Default 0.6. */
  minSimilarity?: number;
};

/** Likeness of two texts by their lines: 2 x common lines / all lines. */
export function similarity(a: string, b: string): number {
  if (a === b) return 1;
  const x = a.split("\n");
  const y = b.split("\n");
  return (2 * commonLines(x, y)) / (x.length + y.length);
}

function lcsTable(x: string[], y: string[]): number[][] {
  const table = Array.from({ length: x.length + 1 }, () => new Array<number>(y.length + 1).fill(0));
  for (let i = x.length - 1; i >= 0; i--) {
    for (let j = y.length - 1; j >= 0; j--) {
      table[i][j] = x[i] === y[j] ? table[i + 1][j + 1] + 1 : Math.max(table[i + 1][j], table[i][j + 1]);
    }
  }
  return table;
}

const commonLines = (x: string[], y: string[]) => lcsTable(x, y)[0][0];

export type DiffLine = { kind: "same" | "removed" | "added"; text: string };

/** A line diff from `a` to `b`, comparing trimmed lines. */
export function diffLines(a: string, b: string): DiffLine[] {
  const x = a.split("\n").filter((line) => line.trim() !== "");
  const y = b.split("\n").filter((line) => line.trim() !== "");
  const xt = x.map((line) => line.trim());
  const yt = y.map((line) => line.trim());
  const table = lcsTable(xt, yt);
  const out: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < x.length && j < y.length) {
    if (xt[i] === yt[j]) {
      out.push({ kind: "same", text: y[j] });
      i++;
      j++;
    } else if (table[i + 1][j] >= table[i][j + 1]) {
      out.push({ kind: "removed", text: x[i++] });
    } else {
      out.push({ kind: "added", text: y[j++] });
    }
  }
  while (i < x.length) out.push({ kind: "removed", text: x[i++] });
  while (j < y.length) out.push({ kind: "added", text: y[j++] });
  return out;
}

const cache = new WeakMap<CodeDoc, Map<number, TwinGroup[]>>();

/** All groups of twins in the project. A group has at least two members. */
export function findTwinGroups(doc: CodeDoc, options: TwinOptions = {}): TwinGroup[] {
  const minSimilarity = options.minSimilarity ?? 0.6;
  const cached = cache.get(doc)?.get(minSimilarity);
  if (cached) return cached;

  type Candidate = { place: EventPlace; pageName: string; code: string; normal: string; label: string };
  const byKey = new Map<string, Candidate[]>();
  doc.pages.forEach((page, p) => {
    page.components.forEach((component, c) => {
      const name = c === 0 ? "" : objName(component);
      if (c !== 0 && name === "") return;
      for (const event of component.events) {
        const normal = normalCode(stripMarkers(event.code));
        if (normal === "") continue;
        const key = `${name}/${event.section}`;
        const list = byKey.get(key) ?? [];
        byKey.set(key, list);
        // One member per page: a name is unique on its page.
        if (list.some((m) => m.place.page === p)) continue;
        list.push({
          place: { kind: "event", page: p, component: c, section: event.section },
          pageName: page.name,
          code: event.code,
          normal,
          label: event.label,
        });
      }
    });
  });

  const groups: TwinGroup[] = [];
  for (const [key, candidates] of byKey) {
    if (candidates.length < 2) continue;
    const counts = new Map<string, number>();
    for (const c of candidates) counts.set(c.normal, (counts.get(c.normal) ?? 0) + 1);
    const reference = [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0];
    const alike = candidates.filter((c) => similarity(reference, c.normal) >= minSimilarity);
    if (alike.length < 2) continue;

    const versions: TwinVersion[] = [];
    const members = alike.map((c, index): TwinMember => {
      let version = versions.findIndex((v) => v.normal === c.normal);
      if (version < 0) {
        version = versions.length;
        versions.push({ normal: c.normal, code: c.code, members: [], similarity: similarity(reference, c.normal) });
      }
      versions[version].members.push(index);
      return { place: c.place, pageName: c.pageName, code: c.code, version };
    });
    // Most common version first; member.version follows the new order.
    const order = versions.map((_, i) => i).sort((a, b) => versions[b].members.length - versions[a].members.length);
    const sorted = order.map((i) => versions[i]);
    for (const member of members) member.version = order.indexOf(member.version);

    const names = members.map((m) => wholeShared(m.code));
    const linkedAs = names[0] !== null && names.every((n) => n === names[0]) ? names[0] : null;
    const [componentName, section] = [key.slice(0, key.lastIndexOf("/")), key.slice(key.lastIndexOf("/") + 1)];
    groups.push({
      key,
      componentName,
      section,
      label: alike[0].label,
      members,
      versions: sorted,
      identical: sorted.length === 1,
      linkedAs,
    });
  }
  const perDoc = cache.get(doc) ?? new Map<number, TwinGroup[]>();
  cache.set(doc, perDoc);
  perDoc.set(minSimilarity, groups);
  return groups;
}

/** The group that an event belongs to, if it has twins. */
export function twinsOf(doc: CodeDoc, place: EventPlace, options?: TwinOptions): TwinGroup | null {
  const key = placeKey(place);
  return (
    findTwinGroups(doc, options).find((g) => g.members.some((m) => placeKey(m.place) === key)) ?? null
  );
}

/** Give every member of the group the code of one version. */
export function applyVersion<D extends CodeDoc>(doc: D, group: TwinGroup, versionIndex: number): D {
  const version = group.versions[versionIndex];
  if (!version) return doc;
  return setCodes(
    doc,
    group.members
      .filter((m) => m.version !== versionIndex)
      .map((m) => ({ place: m.place, code: version.code }))
  );
}

/** Give every member the code of one version and wrap it as a shared block,
 *  so the members stay the same from now on. */
export function linkTwins<D extends CodeDoc>(
  doc: D,
  group: TwinGroup,
  versionIndex: number,
  name: string
): D {
  const version = group.versions[versionIndex];
  if (!version || sharedNameProblem(name)) return doc;
  return linkPlaces(doc, group.members.map((m) => m.place), name, version.code);
}

/** Link every group whose members are already the same and not yet linked.
 *  Groups with fewer lines than `minLines` (default 2) are skipped: two marker
 *  lines around a one-line event are more clutter than help. */
export function linkAllIdentical<D extends CodeDoc>(
  doc: D,
  options: { minLines?: number } = {}
): { doc: D; linked: string[] } {
  const minLines = options.minLines ?? 2;
  const linked: string[] = [];
  let result = doc;
  for (const group of linkableGroups(doc, minLines)) {
    const name = suggestSharedName(result, group);
    result = linkTwins(result, group, 0, name);
    linked.push(name);
  }
  return { doc: result, linked };
}

/** The groups `linkAllIdentical` would link. */
export const linkableGroups = (doc: CodeDoc, minLines = 2): TwinGroup[] =>
  findTwinGroups(doc).filter(
    (g) => g.identical && g.linkedAs === null && g.versions[0].normal.split("\n").length >= minLines
  );

const SECTION_WORDS: Record<string, string> = {
  codesdown: "press",
  codesup: "release",
  codestimer: "",
  codesload: "preinit",
  codesloadend: "postinit",
  codesunload: "exit",
};

/** A name for the shared block of a group that no other block uses yet. */
export function suggestSharedName(doc: CodeDoc, group: TwinGroup): string {
  const word = SECTION_WORDS[group.section] ?? group.section.replace(/^codes/, "");
  const owner = (group.componentName || "page").replace(/[^A-Za-z0-9_.-]/g, "_");
  const base = (word ? `${owner}_${word}` : owner).slice(0, 22);
  const taken = new Set(sharedGroups(doc).map((g) => g.name));
  if (!taken.has(base)) return base;
  for (let n = 2; ; n++) {
    if (!taken.has(`${base}${n}`)) return `${base}${n}`;
  }
}
