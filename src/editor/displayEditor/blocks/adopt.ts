// Adopting: existing components become blocks without being changed.
//
// `suggestBlocks` looks at a page and says which components look like which
// block; `adoptBlock` records one. Adopting writes marker lines and nothing
// else: no component, attribute, id, name or line of the user's code changes.
//
// Pure, so it runs under Node for the tests.

import type { DisplayComponent, DisplayPage, FirmwareInfo } from "../api";
import { Doc, isPlaceholder } from "../document";
import { componentName, intAttr, rectOf, textAttr, TYPE } from "../model";
import { comparable, parseBlink } from "./blink";
import { stateAttribute } from "./blocks";
import { componentNamed, instancesOf, isPattern, partNames, reportOf } from "./plan";
import { readPageBlocks, writePageBlocks } from "./storage";
import { BlinkEngine, BlockError, BlockKind, BlockSpec, NO_PICTURE } from "./types";

export type Suggestion = {
  /** The block this would be: always `art: "wrap"`. */
  spec: BlockSpec;
  /** The components it is made of. */
  components: string[];
  /** Why it looks like that, in a sentence. */
  why: string;
  /** "sure": its code or type says so. "likely": inferred from how it is used or named. */
  confidence: "sure" | "likely";
};

export type BlinkSuggestion = {
  engine: BlinkEngine;
  /** The components the timer fades, by bit of the mask. */
  targets: { bit: number; names: string[] }[];
  /**
   * True: the timer's code is exactly what the editor would generate, so it
   * is adopted as generated without touching it. False: it is adopted as the
   * user's own code (`engine.custom`) and never rewritten.
   */
  equivalent: boolean;
  why: string;
};

export type PageSuggestions = { blocks: Suggestion[]; blink: BlinkSuggestion | null };

const codeOf = (component: DisplayComponent, section: string) =>
  comparable((component.events.find((e) => e.section === section)?.code ?? "").split("\n"));

const validPicture = (id: number | undefined): id is number => id !== undefined && id !== NO_PICTURE;

/** `NAME.attr=N` among the lines: the N, or null. */
function assigned(lines: string[], name: string, attribute: string): number | null {
  for (const line of lines) {
    const match = /^([A-Za-z_][A-Za-z0-9_]*)\.([a-z0-9]+)=(\d+)$/.exec(line.replace(/\s*\/\/.*$/, ""));
    if (match && match[1] === name && match[2] === attribute) return Number(match[3]);
  }
  return null;
}

type Guess = {
  component: DisplayComponent;
  name: string;
  kind: BlockKind;
  spec: Omit<BlockSpec, "name" | "parts"> & { roles: string[] };
  why: string;
  confidence: "sure" | "likely";
  /** A toggle whose "on" picture is still to be worked out from the page. */
  needsLit?: boolean;
};

const touchable = (component: DisplayComponent) =>
  (intAttr(component, "sendkey") ?? 0) !== 0 ||
  codeOf(component, "codesdown").length > 0 ||
  codeOf(component, "codesup").length > 0;

function guess(component: DisplayComponent, pageBackground: number | null): Guess | null {
  const name = componentName(component);
  const base = { component, name };
  const report = reportOf(intAttr(component, "sendkey"));
  const attribute = stateAttribute(component);
  switch (component.type) {
    case TYPE.CROP:
    case TYPE.PICTURE: {
      if (!attribute) return null;
      const down = assigned(codeOf(component, "codesdown"), name, attribute);
      const up = assigned(codeOf(component, "codesup"), name, attribute);
      if (down !== null && up !== null && down !== up) {
        return {
          ...base,
          kind: "button",
          spec: { kind: "button", art: "wrap", roles: ["touch", "state"], pictures: { normal: up, pressed: down }, report },
          why: `shows picture ${down} while touched and picture ${up} otherwise`,
          confidence: "sure",
        };
      }
      if (!touchable(component)) return null;
      const shown = intAttr(component, attribute);
      const normal = validPicture(shown) ? shown : (pageBackground ?? undefined);
      return {
        ...base,
        kind: "toggle",
        spec: {
          kind: "toggle",
          art: "wrap",
          roles: ["touch", "state"],
          pictures: normal === undefined ? {} : { normal },
          report,
          stateBy: "firmware",
          firmware: ["state"],
        },
        why: `reports its touch and has no code of its own: something outside sets ${name}.${attribute} to light it`,
        confidence: "likely",
        needsLit: true,
      };
    }
    case TYPE.BUTTON: {
      const pictured = intAttr(component, "sta") === 2;
      const normal = intAttr(component, "pic");
      const pressed = intAttr(component, "pic2");
      return {
        ...base,
        kind: "button",
        spec: {
          kind: "button",
          art: "wrap",
          roles: ["touch", "state", "label"],
          pictures: pictured && validPicture(normal) && validPicture(pressed) ? { normal, pressed } : {},
          look: { label: textAttr(component, "txt") ?? "", labelLive: true },
          report,
        },
        why: "a button component",
        confidence: "sure",
      };
    }
    case TYPE.DUAL_STATE_BUTTON: {
      const pictured = intAttr(component, "sta") === 2;
      const normal = intAttr(component, "pic");
      const on = intAttr(component, "pic2");
      return {
        ...base,
        kind: "toggle",
        spec: {
          kind: "toggle",
          art: "wrap",
          roles: ["touch", "state", "label"],
          pictures: pictured && validPicture(normal) && validPicture(on) ? { normal, on } : {},
          look: { label: textAttr(component, "txt") ?? "", labelLive: true },
          report,
          stateBy: "touch",
        },
        why: "a dual-state button component",
        confidence: "sure",
      };
    }
    case TYPE.TEXT:
    case TYPE.SCROLLING_TEXT: {
      const keyboard = (intAttr(component, "key") ?? 255) !== 255;
      const touch = touchable(component);
      return {
        ...base,
        kind: keyboard ? "field" : "tile",
        spec: {
          kind: keyboard ? "field" : "tile",
          art: "wrap",
          roles: touch ? ["label", "touch"] : ["label"],
          look: { label: textAttr(component, "txt") ?? "", labelLive: true },
          report,
          firmware: ["label"],
          textLength: intAttr(component, "txt_maxl"),
        },
        why: keyboard ? "text that opens a keyboard when touched" : touch ? "live text that reports its touch" : "live text",
        confidence: touch || keyboard ? "sure" : "likely",
      };
    }
    case TYPE.HOTSPOT:
      if (!touchable(component)) return null;
      return {
        ...base,
        kind: "button",
        spec: { kind: "button", art: "wrap", roles: ["touch"], report },
        why: "an invisible touch area",
        confidence: "likely",
      };
    case TYPE.PROGRESS_BAR:
      return {
        ...base,
        kind: "meter",
        spec: { kind: "meter", art: "wrap", roles: ["state"], firmware: ["value"] },
        why: "a progress bar",
        confidence: "sure",
      };
    case TYPE.SLIDER:
      return {
        ...base,
        kind: "slider",
        spec: { kind: "slider", art: "wrap", roles: ["touch", "state"], report, firmware: ["value"] },
        why: "a slider",
        confidence: "sure",
      };
    default:
      return null;
  }
}

/** What the firmware sends for a name pattern (`r%d`, `picc`): the numbers in its arguments. */
function firmwareNumbers(firmware: FirmwareInfo | undefined, target: string, attribute: string): number[] {
  const out: number[] = [];
  for (const command of firmware?.commands ?? []) {
    if (command.kind !== "set" || command.target !== target || command.attribute !== attribute) continue;
    for (const match of `${command.format} ${command.args}`.matchAll(/(?<![A-Za-z0-9_%.])(\d+)(?![A-Za-z0-9_.])/g)) {
      out.push(Number(match[1]));
    }
  }
  return out;
}

/** True if the firmware sets this attribute of a block: by its pattern (`loop%d`) or by any copy's own name. */
const firmwareSets = (firmware: FirmwareInfo | undefined, targets: string[], attribute: string) =>
  (firmware?.commands ?? []).some(
    (c) => c.kind === "set" && c.attribute === attribute && c.target !== undefined && targets.includes(c.target)
  );

const onScreen = (component: DisplayComponent, page: DisplayPage) => {
  if (intAttr(component, "x") === undefined) return true;
  const rect = rectOf(component);
  const screen = rectOf(page.components[0]);
  return rect.x + rect.w > 0 && rect.y + rect.h > 0 && rect.x < screen.w && rect.y < screen.h;
};

const signature = (g: Guess) =>
  JSON.stringify([g.kind, g.component.type, g.spec.roles, g.spec.pictures ?? {}, g.spec.report, g.spec.stateBy]);

/**
 * Which components of a page look like which block. Components that already
 * belong to a block, free ids and components placed off the screen are left
 * out. `firmware` (what the controller sends, from the server) makes the
 * guesses better where it names a component, and is optional.
 */
export function suggestBlocks(doc: Doc, pageIndex: number, firmware?: FirmwareInfo): PageSuggestions {
  const page = doc.pages[pageIndex];
  if (!page) return { blocks: [], blink: null };
  const current = readPageBlocks(page);
  const owned = new Set(current.blocks.flatMap(partNames));
  const own = page.components[0];
  const background = intAttr(own, "sta") === 2 && validPicture(intAttr(own, "pic")) ? intAttr(own, "pic")! : null;

  const guesses: Guess[] = [];
  page.components.forEach((component, index) => {
    if (index === 0 || isPlaceholder(component) || owned.has(componentName(component))) return;
    if (!onScreen(component, page)) return;
    const found = guess(component, background);
    if (found) guesses.push(found);
  });

  // The picture the page's buttons light up with is the best guess for its toggles too.
  const votes = new Map<number, number>();
  for (const g of guesses) {
    const lit = g.spec.pictures?.pressed;
    if (lit !== undefined) votes.set(lit, (votes.get(lit) ?? 0) + 1);
  }
  const pageLit = [...votes.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];

  // Numbered names with the same make-up are one repeated block.
  const groups = new Map<string, Guess[]>();
  const single: Guess[] = [];
  for (const g of guesses) {
    const match = /^(.*?)(\d+)$/.exec(g.name);
    if (!match || match[1] === "") single.push(g);
    else {
      const key = match[1] + "\u0000" + signature(g);
      groups.set(key, [...(groups.get(key) ?? []), g]);
    }
  }
  const blocks: Suggestion[] = [];
  const finish = (members: Guess[], name: string, repeat?: { count: number; start: number }) => {
    const first = members[0];
    const { roles, ...rest } = first.spec;
    const spec: BlockSpec = { ...rest, name, parts: Object.fromEntries(roles.map((role) => [role, name])) };
    if (repeat) spec.repeat = repeat.start === 0 ? { count: repeat.count } : repeat;
    const attribute = stateAttribute(first.component) ?? "picc";
    if (first.needsLit) {
      const sent = firmwareNumbers(firmware, name, attribute).filter((n) => n !== spec.pictures?.normal);
      const on = sent[0] ?? pageLit;
      if (on !== undefined && on !== spec.pictures?.normal) spec.pictures = { ...spec.pictures, on };
    }
    const names = members.map((m) => m.name);
    if (spec.firmware?.includes("label") && firmware?.available && !firmwareSets(firmware, [name, ...names], "txt")) {
      // The firmware is known and does not fill this text: it is not the firmware's to set.
      spec.firmware = spec.firmware.filter((what) => what !== "label");
      if (spec.firmware.length === 0) delete spec.firmware;
    }
    if (spec.textLength !== undefined && members.some((m) => intAttr(m.component, "txt_maxl") !== spec.textLength)) {
      delete spec.textLength;
    }
    // Copies that show different texts today have no one label to note down.
    if (spec.look?.label !== undefined && members.some((m) => textAttr(m.component, "txt") !== spec.look?.label)) {
      spec.look = { ...spec.look };
      delete spec.look.label;
    }
    blocks.push({
      spec,
      components: names,
      why: repeat ? `${names[0]} … ${names[names.length - 1]}: each ${first.why}` : `${first.name}: ${first.why}`,
      confidence: first.confidence,
    });
  };
  const loose: Guess[] = [...single];
  for (const [key, members] of groups) {
    const stem = key.split("\u0000")[0];
    const sorted = [...members].sort((a, b) => Number(a.name.slice(stem.length)) - Number(b.name.slice(stem.length)));
    let run: Guess[] = [];
    const flush = () => {
      if (run.length >= 2) {
        finish(run, `${stem}%d`, { count: run.length, start: Number(run[0].name.slice(stem.length)) });
      } else loose.push(...run);
      run = [];
    };
    for (const member of sorted) {
      const number = Number(member.name.slice(stem.length));
      const last = run.length > 0 ? Number(run[run.length - 1].name.slice(stem.length)) : null;
      // "07" is not what %d writes for 7.
      const plain = String(number) === member.name.slice(stem.length);
      if (!plain || (last !== null && number !== last + 1)) flush();
      if (plain) run.push(member);
      else loose.push(member);
    }
    flush();
  }
  // Plain static text is just text; only text something fills in or touches is a tile.
  for (const g of loose) {
    if (g.kind === "tile" && g.confidence === "likely" && !firmwareSets(firmware, [g.name], "txt")) continue;
    finish([g], g.name);
  }
  const order = new Map(page.components.map((c, index) => [componentName(c), index]));
  blocks.sort((a, b) => (order.get(a.components[0]) ?? 0) - (order.get(b.components[0]) ?? 0));

  // The blink timer, and which of the blocks above it fades.
  let blink: BlinkSuggestion | null = null;
  if (!current.record.blink) {
    for (const component of page.components) {
      if (component.type !== TYPE.TIMER) continue;
      const code = component.events.find((e) => e.section === "codestimer")?.code ?? "";
      const parsed = parseBlink(code);
      const timer = componentName(component);
      const tim = intAttr(component, "tim") ?? 50;
      if (parsed) {
        blink = {
          engine: { ...parsed.engine, timer, tim },
          targets: parsed.targets,
          equivalent: true,
          why: `${timer} fades ${parsed.targets.length} components in and out by the bits of ${parsed.engine.mask}.val; its code is what the editor would generate`,
        };
        break;
      }
      const mask = /([A-Za-z_][A-Za-z0-9_]*)\.val&\d+/.exec(code)?.[1];
      if (mask && /\.aph=/.test(code)) {
        blink = {
          engine: { timer, mask, level: "", test: "", rising: "", step: 0, low: 0, high: 127, rest: 127, tim, custom: true },
          targets: [],
          equivalent: false,
          why: `${timer} fades components by the bits of ${mask}.val, in code of its own that the editor leaves as it is`,
        };
        break;
      }
    }
  }
  if (blink?.equivalent) {
    for (const suggestion of blocks) {
      const instances = instancesOf(suggestion.spec);
      const bits = instances.map((instance) => {
        const names = [...new Set(Object.values(instance.parts))];
        const target = blink!.targets.find((t) => t.names.length === names.length && t.names.every((n) => names.includes(n)));
        return target ? target.bit - instance.index : null;
      });
      if (bits[0] !== null && bits.every((bit) => bit === bits[0])) {
        suggestion.spec.behaviours = { ...suggestion.spec.behaviours, blink: { bit: bits[0] } };
        suggestion.spec.firmware = [...new Set([...(suggestion.spec.firmware ?? []), "blink"])];
      }
    }
    // Code that fades things no suggested block covers can't be described by blocks: keep it as the user's.
    const covered = blocks.filter((s) => s.spec.behaviours?.blink).reduce((n, s) => n + instancesOf(s.spec).length, 0);
    if (covered !== blink.targets.length) {
      for (const suggestion of blocks) {
        if (suggestion.spec.behaviours?.blink) {
          delete suggestion.spec.behaviours;
          suggestion.spec.firmware = suggestion.spec.firmware?.filter((what) => what !== "blink");
        }
      }
      blink = {
        ...blink,
        engine: { ...blink.engine, custom: true },
        equivalent: false,
        why: `${blink.engine.timer} fades components that are not all blocks; its code stays the user's`,
      };
    }
  }
  return { blocks, blink };
}

/**
 * A wrapped block for one existing component, as the kind the user says it
 * is: "this is a toggle". What can be read from the component (pictures,
 * text, touch report) is filled in; `lit` is the picture that shows it lit,
 * where the component itself doesn't say.
 */
export function wrapSpec(page: DisplayPage, name: string, kind: BlockKind, lit?: number): BlockSpec {
  const component = componentNamed(page, name);
  if (!component) throw new BlockError(`the page has no component called ${name}`);
  const own = page.components[0];
  const background = intAttr(own, "sta") === 2 && validPicture(intAttr(own, "pic")) ? intAttr(own, "pic")! : null;
  const found = guess(component, background);
  const roles = new Set<string>(found?.kind === kind ? found.spec.roles : []);
  const attribute = stateAttribute(component);
  if (textAttr(component, "txt") !== undefined && component.type !== TYPE.VARIABLE) roles.add("label");
  if (attribute) roles.add("state");
  if (touchable(component) || component.type === TYPE.HOTSPOT) roles.add("touch");
  if (roles.size === 0) roles.add(kind === "tile" ? "label" : "touch");
  const spec: BlockSpec = { kind, art: "wrap", name, parts: Object.fromEntries([...roles].map((role) => [role, name])) };
  if (found?.kind === kind) {
    const read: Partial<Guess["spec"]> = { ...found.spec };
    delete read.roles;
    Object.assign(spec, read);
  }
  if (attribute && !spec.pictures?.normal) {
    const shown = intAttr(component, attribute);
    const normal = validPicture(shown) ? shown : (background ?? undefined);
    if (normal !== undefined) spec.pictures = { ...spec.pictures, normal };
  }
  if (lit !== undefined) {
    spec.pictures = { ...spec.pictures, [kind === "button" ? "pressed" : "on"]: lit };
  }
  return spec;
}

/**
 * Record an existing set of components as a block. Nothing but the page's
 * marker lines changes. Throws `BlockError` if a part doesn't exist or is
 * another block's already.
 */
export function adoptBlock(doc: Doc, pageIndex: number, spec: BlockSpec): Doc {
  const page = doc.pages[pageIndex];
  if (!page) throw new BlockError("no such page");
  const current = readPageBlocks(page);
  if (current.blocks.some((block) => block.name === spec.name)) {
    throw new BlockError(`the page already has a block called ${spec.name}`);
  }
  if (Boolean(spec.repeat) !== isPattern(spec.name)) {
    throw new BlockError("a repeated block has %d in its name, and only a repeated block");
  }
  if (!Object.values(spec.parts).includes(spec.name)) {
    throw new BlockError(`a block is named after its main part; none of its parts is called ${spec.name}`);
  }
  const owned = new Set(current.blocks.flatMap(partNames));
  for (const name of partNames(spec)) {
    if (!componentNamed(page, name)) throw new BlockError(`the page has no component called ${name}`);
    if (owned.has(name)) throw new BlockError(`${name} already belongs to a block`);
  }
  const next = writePageBlocks(page, { record: current.record, blocks: [...current.blocks, { ...spec, art: "wrap" }] });
  return { ...doc, pages: doc.pages.map((p, i) => (i === pageIndex ? next : p)) };
}

/** Record a page's existing blink timer. Its code is not touched. */
export function adoptBlink(doc: Doc, pageIndex: number, engine: BlinkEngine): Doc {
  const page = doc.pages[pageIndex];
  if (!page) throw new BlockError("no such page");
  if (componentNamed(page, engine.timer)?.type !== TYPE.TIMER) {
    throw new BlockError(`the page has no timer called ${engine.timer}`);
  }
  const current = readPageBlocks(page);
  const next = writePageBlocks(page, { record: { ...current.record, blink: engine }, blocks: current.blocks });
  return { ...doc, pages: doc.pages.map((p, i) => (i === pageIndex ? next : p)) };
}

/** Adopt everything `suggestBlocks` found on a page (or the suggestions given). */
export function adoptPage(doc: Doc, pageIndex: number, suggestions = suggestBlocks(doc, pageIndex)): Doc {
  let next = doc;
  for (const suggestion of suggestions.blocks) next = adoptBlock(next, pageIndex, suggestion.spec);
  if (suggestions.blink) next = adoptBlink(next, pageIndex, suggestions.blink.engine);
  return next;
}
