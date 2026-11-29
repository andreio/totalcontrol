// Actions in plain words: "Go to page settings", "Hide b0", "Set its own
// picture to 3". A phrase is a list of parts so that names and values can be
// set apart in the UI; `phraseText` joins it for tooltips and tests.
//
// Pure, so it runs under Node for the tests.

import { CodeDoc, indexOfDoc, objName } from "../code/context";
import { Action, Standing } from "./model";
import { resolvePage } from "./resolve";

export type Part = {
  text: string;
  /** "name": a component, page or macro. "value": what is written or sent.
   *  "warn": something that is wrong. Plain words have no tone. */
  tone?: "name" | "value" | "warn";
};

export type Phrase = Part[];

export const phraseText = (phrase: Phrase) => phrase.map((p) => p.text).join("");

export type WordContext = {
  doc?: CodeDoc;
  /** The page the code is on; null or undefined for macros and Program.s. */
  pageIndex?: number | null;
  /** The component the event belongs to, so that it can be called "its own". */
  self?: string;
};

const name = (text: string): Part => ({ text, tone: "name" });
const value = (text: string): Part => ({ text, tone: "value" });
const warn = (text: string): Part => ({ text, tone: "warn" });

/** What an attribute is called in a sentence. */
const ATTRIBUTE_WORDS: Readonly<Record<string, string>> = {
  txt: "text",
  val: "value",
  pic: "picture",
  pic2: "pressed picture",
  picc: "picture",
  picc2: "pressed picture",
  bco: "background colour",
  bco2: "pressed background colour",
  pco: "text colour",
  pco2: "pressed text colour",
  borderc: "border colour",
  aph: "opacity",
  x: "x position",
  y: "y position",
  w: "width",
  h: "height",
  tim: "interval",
  font: "font",
  en: "running state",
  dim: "brightness",
  wid: "line width",
  hig: "bar height",
  maxval: "maximum",
  minval: "minimum",
  isbr: "word wrap",
  pw: "password mode",
};

export const attributeWord = (attribute: string) => ATTRIBUTE_WORDS[attribute] ?? `.${attribute}`;

/** Attributes whose value is a colour, a picture id or a text. */
export const valueKind = (attribute: string): "colour" | "picture" | "text" | "number" =>
  /^(bco|pco|borderc)\d*$/.test(attribute)
    ? "colour"
    : /^(pic|picc)\d*$/.test(attribute)
      ? "picture"
      : attribute === "txt"
        ? "text"
        : "number";

/** `t0.txt` → t0 and txt; `main.t0.txt` → main.t0 and txt; `sys0` → sys0 alone. */
export function splitTarget(target: string): { owner: string; attribute: string | null } {
  const dot = target.lastIndexOf(".");
  return dot < 0 ? { owner: target, attribute: null } : { owner: target.slice(0, dot), attribute: target.slice(dot + 1) };
}

/** A component as `vis`, `tsw` and `click` name it: by name, by id, or 255 for all. */
function componentParts(component: string, context: WordContext, all: string): Part[] {
  if (component === "255") return [{ text: all }];
  if (component === context.self) return [{ text: "itself" }];
  if (/^\d+$/.test(component)) {
    const page = context.pageIndex == null ? undefined : context.doc?.pages[context.pageIndex];
    const found = page?.components[Number(component)];
    return found ? [{ text: "component " }, value(component), { text: " (" }, name(objName(found)), { text: ")" }] : [{ text: "component " }, value(component)];
  }
  return [name(component)];
}

function ownerParts(owner: string, context: WordContext): Part[] {
  return owner === context.self ? [{ text: "its own" }] : [name(owner)];
}

export function describeAction(action: Action, context: WordContext = {}): Phrase {
  switch (action.kind) {
    case "page": {
      const { target } = action;
      const resolved = context.doc ? resolvePage(target, context.doc) : null;
      if (target.by === "expression" || resolved?.kind === "computed" || resolved?.kind === "caller") {
        const expression = target.by === "expression" ? target.expression : target.by === "name" ? target.name : "";
        return resolved?.kind === "caller" || /(^|\.)loadpageid\.val$/.test(expression)
          ? [{ text: "Go back to the page that opened this one" }]
          : [{ text: "Go to the page whose number is in " }, value(expression)];
      }
      const written = target.by === "name" ? target.name : String(target.number);
      if (resolved?.kind === "missing") return [{ text: "Go to page " }, name(written), warn(" · no such page")];
      if (target.by === "number" && resolved?.kind === "page" && context.doc) {
        return [{ text: "Go to page " }, name(context.doc.pages[resolved.index].name), { text: ` (page ${target.number})` }];
      }
      return [{ text: "Go to page " }, name(written)];
    }
    case "show":
      return [{ text: action.show ? "Show " : "Hide " }, ...componentParts(action.component, context, "everything on the page")];
    case "touch":
      return [
        { text: action.enable ? "Let " : "Stop " },
        ...componentParts(action.component, context, "everything on the page"),
        { text: action.enable ? " take touches" : " taking touches" },
      ];
    case "click":
      return [
        { text: "Act as if " },
        ...componentParts(action.component, context, "everything"),
        { text: action.press ? " was pressed" : " was released" },
      ];
    case "run":
      return [{ text: action.start ? "Start " : "Stop " }, ...(action.component === context.self ? [{ text: "itself" }] : [name(action.component)])];
    case "call": {
      const known = !context.doc || indexOfDoc(context.doc).macroNames.has(action.macro);
      return [{ text: "Run macro " }, name(action.macro), ...(known ? [] : [warn(" · no such macro")])];
    }
    case "send":
      switch (action.with) {
        case "sendme":
          return [{ text: "Tell the firmware which page is showing" }];
        case "printh":
          return [{ text: "Send bytes " }, value(action.data), { text: " to the firmware" }];
        case "get":
          return [{ text: "Send " }, value(action.data), { text: " to the firmware, as an answer" }];
        default: {
          const comma = action.with === "prints" ? action.data.lastIndexOf(",") : -1;
          const what = comma < 0 ? action.data : action.data.slice(0, comma);
          const length = comma < 0 ? "0" : action.data.slice(comma + 1);
          return [
            { text: "Send " },
            value(what),
            { text: " to the firmware" },
            ...(length !== "0" ? [{ text: ` (${length} byte${length === "1" ? "" : "s"})` }] : []),
          ];
        }
      }
    case "set": {
      const { owner, attribute } = splitTarget(action.target);
      const what: Part[] =
        attribute === null ? [name(owner)] : [...ownerParts(owner, context), { text: ` ${attributeWord(attribute)}` }];
      switch (action.operator) {
        case "=":
          return [{ text: "Set " }, ...what, { text: " to " }, value(action.value)];
        case "+=":
          return [{ text: "Add " }, value(action.value), { text: " to " }, ...what];
        case "-=":
          return [{ text: "Subtract " }, value(action.value), { text: " from " }, ...what];
        case "*=":
          return [{ text: "Multiply " }, ...what, { text: " by " }, value(action.value)];
        case "/=":
          return [{ text: "Divide " }, ...what, { text: " by " }, value(action.value)];
        case "++":
          return [{ text: "Add 1 to " }, ...what];
        case "--":
          return [{ text: "Subtract 1 from " }, ...what];
      }
    }
  }
}

/** "if sys0==1", "otherwise", "while n0.val<3", "after return". */
export function describeCondition(condition: string | null): string | null {
  if (condition === null) return null;
  if (condition === "else") return "otherwise";
  const header = /^(else\s+if|if|while|for)\((.*)\)$/.exec(condition);
  if (header) return `${header[1].replace(/\s+/, " ")} ${header[2]}`;
  if (condition === "{") return "in a block";
  return condition;
}

/** Why an item may not run although it stands in the event, or null. */
export function standingNote(standing: Standing): string | null {
  if (standing.afterPage) {
    return "The display leaves the page on a line above this one. What comes after a page change may not run.";
  }
  return null;
}

/**
 * The kinds of action that can be added by picking, with their plain names.
 * `make` is the action itself where the kind alone does not say it; `id`
 * tells two entries of one kind apart (the kind when absent).
 */
export const ACTION_CHOICES: { kind: Action["kind"]; id?: string; label: string; help: string; make?: Action }[] = [
  { kind: "page", label: "Go to a page", help: "page NAME" },
  { kind: "show", label: "Show or hide a component", help: "vis NAME,0" },
  { kind: "set", label: "Set a text, value, picture or colour", help: "NAME.attribute=…" },
  { kind: "run", label: "Start or stop a timer", help: "NAME.en=1" },
  { kind: "call", label: "Run a macro", help: "call NAME" },
  { kind: "click", label: "Act as if a component was touched", help: "click NAME,1" },
  { kind: "touch", label: "Turn a component's touch on or off", help: "tsw NAME,0" },
  { kind: "send", label: "Send bytes to the firmware", help: "printh 00 ff" },
  {
    kind: "send",
    id: "sendme",
    label: "Tell the firmware which page this is",
    help: "sendme",
    make: { kind: "send", with: "sendme", data: "" },
  },
];
