// Operations on blocks: add, change, regenerate, move, delete, and the check
// that says whether a block's components still are what the block describes.
//
// Every function takes a document and returns a new one (or the same one when
// nothing changes). None of them moves an existing component: new parts are
// appended to the page, deleted parts leave a `_free<N>` placeholder, and no
// part is ever renamed. A component is only rebuilt in place (same id, same
// name) when the block needs another type of component there.
//
// A block whose components were changed elsewhere is "detached": the
// functions here then change only what was asked (the description) and leave
// the components alone, unless called with `force`.
//
// Pure, so it runs under Node for the tests.

import type { CatalogComponent, DisplayComponent, DisplayPage } from "../api";
import {
  deleteKeepingIds,
  Doc,
  freeIds,
  isPlaceholder,
  NAME_LIMIT,
  newComponent,
  newPage,
  placeholderAt,
  VariableShape,
  withComponents,
} from "../document";
import { componentName, intAttr, Rect, rectOf, textAttr, TYPE, typeInfo, withValues } from "../model";
import { BlinkTarget, blinkCode, sameCode } from "./blink";
import {
  blockRect,
  componentNamed,
  effectiveArt,
  fillLines,
  genNames,
  hasLitState,
  indexNamed,
  instanceName,
  instancesOf,
  isPattern,
  keyboardPage,
  KIND_TRAITS,
  MIN_SIDE,
  PartPlan,
  partNames,
  pictureId,
  planInstance,
  repeatRect,
  shapeParts,
} from "./plan";
import { BLOCK_NAME, genBody, genRegions, readPageBlocks, removeGen, setGen, writePageBlocks } from "./storage";
import {
  BlinkEngine,
  BlockConsent,
  BlockContext,
  BlockError,
  BlockInstance,
  BlockSpec,
  GEN_PREFIX,
  NO_PICTURE,
  PageBlocks,
  PageRecord,
  SheetName,
} from "./types";
import type { BlockState } from "./art/types";

// ---- finding ----------------------------------------------------------------------

export const pageBlocksOf = (doc: Doc, pageIndex: number): PageBlocks =>
  doc.pages[pageIndex] ? readPageBlocks(doc.pages[pageIndex]) : { record: {}, blocks: [], problems: [] };

export const findBlock = (page: DisplayPage, name: string): BlockSpec | undefined =>
  readPageBlocks(page).blocks.find((block) => block.name === name);

/** The block a component belongs to, which copy of it, and as what; null if it is nobody's part. */
export function blockOfComponent(
  page: DisplayPage,
  name: string
): { spec: BlockSpec; instance: BlockInstance; roles: string[] } | null {
  for (const spec of readPageBlocks(page).blocks) {
    for (const instance of instancesOf(spec)) {
      const roles = Object.keys(instance.parts).filter((role) => instance.parts[role] === name);
      if (roles.length > 0) return { spec, instance, roles };
      const { longPress, repeat } = spec.behaviours ?? {};
      if (longPress && instanceName(longPress.timer, instance) === name) return { spec, instance, roles: ["longPress"] };
      if (repeat && instanceName(repeat.timer, instance) === name) return { spec, instance, roles: ["repeat"] };
    }
  }
  return null;
}

// ---- what differs -----------------------------------------------------------------

export type Difference = {
  /** The component it is about. */
  part: string;
  /** "order": a part is drawn before one that should lie under it, and so is covered on the display. */
  what: "missing" | "type" | "place" | "attribute" | "picture" | "code" | "order";
  /** The attribute or event section. */
  where?: string;
  expected?: string | number;
  actual?: string | number | null;
  /** In words, for showing as it is. */
  text: string;
};

export type BlockStatus = {
  /** The block's name; for the page's blink, the timer's. */
  name: string;
  /**
   * "ok": the components are what the block describes.
   * "pending": they will be once the pictures are made (the next save).
   * "detached": they differ; `differences` says how. Nothing is overwritten unasked.
   * "broken": a part the block is built on no longer exists.
   */
  state: "ok" | "pending" | "detached" | "broken";
  differences: Difference[];
};

const eventCode = (component: DisplayComponent, section: string): string | null =>
  component.events.find((e) => e.section === section)?.code ?? null;

const pictureAttribute = (component: DisplayComponent): string | null => {
  if (component.type === TYPE.CROP) return "picc";
  if (component.type === TYPE.PICTURE) return "pic";
  const sta = intAttr(component, "sta");
  if (sta === 0 && intAttr(component, "picc") !== undefined) return "picc";
  if (sta === 2 && intAttr(component, "pic") !== undefined) return "pic";
  return null;
};

/** The picture attribute a wrapped component shows its state with, if it has one. */
export const stateAttribute = pictureAttribute;

const hasLine = (code: string | null, line: string) =>
  (code ?? "").split("\n").some((l) => l.trim().replace(/\s*\/\/.*$/, "") === line);

function wrapDifferences(instance: BlockInstance, page: DisplayPage): { broken: boolean; list: Difference[] } {
  const { spec } = instance;
  const list: Difference[] = [];
  let broken = false;
  const seen = new Set<string>();
  for (const name of Object.values(instance.parts)) {
    if (seen.has(name)) continue;
    seen.add(name);
    if (!componentNamed(page, name)) {
      broken = true;
      list.push({ part: name, what: "missing", text: `${name} no longer exists` });
    }
  }
  if (broken) return { broken, list };
  const state = componentNamed(page, instance.parts.state ?? instance.name);
  const touch = componentNamed(page, instance.parts.touch ?? instance.name);
  const label = instance.parts.label ? componentNamed(page, instance.parts.label) : undefined;
  if (label && textAttr(label, "txt") === undefined) {
    list.push({ part: instance.parts.label, what: "type", text: `${instance.parts.label} can't show text` });
  }
  const pictures = spec.pictures ?? {};
  if (state && instance.parts.state) {
    const attribute = pictureAttribute(state);
    const stateName = componentName(state);
    const builtIn = state.type === TYPE.BUTTON || state.type === TYPE.DUAL_STATE_BUTTON;
    if (spec.kind === "button" && pictures.normal !== undefined && pictures.pressed !== undefined) {
      if (builtIn) {
        const expect: [string, number][] = [["pic", pictures.normal], ["pic2", pictures.pressed]];
        for (const [name, id] of expect) {
          const actual = intAttr(state, name);
          if (actual !== id) {
            list.push({
              part: stateName,
              what: "picture",
              where: name,
              expected: id,
              actual: actual ?? null,
              text: `${stateName}.${name} is ${actual}, the block says picture ${id}`,
            });
          }
        }
      } else if (attribute && touch) {
        const expect: [string, string, number][] = [
          ["codesdown", "pressed", pictures.pressed],
          ["codesup", "released", pictures.normal],
        ];
        for (const [section, when, id] of expect) {
          const line = `${stateName}.${attribute}=${id}`;
          if (!hasLine(eventCode(touch, section), line)) {
            list.push({
              part: componentName(touch),
              what: "code",
              where: section,
              expected: line,
              text: `${componentName(touch)} no longer runs ${line} when ${when}`,
            });
          }
        }
      }
    }
    if (spec.kind === "toggle" && attribute && !builtIn) {
      const allowed = [pictures.normal, pictures.on].filter((id): id is number => id !== undefined);
      const actual = intAttr(state, attribute);
      if (allowed.length > 0 && actual !== undefined && actual !== NO_PICTURE && !allowed.includes(actual)) {
        list.push({
          part: stateName,
          what: "picture",
          where: attribute,
          actual,
          text: `${stateName}.${attribute} is ${actual}, which is neither its off picture nor its on picture (${allowed.join(", ")})`,
        });
      }
    }
  }
  return { broken, list };
}

/** True if the copies of a repeater are laid out by the block (a grid) and not placed one by one. */
const isGrid = (spec: BlockSpec) => spec.repeat?.cols !== undefined;

/** The box each copy of a drawn block should have; null where it can't be known. */
export function instanceRects(spec: BlockSpec, page: DisplayPage): (Rect | null)[] {
  const instances = instancesOf(spec);
  if (!isGrid(spec)) return instances.map((instance) => blockRect(instance, page));
  const first = instances[0] ? blockRect(instances[0], page) : null;
  return instances.map((_, index) => (index === 0 || !first ? first : repeatRect(spec, first, index)));
}

const RECT_KEYS = ["x", "y", "w", "h"] as const;

// ---- drawing order ------------------------------------------------------------------
// The display draws a page's components in the order of their ids, and a touch
// goes to the topmost one. A block's plan lists its parts from the bottom up
// (art, texts over it, the touch area on top), so where two parts overlap the
// later one of the plan must have the higher id.

const overlaps = (a: Rect, b: Rect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

type Placed = { plan: PartPlan; index: number; rect: Rect; saved: boolean };

/**
 * The parts of one copy that are on the page and have a place on screen, in
 * the plan's order. `pinned` are names that count as saved whatever their
 * component says (a part that was just rebuilt as another type at its id).
 */
function placedParts(plans: PartPlan[], page: DisplayPage, pinned?: ReadonlySet<string>): Placed[] {
  const out: Placed[] = [];
  for (const plan of plans) {
    if (!plan.rect) continue;
    const index = indexNamed(page, plan.name);
    const component = index > 0 ? page.components[index] : undefined;
    if (!component || intAttr(component, "x") === undefined) continue;
    out.push({ plan, index, rect: rectOf(component), saved: component.key != null || pinned?.has(plan.name) === true });
  }
  return out;
}

/** Pairs of a copy's parts in the wrong order: `over` should be on top of `under` and has the lower id. */
function orderProblems(placed: Placed[]): { over: Placed; under: Placed }[] {
  const out: { over: Placed; under: Placed }[] = [];
  placed.forEach((over, j) => {
    for (let i = 0; i < j; i++) {
      const under = placed[i];
      if (under.index > over.index && overlaps(under.rect, over.rect)) out.push({ over, under });
    }
  });
  return out;
}

const coveredText = (over: Placed, under: Placed) => {
  const top = `${under.plan.name} (id ${under.index})`;
  const low = `${over.plan.name} (id ${over.index})`;
  if (over.plan.type === TYPE.HOTSPOT) return `${top} lies over ${low}, the area that should take the touch`;
  if (over.plan.type === TYPE.TEXT) return `${top} is drawn over ${low}: on the display its text never shows`;
  return `${top} is drawn over ${low}, which should be on top of it`;
};

/**
 * The page with the parts of each copy in drawing order. Parts that were
 * never saved (`key` null) have ids nobody relies on, so they are rearranged
 * among the ids they hold. A saved part (or one of `pinned`) only moves when
 * the order can't be had otherwise: its id then goes to a part that has to
 * lie under it, and it gets a later one itself, under the same name. The
 * caller says what moved (`savedMoves`) and asks before it keeps the result.
 */
function arranged(page: DisplayPage, copies: PartPlan[][], ctx: BlockContext, pinned: ReadonlySet<string>): DisplayPage {
  let components = page.components;
  for (const plans of copies) {
    const current: DisplayPage = components === page.components ? page : { ...page, components };
    const placed = placedParts(plans, current, pinned);
    if (orderProblems(placed).length === 0) continue;
    const forced = new Set<Placed>();
    let assigned = new Map<Placed, number>();
    let length = components.length;
    for (let attempt = 0; attempt <= placed.length; attempt++) {
      const movable = (entry: Placed) => !entry.saved || forced.has(entry);
      const pool = placed.filter(movable).map((entry) => entry.index).sort((a, b) => a - b);
      assigned = new Map();
      length = components.length;
      let again = false;
      for (let j = 0; j < placed.length && !again; j++) {
        const entry = placed[j];
        let floor = 0;
        for (let i = 0; i < j; i++) if (overlaps(placed[i].rect, entry.rect)) floor = Math.max(floor, assigned.get(placed[i])!);
        if (!movable(entry)) {
          if (entry.index > floor) assigned.set(entry, entry.index);
          else {
            forced.add(entry);
            again = true;
          }
          continue;
        }
        const at = pool.findIndex((slot) => slot > floor);
        if (at >= 0) assigned.set(entry, pool.splice(at, 1)[0]);
        else assigned.set(entry, length++);
      }
      if (!again) break;
    }
    const next = components.slice();
    while (next.length < length) next.push(next[0]);
    const vacated = new Set(placed.filter((entry) => assigned.get(entry) !== entry.index).map((entry) => entry.index));
    for (const entry of placed) {
      const slot = assigned.get(entry)!;
      if (slot === entry.index) continue;
      // A saved part that moves is a new component as far as the file goes: the one that was saved is gone.
      next[slot] = components[entry.index].key != null ? { ...components[entry.index], key: null } : components[entry.index];
      vacated.delete(slot);
    }
    for (const slot of vacated) next[slot] = placeholderAt(variableShape(ctx), slot);
    let end = next.length;
    while (end > 1 && isPlaceholder(next[end - 1])) end--;
    components = next.slice(0, end);
  }
  return components === page.components ? page : withComponents(page, components);
}

/** The saved components among `names` that are at another id now, each as a sentence. */
function savedMoves(before: DisplayPage, after: DisplayPage, names: ReadonlySet<string>): string[] {
  const out: string[] = [];
  for (const name of names) {
    const was = indexNamed(before, name);
    const now = indexNamed(after, name);
    if (was <= 0 || now <= 0 || was === now) continue;
    const heir = after.components[was];
    out.push(
      `${name} would get id ${now} instead of id ${was}, under the same name (id ${was} ${
        heir && !isPlaceholder(heir) ? `becomes ${componentName(heir)}, which has to lie under it` : "is left free"
      })`
    );
  }
  return out;
}

function planDifferences(
  plans: PartPlan[],
  instance: BlockInstance,
  page: DisplayPage,
  record: PageRecord
): { list: Difference[]; pending: boolean } {
  const list: Difference[] = [];
  let pending = false;
  const names = genNames(instance);
  for (const plan of plans) {
    const component = componentNamed(page, plan.name);
    if (!component) {
      list.push({ part: plan.name, what: "missing", text: `${plan.name} is missing` });
      continue;
    }
    if (component.type !== plan.type) {
      list.push({
        part: plan.name,
        what: "type",
        expected: typeInfo(plan.type).label,
        actual: typeInfo(component.type, component.typeName).label,
        text: `${plan.name} is a ${typeInfo(component.type, component.typeName).noun}, the block makes it a ${typeInfo(plan.type).noun}`,
      });
      continue;
    }
    if (plan.rect && !plan.free) {
      const actual = rectOf(component);
      for (const key of RECT_KEYS) {
        if (actual[key] !== plan.rect[key]) {
          list.push({
            part: plan.name,
            what: "place",
            where: key,
            expected: plan.rect[key],
            actual: actual[key],
            text: `${plan.name}.${key} is ${actual[key]}, the block puts it at ${plan.rect[key]}`,
          });
        }
      }
    }
    for (const [name, expected] of Object.entries(plan.values)) {
      const attribute = component.attributes.find((a) => a.name === name);
      if (!attribute || attribute.value === expected) continue;
      list.push({
        part: plan.name,
        what: "attribute",
        where: name,
        expected,
        actual: attribute.value,
        text: `${plan.name}.${name} is ${JSON.stringify(attribute.value)}, the block says ${JSON.stringify(expected)}`,
      });
    }
    for (const [name, ref] of Object.entries(plan.pictures)) {
      const expected = pictureId(ref, instance.spec, record);
      const actual = intAttr(component, name);
      if (expected === null) pending = true;
      else if (actual !== expected) {
        list.push({
          part: plan.name,
          what: "picture",
          where: name,
          expected,
          actual: actual ?? null,
          text: `${plan.name}.${name} is ${actual}, the block's picture is ${expected}`,
        });
      }
    }
    for (const event of component.events) {
      const gen = plan.code[event.section] ?? {};
      for (const where of ["top", "bottom"] as const) {
        const wanted = gen[where];
        const actual = genBody(event.code, names[where]);
        if (!wanted || wanted.length === 0) {
          if (actual !== null) {
            list.push({
              part: plan.name,
              what: "code",
              where: event.section,
              text: `${plan.name}, ${event.label}: holds generated code the block no longer needs`,
            });
          }
          continue;
        }
        const filled = fillLines(wanted, instance.spec, record);
        if (filled.pending) pending = true;
        if (actual === null) {
          list.push({
            part: plan.name,
            what: "code",
            where: event.section,
            expected: filled.lines.join("\n"),
            text: `${plan.name}, ${event.label}: the block's code is missing`,
          });
        } else if (!filled.pending && !sameCode(actual, filled.lines)) {
          list.push({
            part: plan.name,
            what: "code",
            where: event.section,
            expected: filled.lines.join("\n"),
            actual: actual.join("\n"),
            text: `${plan.name}, ${event.label}: the block's code was changed`,
          });
        }
      }
    }
  }
  for (const { over, under } of orderProblems(placedParts(plans, page))) {
    list.push({ part: over.plan.name, what: "order", where: under.plan.name, text: coveredText(over, under) });
  }
  return { list, pending };
}

function statusOf(
  spec: BlockSpec,
  page: DisplayPage,
  record: PageRecord,
  ctx: BlockContext,
  doc?: Doc
): BlockStatus {
  const differences: Difference[] = [];
  let broken = false;
  let pending = false;
  const instances = instancesOf(spec);
  if (spec.art === "wrap" || !KIND_TRAITS[spec.kind]) {
    for (const instance of instances) {
      const result = wrapDifferences(instance, page);
      broken = broken || result.broken;
      differences.push(...result.list);
    }
  } else {
    const rects = instanceRects(spec, page);
    instances.forEach((instance, index) => {
      const rect = rects[index];
      if (!rect) {
        broken = true;
        const lost = isGrid(spec) ? instances[0] : instance;
        const name = lost.parts.art ?? lost.name;
        differences.push({ part: name, what: "missing", text: `${name} no longer exists` });
        return;
      }
      const result = planDifferences(planInstance(instance, rect, { ctx, page, record }), instance, page, record);
      pending = pending || result.pending;
      differences.push(...result.list);
    });
    const keyboard = keyboardPage(spec, ctx);
    if (doc && keyboard && !doc.pages.some((p) => p.name === keyboard)) {
      differences.push({ part: keyboard, what: "missing", text: `the keyboard page ${keyboard} is missing` });
    }
  }
  const state = broken ? "broken" : differences.length > 0 ? "detached" : pending ? "pending" : "ok";
  return { name: spec.name, state, differences };
}

/** Whether a block's components are what the block describes, and what differs. */
export function checkBlock(doc: Doc, pageIndex: number, name: string, ctx: BlockContext): BlockStatus | null {
  const page = doc.pages[pageIndex];
  if (!page) return null;
  const { blocks, record } = readPageBlocks(page);
  const spec = blocks.find((block) => block.name === name);
  return spec ? statusOf(spec, page, record, ctx, doc) : null;
}

/** The status of every block of a page, and of the page's blink if it has one. */
export function checkPage(doc: Doc, pageIndex: number, ctx: BlockContext): BlockStatus[] {
  const page = doc.pages[pageIndex];
  if (!page) return [];
  const { blocks, record } = readPageBlocks(page);
  const out = blocks.map((spec) => statusOf(spec, page, record, ctx, doc));
  const blink = checkBlink(doc, pageIndex);
  return blink ? [...out, blink] : out;
}

// ---- blink ------------------------------------------------------------------------

/** What blinks on a page: per bit, the components that fade. */
export function blinkTargets(page: DisplayPage): BlinkTarget[] {
  const targets: BlinkTarget[] = [];
  for (const spec of readPageBlocks(page).blocks) {
    const blink = spec.behaviours?.blink;
    if (!blink) continue;
    for (const instance of instancesOf(spec)) {
      const names = [...new Set(Object.values(instance.parts))].filter(
        (name) => componentNamed(page, name)?.type !== TYPE.HOTSPOT
      );
      if (names.length > 0) targets.push({ bit: blink.bit + instance.index, names });
    }
  }
  return targets.sort((a, b) => a.bit - b.bit);
}

const BLINK_GEN = "blink";

const blinkVariables = (engine: BlinkEngine) =>
  [engine.mask, engine.level, engine.test, engine.rising].filter((name) => name !== "");

/** Whether the page's blink timer still does what the blocks describe. Null if the page has no blink. */
export function checkBlink(doc: Doc, pageIndex: number): BlockStatus | null {
  const page = doc.pages[pageIndex];
  const engine = page ? readPageBlocks(page).record.blink : undefined;
  if (!page || !engine) return null;
  const differences: Difference[] = [];
  const timer = componentNamed(page, engine.timer);
  let broken = false;
  if (!timer || timer.type !== TYPE.TIMER) {
    broken = true;
    differences.push({ part: engine.timer, what: "missing", text: `the timer ${engine.timer} no longer exists` });
  }
  for (const name of blinkVariables(engine)) {
    if (!componentNamed(page, name)) {
      differences.push({ part: name, what: "missing", text: `the variable ${name} is missing` });
    }
  }
  if (timer && !engine.custom) {
    const code = eventCode(timer, "codestimer") ?? "";
    const expected = blinkCode(engine, blinkTargets(page));
    // Code without the markers counts too, as long as it is the same: adopted code is not rewritten.
    const actual = genBody(code, BLINK_GEN) ?? code.split("\n");
    if (!sameCode(actual, expected)) {
      differences.push({
        part: engine.timer,
        what: "code",
        where: "codestimer",
        expected: expected.join("\n"),
        actual: actual.join("\n"),
        text: `${engine.timer}: the blink code is not what the blocks describe`,
      });
    }
    if (intAttr(timer, "tim") !== engine.tim) {
      differences.push({
        part: engine.timer,
        what: "attribute",
        where: "tim",
        expected: engine.tim,
        actual: intAttr(timer, "tim") ?? null,
        text: `${engine.timer}.tim is ${intAttr(timer, "tim")}, the blink says ${engine.tim}`,
      });
    }
  }
  return { name: engine.timer, state: broken ? "broken" : differences.length > 0 ? "detached" : "ok", differences };
}

// ---- applying a plan ----------------------------------------------------------------

const catalogEntry = (ctx: BlockContext, type: number): CatalogComponent => {
  const entry = ctx.catalog.components.find((c) => c.type === type);
  if (!entry) throw new BlockError(`this display has no ${typeInfo(type).noun} component`);
  return entry;
};

const variableShape = (ctx: BlockContext): VariableShape => catalogEntry(ctx, TYPE.VARIABLE);

export type ApplyOptions = {
  /** Put new components into these free ids (placeholders) instead of appending, in this order. */
  useFree?: number[];
};

function withGen(component: DisplayComponent, plan: PartPlan, instance: BlockInstance, record: PageRecord) {
  const names = genNames(instance);
  let changed = false;
  const events = component.events.map((event) => {
    const gen = plan.code[event.section] ?? {};
    let code = event.code;
    for (const where of ["top", "bottom"] as const) {
      const wanted = gen[where];
      const lines = wanted && wanted.length > 0 ? fillLines(wanted, instance.spec, record).lines : null;
      code = setGen(code, names[where], lines, where);
    }
    if (code === event.code) return event;
    changed = true;
    return { ...event, code };
  });
  return changed ? { ...component, events } : component;
}

function plannedValues(
  plan: PartPlan,
  instance: BlockInstance,
  record: PageRecord,
  component: DisplayComponent | null
): Record<string, number | string> {
  const values: Record<string, number | string> = { ...plan.values };
  if (plan.rect && (!plan.free || !component)) Object.assign(values, plan.rect);
  for (const [name, ref] of Object.entries(plan.pictures)) {
    const id = pictureId(ref, instance.spec, record);
    // Until the picture is made a new component shows none; an existing one keeps what it shows.
    if (id !== null) values[name] = id;
    else if (!component) values[name] = NO_PICTURE;
  }
  return values;
}

const sameValues = (component: DisplayComponent, values: Record<string, number | string>) =>
  component.attributes.every((a) => !(a.name in values) || a.value === values[a.name]);

/** The page with the components of some plans made to match them. */
function applyPlans(
  page: DisplayPage,
  plans: { plan: PartPlan; instance: BlockInstance }[],
  record: PageRecord,
  ctx: BlockContext,
  options: ApplyOptions = {}
): DisplayPage {
  let components = page.components;
  const free = [...(options.useFree ?? [])].filter((id) => freeIds(page).includes(id));
  for (const { plan, instance } of plans) {
    const index = components.findIndex((c, i) => i > 0 && componentName(c) === plan.name);
    const existing = index > 0 ? components[index] : null;
    let next: DisplayComponent;
    if (existing && existing.type === plan.type) {
      const values = plannedValues(plan, instance, record, existing);
      next = sameValues(existing, values) ? existing : withValues(existing, values);
    } else {
      const made = newComponent(catalogEntry(ctx, plan.type), plan.name, plan.rect ?? undefined);
      next = withValues(made, plannedValues(plan, instance, record, null));
      if (existing) {
        // Another type of component in the same place: the user's code moves over.
        next = {
          ...next,
          events: next.events.map((event) => ({ ...event, code: eventCode(existing, event.section) ?? "" })),
        };
      }
    }
    next = withGen(next, plan, instance, record);
    if (existing) {
      if (next !== existing) components = components.map((c, i) => (i === index ? next : c));
    } else if (free.length > 0) {
      const slot = free.shift()!;
      components = components.map((c, i) => (i === slot ? next : c));
    } else components = [...components, next];
  }
  return components === page.components ? page : withComponents(page, components);
}

/** The page without these components: each leaves a placeholder so that no id moves. */
function deleteNamed(page: DisplayPage, names: string[], ctx: BlockContext): DisplayPage {
  const indexes = new Set(names.map((name) => indexNamed(page, name)).filter((i) => i > 0));
  if (indexes.size === 0) return page;
  return withComponents(page, deleteKeepingIds(page.components, indexes, variableShape(ctx)));
}

/**
 * The page's blink timer and variables made to match the blocks. Code that is
 * neither marked as generated nor empty is only rewritten with `rewrite`: when
 * it was what the blocks described before the change at hand (adopted code the
 * editor recognised), or when the user asked.
 */
function syncBlink(page: DisplayPage, ctx: BlockContext, rewrite = false): DisplayPage {
  const engine = readPageBlocks(page).record.blink;
  if (!engine || engine.custom) return page;
  let components = page.components;
  const ensure = (name: string, type: number, values: Record<string, number | string>) => {
    if (components.some((c, i) => i > 0 && componentName(c) === name)) return;
    components = [...components, withValues(newComponent(catalogEntry(ctx, type), name), values)];
  };
  ensure(engine.mask, TYPE.VARIABLE, { sta: 0, val: 0 });
  ensure(engine.level, TYPE.VARIABLE, { sta: 0, val: engine.rest });
  ensure(engine.test, TYPE.VARIABLE, { sta: 0, val: 0 });
  ensure(engine.rising, TYPE.VARIABLE, { sta: 0, val: 0 });
  ensure(engine.timer, TYPE.TIMER, { tim: engine.tim, en: 1 });
  const next = components === page.components ? page : withComponents(page, components);
  const index = indexNamed(next, engine.timer);
  const timer = next.components[index];
  if (!timer || timer.type !== TYPE.TIMER) return next;
  const code = eventCode(timer, "codestimer") ?? "";
  const expected = blinkCode(engine, blinkTargets(next));
  const region = genBody(code, BLINK_GEN);
  const mine = region !== null || code.trim() === "";
  if (sameCode(region ?? code.split("\n"), expected)) return next;
  if (!mine && !rewrite) return next;
  const written = mine ? setGen(code, BLINK_GEN, expected) : [`//@gen ${BLINK_GEN}`, ...expected, "//@/gen"].join("\n");
  const changed = {
    ...timer,
    events: timer.events.map((e) => (e.section === "codestimer" ? { ...e, code: written } : e)),
  };
  return { ...next, components: next.components.map((c, i) => (i === index ? changed : c)) };
}

// ---- operations -----------------------------------------------------------------------

const replacePage = (doc: Doc, pageIndex: number, page: DisplayPage): Doc =>
  page === doc.pages[pageIndex] ? doc : { ...doc, pages: doc.pages.map((p, i) => (i === pageIndex ? page : p)) };

const needPage = (doc: Doc, pageIndex: number): DisplayPage => {
  const page = doc.pages[pageIndex];
  if (!page) throw new BlockError("no such page");
  return page;
};

const byteLength = (text: string) => new TextEncoder().encode(text).length;

/** Why a block can't be called this on this page, or null if it can. `own` are names it already has. */
export function blockNameProblem(page: DisplayPage, spec: BlockSpec, own: ReadonlySet<string> = new Set()): string | null {
  if (!BLOCK_NAME.test(spec.name)) return "Letters, digits and _ only, not starting with a digit.";
  if (spec.repeat && !isPattern(spec.name)) return "A repeated block needs %d in its name: loop%d.";
  if (!spec.repeat && isPattern(spec.name)) return "Only a repeated block has %d in its name.";
  const taken = new Set(page.components.map(componentName));
  const names = partNames(spec);
  for (const name of names) {
    if (byteLength(name) > NAME_LIMIT) return `${name} is longer than ${NAME_LIMIT} characters.`;
    if (taken.has(name) && !own.has(name)) return `The page already has a component called ${name}.`;
  }
  if (new Set(names).size !== names.length) return "Two parts would get the same name.";
  if (readPageBlocks(page).blocks.some((b) => b.name === spec.name) && !own.has(spec.name)) {
    return `The page already has a block called ${spec.name}.`;
  }
  return null;
}

const plansFor = (spec: BlockSpec, rects: (Rect | null)[], page: DisplayPage, record: PageRecord, ctx: BlockContext) =>
  instancesOf(spec).flatMap((instance, index) => {
    const rect = rects[index];
    return rect ? planInstance(instance, rect, { ctx, page, record }).map((plan) => ({ plan, instance })) : [];
  });

/** The user's own picture behind a page, when the page shows one. */
function ownBackground(page: DisplayPage, ctx: BlockContext): number | null {
  const own = page.components[0];
  const pic = intAttr(own, "pic");
  if (intAttr(own, "sta") !== 2 || pic === undefined || pic === NO_PICTURE) return null;
  const picture = ctx.pictures?.find((p) => p.id === pic);
  return picture?.fileName?.startsWith(GEN_PREFIX) ? null : pic;
}

/** What a page should remember once it has a sheet block: its own background goes under the sheets. */
function withBackdrop(record: PageRecord, page: DisplayPage, blocks: BlockSpec[], ctx: BlockContext): PageRecord {
  if (record.sheets || record.backdrop) return record;
  const normal = ownBackground(page, ctx);
  if (normal === null) return record;
  // The lit version of that background is the picture its wrapped blocks switch to.
  const votes = new Map<number, number>();
  for (const block of blocks) {
    const lit = block.pictures?.pressed ?? block.pictures?.on;
    if (block.pictures?.normal === normal && lit !== undefined) votes.set(lit, (votes.get(lit) ?? 0) + 1);
  }
  const lit = [...votes.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? normal;
  return { ...record, backdrop: { normal, lit } };
}

const usable = (id: number | undefined): id is number => typeof id === "number" && id >= 0 && id < NO_PICTURE;

const PICTURE_ATTRIBUTE = /^(b?pic|ppic|picc)\d*$/;

/** True if one of these blocks is drawn on the page's sheets. */
const usesSheets = (blocks: BlockSpec[]) =>
  blocks.some((spec) => spec.art !== "wrap" && KIND_TRAITS[spec.kind] !== undefined && effectiveArt(spec) === "sheet");

/**
 * A page and what it remembers, once none of its blocks is drawn on its
 * sheets any more: nothing about sheets (`sheets`, `backdrop`), so a page
 * without such blocks carries no record of them. The page's own component
 * goes back to what it showed before the sheets, the user's picture or its
 * plain colour, unless a component still shows a piece of a sheet (the parts
 * of a block that was dropped but kept): then the page stays as it looks.
 */
function withoutSheets(page: DisplayPage, record: PageRecord, blocks: BlockSpec[]): { page: DisplayPage; record: PageRecord } {
  if ((!record.sheets && !record.backdrop) || usesSheets(blocks)) return { page, record };
  const sheets = new Set([record.sheets?.normal, record.sheets?.lit].filter(usable));
  const own = page.components[0];
  const stillShown = page.components.some(
    (component, index) => index > 0 && component.attributes.some((a) => a.kind === "int" && PICTURE_ATTRIBUTE.test(a.name) && sheets.has(a.value))
  );
  let next = page;
  if (!stillShown && own && intAttr(own, "sta") === 2 && usable(record.sheets?.normal) && intAttr(own, "pic") === record.sheets?.normal) {
    const under = record.backdrop?.normal;
    const values: Record<string, number> = usable(under) ? { pic: under } : { sta: 1, pic: NO_PICTURE };
    next = { ...page, components: page.components.map((c, i) => (i === 0 ? withValues(c, values) : c)) };
  }
  const rest: PageRecord = { ...record };
  delete rest.sheets;
  delete rest.backdrop;
  return { page: next, record: rest };
}

/**
 * A page whose sheets are left to the components that show them. When a block
 * on the sheets is dropped but its components are kept, those components go on
 * showing their piece of the sheets as they are now; drawing the sheets again
 * for the blocks that remain would wipe the dropped block's art from under
 * them. So the page forgets its sheets: the next save draws new ones (new
 * pictures, new ids) for the remaining blocks, and the old ones stay what the
 * kept components show. The page's own background follows the new sheet.
 */
function leavingSheets(page: DisplayPage, record: PageRecord, kept: ReadonlySet<string>): { page: DisplayPage; record: PageRecord } {
  const sheets = new Set([record.sheets?.normal, record.sheets?.lit].filter(usable));
  const shown = page.components.some(
    (component, index) =>
      index > 0 && kept.has(componentName(component)) && component.attributes.some((a) => a.kind === "int" && PICTURE_ATTRIBUTE.test(a.name) && sheets.has(a.value))
  );
  if (!shown) return { page, record };
  const own = page.components[0];
  let next = page;
  if (own && intAttr(own, "sta") === 2 && intAttr(own, "pic") === record.sheets?.normal) {
    const under = record.backdrop?.normal;
    next = { ...page, components: page.components.map((c, i) => (i === 0 ? withValues(c, { pic: usable(under) ? under : NO_PICTURE }) : c)) };
  }
  const rest: PageRecord = { ...record };
  delete rest.sheets;
  return { page: next, record: rest };
}

/** The page with its blocks and record written, and no record of sheets where no block is on them. */
function writeSettled(page: DisplayPage, record: PageRecord, blocks: BlockSpec[]): DisplayPage {
  const settled = withoutSheets(page, record, blocks);
  return writePageBlocks(settled.page, { record: settled.record, blocks });
}

/**
 * The document without records of sheets on pages that have no block on
 * their sheets (a file from before blocks tidied up after themselves, or one
 * whose last block was taken out by hand). The save runs it first.
 */
export function settleRecords(doc: Doc): Doc {
  let next = doc;
  doc.pages.forEach((page, pageIndex) => {
    const { record, blocks } = readPageBlocks(page);
    if (!record.sheets && !record.backdrop) return;
    next = replacePage(next, pageIndex, writeSettled(page, record, blocks));
  });
  return next;
}

/** The document with the keyboard page a field needs, added at the end if it is missing. */
function withKeyboard(doc: Doc, spec: BlockSpec, ctx: BlockContext): Doc {
  const template = keyboardPage(spec, ctx);
  if (!template || doc.pages.some((page) => page.name === template)) return doc;
  return { ...doc, pages: [...doc.pages, newPage(doc, ctx.catalog, template)] };
}

/**
 * Add a drawn block ("sheet" or "own") at `rect`. Its components are appended
 * to the page (or put into `useFree` ids); `spec.parts` is worked out here.
 * For a repeater `rect` is the first copy's box.
 */
export function addBlock(
  doc: Doc,
  pageIndex: number,
  spec: BlockSpec,
  rect: Rect,
  ctx: BlockContext,
  options: ApplyOptions = {}
): Doc {
  const page = needPage(doc, pageIndex);
  if (spec.art === "wrap") throw new BlockError("a wrapped block is made from existing components: use adoptBlock");
  if (!KIND_TRAITS[spec.kind]) throw new BlockError(`a ${spec.kind} can't be drawn yet; it can only wrap existing components`);
  // A new repeater is a grid; without a column count it is one row.
  const laid: BlockSpec = spec.repeat ? { ...spec, repeat: { ...spec.repeat, cols: spec.repeat.cols ?? spec.repeat.count } } : spec;
  if (rect.w < MIN_SIDE || rect.h < MIN_SIDE) throw new BlockError(`a block is at least ${MIN_SIDE} by ${MIN_SIDE} pixels`);
  const full: BlockSpec = { ...laid, parts: shapeParts({ ...laid, parts: {} }, rect, ctx) };
  const problem = blockNameProblem(page, full);
  if (problem) throw new BlockError(problem);
  const current = readPageBlocks(page);
  const blocks = [...current.blocks, full];
  const record = effectiveArt(full) === "sheet" ? withBackdrop(current.record, page, current.blocks, ctx) : current.record;
  const rects = instancesOf(full).map((_, index) => repeatRect(full, rect, index));
  let next = applyPlans(page, plansFor(full, rects, page, record, ctx), record, ctx, options);
  next = writePageBlocks(next, { record, blocks });
  next = syncBlink(next, ctx, checkBlink(doc, pageIndex)?.state === "ok");
  return withKeyboard(replacePage(doc, pageIndex, next), full, ctx);
}

export type UpdateOptions = ApplyOptions & {
  /** Rebuild the components even if they were changed elsewhere (the block is detached). */
  force?: boolean;
};

function rebuilt(
  page: DisplayPage,
  old: BlockSpec,
  spec: BlockSpec,
  record: PageRecord,
  ctx: BlockContext,
  options: ApplyOptions
): { page: DisplayPage; spec: BlockSpec } {
  const rects = instanceRects({ ...spec, parts: old.parts }, page);
  const first = rects.find((rect) => rect !== null);
  if (!first) throw new BlockError(`${spec.name} is gone from the page; the block can't be rebuilt`);
  const full: BlockSpec = { ...spec, parts: shapeParts(spec, first, ctx) };
  const clash = blockNameProblem(page, full, new Set([...partNames(old), old.name]));
  if (clash) throw new BlockError(clash);
  const plans = plansFor(full, rects, page, record, ctx);
  // The parts that are in the saved file: their ids and names are what the firmware may rely on.
  const saved = new Set(partNames(old).filter((name) => componentNamed(page, name)?.key != null));
  let next = applyPlans(page, plans, record, ctx, options);
  next = touchCodeMoved(next, old, full, plans, record);
  // Parts the block no longer has give their ids up.
  const keep = new Set(plans.map(({ plan }) => plan.name));
  next = deleteNamed(next, partNames(old).filter((name) => !keep.has(name)), ctx);
  // Whatever was appended goes where the drawing order needs it.
  const copies = instancesOf(full).map((instance) => plans.filter((entry) => entry.instance.name === instance.name).map((entry) => entry.plan));
  next = arranged(next, copies, ctx, saved);
  // What the firmware reaches a saved block by never changes unasked.
  const changes = [...firmwareChanges(page, next, old, full, ctx), ...savedMoves(page, next, saved)];
  if (changes.length > 0 && !ctx.allowMoves) {
    throw new BlockConsent(
      `${spec.name} is in the saved file, and this would change what the firmware reaches it by: ${changes.join("; ")}. Nothing was changed`,
      changes
    );
  }
  return { page: next, spec: full };
}

const TOUCH_SECTIONS = ["codesdown", "codesup"];

const ownCode = (component: DisplayComponent, section: string) => removeGen(eventCode(component, section) ?? "", () => true).trim();

/**
 * What a change of a block's make-up alters for the firmware, one sentence
 * each. Only parts that are in the saved file count (a component that was
 * never saved has no id or name anybody relies on yet): a touch that is
 * reported, or acted on, by another component and so under another id; a
 * text under another name; a state that is set through another name.
 */
function firmwareChanges(before: DisplayPage, after: DisplayPage, old: BlockSpec, spec: BlockSpec, ctx: BlockContext): string[] {
  const out: string[] = [];
  const now = instancesOf(spec);
  const copies = instancesOf(old);
  const also = copies.length > 1 ? ` (and the other ${copies.length === 2 ? "copy" : `${copies.length - 1} copies`} alike)` : "";
  for (const role of Object.keys(old.parts)) {
    for (let n = 0; n < copies.length; n++) {
      const was = copies[n].parts[role];
      const is = now[n]?.parts[role];
      if (is === undefined || is === was) continue;
      const component = componentNamed(before, was);
      if (!component || component.key == null) continue;
      const id = indexNamed(before, was);
      if (role === "touch") {
        const reports = (intAttr(component, "sendkey") ?? 0) !== 0;
        const acts = TOUCH_SECTIONS.some((section) => ownCode(component, section) !== "");
        if (!reports && !acts) continue;
        out.push(
          `the touch of ${copies[n].name} would be ${reports ? "reported as" : "taken by"} id ${indexNamed(after, is)} (${is}) instead of id ${id} (${was})${also}`
        );
      } else if (role === "state") {
        const lit = hasLitState(spec.kind, ctx) && !KIND_TRAITS[spec.kind]?.press && !KIND_TRAITS[spec.kind]?.keyboard;
        const attribute = pictureAttribute(component);
        if (!lit || !attribute) continue;
        out.push(`${copies[n].name} would be lit through ${is}.picc instead of ${was}.${attribute}${also}`);
      } else if (role !== "art") {
        if (textAttr(component, "txt") === undefined || component.type === TYPE.CROP) continue;
        out.push(`the text ${was}.txt would become ${is}.txt${also}`);
      } else continue;
      break;
    }
  }
  return out;
}

/**
 * When another component takes a block's touch (a hotspot comes on top, or
 * goes again), what the user wrote into the press and release events moves
 * with it: left where it was, it would never run again.
 */
function touchCodeMoved(
  page: DisplayPage,
  old: BlockSpec,
  spec: BlockSpec,
  plans: { plan: PartPlan; instance: BlockInstance }[],
  record: PageRecord
): DisplayPage {
  if (old.parts.touch === undefined || spec.parts.touch === undefined || old.parts.touch === spec.parts.touch) return page;
  const before = instancesOf(old);
  let components = page.components;
  instancesOf(spec).forEach((instance, n) => {
    const fromName = before[n]?.parts.touch;
    const from = components.findIndex((c, i) => i > 0 && componentName(c) === fromName);
    const to = components.findIndex((c, i) => i > 0 && componentName(c) === instance.parts.touch);
    if (from <= 0 || to <= 0 || from === to) return;
    const moving = new Map(TOUCH_SECTIONS.map((section) => [section, ownCode(components[from], section)]));
    if ([...moving.values()].every((code) => code === "")) return;
    const planOf = (name: string) => plans.find((entry) => entry.instance.name === instance.name && entry.plan.name === name);
    const rewrite = (component: DisplayComponent, code: (section: string, own: string) => string) => {
      const bare = {
        ...component,
        events: component.events.map((event) =>
          TOUCH_SECTIONS.includes(event.section) ? { ...event, code: code(event.section, ownCode(component, event.section)) } : event
        ),
      };
      const plan = planOf(componentName(component));
      return plan ? withGen(bare, plan.plan, plan.instance, record) : bare;
    };
    const source = rewrite(components[from], () => "");
    const target = rewrite(components[to], (section, own) => [moving.get(section) ?? "", own].filter((code) => code !== "").join("\n"));
    components = components.map((c, i) => (i === from ? source : i === to ? target : c));
  });
  return components === page.components ? page : { ...page, components };
}

/**
 * The page without the lines a wrapped button switched its pictures with
 * (`edit.picc=3` on press, `edit.picc=2` on release): once the block is drawn
 * by the editor it generates those itself, with its own pictures.
 */
function withoutWrapCode(page: DisplayPage, old: BlockSpec): DisplayPage {
  const { normal, pressed } = old.pictures ?? {};
  if (old.kind !== "button" || normal === undefined || pressed === undefined) return page;
  const drop = new Map<string, Record<string, string>>();
  for (const instance of instancesOf(old)) {
    const state = componentNamed(page, instance.parts.state ?? instance.name);
    const attribute = state ? pictureAttribute(state) : null;
    const touch = instance.parts.touch ?? instance.name;
    if (!state || !attribute) continue;
    const name = componentName(state);
    drop.set(touch, { codesdown: `${name}.${attribute}=${pressed}`, codesup: `${name}.${attribute}=${normal}` });
  }
  if (drop.size === 0) return page;
  let changed = false;
  const components = page.components.map((component, index) => {
    const lines = index > 0 ? drop.get(componentName(component)) : undefined;
    if (!lines) return component;
    const events = component.events.map((event) => {
      const line = lines[event.section];
      if (!line || !hasLine(event.code, line)) return event;
      changed = true;
      const kept = event.code.split("\n").filter((l) => l.trim().replace(/\s*\/\/.*$/, "") !== line);
      return { ...event, code: kept.join("\n") };
    });
    return { ...component, events };
  });
  return changed ? { ...page, components } : page;
}

/**
 * Change a block's description. For a drawn block the components follow, as
 * long as they were what the block described before; a detached block only
 * gets the new description unless `force` is set. The name and the names of
 * existing parts never change. Changing `art` from "wrap" to "sheet" or "own"
 * is how an adopted block gets redrawn by the editor: its components stay at
 * their ids under their names, and the lines its press and release code
 * switched pictures with are replaced by generated ones.
 */
export function updateBlock(
  doc: Doc,
  pageIndex: number,
  name: string,
  change: Partial<Omit<BlockSpec, "name">> | ((spec: BlockSpec) => BlockSpec),
  ctx: BlockContext,
  options: UpdateOptions = {}
): Doc {
  const page = needPage(doc, pageIndex);
  const current = readPageBlocks(page);
  const old = current.blocks.find((block) => block.name === name);
  if (!old) throw new BlockError(`the page has no block called ${name}`);
  const changed = typeof change === "function" ? change(old) : { ...old, ...change };
  let spec: BlockSpec = { ...changed, name: old.name };
  const was = statusOf(old, page, current.record, ctx);
  const blinkWas = checkBlink(doc, pageIndex);
  let next = page;
  let record = current.record;
  if (spec.art !== "wrap" && KIND_TRAITS[spec.kind]) {
    if (effectiveArt(spec) === "sheet") record = withBackdrop(record, page, current.blocks, ctx);
    if (options.force || was.state === "ok" || was.state === "pending") {
      // A wrapped block that the editor draws from now on hands its picture switching over.
      const from = old.art === "wrap" ? withoutWrapCode(page, old) : page;
      const result = rebuilt(from, old, spec, record, ctx, options);
      next = result.page;
      spec = result.spec;
    }
  } else {
    for (const part of partNames(spec)) {
      if (!componentNamed(page, part)) throw new BlockError(`the page has no component called ${part}`);
    }
  }
  next = writeSettled(next, record, current.blocks.map((block) => (block.name === name ? spec : block)));
  if (!blinkWas || blinkWas.state === "ok") next = syncBlink(next, ctx, blinkWas?.state === "ok");
  return withKeyboard(replacePage(doc, pageIndex, next), spec, ctx);
}

/** Make a block's components what the block describes again, overwriting what was changed elsewhere. */
export const regenerateBlock = (doc: Doc, pageIndex: number, name: string, ctx: BlockContext): Doc =>
  updateBlock(doc, pageIndex, name, (spec) => spec, ctx, { force: true });

/**
 * Move or resize a block. A drawn block's parts follow its box; a wrapped
 * block's components are shifted together (and not resized).
 */
export function moveBlock(doc: Doc, pageIndex: number, name: string, rect: Rect, ctx: BlockContext): Doc {
  const page = needPage(doc, pageIndex);
  const spec = findBlock(page, name);
  if (!spec) throw new BlockError(`the page has no block called ${name}`);
  const first = instancesOf(spec)[0];
  const from = first ? blockRect(first, page) : null;
  if (!first || !from) throw new BlockError(`${name} is gone from the page`);
  if (spec.art === "wrap" || !KIND_TRAITS[spec.kind]) {
    const names = new Set(partNames(spec));
    const dx = rect.x - from.x;
    const dy = rect.y - from.y;
    if (dx === 0 && dy === 0) return doc;
    const components = page.components.map((c, index) =>
      index > 0 && names.has(componentName(c)) && intAttr(c, "x") !== undefined
        ? withValues(c, { x: (intAttr(c, "x") ?? 0) + dx, y: (intAttr(c, "y") ?? 0) + dy })
        : c
    );
    return replacePage(doc, pageIndex, { ...page, components });
  }
  if (rect.w < MIN_SIDE || rect.h < MIN_SIDE) throw new BlockError(`a block is at least ${MIN_SIDE} by ${MIN_SIDE} pixels`);
  const anchor = first.parts.art ?? first.name;
  const was = statusOf(spec, page, readPageBlocks(page).record, ctx);
  const moved: DisplayPage = {
    ...page,
    components: page.components.map((c, index) => (index > 0 && componentName(c) === anchor ? withValues(c, rect) : c)),
  };
  const next = replacePage(doc, pageIndex, moved);
  // The other parts follow only if they were in place before.
  return was.state === "ok" || was.state === "pending" ? updateBlock(next, pageIndex, name, (s) => s, ctx, { force: true }) : next;
}

export type DeleteOptions = {
  /**
   * True: only the block goes; its components and code stay as ordinary ones
   * (the default for a wrapped block). False: the components go too, each
   * leaving a free id (the default for a drawn block).
   */
  keepParts?: boolean;
};

/** Remove a block. No id moves: deleted components leave `_free<N>` placeholders. */
export function deleteBlock(
  doc: Doc,
  pageIndex: number,
  name: string,
  ctx: BlockContext,
  options: DeleteOptions = {}
): Doc {
  const page = needPage(doc, pageIndex);
  const current = readPageBlocks(page);
  const spec = current.blocks.find((block) => block.name === name);
  if (!spec) return doc;
  const keepParts = options.keepParts ?? (spec.art === "wrap" || !KIND_TRAITS[spec.kind]);
  const blinkWas = checkBlink(doc, pageIndex);
  let next = page;
  if (keepParts) {
    // The generated regions become ordinary code: their marker lines go, the code stays.
    const regions = new Set(instancesOf(spec).flatMap((instance) => Object.values(genNames(instance))));
    const names = new Set(partNames(spec));
    next = {
      ...page,
      components: page.components.map((component, index) => {
        if (index === 0 || !names.has(componentName(component))) return component;
        let changed = false;
        const events = component.events.map((event) => {
          const drop = new Set<number>();
          for (const region of genRegions(event.code)) {
            if (regions.has(region.name)) {
              drop.add(region.start);
              drop.add(region.end);
            }
          }
          if (drop.size === 0) return event;
          changed = true;
          return { ...event, code: event.code.split("\n").filter((_, i) => !drop.has(i)).join("\n") };
        });
        return changed ? { ...component, events } : component;
      }),
    };
  } else {
    next = deleteNamed(page, partNames(spec), ctx);
  }
  const remaining = current.blocks.filter((block) => block.name !== name);
  let record = current.record;
  if (keepParts && spec.art !== "wrap" && usesSheets(remaining) && record.sheets) {
    // Its kept components go on showing the sheets as they are: the blocks that remain get new ones.
    const left = leavingSheets(next, record, new Set(partNames(spec)));
    next = left.page;
    record = left.record;
  }
  // A page whose last block on its sheets goes remembers no sheets and no backdrop any more.
  next = writeSettled(next, record, remaining);
  if (spec.behaviours?.blink && blinkWas?.state === "ok") next = syncBlink(next, ctx, true);
  return replacePage(doc, pageIndex, next);
}

/**
 * Give a page a blink (or change it, or take it away with null). The timer
 * and the four variables are appended if the page lacks them; existing ones
 * with those names are used as they are. Taking the blink away removes only
 * the description: the components stay.
 */
export function setBlink(doc: Doc, pageIndex: number, engine: BlinkEngine | null, ctx: BlockContext): Doc {
  const page = needPage(doc, pageIndex);
  const current = readPageBlocks(page);
  const record: PageRecord = { ...current.record, blink: engine ?? undefined };
  let next = writePageBlocks(page, { record, blocks: current.blocks });
  if (engine) {
    const timer = componentNamed(next, engine.timer);
    if (timer && timer.type === TYPE.TIMER && intAttr(timer, "tim") !== engine.tim && !engine.custom) {
      next = { ...next, components: next.components.map((c) => (c === timer ? withValues(c, { tim: engine.tim }) : c)) };
    }
    next = syncBlink(next, ctx);
  }
  return replacePage(doc, pageIndex, next);
}

/** Write the blink timer's code again from the blocks, replacing code that was changed by hand. */
export function regenerateBlink(doc: Doc, pageIndex: number, ctx: BlockContext): Doc {
  const page = needPage(doc, pageIndex);
  return replacePage(doc, pageIndex, syncBlink(page, ctx, true));
}

/** The ids of pictures that were made for a page: its sheets, and its blocks' own pictures by block name. */
export type PictureIds = {
  sheets?: Partial<Record<SheetName, number>>;
  own?: Record<string, Partial<Record<BlockState, number>>>;
};

/**
 * Write picture ids into a page: into what the page and its blocks remember,
 * into the components of every drawn block that was what its block described
 * (a detached block's components are left alone), and into the page's own
 * background when the page shows a sheet.
 */
export function setPictureIds(doc: Doc, pageIndex: number, ids: PictureIds, ctx: BlockContext): Doc {
  const page = needPage(doc, pageIndex);
  const current = readPageBlocks(page);
  const record: PageRecord = ids.sheets ? { ...current.record, sheets: { ...current.record.sheets, ...ids.sheets } } : current.record;
  const blocks = current.blocks.map((spec) =>
    ids.own?.[spec.name] ? { ...spec, pictures: { ...spec.pictures, ...ids.own[spec.name] } } : spec
  );
  let next = page;
  current.blocks.forEach((old, index) => {
    const spec = blocks[index];
    if (spec.art === "wrap" || !KIND_TRAITS[spec.kind]) return;
    const was = statusOf(old, page, current.record, ctx).state;
    if (was !== "ok" && was !== "pending") return;
    next = applyPlans(next, plansFor(spec, instanceRects(spec, next), next, record, ctx), record, ctx);
  });
  const normal = record.sheets?.normal;
  const hasSheet = blocks.some((spec) => spec.art !== "wrap" && KIND_TRAITS[spec.kind] && effectiveArt(spec) === "sheet");
  if (hasSheet && normal !== undefined) {
    // The page shows the normal sheet, unless the user gave it another background meanwhile.
    const own = next.components[0];
    const shown = intAttr(own, "pic");
    const mine = [current.record.sheets?.normal, current.record.backdrop?.normal, NO_PICTURE, undefined];
    if (intAttr(own, "sta") !== 2 || mine.includes(shown)) {
      const values = { sta: 2, pic: normal };
      if (!sameValues(own, values)) {
        next = { ...next, components: next.components.map((c, i) => (i === 0 ? withValues(c, values) : c)) };
      }
    }
  }
  next = writePageBlocks(next, { record, blocks });
  return replacePage(doc, pageIndex, next);
}

/** Free ids of a page that a new block's parts could take (for `useFree`). */
export const freeIdsOf = (doc: Doc, pageIndex: number): number[] =>
  doc.pages[pageIndex] ? freeIds(doc.pages[pageIndex]) : [];

/** True for the slot a deleted part left. */
export const isFreeSlot = isPlaceholder;

/** The code of an event without the regions the editor generated for blocks: what the user wrote. */
export const withoutGenerated = (code: string): string => removeGen(code, () => true);
