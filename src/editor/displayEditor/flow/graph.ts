// The flow of a project as data: pages, the firmware, and every link between
// them, read from the document (event code, attributes) and from what the
// server says about the firmware sources. Nothing here is stored: the graph
// is worked out again from the document whenever it changes.
//
// Pure, so it runs under Node for the tests.

import type { DisplayComponent, FirmwareCommand, FirmwareId, FirmwareInfo, FirmwareTouch } from "../api";
import { CodeDoc, EventPlace, intValue, objName } from "../code/context";
import {
  ActionItem,
  keyboardOf,
  PRESS,
  readEvent,
  RELEASE,
  reportsOf,
  resolvePage,
  ResolvedPage,
  Swipe,
  swipesOf,
} from "../actions";

export const FIRMWARE = "firmware";
export type NodeId = string;

export const pageNode = (index: number): NodeId => `page:${index}`;
export const pageOfNode = (id: NodeId): number | null => (id.startsWith("page:") ? Number(id.slice(5)) : null);

/** A slot left by a deleted component (`_free<id>`, a Variable). */
export const isFreeSlot = (component: DisplayComponent) => component.type === 52 && /^_free\d+$/.test(objName(component));

export type Rect = { x: number; y: number; w: number; h: number };

/** A component of a page as the flow sees it. */
export type Control = {
  page: number;
  /** Position in the page, which is its id on the display. */
  component: number;
  name: string;
  type: number;
  typeName: string;
  /** Where it is on the screen; null for timers, variables and the like. */
  rect: Rect | null;
  /** Touches the display reports to the firmware by itself. */
  reports: { press: boolean; release: boolean };
  /** It has a touch release event, so a link can be added to it. */
  linkable: boolean;
  /** Ids of the links that start here. */
  links: string[];
};

export type LinkKind =
  /** `page X` in code. */
  | "page"
  /** A page's swipe attribute. */
  | "swipe"
  /** A component bound to a keyboard page (`key`). */
  | "keyboard"
  /** `page loadpageid.val` on a keyboard page: back to a page that opens it. */
  | "return"
  /** Touches reported to the firmware (`sendkey`), one link per page. */
  | "report"
  /** A `page …` command the firmware sends. */
  | "firmware";

export type FlowLink = {
  id: string;
  kind: LinkKind;
  from: NodeId;
  to: NodeId;
  /** The component it starts at (0 is the page itself). */
  source?: { page: number; component: number };
  /** For links written in code: the event and the line (from 0) of the statement. */
  place?: EventPlace;
  line?: number;
  /** The statement is in this macro, which the event calls on `line`. */
  via?: string;
  /** It does not always happen: inside an if, after a return, or computed. */
  conditional: boolean;
  condition: string | null;
  /** Short, for the line: "on release", "swipe left", "27 touches". */
  label: string;
  /** For swipes. */
  swipe?: Swipe;
  /** For reports: how many components. */
  count?: number;
  /** For firmware links: the command. */
  command?: FirmwareCommand;
  /** It can be removed by removing its one statement. */
  removable: boolean;
};

/** A destination that should be a page and is none: drawn, so it is seen. */
export type GhostNode = {
  id: NodeId;
  kind: "missing";
  /** "page 9", "page nosuch", "keybdB". */
  label: string;
};

/** The node of a page number worked out when the code runs (`page sys0`).
 *  It has no place on the map; the page that goes there says so. */
export const computedNode = (expression: string): NodeId => `computed:${expression}`;
export const computedOf = (id: NodeId): string | null => (id.startsWith("computed:") ? id.slice(9) : null);

// ---- the firmware's side ------------------------------------------------------------

export type TouchMatch = {
  page: number;
  /** What sits at the touch's id on that page. */
  state: "reports" | "silent" | "free" | "none";
  name: string | null;
};

export type FirmwareTouchRow = {
  touch: FirmwareTouch;
  handled: boolean;
  /** The pages it can come from, with what is at its id there. */
  on: TouchMatch[];
  /** Nothing can send this touch: on no page is there a component at its id
   *  that reports. */
  unmatched: boolean;
};

export type FirmwareSet = {
  target: string;
  attribute: string;
  commands: FirmwareCommand[];
  /** Per page, the names the pattern matches there. */
  matches: { page: number; names: string[] }[];
};

export type FirmwareModel = {
  /** The server read firmware sources. */
  available: boolean;
  root?: string;
  touches: FirmwareTouchRow[];
  /** The firmware's names for page ids, with the page that has the id now. */
  pages: { id: FirmwareId; page: number | null }[];
  /** `page …` commands, and which pages each can open. */
  opens: { command: FirmwareCommand; pages: number[]; computed: boolean; missing: string | null }[];
  sets: FirmwareSet[];
  /** Other commands it sends. */
  others: FirmwareCommand[];
  /** Touches that are reported but have no name in the firmware, by id. */
  unnamed: { id: number; on: { page: number; name: string }[] }[];
};

export type FlowProblem = {
  severity: "warn" | "info";
  kind:
    | "unreachable"
    | "firmwareOnly"
    | "deadEnd"
    | "missingPage"
    | "noKeyboardPage"
    | "unmatchedTouch"
    | "silentTouch"
    | "unnamedTouch"
    | "unknownPageId"
    | "setsNothing";
  text: string;
  detail?: string;
  /** What to show when it is picked. */
  node?: NodeId;
  control?: { page: number; component: number };
  link?: string;
};

export type FlowGraph = {
  /** The page the display shows first (`page …` in the startup script). */
  start: number;
  controls: Control[][];
  links: FlowLink[];
  ghosts: GhostNode[];
  /** Null when nothing reports to the firmware and the server knows no firmware. */
  firmware: FirmwareModel | null;
  /** Pages that report at least one touch. */
  reportingPages: number[];
  problems: FlowProblem[];
};

const rectOf = (component: DisplayComponent): Rect | null => {
  const x = intValue(component, "x");
  const w = intValue(component, "w");
  if (x === undefined || w === undefined) return null;
  return { x, y: intValue(component, "y") ?? 0, w, h: intValue(component, "h") ?? 0 };
};

const EVENT_WORDS: Readonly<Record<string, string>> = {
  [PRESS]: "on press",
  [RELEASE]: "on release",
  codesload: "before the page shows",
  codesloadend: "after the page shows",
  codesunload: "when leaving",
  codestimer: "on its interval",
  codesslide: "while sliding",
  codesplayend: "when playback ends",
};

export const eventWords = (section: string) => EVENT_WORDS[section] ?? section;

/** `loop%d` → /^loop\d+$/; `pInf0` → /^pInf0$/. */
const patternOf = (target: string) =>
  new RegExp(
    "^" +
      target
        .split(/(%[-+0 #]*\d*(?:\.\d+)?l{0,2}[diuxXsc])/)
        .map((piece, i) => (i % 2 === 1 ? (/[sc]$/.test(piece) ? ".+" : "\\d+") : piece.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")))
        .join("") +
      "$"
  );

type MacroLeave = { target: ResolvedPage; conditional: boolean; condition: string | null; macro: string };

/** The page changes a macro makes, through the macros it calls as well. */
function macroLeaves(doc: CodeDoc): Map<string, MacroLeave[]> {
  const byName = new Map((doc.macros ?? []).map((m) => [m.name, m.code]));
  const done = new Map<string, MacroLeave[]>();
  const visit = (name: string, seen: Set<string>): MacroLeave[] => {
    const known = done.get(name);
    if (known) return known;
    const code = byName.get(name);
    if (code === undefined || seen.has(name)) return [];
    seen.add(name);
    const leaves: MacroLeave[] = [];
    for (const item of readEvent(code).items) {
      if (item.kind !== "action") continue;
      if (item.action.kind === "page") {
        leaves.push({ target: resolvePage(item.action.target, doc), conditional: item.conditional, condition: item.condition, macro: name });
      } else if (item.action.kind === "call") {
        for (const inner of visit(item.action.macro, seen)) {
          leaves.push({ ...inner, conditional: inner.conditional || item.conditional, condition: inner.condition ?? item.condition });
        }
      }
    }
    done.set(name, leaves);
    return leaves;
  };
  for (const name of byName.keys()) visit(name, new Set());
  return done;
}

/** A folder as it is shown: its last two names ("Total Control/src"). */
export const shortRoot = (root: string | undefined) => (root ?? "").split(/[\\/]+/).filter(Boolean).slice(-2).join("/") || "its sources";

/** What a node is called in a sentence. */
export function nodeName(doc: CodeDoc, graph: Pick<FlowGraph, "ghosts">, id: NodeId): string {
  const page = pageOfNode(id);
  if (page !== null) return doc.pages[page]?.name ?? `page ${page}`;
  if (id === FIRMWARE) return "the firmware";
  if (id === "") return "the page that opened it";
  const expression = computedOf(id);
  if (expression !== null) return `the page numbered ${expression}`;
  return graph.ghosts.find((g) => g.id === id)?.label ?? id;
}

/** The page the startup script opens; 0 when it names none. */
export function startPage(doc: CodeDoc): number {
  for (const item of readEvent(doc.program).items) {
    if (item.kind === "action" && item.action.kind === "page" && !item.conditional) {
      const resolved = resolvePage(item.action.target, doc);
      return resolved.kind === "page" ? resolved.index : 0;
    }
  }
  return 0;
}

const plural = (count: number, word: string, many = word + "s") => `${count} ${count === 1 ? word : many}`;

const listed = (names: string[]) =>
  names.length <= 1 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;

export function buildFlow(doc: CodeDoc, firmwareInfo: FirmwareInfo | null): FlowGraph {
  const links: FlowLink[] = [];
  const ghosts = new Map<NodeId, GhostNode>();
  const problems: FlowProblem[] = [];
  const macros = macroLeaves(doc);
  const start = startPage(doc);

  /** A wrong target is one node however many links name it. */
  const ghost = (label: string): NodeId => {
    const id = `missing:${label}`;
    if (!ghosts.has(id)) ghosts.set(id, { id, kind: "missing", label });
    return id;
  };

  const controls: Control[][] = doc.pages.map((page, p) =>
    page.components.map((component, c) => {
      const reports = reportsOf(component);
      return {
        page: p,
        component: c,
        name: c === 0 ? page.name : objName(component),
        type: component.type,
        typeName: component.typeName,
        rect: c === 0 ? null : rectOf(component),
        reports: reports ?? { press: false, release: false },
        linkable: c > 0 && !isFreeSlot(component) && component.events.some((e) => e.section === RELEASE),
        links: [],
      };
    })
  );

  const add = (link: Omit<FlowLink, "id">) => {
    const id = `l${links.length}`;
    links.push({ ...link, id });
    if (link.source) controls[link.source.page]?.[link.source.component]?.links.push(id);
    return id;
  };

  /** Keyboard pages and the pages that open them, for "back to the caller". */
  const callers = new Map<number, Set<number>>();

  doc.pages.forEach((page, p) => {
    // Swipes.
    for (const { direction, target } of swipesOf(page)) {
      const exists = target < doc.pages.length;
      const id = add({
        kind: "swipe",
        from: pageNode(p),
        to: exists ? pageNode(target) : ghost(`page ${target}`),
        source: { page: p, component: 0 },
        conditional: false,
        condition: null,
        label: `swipe ${direction}`,
        swipe: direction,
        removable: false,
      });
      if (!exists) {
        problems.push({
          severity: "warn",
          kind: "missingPage",
          text: `Swiping ${direction} on ${page.name} leads to page ${target}, which does not exist.`,
          node: pageNode(p),
          link: id,
        });
      }
    }

    page.components.forEach((component, c) => {
      if (c > 0 && isFreeSlot(component)) return;
      const name = c === 0 ? "the page" : objName(component);

      // Keyboards.
      const keyboard = c > 0 ? keyboardOf(component) : null;
      if (keyboard) {
        const target = keyboard.page === null ? -1 : doc.pages.findIndex((other) => other.name === keyboard.page);
        const label = keyboard.page ?? `keyboard ${keyboard.number}`;
        const id = add({
          kind: "keyboard",
          from: pageNode(p),
          to: target >= 0 ? pageNode(target) : ghost(label),
          source: { page: p, component: c },
          conditional: false,
          condition: null,
          label: "opens the keyboard",
          removable: false,
        });
        if (target >= 0) {
          if (!callers.has(target)) callers.set(target, new Set());
          callers.get(target)!.add(p);
        } else {
          problems.push({
            severity: "warn",
            kind: "noKeyboardPage",
            text: `${page.name}.${name} opens the keyboard ${label}, but the project has no such page.`,
            detail: "The compiler stops with “Lost on-screen keyboard page”.",
            control: { page: p, component: c },
            link: id,
          });
        }
      }

      // Page changes in code.
      for (const event of component.events) {
        if (event.code.trim() === "") continue;
        const place: EventPlace = { kind: "event", page: p, component: c, section: event.section };
        const leave = (
          item: ActionItem,
          target: ResolvedPage,
          conditional: boolean,
          condition: string | null,
          via?: string
        ) => {
          const base = {
            from: pageNode(p),
            source: { page: p, component: c },
            place,
            line: item.line,
            via,
            label: eventWords(event.section),
            removable: via === undefined && item.generated === null,
          };
          if (target.kind === "page") {
            add({ ...base, kind: "page", to: pageNode(target.index), conditional, condition });
          } else if (target.kind === "caller") {
            // Filled in below, once every keyboard's callers are known.
            add({ ...base, kind: "return", to: "", conditional, condition });
          } else if (target.kind === "computed") {
            add({ ...base, kind: "page", to: computedNode(target.expression), conditional: true, condition: condition ?? `page ${target.expression}` });
          } else {
            const id = add({ ...base, kind: "page", to: ghost(`page ${target.label}`), conditional, condition });
            problems.push({
              severity: "warn",
              kind: "missingPage",
              text: `${page.name}${c === 0 ? "" : `.${name}`} goes to page ${target.label}, which does not exist.`,
              detail: /^\d+$/.test(target.label)
                ? "The compiler accepts a page number that no page has; the display then answers with an error."
                : "The compiler rejects a page name it does not know.",
              control: { page: p, component: c },
              link: id,
            });
          }
        };
        for (const item of readEvent(event.code).items) {
          if (item.kind !== "action") continue;
          if (item.action.kind === "page") {
            leave(item, resolvePage(item.action.target, doc), item.conditional, item.condition);
          } else if (item.action.kind === "call") {
            for (const inner of macros.get(item.action.macro) ?? []) {
              leave(item, inner.target, inner.conditional || item.conditional, inner.condition ?? item.condition, inner.macro);
            }
          }
        }
      }
    });
  });

  // "Back to the caller": one link per page that opens this keyboard page.
  // With no caller the link stays, pointing at nothing (to: "").
  for (const link of links.slice()) {
    if (link.kind !== "return" || link.to !== "") continue;
    const page = pageOfNode(link.from)!;
    const from = [...(callers.get(page) ?? [])];
    from.forEach((caller, i) => {
      if (i === 0) link.to = pageNode(caller);
      else add({ ...link, to: pageNode(caller) });
    });
  }

  // Touches reported to the firmware: one link per page.
  const reportingPages: number[] = [];
  controls.forEach((list, p) => {
    const count = list.filter((control) => control.reports.press || control.reports.release).length;
    if (count === 0) return;
    reportingPages.push(p);
    add({
      kind: "report",
      from: pageNode(p),
      to: FIRMWARE,
      conditional: false,
      condition: null,
      label: plural(count, "touch", "touches"),
      count,
      removable: false,
    });
  });

  const firmware = firmwareModel(doc, firmwareInfo, controls, reportingPages, problems);
  for (const open of firmware?.opens ?? []) {
    for (const page of open.pages) {
      add({
        kind: "firmware",
        from: FIRMWARE,
        to: pageNode(page),
        conditional: open.computed,
        condition: null,
        label: open.command.format,
        command: open.command,
        removable: false,
      });
    }
  }

  // Pages nothing leads to, and pages with no way out.
  doc.pages.forEach((page, p) => {
    const node = pageNode(p);
    const into = links.filter((l) => l.to === node && l.from !== node);
    // Coming back from a keyboard is not a way in: the page was showing already.
    const display = into.filter((l) => l.kind !== "firmware" && l.kind !== "return");
    if (p !== start && display.length === 0) {
      const opener = into.find((l) => l.kind === "firmware");
      const named = firmware?.pages.find((entry) => entry.page === p);
      if (opener) {
        problems.push({
          severity: "info",
          kind: "firmwareOnly",
          text: `Only the firmware can open ${page.name}.`,
          detail: `Nothing on the display leads to it. The firmware sends ${opener.label}${
            named ? `, and calls page ${p} ${named.id.name}` : ""
          }.`,
          node,
        });
      } else {
        problems.push({
          severity: "warn",
          kind: "unreachable",
          text: `Nothing leads to ${page.name}.`,
          detail: firmware?.available
            ? "No link, swipe or keyboard opens it, and the firmware has no command or name for this page."
            : "No link, swipe or keyboard opens it. A controller could still open it with a page command.",
          node,
        });
      }
    }
    const out = links.filter((l) => l.from === node && l.to !== node && (l.kind !== "return" || l.to !== ""));
    const returns = links.some((l) => l.from === node && l.kind === "return");
    if (out.length === 0 && !returns) {
      problems.push({
        severity: "warn",
        kind: "deadEnd",
        text: `${page.name} has no way out.`,
        detail: "No control changes the page, there is no swipe target, and no touch is reported to the firmware.",
        node,
      });
    }
  });

  return { start, controls, links, ghosts: [...ghosts.values()], firmware, reportingPages, problems };
}

function firmwareModel(
  doc: CodeDoc,
  info: FirmwareInfo | null,
  controls: Control[][],
  reportingPages: number[],
  problems: FlowProblem[]
): FirmwareModel | null {
  const available = info?.available === true;
  if (!available && reportingPages.length === 0) return null;
  const model: FirmwareModel = {
    available,
    root: info?.root,
    touches: [],
    pages: [],
    opens: [],
    sets: [],
    others: [],
    unnamed: [],
  };
  if (!available || !info) return model;

  model.pages = info.pages.map((id) => ({ id, page: id.value < doc.pages.length ? id.value : null }));
  const pageByEnum = new Map(info.pages.map((id) => [id.name, id.value]));

  // Touches: what sits at each named id, on the pages that talk to the firmware.
  const named = new Set<number>();
  for (const touch of info.touches) {
    named.add(touch.value);
    const limited = touch.pages.map((name) => pageByEnum.get(name)).filter((value): value is number => value !== undefined);
    const pages = limited.length > 0 ? limited.filter((p) => p < doc.pages.length) : reportingPages;
    const on = pages.map((p): TouchMatch => {
      const component = doc.pages[p].components[touch.value];
      const control = controls[p][touch.value];
      if (!component || touch.value === 0) return { page: p, state: "none", name: null };
      if (isFreeSlot(component)) return { page: p, state: "free", name: null };
      return { page: p, state: control.reports.press || control.reports.release ? "reports" : "silent", name: control.name };
    });
    const handled = touch.handledAt.length > 0;
    const unmatched = !on.some((match) => match.state === "reports");
    model.touches.push({ touch, handled, on, unmatched });
    const where = (states: TouchMatch["state"][]) =>
      on.filter((match) => states.includes(match.state)).map((match) => doc.pages[match.page].name);
    const gone = where(["free", "none"]);
    const silent = on.filter((match) => match.state === "silent");
    if (on.length === 0) continue;
    if (gone.length === on.length) {
      problems.push({
        severity: "warn",
        kind: "unmatchedTouch",
        text: `The firmware expects touch ${touch.name} (id ${touch.value}), but no page has a component with that id.`,
        detail: `${touch.at.file}:${touch.at.line}${on.some((m) => m.state === "free") ? ". The id is a free slot now." : ""}`,
        node: FIRMWARE,
      });
    } else if (gone.length > 0) {
      problems.push({
        severity: handled ? "warn" : "info",
        kind: "unmatchedTouch",
        text: `Touch ${touch.name} (id ${touch.value}) has no component on ${listed(gone)}.`,
        detail: `${touch.at.file}:${touch.at.line}`,
        node: FIRMWARE,
      });
    }
    if (handled && silent.length > 0) {
      problems.push({
        severity: "warn",
        kind: "silentTouch",
        text: `The firmware handles touch ${touch.name} (id ${touch.value}), but ${listed(
          silent.map((match) => `${doc.pages[match.page].name}.${match.name}`)
        )} ${silent.length === 1 ? "does" : "do"} not report touches.`,
        detail: "Turn on “Report touches” for it, or the firmware never hears this touch.",
        control: { page: silent[0].page, component: touch.value },
      });
    }
  }

  // Reported touches the firmware has no name for.
  const unnamed = new Map<number, { page: number; name: string }[]>();
  for (const p of reportingPages) {
    for (const control of controls[p]) {
      if (!(control.reports.press || control.reports.release) || named.has(control.component)) continue;
      if (!unnamed.has(control.component)) unnamed.set(control.component, []);
      unnamed.get(control.component)!.push({ page: p, name: control.name });
    }
  }
  model.unnamed = [...unnamed.entries()].sort((a, b) => a[0] - b[0]).map(([id, on]) => ({ id, on }));
  if (info.touches.length > 0) {
    for (const { id, on } of model.unnamed) {
      const names = [...new Set(on.map((o) => o.name))];
      problems.push({
        severity: "info",
        kind: "unnamedTouch",
        text: `${listed(names)} (id ${id}) ${on.length === 1 ? "reports its touch" : `reports its touch on ${plural(on.length, "page")}`}, but the firmware has no name for id ${id}.`,
        control: { page: on[0].page, component: id },
      });
    }
  }

  // Commands.
  const sets = new Map<string, FirmwareSet>();
  for (const command of info.commands) {
    if (command.kind === "page") {
      const argument = command.format.replace(/^page\s+/, "").trim();
      const computed = argument.includes("%");
      let pages: number[] = [];
      let missing: string | null = null;
      if (computed) {
        // Any page by number; the ones it has names for are the ones it means.
        pages = model.pages.length > 0 ? model.pages.flatMap((entry) => (entry.page === null ? [] : [entry.page])) : doc.pages.map((_, p) => p);
      } else {
        const resolved = resolvePage(/^\d+$/.test(argument) ? { by: "number", number: Number(argument) } : { by: "name", name: argument }, doc);
        if (resolved.kind === "page") pages = [resolved.index];
        else missing = argument;
      }
      model.opens.push({ command, pages: [...new Set(pages)], computed, missing });
      if (missing !== null) {
        problems.push({
          severity: "warn",
          kind: "missingPage",
          text: `The firmware sends ${command.format}, but there is no page ${missing}.`,
          detail: `${command.at.file}:${command.at.line}`,
          node: FIRMWARE,
        });
      }
    } else if (command.kind === "set" && command.target && command.attribute) {
      const key = `${command.target}.${command.attribute}`;
      let set = sets.get(key);
      if (!set) {
        const pattern = patternOf(command.target);
        set = {
          target: command.target,
          attribute: command.attribute,
          commands: [],
          matches: doc.pages.flatMap((page, p) => {
            const names = page.components.slice(1).map(objName).filter((name) => pattern.test(name));
            return names.length > 0 ? [{ page: p, names }] : [];
          }),
        };
        sets.set(key, set);
        if (set.matches.length === 0) {
          problems.push({
            severity: "warn",
            kind: "setsNothing",
            text: `The firmware sets ${key}, but no page has a component named ${command.target}.`,
            detail: `${command.at.file}:${command.at.line}`,
            node: FIRMWARE,
          });
        }
      }
      set.commands.push(command);
    } else {
      model.others.push(command);
    }
  }
  model.sets = [...sets.values()];

  for (const entry of model.pages) {
    if (entry.page === null) {
      problems.push({
        severity: "warn",
        kind: "unknownPageId",
        text: `The firmware calls page ${entry.id.value} ${entry.id.name}, but the project has only ${plural(doc.pages.length, "page")}.`,
        detail: `${entry.id.at.file}:${entry.id.at.line}`,
        node: FIRMWARE,
      });
    }
  }
  return model;
}

// ---- the story ------------------------------------------------------------------------

/** The project's navigation in two or three sentences. */
export function storyOf(doc: CodeDoc, graph: FlowGraph): string[] {
  const out: string[] = [];
  const count = doc.pages.length;
  out.push(`${plural(count, "page")}. The display starts on ${doc.pages[graph.start]?.name ?? "page 0"}.`);
  const reports = graph.links.filter((l) => l.kind === "report");
  const touches = reports.reduce((sum, l) => sum + (l.count ?? 0), 0);
  const code = graph.links.filter((l) => l.kind === "page" && pageOfNode(l.to) !== null);
  const swipes = graph.links.filter((l) => l.kind === "swipe");
  const keyboards = graph.links.filter((l) => l.kind === "keyboard");
  if (touches > 0) {
    const opens = graph.firmware?.opens ?? [];
    const answer = !graph.firmware?.available
      ? "."
      : opens.length > 0
        ? `, which changes the page itself with ${[...new Set(opens.map((o) => o.command.format))].join(", ")}.`
        : ", which never changes the page.";
    out.push(`${plural(touches, "touch", "touches")} on ${plural(reports.length, "page")} ${touches === 1 ? "is" : "are"} reported to the firmware${answer}`);
  }
  if (code.length === 0) {
    out.push(touches > 0 || swipes.length > 0 ? "No control changes the page by its own code." : "Nothing changes the page.");
  } else {
    const sources = new Set(code.map((l) => `${l.source?.page}/${l.source?.component}`)).size;
    out.push(`${plural(sources, "control")} ${sources === 1 ? "changes" : "change"} the page by ${sources === 1 ? "its" : "their"} own code.`);
  }
  if (swipes.length > 0) {
    const pages = [...new Set(swipes.map((l) => pageOfNode(l.from)!))].map((p) => doc.pages[p].name);
    out.push(`Swiping also changes the page on ${listed(pages)}.`);
  }
  if (keyboards.length > 0) {
    out.push(`${plural(keyboards.length, "field")} ${keyboards.length === 1 ? "opens" : "open"} a keyboard page.`);
  }
  return out;
}
