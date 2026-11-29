// Shared page layout: pages that keep the same components at the same ids.
//
// The firmware uses one table of component ids for several pages (the three
// performance pages of the real project), so those pages must hold the same
// component, under the same name, at each of those ids. A layout records which
// pages and which components; this file says whether that still holds, keeps
// it holding when a shared component is edited, added or deleted, and never
// moves an id to do so (pages are padded with free ids instead).
//
// A layout is stored in the startup script: `//@layout NAME {json}`.
//
// Pure, so it runs under Node for the tests.

import type { DisplayComponent, DisplayPage } from "../api";
import { deleteKeepingIds, Doc, isPlaceholder, placeholderAt, VariableShape, withComponents } from "../document";
import { componentName, TYPE } from "../model";
import { addBlock, ApplyOptions } from "./blocks";
import { partNames } from "./plan";
import { readPageBlocks, readProjectBlocks, stableJson, writePageBlocks, writeProjectBlocks } from "./storage";
import { BlockContext, BlockError, BlockSpec, Layout } from "./types";
import type { Rect } from "../model";

export type SharedSlot = {
  name: string;
  /** The id it has on the layout's first page; null if that page lacks it. */
  id: number | null;
  /**
   * "same": on every page, at the same id, with the same values and code.
   * "differs": at the same id everywhere, but values or code differ (see `differences`).
   * "misplaced": a page has it at another id, or has something else at its id.
   * "missing": a page doesn't have it.
   */
  state: "same" | "differs" | "misplaced" | "missing";
  /** In words, one per page and thing that differs. */
  differences: string[];
};

export type LayoutStatus = {
  layout: Layout;
  /** Page names of the layout that the project doesn't have. */
  missingPages: string[];
  slots: SharedSlot[];
  ok: boolean;
};

const pagesOf = (doc: Doc, layout: Layout): DisplayPage[] =>
  layout.pages.map((name) => doc.pages.find((page) => page.name === name)).filter((p): p is DisplayPage => !!p);

const indexOfName = (page: DisplayPage, name: string) =>
  page.components.findIndex((c, index) => index > 0 && componentName(c) === name);

/** Attributes that follow from others or from the position in the page: never compared, never carried over. */
const DERIVED = new Set(["id", "endx", "endy"]);

/** What two copies of a shared component differ in: attribute names and event sections. */
function differing(a: DisplayComponent, b: DisplayComponent, vary: ReadonlySet<string>): string[] {
  const out: string[] = [];
  if (a.type !== b.type) return ["type"];
  const other = new Map(b.attributes.map((attribute) => [attribute.name, attribute.value]));
  for (const attribute of a.attributes) {
    if (DERIVED.has(attribute.name) || vary.has(attribute.name)) continue;
    if (other.get(attribute.name) !== attribute.value) out.push(attribute.name);
  }
  const code = new Map(b.events.map((event) => [event.section, event.code]));
  for (const event of a.events) {
    if (vary.has(event.section)) continue;
    if ((code.get(event.section) ?? "") !== event.code) out.push(event.section);
  }
  return out;
}

/** Whether the pages of a layout still hold its shared components alike, slot by slot. */
export function layoutStatus(doc: Doc, layout: Layout): LayoutStatus {
  const pages = pagesOf(doc, layout);
  const missingPages = layout.pages.filter((name) => !doc.pages.some((page) => page.name === name));
  const first = pages[0];
  const slots: SharedSlot[] = layout.shared.map((name) => {
    const id = first ? indexOfName(first, name) : -1;
    const slot: SharedSlot = { name, id: id > 0 ? id : null, state: "same", differences: [] };
    if (!first || id < 0) {
      slot.state = "missing";
      slot.differences.push(`${layout.pages[0]} has no ${name}`);
      return slot;
    }
    const vary = new Set(layout.vary?.[name] ?? []);
    for (const page of pages.slice(1)) {
      const at = indexOfName(page, name);
      if (at < 0) {
        slot.state = "missing";
        slot.differences.push(`${page.name} has no ${name}`);
      } else if (at !== id) {
        if (slot.state !== "missing") slot.state = "misplaced";
        slot.differences.push(`${name} is id ${id} on ${first.name} and id ${at} on ${page.name}`);
      } else {
        const what = differing(first.components[id], page.components[at], vary);
        if (what.length > 0) {
          if (slot.state === "same") slot.state = "differs";
          slot.differences.push(`${page.name}.${name} differs from ${first.name}.${name} in ${what.join(", ")}`);
        }
      }
    }
    return slot;
  });
  return { layout, missingPages, slots, ok: missingPages.length === 0 && slots.every((slot) => slot.state === "same") };
}

/**
 * Groups of pages that already share components: the same name and type at
 * the same id on each. For every group the result is a layout that describes
 * the pages exactly as they are: what the shared components differ in today
 * is recorded as allowed (`vary`), so adopting it changes nothing and reports
 * nothing. `least` is how many shared components make a group.
 */
export function suggestLayouts(doc: Doc, least = 8): Layout[] {
  const taken = new Set(readProjectBlocks(doc).layouts.flatMap((layout) => layout.pages));
  const candidates = doc.pages.filter((page) => !taken.has(page.name));
  const out: Layout[] = [];
  const grouped = new Set<string>();
  const sharedBy = (a: DisplayPage, b: DisplayPage) => {
    const names: string[] = [];
    a.components.forEach((component, index) => {
      const other = b.components[index];
      if (index === 0 || !other || isPlaceholder(component)) return;
      if (component.type === other.type && componentName(component) === componentName(other)) names.push(componentName(component));
    });
    return names;
  };
  for (const page of candidates) {
    if (grouped.has(page.name)) continue;
    const members = [page];
    let shared: string[] | null = null;
    for (const other of candidates) {
      if (other === page || grouped.has(other.name)) continue;
      const common = sharedBy(page, other);
      const kept: string[] = shared ? shared.filter((name) => common.includes(name)) : common;
      if (kept.length >= least) {
        members.push(other);
        shared = kept;
      }
    }
    if (members.length < 2 || !shared) continue;
    for (const member of members) grouped.add(member.name);
    const vary: Record<string, string[]> = {};
    for (const name of shared) {
      const id = indexOfName(page, name);
      const what = new Set<string>();
      for (const other of members.slice(1)) {
        for (const item of differing(page.components[id], other.components[id], new Set())) what.add(item);
      }
      if (what.size > 0) vary[name] = [...what].sort();
    }
    const names = new Set([...out, ...readProjectBlocks(doc).layouts].map((l) => l.name));
    let layoutName = "shared";
    for (let n = 2; names.has(layoutName); n++) layoutName = `shared${n}`;
    out.push({
      name: layoutName,
      pages: members.map((member) => member.name),
      shared,
      ...(Object.keys(vary).length > 0 ? { vary } : {}),
    });
  }
  return out;
}

export const layoutsOf = (doc: Doc): Layout[] => readProjectBlocks(doc).layouts;

export const layoutOfPage = (doc: Doc, pageName: string): Layout | undefined =>
  layoutsOf(doc).find((layout) => layout.pages.includes(pageName));

/** Record a layout, replace the one of that name, or remove it (`layout` null). Only marker lines change. */
export function setLayout(doc: Doc, name: string, layout: Layout | null): Doc {
  const current = readProjectBlocks(doc);
  const others = current.layouts.filter((l) => l.name !== name);
  const at = current.layouts.findIndex((l) => l.name === name);
  const layouts = layout ? (at < 0 ? [...others, layout] : current.layouts.map((l) => (l.name === name ? layout : l))) : others;
  return writeProjectBlocks(doc, { theme: current.theme, layouts });
}

/** A copy of `source` for another page: the values and code of the source, the other page's own where they may vary. */
function carried(source: DisplayComponent, target: DisplayComponent, vary: ReadonlySet<string>): DisplayComponent {
  if (source.type !== target.type) return target;
  const values = new Map(source.attributes.map((attribute) => [attribute.name, attribute.value]));
  const code = new Map(source.events.map((event) => [event.section, event.code]));
  let changed = false;
  const attributes = target.attributes.map((attribute) => {
    const value = values.get(attribute.name);
    if (DERIVED.has(attribute.name) || vary.has(attribute.name) || value === undefined || value === attribute.value) return attribute;
    changed = true;
    return { ...attribute, value } as typeof attribute;
  });
  const events = target.events.map((event) => {
    const text = code.get(event.section);
    if (vary.has(event.section) || text === undefined || text === event.code) return event;
    changed = true;
    return { ...event, code: text };
  });
  return changed ? { ...target, attributes, events } : target;
}

/** The blocks of a page whose parts are all shared: they belong to the layout too. */
const sharedBlocks = (page: DisplayPage, shared: ReadonlySet<string>): BlockSpec[] =>
  readPageBlocks(page).blocks.filter((spec) => partNames(spec).every((name) => shared.has(name)));

function copyBlocks(from: DisplayPage, to: DisplayPage, shared: ReadonlySet<string>, only?: ReadonlySet<string>): DisplayPage {
  const source = sharedBlocks(from, shared).filter((spec) => !only || partNames(spec).some((name) => only.has(name)));
  if (source.length === 0) return to;
  const current = readPageBlocks(to);
  const names = new Set(source.map((spec) => spec.name));
  const blocks = [...current.blocks.filter((spec) => !names.has(spec.name)), ...source];
  // Keep the order the target page had, new ones last.
  const order = new Map(current.blocks.map((spec, index) => [spec.name, index]));
  blocks.sort((a, b) => (order.get(a.name) ?? 1e9) - (order.get(b.name) ?? 1e9));
  // The blink goes along when its timer and variables are shared and the page has none of its own.
  const blink = readPageBlocks(from).record.blink;
  const record =
    blink && !current.record.blink && [blink.timer, blink.mask, blink.level, blink.test, blink.rising].every((n) => n === "" || shared.has(n))
      ? { ...current.record, blink }
      : current.record;
  return writePageBlocks(to, { record, blocks });
}

/**
 * Make the shared components of every page of a layout equal to those of
 * `fromPage` (all of them, or only `names`). Components keep their ids; a
 * page that has a shared component at another id, or lacks it, is left alone
 * for that component (see `layoutStatus`). Attributes listed in `vary` stay
 * each page's own. Blocks made only of shared parts are carried over as well.
 */
export function syncLayout(doc: Doc, layoutName: string, fromPage: string, names?: string[]): Doc {
  const layout = layoutsOf(doc).find((l) => l.name === layoutName);
  const source = doc.pages.find((page) => page.name === fromPage);
  if (!layout || !source || !layout.pages.includes(fromPage)) return doc;
  const wanted = new Set(names ?? layout.shared);
  const shared = new Set(layout.shared);
  let changed = false;
  const pages = doc.pages.map((page) => {
    if (page === source || !layout.pages.includes(page.name)) return page;
    let next = page;
    const components = page.components.map((component, index) => {
      const name = componentName(component);
      if (index === 0 || !wanted.has(name) || !shared.has(name)) return component;
      const from = source.components[index];
      if (!from || componentName(from) !== name) return component;
      return carried(from, component, new Set(layout.vary?.[name] ?? []));
    });
    if (components.some((c, i) => c !== page.components[i])) next = { ...page, components };
    next = copyBlocks(source, next, shared, names ? wanted : undefined);
    if (next !== page) changed = true;
    return next;
  });
  return changed ? { ...doc, pages } : doc;
}

/**
 * Carry an edit of a shared component over to the other pages of its layout.
 * Call with the document before and after an edit: where exactly one page of
 * a layout changed a shared component that was the same on all its pages
 * before, the other pages get that change. Where the copies already differed,
 * nothing is overwritten. Returns `after` itself when there is nothing to do.
 */
export function propagateLayouts(before: Doc, after: Doc): Doc {
  if (before === after || before.pages === after.pages) return after;
  let result = after;
  for (const layout of layoutsOf(after)) {
    const was = layoutStatus(before, layout);
    const now = layoutStatus(after, layout);
    for (const slot of now.slots) {
      if (slot.state !== "differs") continue;
      if (was.slots.find((s) => s.name === slot.name)?.state !== "same") continue;
      const edited = layout.pages.filter((name) => {
        const a = before.pages.find((page) => page.name === name);
        const b = after.pages.find((page) => page.name === name);
        if (!a || !b) return false;
        const i = indexOfName(a, slot.name);
        return i > 0 && a.components[i] !== b.components[i] && stableJson(a.components[i]) !== stableJson(b.components[i]);
      });
      if (edited.length === 1) result = syncLayout(result, layout.name, edited[0], [slot.name]);
    }
  }
  return result;
}

const variableShape = (ctx: BlockContext): VariableShape => {
  const entry = ctx.catalog.components.find((c) => c.type === TYPE.VARIABLE);
  if (!entry) throw new BlockError("this display has no variable component");
  return entry;
};

/** The pages of a layout, each padded with free ids to the length of the longest: the next id is the same on all. */
function aligned(doc: Doc, layout: Layout, ctx: BlockContext): Doc {
  const length = Math.max(...pagesOf(doc, layout).map((page) => page.components.length));
  const variable = variableShape(ctx);
  return {
    ...doc,
    pages: doc.pages.map((page) => {
      if (!layout.pages.includes(page.name) || page.components.length === length) return page;
      const pad: DisplayComponent[] = [];
      for (let index = page.components.length; index < length; index++) pad.push(placeholderAt(variable, index));
      return withComponents(page, [...page.components, ...pad]);
    }),
  };
}

const needLayout = (doc: Doc, layoutName: string): Layout => {
  const layout = layoutsOf(doc).find((l) => l.name === layoutName);
  if (!layout) throw new BlockError(`there is no layout called ${layoutName}`);
  return layout;
};

/**
 * Add a component to every page of a layout at the same new id. Shorter pages
 * are first padded with free ids, so no existing id moves on any page.
 */
export function addShared(doc: Doc, layoutName: string, component: DisplayComponent, ctx: BlockContext): Doc {
  const layout = needLayout(doc, layoutName);
  const name = componentName(component);
  for (const page of pagesOf(doc, layout)) {
    if (indexOfName(page, name) > 0) throw new BlockError(`${page.name} already has a component called ${name}`);
  }
  const padded = aligned(doc, layout, ctx);
  const next: Doc = {
    ...padded,
    pages: padded.pages.map((page) =>
      layout.pages.includes(page.name) ? withComponents(page, [...page.components, { ...component, key: null }]) : page
    ),
  };
  return setLayout(next, layoutName, { ...layout, shared: [...layout.shared, name] });
}

/**
 * Add a drawn block to every page of a layout: the same components at the
 * same new ids on each, and the block recorded on each page.
 */
export function addSharedBlock(
  doc: Doc,
  layoutName: string,
  spec: BlockSpec,
  rect: Rect,
  ctx: BlockContext,
  options: ApplyOptions = {}
): Doc {
  const layout = needLayout(doc, layoutName);
  let next = aligned(doc, layout, ctx);
  const added = new Set<string>();
  for (const name of layout.pages) {
    const pageIndex = next.pages.findIndex((page) => page.name === name);
    if (pageIndex < 0) continue;
    const before = new Set(next.pages[pageIndex].components.map(componentName));
    // Free ids differ from page to page; shared parts must not.
    next = addBlock(next, pageIndex, spec, rect, ctx, { ...options, useFree: undefined });
    for (const component of next.pages[pageIndex].components) {
      if (!before.has(componentName(component))) added.add(componentName(component));
    }
  }
  return setLayout(next, layoutName, { ...layout, shared: [...layout.shared, ...[...added].filter((n) => !layout.shared.includes(n))] });
}

/**
 * Delete a shared component from every page of its layout. Each page keeps a
 * free id in its place, so the ids after it stay aligned.
 */
export function removeShared(doc: Doc, layoutName: string, name: string, ctx: BlockContext): Doc {
  const layout = needLayout(doc, layoutName);
  const variable = variableShape(ctx);
  const next: Doc = {
    ...doc,
    pages: doc.pages.map((page) => {
      const index = layout.pages.includes(page.name) ? indexOfName(page, name) : -1;
      return index > 0 ? withComponents(page, deleteKeepingIds(page.components, new Set([index]), variable)) : page;
    }),
  };
  const vary = { ...layout.vary };
  delete vary[name];
  return setLayout(next, layoutName, { ...layout, shared: layout.shared.filter((n) => n !== name), vary });
}
