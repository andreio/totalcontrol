// Mistakes found while typing instead of after a compile. Every rule here is
// one that Nextion Editor 1.68.2's compiler rejects too (checked against it),
// except rule 11 about //@shared markers, which are ours and only warn.
//
//  1 goto NAME        needs a line "NAME:" in the same event
//  2 NAME:            must not appear twice in an event
//  3 call NAME        needs a macro called NAME
//  4 { }              must balance
//  5 } else           is written }else, with no space
//  6 if(..){          the { goes on its own line (also while and for)
//  7 0x123            hex numbers need an even number of digits
//  8 "abc             a text constant needs its closing quote
//  9 name.attr        (with a context) name must be a component of this page,
//                     or a page, or page.component with a component that
//                     exists there and, from another page, is global
// 10 vis name,0        (with a context; also click, ref, tsw) name must be a
//                     component of this page; never possible in a macro
// 11 //@shared, //@end  must pair up; copies of a shared block should be equal
//
// Rules 1 to 3 are also in nextion_hmi/code.py (firmware repo); keep them alike.

import { CodeContext, CodeDoc, CodePlace, indexOfDoc, intValue, LABEL_LINE, listCode, pageOfPlace } from "./code/context";
import {
  compilerLosesTextEnd,
  referencesIn,
  significant,
  statementOf,
  tokenizeLine,
} from "./code/language";
import { SYSTEM_VARIABLE_NAMES } from "./code/reference";
import { normalLines, parseShared, sharedGroups } from "./code/shared";

export type CodeProblem = {
  /** From 1. */
  line: number;
  message: string;
  /** Columns in the line that the problem is about; the whole statement if absent. */
  from?: number;
  to?: number;
  /** Absent means "error": the compiler would reject it. */
  severity?: "error" | "warning";
};

const GOTO = /^goto\s+(\S+)$/;
const CALL = /^call\s+(\S+)$/;
const BY_NAME = /^(ref|click|vis|tsw)\s/;
const BLOCK_HEAD = /^(\}\s*else\s+)?(if|while|for)\s*\(/;

export function checkCode(
  code: string,
  macroNames: ReadonlySet<string>,
  context?: CodeContext
): CodeProblem[] {
  const lines = code.split("\n");
  const statements = lines.map(statementOf);
  const labels = new Map<string, number>();
  const problems: CodeProblem[] = [];
  statements.forEach((text, index) => {
    const label = LABEL_LINE.exec(text)?.[1];
    if (label === undefined) return;
    if (labels.has(label)) {
      problems.push({
        line: index + 1,
        message: `label ${label}: is already on line ${labels.get(label)}`,
      });
    } else {
      labels.set(label, index + 1);
    }
  });
  statements.forEach((text, index) => {
    const target = GOTO.exec(text)?.[1];
    if (target !== undefined && !labels.has(target)) {
      problems.push({
        line: index + 1,
        message: `goto ${target}: there is no ${target}: line in this event`,
      });
    }
    const macro = CALL.exec(text)?.[1];
    if (macro !== undefined && !macroNames.has(macro)) {
      problems.push({
        line: index + 1,
        message: `call ${macro}: there is no macro with that name`,
      });
    }
  });

  const open: Brace[] = [];
  const braces: (Brace & { closes: boolean })[] = [];
  lines.forEach((line, index) => {
    if (statements[index] === "") return;
    const allTokens = tokenizeLine(line);
    const comment = allTokens.find((token) => token.type === "comment");
    if (comment && compilerLosesTextEnd(line)) {
      problems.push({
        line: index + 1,
        from: comment.from,
        to: comment.to,
        message:
          "the compiler does not see this // comment, because the text before it ends in a backslash. Put the comment on a line of its own",
      });
    }
    const tokens = significant(allTokens);
    tokens.forEach((token, k) => {
      const at = { line: index + 1, from: token.from, to: token.to };
      if (token.type === "punct" && token.text === "{") {
        open.push(at);
        braces.push({ ...at, closes: false });
      } else if (token.type === "punct" && token.text === "}") {
        braces.push({ ...at, closes: true });
        if (!open.pop()) problems.push({ ...at, message: "} without a { before it" });
        const next = tokens[k + 1];
        if (next?.type === "keyword" && next.text === "else" && next.from > token.to) {
          problems.push({
            line: index + 1,
            from: token.from,
            to: next.to,
            message: "} else: write }else, with no space",
          });
        }
      } else if (token.type === "number" && /^0x/.test(token.text) && token.text.length % 2) {
        problems.push({
          ...at,
          message: `${token.text}: hex numbers need an even number of digits (0x0${token.text.slice(2)})`,
        });
      } else if (token.type === "text" && token.open) {
        problems.push({ ...at, message: "the text constant has no closing \"" });
      }
    });
    const head = BLOCK_HEAD.exec(statements[index]);
    if (head && statements[index].endsWith("{")) {
      problems.push({
        line: index + 1,
        message: `${head[2]}: the { goes on a line of its own`,
      });
    }
  });
  for (const brace of unclosed(braces, open)) problems.push({ ...brace, message: "{ is never closed" });

  for (const problem of parseShared(code).problems) {
    problems.push({ ...problem, severity: "warning" });
  }
  if (context) {
    lines.forEach((line, index) => {
      if (statements[index].includes(".")) checkReferences(line, index + 1, context, problems);
      if (BY_NAME.test(statements[index])) checkParameter(line, index + 1, context, problems);
    });
    checkSharedCopies(code, context.doc, problems);
  }
  return problems.sort((a, b) => a.line - b.line || (a.from ?? 0) - (b.from ?? 0));
}

type Brace = { line: number; from: number; to: number };

/** Which { to blame when some are never closed. Counting alone always blames
 *  the outermost ones; in code that is indented as the editor indents it, a }
 *  belongs to the { in the same column, which points at the block that was
 *  actually left open. `counted` is what plain counting found, and is used
 *  when the columns don't tell a consistent story. */
function unclosed(braces: (Brace & { closes: boolean })[], counted: Brace[]): Brace[] {
  if (counted.length === 0) return counted;
  const stack: Brace[] = [];
  const blamed: Brace[] = [];
  for (const brace of braces) {
    if (!brace.closes) {
      stack.push(brace);
      continue;
    }
    let match = stack.length - 1;
    while (match >= 0 && stack[match].from !== brace.from) match--;
    if (match < 0) stack.pop();
    else blamed.push(...stack.splice(match).slice(1));
  }
  blamed.push(...stack);
  return blamed.length === counted.length ? blamed.sort((a, b) => a.line - b.line) : counted;
}

/** Rule 9. Only names that certainly don't resolve: system variables, declared
 *  globals and anything reached through p[..] or b[..] are left alone. */
function checkReferences(line: string, lineNumber: number, context: CodeContext, problems: CodeProblem[]) {
  const index = indexOfDoc(context.doc);
  const here = context.pageIndex === null ? undefined : index.pages[context.pageIndex];
  for (const reference of referencesIn(line)) {
    const [first, second] = reference.segments;
    if (!second || first.indexed) continue;
    // A page's own name in front (main.loop0.aph inside main) is a
    // page.component.attribute reference like any other.
    const ownPage = here !== undefined && index.pageByName.get(first.name) === context.pageIndex;
    if (here?.byName.has(first.name) && !(ownPage && reference.segments.length >= 3)) continue;
    if (index.globals.has(first.name) || SYSTEM_VARIABLE_NAMES.has(first.name)) continue;
    const at = { line: lineNumber, from: reference.from, to: reference.to };
    const pageIndex = index.pageByName.get(first.name);
    if (pageIndex === undefined) {
      problems.push({
        ...at,
        to: first.to,
        message: here
          ? `${first.name}: there is no component or page with that name`
          : `${first.name}: not a page. Code outside a page names the page first, as in page.${first.name}`,
      });
      continue;
    }
    // page.component.attribute
    if (reference.segments.length < 3 || second.indexed) continue;
    const component = index.pages[pageIndex].byName.get(second.name);
    if (!component) {
      problems.push({
        ...at,
        from: second.from,
        to: second.to,
        message: `${second.name}: page ${first.name} has no component with that name`,
      });
    } else if (pageIndex !== context.pageIndex && intValue(component, "vscope") === 0) {
      problems.push({
        ...at,
        to: second.to,
        message: `${first.name}.${second.name} is local to its page. Set its vscope to global to use it from ${
          here ? "another page" : "here"
        }`,
      });
    }
  }
}

/** Rule 10: the component that ref, click, vis and tsw act on. Numbers (ids)
 *  and names that could be variables are left alone. */
function checkParameter(line: string, lineNumber: number, context: CodeContext, problems: CodeProblem[]) {
  const tokens = significant(tokenizeLine(line));
  const [instruction, parameter, next] = tokens;
  if (instruction?.type !== "instruction" || parameter?.type !== "name") return;
  if (next && !(next.type === "punct" && next.text === ",")) return;
  const index = indexOfDoc(context.doc);
  const here = context.pageIndex === null ? undefined : index.pages[context.pageIndex];
  if (here?.byName.has(parameter.text) || index.globals.has(parameter.text)) return;
  problems.push({
    line: lineNumber,
    from: parameter.from,
    to: parameter.to,
    message: here
      ? `${instruction.text} ${parameter.text}: there is no component with that name on this page`
      : `${instruction.text} ${parameter.text}: code outside a page can't name a component here (its id works)`,
  });
}

/** Rule 11, second half: a shared block that differs from its other copies. */
function checkSharedCopies(code: string, doc: CodeDoc, problems: CodeProblem[]) {
  const { blocks } = parseShared(code);
  if (blocks.length === 0) return;
  const groups = new Map(sharedGroups(doc).map((g) => [g.name, g]));
  for (const block of blocks) {
    const group = groups.get(block.name);
    if (!group || group.inSync) continue;
    const normal = normalLines(block.body).join("\n");
    const others = group.copies.filter((copy) => copy.normal !== normal).length;
    if (others > 0) {
      problems.push({
        line: block.start + 1,
        severity: "warning",
        message: `shared block ${block.name} differs from ${others} of its other ${
          group.copies.length - 1 === 1 ? "copy" : "copies"
        }`,
      });
    }
  }
}

export type PlaceProblems = { place: CodePlace; title: string; problems: CodeProblem[] };

/** Every problem in the project's code, by place. */
export function checkDocument(doc: CodeDoc): PlaceProblems[] {
  const macroNames = indexOfDoc(doc).macroNames;
  const found: PlaceProblems[] = [];
  for (const unit of listCode(doc)) {
    if (unit.code.trim() === "") continue;
    const problems = checkCode(unit.code, macroNames, { doc, pageIndex: pageOfPlace(unit.place) });
    if (problems.length) found.push({ place: unit.place, title: unit.title, problems });
  }
  return found;
}

/** Why a macro can't have this name, or null if it can. */
export function macroNameProblem(name: string, others: string[]): string | null {
  if (name === "") return "A macro needs a name.";
  if (name.length > 14) return "At most 14 characters.";
  if (/[\s:"=]/.test(name) || /^\d+$/.test(name)) return "No spaces, quotes, colons or = signs.";
  if (others.includes(name)) return "Another macro has this name.";
  return null;
}
