// What to offer at a position in the code. Knows the language, and with a
// context also the project: components, pages, attributes, macros, globals.
//
// Pure (no CodeMirror), so it runs under Node for the tests; cmSetup.ts turns
// the result into CodeMirror completions.

import type { DisplayComponent } from "../api";
import { CodeContext, indexOfDoc, labelsIn, PageNames } from "./context";
import { referencesIn, significant, Token, tokenizeLine } from "./language";
import {
  ATTRIBUTE_NOTES,
  COMPONENT_INSTRUCTIONS,
  CONSTANTS,
  INSTRUCTIONS,
  KEYWORDS,
  SYSTEM_VARIABLES,
} from "./reference";
import { Snippet, SNIPPETS } from "./snippets";

export type CompletionKind =
  | "keyword"
  | "instruction"
  | "sysvar"
  | "constant"
  | "component"
  | "page"
  | "attribute"
  | "macro"
  | "label"
  | "global"
  | "snippet";

export type CompletionItem = {
  label: string;
  kind: CompletionKind;
  /** Shown beside the label. */
  detail?: string;
  /** A sentence shown for the selected item. */
  info?: string;
  /** What to insert, if not the label. */
  apply?: string;
  /** A snippet to insert instead (see snippets.ts). */
  snippet?: Snippet;
  /** Higher sorts first among equal matches. */
  boost?: number;
};

export type CompletionResult = {
  /** Offset in the code where the word being completed starts. */
  from: number;
  items: CompletionItem[];
};

export type CompletionOptions = {
  context?: CodeContext;
  /** Names for `call`, when there is no context. */
  macroNames?: Iterable<string>;
  /** Asked for (Ctrl-Space) rather than typed: offer even with no word yet. */
  explicit?: boolean;
};

const WORD_TYPES = new Set(["name", "attribute", "keyword", "instruction", "sysvar", "constant", "label", "macro", "number"]);

const valueText = (component: DisplayComponent, name: string) => {
  const attribute = component.attributes.find((a) => a.name === name);
  if (!attribute) return undefined;
  if (attribute.kind === "int") return String(attribute.value);
  const text = attribute.value.length > 18 ? `${attribute.value.slice(0, 17)}…` : attribute.value;
  return `"${text}"`;
};

// Attributes the code can't use, or rarely wants, go last.
const DESIGN_ONLY = new Set(["lockobj", "groupid0", "groupid1", "endx", "endy"]);

function attributeItems(components: DisplayComponent[]): CompletionItem[] {
  const items = new Map<string, CompletionItem>();
  for (const component of components) {
    for (const attribute of component.attributes) {
      if (attribute.name === "objname" || items.has(attribute.name)) continue;
      items.set(attribute.name, {
        label: attribute.name,
        kind: "attribute",
        detail: components.length === 1 ? valueText(component, attribute.name) : undefined,
        info: ATTRIBUTE_NOTES[attribute.name],
        boost: DESIGN_ONLY.has(attribute.name) ? -2 : attribute.name === "txt" || attribute.name === "val" ? 2 : 0,
      });
    }
  }
  return [...items.values()];
}

const componentItems = (page: PageNames, boost = 0): CompletionItem[] =>
  [...page.byName.entries()]
    .filter(([name]) => name !== page.name)
    .map(([name, component]) => ({ label: name, kind: "component", detail: component.typeName, boost }));

/** After a dot: what can follow the chain that ends there. */
function afterDot(before: string, dot: number, context: CodeContext | undefined): CompletionItem[] | null {
  if (!context) return null;
  const chain = referencesIn(before.slice(0, dot)).find((r) => r.to === dot);
  if (!chain || chain.segments.length > 2) return null;
  const index = indexOfDoc(context.doc);
  const here = context.pageIndex === null ? undefined : index.pages[context.pageIndex];
  const [first, second] = chain.segments;

  // Which pages, or which components, the chain so far stands for.
  const doc = context.doc;
  const current = context.pageIndex;
  let pages: number[] | null = null;
  let components: DisplayComponent[] | null = null;
  const pick = <T,>(all: T[], at: number | undefined) => (at === undefined ? all : all.slice(at, at + 1));
  if (first.indexed && first.name === "p") {
    // p[dp] and the like: most likely the page the code is on.
    pages = first.index !== undefined
      ? pick(doc.pages.map((_, i) => i), first.index)
      : current !== null ? [current] : doc.pages.map((_, i) => i);
  } else if (first.indexed && first.name === "b") {
    components = current !== null ? pick(doc.pages[current].components, first.index) : [];
  } else if (first.indexed) {
    return null;
  } else if (here?.byName.has(first.name) && first.name !== here.name) {
    components = [here.byName.get(first.name)!];
  } else if (index.pageByName.has(first.name)) {
    pages = [index.pageByName.get(first.name)!];
  } else {
    return null;
  }

  if (second) {
    if (!pages) return null; // component.attribute. has nothing after it
    if (second.indexed && second.name === "b") {
      components = pages.flatMap((p) => pick(doc.pages[p].components, second.index));
    } else if (!second.indexed) {
      components = pages.flatMap((p) => index.pages[p].byName.get(second.name) ?? []);
    } else {
      return null;
    }
    pages = null;
  }

  if (components) return components.length ? attributeItems(components) : null;
  if (!pages || pages.length === 0) return null;
  const names = new Map<string, CompletionItem>();
  for (const p of pages) {
    for (const item of componentItems(index.pages[p], 1)) if (!names.has(item.label)) names.set(item.label, item);
  }
  const own = pages.map((p) => doc.pages[p].components[0]).filter(Boolean);
  return [...names.values(), ...attributeItems(own).map((item) => ({ ...item, boost: -1 }))];
}

const reference = (
  entries: { name: string; usage: string; description: string }[],
  kind: CompletionKind,
  boost = 0
): CompletionItem[] =>
  entries.map((e) => ({ label: e.name, kind, detail: e.usage === e.name ? undefined : e.usage, info: e.description, boost }));

const STATEMENT_KEYWORDS = KEYWORDS.filter((k) => ["goto", "call", "return"].includes(k.name));

export function completeAt(code: string, pos: number, options: CompletionOptions = {}): CompletionResult | null {
  const { context } = options;
  const lineStart = code.lastIndexOf("\n", pos - 1) + 1;
  const before = code.slice(lineStart, pos);
  const tokens = tokenizeLine(before);
  const last: Token | undefined = tokens[tokens.length - 1];
  if (last && (last.type === "comment" || last.type === "marker" || last.type === "text")) {
    // Inside a comment or a text; just after a closed text there is nothing to offer either.
    return null;
  }
  const typing = last && WORD_TYPES.has(last.type) ? last : undefined;
  const wordFrom = typing ? typing.from : before.length;
  const earlier = significant(typing ? tokens.slice(0, -1) : tokens);
  const previous: Token | undefined = earlier[earlier.length - 1];
  const spaced = previous !== undefined && previous.to < wordFrom;
  const result = (items: CompletionItem[]): CompletionResult => ({ from: lineStart + wordFrom, items });
  const index = context ? indexOfDoc(context.doc) : undefined;
  const here = context && context.pageIndex !== null ? index!.pages[context.pageIndex] : undefined;

  if (previous?.type === "keyword" && previous.text === "goto" && spaced) {
    const lines = code.split("\n");
    return result(
      labelsIn(code).map((label) => ({
        label,
        kind: "label",
        detail: `line ${lines.findIndex((l) => l.trim().startsWith(`${label}:`)) + 1}`,
      }))
    );
  }
  if (previous?.type === "keyword" && previous.text === "call" && spaced) {
    const macros = context?.doc.macros;
    if (macros) {
      return result(
        macros.map((m) => {
          const count = m.code.split("\n").filter((l) => l.trim()).length;
          return { label: m.name, kind: "macro", detail: `macro, ${count} line${count === 1 ? "" : "s"}` };
        })
      );
    }
    return result([...(options.macroNames ?? [])].map((name) => ({ label: name, kind: "macro", detail: "macro" })));
  }
  if (previous?.type === "punct" && previous.text === "." && !spaced) {
    const items = afterDot(before, previous.from, context);
    return items ? result(items) : null;
  }
  if (earlier.length === 1 && previous?.type === "instruction" && previous.text === "page" && spaced) {
    if (!index) return null;
    return result(index.pages.map((page, i) => ({ label: page.name, kind: "page", detail: `page ${i}` })));
  }
  if (!typing && !options.explicit) return null;
  if (typing?.type === "number") return null;

  const names: CompletionItem[] = [];
  if (index) {
    if (here) names.push(...componentItems(here, 2));
    names.push(...index.pages.map((page, i): CompletionItem => ({ label: page.name, kind: "page", detail: `page ${i}`, boost: 1 })));
    names.push(...[...index.globals].map((name): CompletionItem => ({ label: name, kind: "global", detail: "int, Program.s", boost: 1 })));
  }
  const declared = index?.globals ?? new Set<string>();
  const systemVariables = reference(SYSTEM_VARIABLES.filter((v) => !declared.has(v.name)), "sysvar");

  const first = earlier.length === 0 || earlier.every((t) => t.type === "punct" && t.text === "}") ||
    (previous?.type === "keyword" && previous.text === "else");
  if (first) {
    return result([
      ...SNIPPETS.map((snippet): CompletionItem => ({
        label: snippet.label,
        kind: "snippet",
        detail: snippet.detail,
        info: snippet.info,
        snippet,
        boost: snippet.label === "if" || snippet.label === "for" || snippet.label === "while" ? 3 : -1,
      })),
      ...reference(STATEMENT_KEYWORDS, "keyword", 1).map((item) =>
        item.label === "return" ? item : { ...item, apply: `${item.label} ` }
      ),
      // "page" is offered as a snippet above.
      ...INSTRUCTIONS.filter((e) => e.name !== "page").map((e): CompletionItem => ({
        label: e.name,
        kind: "instruction",
        detail: e.usage.slice(e.name.length).trim() || undefined,
        info: e.description,
        apply: e.usage === e.name ? undefined : `${e.name} `,
      })),
      ...names,
      ...systemVariables,
    ]);
  }
  // A parameter or part of an expression.
  const instruction = earlier[0]?.type === "instruction" ? earlier[0].text : null;
  if (instruction && COMPONENT_INSTRUCTIONS.has(instruction) && here) {
    return result([...componentItems(here, 3), ...systemVariables]);
  }
  return result([...names, ...systemVariables, ...reference(CONSTANTS, "constant")]);
}
