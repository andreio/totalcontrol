// A tokeniser for Nextion event code. The language is line based (no token
// spans two lines), so one line is tokenised at a time. Used for highlighting,
// for the checks, and by everything that rewrites code (rename, extract).
//
// No imports from React or CodeMirror here: this file also runs under Node
// for the tests.

import {
  CONSTANT_NAMES,
  HEX_INSTRUCTIONS,
  INSTRUCTION_NAMES,
  SYSTEM_VARIABLE_NAMES,
} from "./reference";

export type TokenType =
  | "space"
  | "comment"
  /** A comment our editor gives a meaning: //@shared NAME and //@end. */
  | "marker"
  | "text"
  | "number"
  | "keyword"
  | "instruction"
  | "sysvar"
  | "constant"
  /** A label definition (NAME:) or the target of a goto. */
  | "label"
  /** The target of a call. */
  | "macro"
  /** A component, page or variable name. */
  | "name"
  /** A name after a dot that ends its chain: t0.txt */
  | "attribute"
  | "operator"
  | "punct"
  /** '&attr&', which the compiler replaces by the component's own attribute. */
  | "self";

export type Token = {
  type: TokenType;
  text: string;
  /** Columns in the line, from inclusive, to exclusive. */
  from: number;
  to: number;
  /** A text constant whose closing quote is missing. */
  open?: boolean;
};

const OPERATOR_CHARS = "=+-*/%<>&|^!~";
const PUNCT_CHARS = ",;:(){}[].'\"\\";
const isSpace = (ch: string) => ch === " " || ch === "\t" || ch === "\r";
const isNameChar = (ch: string) =>
  !isSpace(ch) && !OPERATOR_CHARS.includes(ch) && !PUNCT_CHARS.includes(ch);

export const SHARED_START = /^\/\/@shared\s+([A-Za-z0-9_][A-Za-z0-9_.-]*)\s*$/;
export const SHARED_END = /^\/\/@end(\s.*)?$/;

/** What follows `index` in the line, skipping spaces. */
const nextSignificant = (line: string, index: number) => {
  while (index < line.length && isSpace(line[index])) index++;
  return index;
};

/** True if only spaces or a comment follow. */
const endsStatement = (line: string, index: number) => {
  const next = nextSignificant(line, index);
  return next >= line.length || line.startsWith("//", next);
};

export function tokenizeLine(line: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  // No word of this statement seen yet: the next one may be an instruction.
  let first = true;
  let previous: Token | undefined; // last token that is not a space
  let hexParameters = false;
  const push = (type: TokenType, to: number, extra?: Partial<Token>) => {
    const token: Token = { type, text: line.slice(i, to), from: i, to, ...extra };
    tokens.push(token);
    if (type !== "space") previous = token;
    i = to;
    return token;
  };

  while (i < line.length) {
    const ch = line[i];
    if (isSpace(ch)) {
      let j = i + 1;
      while (j < line.length && isSpace(line[j])) j++;
      push("space", j);
    } else if (line.startsWith("//", i)) {
      // A marker is a comment line of its own, not a comment after code.
      const text = line.slice(i).trimEnd();
      const alone = tokens.every((t) => t.type === "space");
      const marker = alone && (SHARED_START.test(text) || SHARED_END.test(text));
      push(marker ? "marker" : "comment", line.length);
    } else if (ch === '"') {
      let j = i + 1;
      let closed = false;
      while (j < line.length) {
        if (line[j] === "\\" && j + 1 < line.length) j += 2;
        else if (line[j] === '"') {
          closed = true;
          j++;
          break;
        } else j++;
      }
      push("text", j, closed ? undefined : { open: true });
      first = false;
    } else if (ch === "'" && /^'&[A-Za-z_]\w*&'/.test(line.slice(i))) {
      push("self", i + /^'&[A-Za-z_]\w*&'/.exec(line.slice(i))![0].length);
      first = false;
    } else if (isNameChar(ch)) {
      let j = i + 1;
      while (j < line.length && isNameChar(line[j])) j++;
      const word = line.slice(i, j);
      const after = line[j] ?? "";
      const type = classify(word, after, j);
      const token = push(type, j);
      if (type === "instruction" && HEX_INSTRUCTIONS.has(word)) hexParameters = true;
      // "else" starts a new statement: }else if(...)
      first = type === "keyword" && token.text === "else";
    } else if (OPERATOR_CHARS.includes(ch)) {
      let j = i + 1;
      while (j < line.length && OPERATOR_CHARS.includes(line[j]) && !line.startsWith("//", j)) j++;
      push("operator", j);
      first = false;
    } else {
      push("punct", i + 1);
      // A closing brace may be followed by else; anything else ends the start.
      if (ch !== "}" && ch !== "{") first = false;
    }
  }
  return tokens;

  function classify(word: string, after: string, end: number): TokenType {
    if (hexParameters) return /^[0-9a-fA-F]+$/.test(word) ? "number" : "name";
    if (/^\d+$/.test(word) || /^0x[0-9a-fA-F]+$/.test(word)) return "number";
    if (previous?.type === "punct" && previous.text === ".") {
      return after === "." ? "name" : "attribute";
    }
    if (previous?.type === "keyword" && previous.to < i) {
      if (previous.text === "goto") return "label";
      if (previous.text === "call") return "macro";
    }
    if (first) {
      const spaceAfter = after === "" || isSpace(after);
      const next = line[nextSignificant(line, end)] ?? "";
      if ((word === "if" || word === "while" || word === "for") && next === "(") return "keyword";
      if (word === "else" && (endsStatement(line, end) || next === "{" || spaceAfter)) return "keyword";
      if (word === "return" && endsStatement(line, end)) return "keyword";
      if ((word === "goto" || word === "call" || word === "int") && isSpace(after)) return "keyword";
      if (after === ":" && endsStatement(line, end + 1)) return "label";
      if (INSTRUCTION_NAMES.has(word) && (spaceAfter || line.startsWith("//", end))) {
        return "instruction";
      }
    }
    if (after === ".") return "name";
    if (after === "[" && (word === "p" || word === "b" || word === "u")) return "sysvar";
    if (SYSTEM_VARIABLE_NAMES.has(word) && word.length > 1) return "sysvar";
    if (CONSTANT_NAMES.has(word)) return "constant";
    return "name";
  }
}

/** True if the compiler would find no end to a text constant on this line.
 *  Its search treats every quote that follows a backslash as part of the text,
 *  even when that backslash is itself escaped. So after "a\\\\" the text goes on
 *  for it; if nothing closes it again, a // comment that follows is not
 *  recognised and the line fails to compile.
 *  (Same function as compiler_loses_text_end in nextion_hmi/code.py.) */
export function compilerLosesTextEnd(line: string): boolean {
  let inText = false;
  for (let i = 0; i < line.length; i++) {
    if (line[i] === '"') {
      if (i === 0 || line[i - 1] !== "\\") inText = !inText;
    } else if (!inText && line.startsWith("//", i)) {
      return false;
    }
  }
  return inText;
}

/** A code line without its comment and surrounding spaces. A // inside a
 *  "text constant" is not a comment, and \" does not end the text. */
export function statementOf(line: string): string {
  const tokens = tokenizeLine(line);
  const last = tokens[tokens.length - 1];
  const end = last && (last.type === "comment" || last.type === "marker") ? last.from : line.length;
  return line.slice(0, end).trim();
}

/** The tokens that matter: no spaces, no comments. */
export const significant = (tokens: Token[]) =>
  tokens.filter((t) => t.type !== "space" && t.type !== "comment" && t.type !== "marker");

// ---- References --------------------------------------------------------------

export type Segment = {
  name: string;
  from: number;
  to: number;
  /** Followed by [..], as in p[1] or b[loadcmpid.val]. */
  indexed: boolean;
  /** For an indexed segment whose index is a plain number: that number. */
  index?: number;
};

/** A dotted chain as written: t0.txt, main.t0.txt, p[dp].b[3].val. A single
 *  name (sys0, or the t0 in "vis t0,0") is a chain of one segment. */
export type Reference = {
  segments: Segment[];
  from: number;
  to: number;
  /** The first word of an instruction line, e.g. "vis" for the t0 in vis t0,0. */
  instruction: string | null;
};

const NAME_TYPES: ReadonlySet<TokenType> = new Set(["name", "attribute", "sysvar", "constant"]);

/** Every name chain in a line, including those inside [..] of another chain.
 *  Keywords, instructions, labels and macro names are not references. */
export function referencesIn(line: string): Reference[] {
  const tokens = significant(tokenizeLine(line));
  const instruction = tokens[0]?.type === "instruction" ? tokens[0].text : null;
  const found: Reference[] = [];
  const isPunct = (k: number, text: string) =>
    tokens[k]?.type === "punct" && tokens[k].text === text;

  const scan = (start: number, end: number) => {
    let k = start;
    while (k < end) {
      if (!NAME_TYPES.has(tokens[k].type)) {
        k++;
        continue;
      }
      const segments: Segment[] = [];
      const from = tokens[k].from;
      let to = tokens[k].to;
      for (;;) {
        const token = tokens[k];
        const segment: Segment = { name: token.text, from: token.from, to: token.to, indexed: false };
        segments.push(segment);
        to = token.to;
        k++;
        if (isPunct(k, "[") && tokens[k].from === to) {
          let depth = 1;
          let close = k + 1;
          while (close < end && depth > 0) {
            if (isPunct(close, "[")) depth++;
            else if (isPunct(close, "]")) depth--;
            if (depth > 0) close++;
          }
          segment.indexed = true;
          if (close === k + 2 && tokens[k + 1].type === "number" && /^\d+$/.test(tokens[k + 1].text)) {
            segment.index = Number(tokens[k + 1].text);
          }
          scan(k + 1, Math.min(close, end));
          if (close < end) {
            to = tokens[close].to;
            k = close + 1;
          } else {
            k = end;
          }
        }
        if (k + 1 < end && isPunct(k, ".") && tokens[k].from === to &&
            NAME_TYPES.has(tokens[k + 1].type) && tokens[k + 1].from === tokens[k].to) {
          k++;
        } else {
          break;
        }
      }
      found.push({ segments, from, to, instruction });
    }
  };
  scan(0, tokens.length);
  return found.sort((a, b) => a.from - b.from);
}

/** The names declared with `int a,b=2` lines of Program.s. */
export function declaredGlobals(program: string): Set<string> {
  const globals = new Set<string>();
  for (const line of program.split("\n")) {
    const match = /^int\s+(.*)$/.exec(statementOf(line));
    if (!match) continue;
    for (const part of match[1].split(",")) {
      const name = part.split("=")[0].trim();
      if (name) globals.add(name);
    }
  }
  return globals;
}

/** Replace ranges of one line; edits must not overlap. */
export function spliceLine(line: string, edits: { from: number; to: number; text: string }[]): string {
  let result = line;
  for (const edit of [...edits].sort((a, b) => b.from - a.from)) {
    result = result.slice(0, edit.from) + edit.text + result.slice(edit.to);
  }
  return result;
}
