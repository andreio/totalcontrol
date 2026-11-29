// The editable document and the changes that can be made to it. Everything
// here is a pure function from one document to the next, so each change is
// one undo step in useDisplayEditor.
//
// Items that came from the server carry its `key`; items made here have
// `key: null` until a save brings back the server's version of them.

import {
  Catalog,
  CatalogComponent,
  DisplayComponent,
  DisplayPage,
  DisplayProject,
  IdChange,
  Macro,
  SavedPage,
} from "./api";
import { componentName, hasAttr, Rect, TYPE, withValues } from "./model";

/** The part of the project that can be edited. */
export type Doc = { pages: DisplayPage[]; program: string; macros: Macro[] | null };

export const EMPTY_DOC: Doc = { pages: [], program: "", macros: null };

/** Names of pages and components fit in 14 bytes. */
export const NAME_LIMIT = 14;

export const BLANK_TEMPLATE = "blank";

/** The document of a project as the server sent it. */
export const docOf = (project: DisplayProject): Doc => ({
  // A server from before keys sends none; give its items the keys the newer
  // one would, so the rest of the pane can rely on them.
  pages: project.pages.map((page) => {
    const key = page.key === undefined ? page.entry : page.key;
    return {
      ...page,
      key,
      components: page.components.map((component, index) =>
        component.key === undefined ? { ...component, key: `${key}#${index}` } : component
      ),
    };
  }),
  program: project.program,
  macros: project.macros,
});

/** True while a page waits for the server to build it from a system template. */
export const isPendingTemplate = (page: DisplayPage) =>
  page.key === null && page.template !== undefined && page.template !== BLANK_TEMPLATE;

// ---- names -------------------------------------------------------------------

// Nextion Editor's own prefixes, by the type names hmi-server uses.
const PREFIXES: Record<string, string> = {
  page: "page",
  text: "t",
  "scrolling text": "g",
  number: "n",
  xfloat: "x",
  button: "b",
  "dual-state button": "bt",
  "progress bar": "j",
  picture: "p",
  crop: "q",
  hotspot: "m",
  gauge: "z",
  waveform: "s",
  slider: "h",
  timer: "tm",
  variable: "va",
  checkbox: "c",
  radio: "r",
  "qr code": "qr",
  switch: "sw",
  "combo box": "cb",
  "text select": "select",
  sltext: "slt",
  audio: "wav",
  "external picture": "exp",
  gmov: "gm",
  video: "v",
  "data record": "data",
  "file stream": "fs",
  "file browser": "fbrowser",
  touchcap: "tc",
};

/** The short prefix new components of a type are named with: t0, b3, tm1. */
export const namePrefix = (typeName: string) =>
  PREFIXES[typeName] ??
  (typeName
    .split(/[^A-Za-z]+/)
    .filter(Boolean)
    .map((word) => word[0].toLowerCase())
    .join("") ||
    "c");

/** `prefix` plus the lowest number that makes a name nobody has yet. */
export function freeName(prefix: string, taken: ReadonlySet<string>) {
  for (let n = 0; ; n++) {
    const number = String(n);
    const name = prefix.slice(0, NAME_LIMIT - number.length) + number;
    if (!taken.has(name)) return name;
  }
}

/** A name for a copy: the same if it is free, else the same stem with a free number. */
export function copyName(name: string, taken: ReadonlySet<string>) {
  if (name !== "" && !taken.has(name)) return name;
  return freeName(name.replace(/\d+$/, "") || "c", taken);
}

export const namesOn = (page: DisplayPage) => new Set(page.components.map(componentName));

export const pageNames = (doc: Doc) => new Set(doc.pages.map((page) => page.name));

const byteLength = (text: string) => new TextEncoder().encode(text).length;

/** Why a page or component can't have this name, or null if it can. */
export function nameProblem(name: string, others: ReadonlySet<string>): string | null {
  if (name === "") return "A name is needed.";
  if (byteLength(name) > NAME_LIMIT) return `At most ${NAME_LIMIT} characters.`;
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) return "Letters, digits and _ only, not starting with a digit.";
  if (others.has(name)) return "This name is already used.";
  return null;
}

// ---- components ---------------------------------------------------------------

// ---- stable ids ---------------------------------------------------------------
// On the display a component's id is its position in the page, and firmware
// hard-codes those numbers. So a deleted component leaves a placeholder that
// keeps its position: a Variable named _free<id>. Nothing after it moves.

const PLACEHOLDER = /^_free\d+$/;

export const placeholderName = (index: number) => `_free${index}`;

/** A slot left by a deleted component, kept so that later ids stay put. */
export const isPlaceholder = (component: DisplayComponent) =>
  component.type === TYPE.VARIABLE && PLACEHOLDER.test(componentName(component));

/** The ids on a page that are free to take. */
export const freeIds = (page: DisplayPage) =>
  page.components.map((c, index) => (index > 0 && isPlaceholder(c) ? index : -1)).filter((i) => i > 0);

/** What a placeholder is built like: the catalog's Variable, or one from the project. */
export type VariableShape = Pick<DisplayComponent, "type" | "typeName" | "attributes" | "events">;

/** A placeholder for position `index`, built like a new Variable. */
export const placeholderAt = (variable: VariableShape, index: number): DisplayComponent =>
  withValues(
    {
      key: null,
      type: variable.type,
      typeName: variable.typeName,
      attributes: variable.attributes.map((a) => ({ ...a })),
      events: variable.events.map((e) => ({ ...e, code: "" })),
    },
    { objname: placeholderName(index), txt: "" }
  );

/** Placeholders at the very end of a page hold nothing in place. */
const withoutTrailingPlaceholders = (components: DisplayComponent[]) => {
  let end = components.length;
  while (end > 1 && isPlaceholder(components[end - 1])) end--;
  return end === components.length ? components : components.slice(0, end);
};

/**
 * The components of a page with these deleted: each leaves a placeholder,
 * except at the end of the page, where nothing comes after to keep in place.
 */
export function deleteKeepingIds(
  components: DisplayComponent[],
  indexes: ReadonlySet<number>,
  variable: VariableShape
) {
  return withoutTrailingPlaceholders(
    components.map((c, index) => (index > 0 && indexes.has(index) ? placeholderAt(variable, index) : c))
  );
}

/**
 * The saved components whose id differs between two versions of a page.
 * Ones never saved have no id anybody relies on yet, and placeholders are nobody.
 */
export function componentIdChanges(page: string, before: DisplayComponent[], after: DisplayComponent[]): IdChange[] {
  const was = new Map<string, number>();
  before.forEach((c, index) => c.key != null && was.set(c.key, index));
  const changes: IdChange[] = [];
  after.forEach((c, index) => {
    const from = c.key == null ? undefined : was.get(c.key);
    if (from !== undefined && from !== index && !isPlaceholder(c)) {
      changes.push({ page, component: componentName(c), from, to: index });
    }
  });
  return changes;
}

/** The saved pages whose id (their position) differs between two lists of pages. */
export function pageIdChanges(before: DisplayPage[], after: DisplayPage[]): IdChange[] {
  const was = new Map<string, number>();
  before.forEach((p, index) => p.key != null && was.set(p.key, index));
  const changes: IdChange[] = [];
  after.forEach((p, index) => {
    const from = p.key == null ? undefined : was.get(p.key);
    if (from !== undefined && from !== index) changes.push({ page: p.name, component: null, from, to: index });
  });
  return changes;
}

/** Ids are positions; the server sets them on save, this keeps them right meanwhile. */
const renumber = (components: DisplayComponent[]) =>
  components.map((component, index) => {
    const values: Record<string, number | string> = {};
    const id = component.attributes.find((a) => a.name === "id");
    if (id && id.value !== index) values.id = index;
    // A placeholder is named after the id it keeps free.
    if (isPlaceholder(component) && componentName(component) !== placeholderName(index)) {
      values.objname = placeholderName(index);
    }
    return Object.keys(values).length > 0 ? withValues(component, values) : component;
  });

export const withComponents = (page: DisplayPage, components: DisplayComponent[]): DisplayPage => ({
  ...page,
  components: renumber(components),
});

/** A new component of a catalog type, with the editor's defaults. */
export function newComponent(
  entry: CatalogComponent,
  name: string,
  rect?: Partial<Rect>
): DisplayComponent {
  const component: DisplayComponent = {
    key: null,
    type: entry.type,
    typeName: entry.typeName,
    attributes: entry.attributes.map((a) => ({ ...a })),
    events: entry.events.map((e) => ({ ...e, code: "" })),
  };
  const values: Record<string, number | string> = { objname: name };
  if (rect && hasAttr(component, "x")) Object.assign(values, rect);
  return withValues(component, values);
}

/** Independent copies, named so that they can join `page`. */
export function copiesFor(
  page: DisplayPage,
  components: DisplayComponent[],
  offset = { x: 0, y: 0 }
): DisplayComponent[] {
  const taken = namesOn(page);
  return components.map((component) => {
    const name = copyName(componentName(component), taken);
    taken.add(name);
    const values: Record<string, number | string> = { objname: name };
    if (hasAttr(component, "x") && (offset.x || offset.y)) {
      const x = component.attributes.find((a) => a.name === "x")?.value as number;
      const y = component.attributes.find((a) => a.name === "y")?.value as number;
      values.x = x + offset.x;
      values.y = y + offset.y;
    }
    return withValues({ ...component, key: null }, values);
  });
}

/**
 * Move the components at `indexes` so that they sit, in their current order,
 * before what is now at `before` (components.length = the end). Index 0, the
 * page itself, never moves. Returns the new list and where the moved ones are.
 */
export function moveComponents(
  components: DisplayComponent[],
  indexes: number[],
  before: number
): { components: DisplayComponent[]; moved: number[] } {
  const picked = new Set(indexes.filter((i) => i > 0 && i < components.length));
  const target = Math.max(1, Math.min(before, components.length));
  const head: DisplayComponent[] = [];
  const tail: DisplayComponent[] = [];
  const moving: DisplayComponent[] = [];
  components.forEach((component, index) => {
    if (picked.has(index)) moving.push(component);
    else (index < target ? head : tail).push(component);
  });
  return {
    components: [...head, ...moving, ...tail],
    moved: moving.map((_, i) => head.length + i),
  };
}

export type Arrange = "front" | "forward" | "backward" | "back";

/** Where `moveComponents` should put a selection for a drawing-order command. */
export function arrangeTarget(count: number, indexes: number[], how: Arrange) {
  const sorted = [...indexes].sort((a, b) => a - b);
  switch (how) {
    case "front":
      return count;
    case "back":
      return 1;
    case "forward":
      return Math.min(count, sorted[sorted.length - 1] + 2);
    case "backward":
      return Math.max(1, sorted[0] - 1);
  }
}

// ---- pages ----------------------------------------------------------------------

const withPageName = (component: DisplayComponent, name: string) =>
  withValues(component, { objname: name });

/** The page's own component for a new page. */
function newPageComponent(doc: Doc, catalog: Catalog | null, name: string): DisplayComponent {
  const entry = catalog?.components.find((c) => c.type === TYPE.PAGE);
  if (entry) return newComponent(entry, name);
  // The catalog has no page type: take the shape from a page of this project
  // and give it a plain white background.
  const model = doc.pages[0].components[0];
  const blank = withValues(
    { ...model, key: null, events: model.events.map((e) => ({ ...e, code: "" })) },
    { sta: 1, bco: 65535 }
  );
  return withPageName(blank, name);
}

export function newPage(doc: Doc, catalog: Catalog | null, template: string): DisplayPage {
  // A system page (a keyboard) must have exactly its template's name, which
  // is how components refer to it; so a project can hold each one once.
  const name = template === BLANK_TEMPLATE ? freeName("page", pageNames(doc)) : template;
  return {
    key: null,
    entry: "",
    name,
    template,
    components: [newPageComponent(doc, catalog, name)],
  };
}

/** A copy of a page as a new page; its components keep their names. */
export function copyOfPage(doc: Doc, page: DisplayPage): DisplayPage {
  const name = copyName(page.name, pageNames(doc));
  return {
    key: null,
    entry: "",
    name,
    template: isPendingTemplate(page) ? page.template : BLANK_TEMPLATE,
    components: page.components.map((component, index) =>
      index === 0 ? withPageName({ ...component, key: null }, name) : { ...component, key: null }
    ),
  };
}

/** A page's name is also the name of its own component. */
export const renamedPage = (page: DisplayPage, name: string): DisplayPage => ({
  ...page,
  name,
  components: page.components.map((c, i) => (i === 0 ? withPageName(c, name) : c)),
});

// ---- what changed -----------------------------------------------------------------

export type Change = {
  text: string;
  /** Adds, removes or reorders pages or components, rather than changing values. */
  structural: boolean;
};

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;

/** Code without the comment lines that hold block descriptions (`//@block`, `//@page`, `//@+`). */
const withoutMarkers = (code: string) =>
  code
    .split("\n")
    .filter((line) => !/^\s*\/\/@(?:(?:block|page|theme|layout)(?=\s|$)|\+)/.test(line))
    .join("\n");

function componentChanges(page: DisplayPage, was: DisplayPage, changes: Change[]) {
  const before = new Map(was.components.map((c) => [c.key, c]));
  const kept = new Set<string>();
  const added: string[] = [];
  for (const component of page.components) {
    const old = component.key == null ? undefined : before.get(component.key);
    if (!old) {
      added.push(componentName(component));
      continue;
    }
    kept.add(component.key as string);
    if (old === component) continue;
    const what: string[] = [];
    component.attributes.forEach((attribute, i) => {
      // Ids follow the order and are the server's to set.
      if (attribute.name !== "id" && attribute.value !== old.attributes[i]?.value) what.push(attribute.name);
    });
    component.events.forEach((event, i) => {
      const before = old.events[i]?.code;
      if (event.code === before) return;
      // The lines blocks keep their descriptions in (blocks/storage.ts) are spoken of block by block (blocks/changes.ts).
      if (component === page.components[0] && before !== undefined && withoutMarkers(event.code) === withoutMarkers(before)) return;
      what.push(`${event.label} event`);
    });
    if (what.length > 0) {
      const shown = what.length > 4 ? [...what.slice(0, 3), `${what.length - 3} more`] : what;
      // The page's own component has the page's name; "main.main" would read as a slip.
      const owner = component === page.components[0] ? `${page.name} (page)` : `${page.name}.${componentName(component)}`;
      changes.push({ text: `${owner}: ${shown.join(", ")}`, structural: false });
    }
  }
  const gone = was.components.filter((c) => !kept.has(c.key as string));
  const removed = gone.filter((c) => !isPlaceholder(c)).map(componentName);
  const freed = gone.filter(isPlaceholder).length;
  // Placeholders are slots, not components: they are spoken of as ids below.
  for (let i = added.length - 1; i >= 0; i--) if (PLACEHOLDER.test(added[i])) added.splice(i, 1);
  if (freed > 0) {
    changes.push({ text: `${page.name}: gave up ${plural(freed, "free id")}`, structural: true });
  }
  const moved = componentIdChanges(page.name, was.components, page.components);
  if (moved.length > 0) {
    changes.push({
      text: `${page.name}: ${plural(moved.length, "component")} ${moved.length === 1 ? "changes" : "change"} id (${moved
        .slice(0, 3)
        .map((m) => `${m.component} ${m.from}→${m.to}`)
        .join(", ")}${moved.length > 3 ? ", …" : ""})`,
      structural: true,
    });
  }
  if (added.length > 0) {
    changes.push({
      text: `${page.name}: added ${added.length > 4 ? plural(added.length, "component") : added.join(", ")}`,
      structural: true,
    });
  }
  if (removed.length > 0) {
    changes.push({
      text: `${page.name}: deleted ${removed.length > 4 ? plural(removed.length, "component") : removed.join(", ")}`,
      structural: true,
    });
  }
  const order = page.components.filter((c) => c.key != null && kept.has(c.key)).map((c) => c.key);
  const oldOrder = was.components.filter((c) => kept.has(c.key as string)).map((c) => c.key);
  if (order.some((key, i) => key !== oldOrder[i])) {
    if (moved.length === 0) changes.push({ text: `${page.name}: changed the drawing order`, structural: true });
  }
}

/** What a save would change, in words. Empty when the documents hold the same. */
export function describeChanges(saved: Doc, doc: Doc): Change[] {
  if (saved === doc) return [];
  const changes: Change[] = [];
  const before = new Map(saved.pages.map((page) => [page.key, page]));
  const kept = new Set<string>();
  for (const page of doc.pages) {
    const was = page.key == null ? undefined : before.get(page.key);
    if (!was) {
      changes.push({
        text: isPendingTemplate(page)
          ? `Added page ${page.name} (${page.template})`
          : `Added page ${page.name} with ${plural(page.components.length - 1, "component")}`,
        structural: true,
      });
      continue;
    }
    kept.add(page.key as string);
    if (was !== page) componentChanges(page, was, changes);
  }
  for (const page of saved.pages) {
    if (!kept.has(page.key as string)) changes.push({ text: `Deleted page ${page.name}`, structural: true });
  }
  const order = doc.pages.filter((p) => p.key != null && kept.has(p.key)).map((p) => p.key);
  const oldOrder = saved.pages.filter((p) => kept.has(p.key as string)).map((p) => p.key);
  const movedPages = pageIdChanges(saved.pages, doc.pages);
  if (movedPages.length > 0) {
    changes.push({
      text: `${plural(movedPages.length, "page")} ${movedPages.length === 1 ? "changes" : "change"} id (${movedPages
        .map((m) => `${m.page} ${m.from}→${m.to}`)
        .join(", ")})`,
      structural: true,
    });
  } else if (order.some((key, i) => key !== oldOrder[i])) {
    changes.push({ text: "Changed the page order", structural: true });
  }
  if (doc.program !== saved.program) changes.push({ text: "Startup script", structural: false });
  if (doc.macros !== saved.macros) {
    const was = new Map((saved.macros ?? []).map((m) => [m.name, m.code]));
    const now = doc.macros ?? [];
    const edited = now.filter((m) => was.get(m.name) !== m.code).map((m) => m.name || "(unnamed)");
    const sameOrder =
      now.length === was.size && now.every((m, i) => m.name === (saved.macros ?? [])[i]?.name);
    if (edited.length > 0) {
      changes.push({
        text: `Macros: ${edited.length > 4 ? plural(edited.length, "macro") : edited.join(", ")}`,
        structural: false,
      });
    } else if (!sameOrder) {
      changes.push({ text: "Macros: list changed", structural: false });
    }
  }
  return changes;
}

// ---- what a save sends --------------------------------------------------------------

// Attributes that components saved by older editors carry and the current
// one has dropped. `disup` is in every component of a 1.61 project, pages
// included, and in none of 1.68.
const LEGACY_ATTRIBUTES = new Set(["disup"]);

/**
 * A component made here, as the server can take it. The server builds it from
 * its catalog (the current editor's structure) and refuses an attribute or an
 * event that structure lacks. A copy of a component from a project saved by
 * an older editor can have such: they are left out. The page type is not in
 * the catalog, so there only the attributes known to be gone are dropped.
 */
function creatable(component: DisplayComponent, catalog: Catalog | null | undefined): DisplayComponent {
  const entry = catalog?.components.find((c) => c.type === component.type);
  const attributes = entry
    ? component.attributes.filter((a) => entry.attributes.some((known) => known.name === a.name))
    : component.attributes.filter((a) => !LEGACY_ATTRIBUTES.has(a.name));
  const events = entry
    ? component.events.filter((e) => entry.events.some((known) => known.section === e.section))
    : component.events;
  return attributes.length === component.attributes.length && events.length === component.events.length
    ? component
    : { ...component, attributes, events };
}

/**
 * Every page and component with its key, which is how the server tells them
 * apart. `catalog` is what the server builds new components from.
 */
export const pagesToSave = (doc: Doc, catalog?: Catalog | null): SavedPage[] =>
  doc.pages.map((page) => ({
    key: page.key ?? null,
    entry: page.entry,
    name: page.name,
    ...(page.key == null ? { template: page.template ?? BLANK_TEMPLATE } : {}),
    components: isPendingTemplate(page)
      ? null
      : page.components.map((component) =>
          component.key == null ? { ...creatable(component, catalog), key: null } : { ...component, key: component.key }
        ),
  }));
