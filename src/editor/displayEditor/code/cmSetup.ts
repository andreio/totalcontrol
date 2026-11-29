// CodeMirror 6 for Nextion code: language, colours, completion, find panel.
// Loaded lazily (through CodeMirrorField), so nothing here is in the main bundle.

import {
  acceptCompletion,
  autocompletion,
  closeBrackets,
  closeBracketsKeymap,
  Completion,
  completionKeymap,
  CompletionSource,
  snippetCompletion,
} from "@codemirror/autocomplete";
import { defaultKeymap, history, historyKeymap, indentLess, indentMore } from "@codemirror/commands";
import {
  bracketMatching,
  HighlightStyle,
  indentOnInput,
  indentUnit,
  StreamLanguage,
  StreamParser,
  syntaxHighlighting,
} from "@codemirror/language";
import {
  closeSearchPanel,
  findNext,
  findPrevious,
  getSearchQuery,
  highlightSelectionMatches,
  replaceAll,
  replaceNext,
  search,
  searchKeymap,
  SearchQuery,
  setSearchQuery,
} from "@codemirror/search";
import { EditorState, Extension } from "@codemirror/state";
import {
  drawSelection,
  EditorView,
  highlightActiveLine,
  keymap,
  Panel,
  tooltips,
  ViewUpdate,
} from "@codemirror/view";
import { Tag, tags as t } from "@lezer/highlight";
import { CompletionItem, CompletionOptions, completeAt } from "./complete";
import { Token, tokenizeLine, TokenType } from "./language";
import {
  CODE_FONT,
  CODE_FONT_SIZE,
  CODE_LINE_HEIGHT,
  CODE_PAD_X,
  CODE_PAD_Y,
  COLORS,
  TOKEN_COLORS,
} from "./palette";

// ---- Language ------------------------------------------------------------------

const instructionTag = Tag.define();
const systemVariableTag = Tag.define();
const markerTag = Tag.define();

const TOKEN_TAGS: Record<Exclude<TokenType, "space">, Tag> = {
  comment: t.lineComment,
  marker: markerTag,
  text: t.string,
  number: t.number,
  keyword: t.keyword,
  instruction: instructionTag,
  sysvar: systemVariableTag,
  constant: t.atom,
  label: t.labelName,
  macro: t.macroName,
  name: t.variableName,
  attribute: t.propertyName,
  operator: t.operator,
  punct: t.punctuation,
  self: t.self,
};

type LineState = { depth: number; line: string; tokens: Token[]; index: number };

const parser: StreamParser<LineState> = {
  name: "nextion",
  startState: () => ({ depth: 0, line: "", tokens: [], index: 0 }),
  copyState: (state) => ({ ...state }),
  // The language is line based: tokenise the whole line once, then hand the
  // tokens out one by one.
  token(stream, state) {
    if (stream.sol() || state.line !== stream.string) {
      state.line = stream.string;
      state.tokens = tokenizeLine(stream.string);
      state.index = state.tokens.findIndex((token) => token.to > stream.pos);
      if (state.index < 0) state.index = state.tokens.length;
    }
    const token = state.tokens[state.index++];
    if (!token) {
      stream.skipToEnd();
      return null;
    }
    stream.pos = token.to;
    if (token.type === "punct" && token.text === "{") state.depth++;
    if (token.type === "punct" && token.text === "}") state.depth = Math.max(0, state.depth - 1);
    return token.type === "space" ? null : token.type;
  },
  indent(state, textAfter, context) {
    const closing = /^\s*\}/.test(textAfter) ? 1 : 0;
    return Math.max(0, state.depth - closing) * context.unit;
  },
  languageData: {
    commentTokens: { line: "//" },
    indentOnInput: /^\s*\}$/,
    closeBrackets: { brackets: ["(", "[", "{", '"'] },
  },
  tokenTable: TOKEN_TAGS,
};

const nextionLanguage = StreamLanguage.define(parser);

const highlightStyle = HighlightStyle.define(
  (Object.keys(TOKEN_TAGS) as (keyof typeof TOKEN_TAGS)[]).map((type) => ({
    tag: TOKEN_TAGS[type],
    color: TOKEN_COLORS[type],
    fontStyle: type === "comment" ? "italic" : undefined,
  }))
);

// ---- Theme ---------------------------------------------------------------------

const fieldStyle = {
  height: "22px",
  borderRadius: "5px",
  border: `1px solid ${COLORS.border}`,
  backgroundColor: COLORS.background,
  color: COLORS.text,
  font: `12px ${CODE_FONT}`,
  padding: "0 6px",
  outline: "none",
};

const theme = EditorView.theme(
  {
    // "&" is also put on the element that holds the popups, so layout rules
    // name the editor itself.
    "&.cm-editor": {
      color: COLORS.text,
      backgroundColor: "transparent",
      fontSize: `${CODE_FONT_SIZE}px`,
      flex: "1 1 auto",
      minHeight: "0",
    },
    "&.cm-focused": { outline: "none" },
    ".cm-scroller": {
      fontFamily: CODE_FONT,
      lineHeight: `${CODE_LINE_HEIGHT}px`,
      overflow: "auto",
    },
    ".cm-content": { padding: `${CODE_PAD_Y}px 0`, caretColor: "#38bdf8" },
    ".cm-line": { padding: `0 ${CODE_PAD_X}px` },
    // Opaque: the numbers stay put while long lines scroll underneath.
    ".cm-gutters": { backgroundColor: COLORS.background, border: "none", color: COLORS.faint },
    ".cm-lineNumbers .cm-gutterElement": { padding: "0 2px 0 10px", minWidth: "14px" },
    ".cm-activeLine": { backgroundColor: "transparent" },
    "&.cm-focused .cm-activeLine": { backgroundColor: "rgba(148, 163, 184, 0.06)" },
    ".cm-cursor, .cm-dropCursor": { borderLeftColor: "#38bdf8" },
    "&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground":
      { backgroundColor: "rgba(14, 165, 233, 0.28)" },
    ".cm-selectionMatch": { backgroundColor: "rgba(148, 163, 184, 0.18)" },
    "&.cm-focused .cm-matchingBracket": {
      backgroundColor: "rgba(14, 165, 233, 0.22)",
      outline: "1px solid rgba(14, 165, 233, 0.5)",
    },
    "&.cm-focused .cm-nonmatchingBracket": { backgroundColor: "rgba(248, 113, 113, 0.25)" },
    ".cm-searchMatch": { backgroundColor: "rgba(251, 191, 36, 0.25)", borderRadius: "2px" },
    ".cm-searchMatch.cm-searchMatch-selected": { backgroundColor: "rgba(251, 191, 36, 0.55)" },
    ".cm-placeholder": { color: COLORS.faint },

    // Problems
    ".cm-lintRange": { backgroundImage: "none", paddingBottom: "0" },
    ".cm-lintRange-error": {
      textDecoration: `underline wavy ${COLORS.error}`,
      textDecorationSkipInk: "none",
      textUnderlineOffset: "3px",
    },
    ".cm-lintRange-warning": {
      textDecoration: `underline wavy ${COLORS.warning}`,
      textDecorationSkipInk: "none",
      textUnderlineOffset: "3px",
    },

    // Popups. They live outside the editor, in an element that carries this theme's classes too.
    ".cm-tooltip": {
      zIndex: "70",
      border: `1px solid ${COLORS.border}`,
      borderRadius: "6px",
      backgroundColor: COLORS.panel,
      color: COLORS.text,
      boxShadow: "0 8px 24px rgba(0, 0, 0, 0.45)",
      overflow: "hidden",
    },
    ".cm-tooltip-lint": { padding: "0" },
    ".cm-diagnostic": {
      padding: "4px 8px",
      marginLeft: "0",
      borderLeft: "2px solid",
      font: `12px/16px ${CODE_FONT}`,
      maxWidth: "360px",
    },
    ".cm-diagnostic-error": { borderLeftColor: COLORS.error },
    ".cm-diagnostic-warning": { borderLeftColor: COLORS.warning },
    ".cm-tooltip.cm-tooltip-autocomplete": { overflow: "visible" },
    ".cm-tooltip.cm-tooltip-autocomplete > ul": {
      fontFamily: CODE_FONT,
      fontSize: "12px",
      maxHeight: "232px",
      minWidth: "220px",
      maxWidth: "420px",
      borderRadius: "6px",
    },
    ".cm-tooltip.cm-tooltip-autocomplete > ul > li": {
      display: "flex",
      alignItems: "baseline",
      gap: "12px",
      padding: "2px 8px",
      lineHeight: "18px",
    },
    ".cm-tooltip-autocomplete ul li[aria-selected]": {
      backgroundColor: "rgba(14, 165, 233, 0.22)",
      color: COLORS.text,
    },
    ".cm-completionLabel": { flex: "0 0 auto" },
    ".cm-completionMatchedText": { textDecoration: "none", color: "#7dd3fc" },
    ".cm-completionDetail": {
      flex: "1 1 auto",
      marginLeft: "0",
      textAlign: "right",
      fontStyle: "normal",
      color: "#64748b",
      overflow: "hidden",
      textOverflow: "ellipsis",
      whiteSpace: "nowrap",
    },
    ".cm-kind-instruction .cm-completionLabel": { color: TOKEN_COLORS.instruction },
    ".cm-kind-keyword .cm-completionLabel, .cm-kind-snippet .cm-completionLabel": { color: TOKEN_COLORS.keyword },
    ".cm-kind-sysvar .cm-completionLabel": { color: TOKEN_COLORS.sysvar },
    ".cm-kind-constant .cm-completionLabel": { color: TOKEN_COLORS.constant },
    ".cm-kind-attribute .cm-completionLabel": { color: TOKEN_COLORS.attribute },
    ".cm-kind-macro .cm-completionLabel, .cm-kind-label .cm-completionLabel": { color: TOKEN_COLORS.label },
    ".cm-tooltip.cm-completionInfo": {
      padding: "6px 10px",
      maxWidth: "300px",
      font: "12px/17px ui-sans-serif, system-ui, sans-serif",
      color: "#cbd5e1",
      borderRadius: "6px",
      margin: "0 4px",
    },
    ".cm-snippetField": { backgroundColor: "rgba(14, 165, 233, 0.16)", borderRadius: "2px" },
    ".cm-snippetFieldPosition": { borderLeftColor: "#38bdf8" },

    // Find panel
    ".cm-panels": { backgroundColor: COLORS.panel, color: COLORS.text },
    ".cm-panels.cm-panels-bottom": { borderTop: `1px solid ${COLORS.line}` },
    ".cm-nx-search": {
      display: "flex",
      flexWrap: "wrap",
      alignItems: "center",
      gap: "4px",
      padding: "5px 6px",
      font: "12px ui-sans-serif, system-ui, sans-serif",
    },
    ".cm-nx-search input": { ...fieldStyle, flex: "1 1 90px", minWidth: "60px" },
    ".cm-nx-search input:focus": { borderColor: COLORS.accent },
    ".cm-nx-search button": {
      ...fieldStyle,
      cursor: "pointer",
      color: COLORS.dim,
      flex: "0 0 auto",
      minWidth: "22px",
    },
    ".cm-nx-search button:hover": { color: COLORS.text, borderColor: "#475569" },
    ".cm-nx-search button:focus-visible": { borderColor: COLORS.accent },
    ".cm-nx-search button[aria-pressed=true]": {
      color: "#7dd3fc",
      borderColor: COLORS.accent,
      backgroundColor: "rgba(14, 165, 233, 0.15)",
    },
    ".cm-nx-search .cm-nx-count": { color: "#64748b", minWidth: "38px", textAlign: "center", flex: "0 0 auto" },
    ".cm-nx-search .cm-nx-break": { flexBasis: "100%", height: "0" },
  },
  { dark: true }
);

// ---- Completion ----------------------------------------------------------------

const toCompletion = (item: CompletionItem): Completion => {
  const base: Completion = {
    label: item.label,
    type: item.kind,
    detail: item.detail,
    info: item.info,
    boost: item.boost,
  };
  if (item.snippet) return snippetCompletion(item.snippet.template, base);
  return item.apply ? { ...base, apply: item.apply } : base;
};

const NAME_SO_FAR = /^[^\s=+\-*/%<>&|^!~,;:(){}[\].'"\\]*$/;

const completionSource =
  (options: () => CompletionOptions): CompletionSource =>
  (context) => {
    const result = completeAt(context.state.doc.toString(), context.pos, {
      ...options(),
      explicit: context.explicit,
    });
    if (!result || result.items.length === 0) return null;
    return { from: result.from, options: result.items.map(toCompletion), validFor: NAME_SO_FAR };
  };

// ---- Find panel ----------------------------------------------------------------

const MAX_COUNTED = 999;

function findPanel(view: EditorView): Panel {
  const element = <K extends keyof HTMLElementTagNameMap>(
    tag: K,
    attributes: Record<string, string>,
    text?: string
  ) => {
    const node = document.createElement(tag);
    for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const find = element("input", { placeholder: "Find", "aria-label": "Find", "main-field": "true", spellcheck: "false" });
  const replace = element("input", { placeholder: "Replace with", "aria-label": "Replace with", spellcheck: "false" });
  const matchCase = element("button", { type: "button", title: "Match case", "aria-pressed": "false" }, "Aa");
  const regexp = element("button", { type: "button", title: "Regular expression", "aria-pressed": "false" }, ".*");
  const count = element("span", { class: "cm-nx-count" });
  const previous = element("button", { type: "button", title: "Previous (Shift+Enter)" }, "↑");
  const next = element("button", { type: "button", title: "Next (Enter)" }, "↓");
  const replaceOne = element("button", { type: "button", title: "Replace this one" }, "Replace");
  const replaceEvery = element("button", { type: "button", title: "Replace all in this code" }, "All");
  const close = element("button", { type: "button", title: "Close (Esc)", "aria-label": "Close" }, "×");
  const dom = element("div", { class: "cm-nx-search" });
  dom.append(find, matchCase, regexp, count, previous, next, close);
  if (!view.state.readOnly) dom.append(element("span", { class: "cm-nx-break" }), replace, replaceOne, replaceEvery);

  const pressed = (button: HTMLElement) => button.getAttribute("aria-pressed") === "true";
  const commit = () => {
    const query = new SearchQuery({
      search: find.value,
      replace: replace.value,
      caseSensitive: pressed(matchCase),
      regexp: pressed(regexp),
    });
    if (!query.eq(getSearchQuery(view.state))) view.dispatch({ effects: setSearchQuery.of(query) });
  };
  const show = (query: SearchQuery) => {
    if (find.value !== query.search) find.value = query.search;
    if (replace.value !== query.replace) replace.value = query.replace;
    matchCase.setAttribute("aria-pressed", String(query.caseSensitive));
    regexp.setAttribute("aria-pressed", String(query.regexp));
  };
  const recount = () => {
    const query = getSearchQuery(view.state);
    if (!query.search || !query.valid) {
      count.textContent = query.search ? "bad" : "";
      return;
    }
    const head = view.state.selection.main.from;
    let total = 0;
    let current = 0;
    const cursor = query.getCursor(view.state);
    for (let step = cursor.next(); !step.done && total < MAX_COUNTED; step = cursor.next()) {
      total++;
      if (step.value.from === head && step.value.to === view.state.selection.main.to) current = total;
    }
    count.textContent = total === 0 ? "none" : `${current || "–"}/${total}${total === MAX_COUNTED ? "+" : ""}`;
  };
  const toggle = (button: HTMLElement) => {
    button.setAttribute("aria-pressed", String(!pressed(button)));
    commit();
  };

  find.addEventListener("input", commit);
  replace.addEventListener("input", commit);
  matchCase.addEventListener("click", () => toggle(matchCase));
  regexp.addEventListener("click", () => toggle(regexp));
  next.addEventListener("click", () => findNext(view));
  previous.addEventListener("click", () => findPrevious(view));
  replaceOne.addEventListener("click", () => replaceNext(view));
  replaceEvery.addEventListener("click", () => replaceAll(view));
  close.addEventListener("click", () => {
    closeSearchPanel(view);
    view.focus();
  });
  dom.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      event.preventDefault();
      closeSearchPanel(view);
      view.focus();
    } else if (event.key === "Enter" && event.target === find) {
      event.preventDefault();
      (event.shiftKey ? findPrevious : findNext)(view);
    } else if (event.key === "Enter" && event.target === replace) {
      event.preventDefault();
      replaceNext(view);
    }
  });

  show(getSearchQuery(view.state));
  return {
    dom,
    top: false,
    mount() {
      find.select();
      recount();
    },
    update(update: ViewUpdate) {
      const changed = update.transactions.some((tr) => tr.effects.some((e) => e.is(setSearchQuery)));
      if (changed) show(getSearchQuery(update.state));
      if (changed || update.docChanged || update.selectionSet) recount();
    },
  };
}

let host: HTMLElement | null = null;

/** One element for the popups of all editors: in <body>, taking no space. */
function popupHost(): HTMLElement {
  if (!host || !host.isConnected) {
    host = document.createElement("div");
    host.setAttribute("data-code-popups", "");
    Object.assign(host.style, {
      position: "fixed",
      top: "0",
      left: "0",
      width: "0",
      height: "0",
      zIndex: "70",
      pointerEvents: "auto",
    });
    document.body.appendChild(host);
  }
  return host;
}

// ---- Everything together -------------------------------------------------------

export type SetupOptions = {
  /** Read each time completions are asked for, so it can change freely. */
  completion: () => CompletionOptions;
  readOnly?: boolean;
  ariaLabel?: string;
};

export function nextionSetup(options: SetupOptions): Extension[] {
  return [
    history(),
    drawSelection(),
    // Snippet fields that repeat (the counter of a for loop) are typed once.
    EditorState.allowMultipleSelections.of(true),
    indentUnit.of("  "),
    EditorState.tabSize.of(2),
    EditorState.readOnly.of(options.readOnly ?? false),
    indentOnInput(),
    bracketMatching(),
    closeBrackets(),
    highlightActiveLine(),
    highlightSelectionMatches({ minSelectionLength: 2 }),
    nextionLanguage,
    syntaxHighlighting(highlightStyle),
    theme,
    autocompletion({
      override: [completionSource(options.completion)],
      icons: false,
      optionClass: (completion) => `cm-kind-${completion.type ?? "name"}`,
    }),
    search({ createPanel: findPanel }),
    // Outside the page's layout, so a scrolling or clipping panel around the
    // editor can't cut popups off.
    tooltips({ parent: popupHost(), position: "fixed" }),
    EditorView.contentAttributes.of({
      spellcheck: "false",
      autocorrect: "off",
      autocapitalize: "off",
      "aria-label": options.ariaLabel ?? "Code",
    }),
    keymap.of([
      { key: "Tab", run: acceptCompletion },
      { key: "Tab", run: indentMore, shift: indentLess },
      ...closeBracketsKeymap,
      ...completionKeymap,
      ...searchKeymap,
      ...historyKeymap,
      ...defaultKeymap,
    ]),
  ];
}
