// Event code → actions, and one action → its statement.
//
// A statement is an action only if writing the action back gives the very
// same statement (`statementFor(parsed) === statement`). So nothing is ever
// normalised by reading and writing: a form the editor would not write itself
// (the compiler rejects most of them, e.g. `page  1`) stays custom code.
//
// Pure, so it runs under Node for the tests.

import { SHARED_END, SHARED_START, statementOf } from "../code/language";
import { Action, EventItem, EventModel, SendWith, SetOperator, Standing } from "./model";

/** `//@gen NAME` … `//@/gen`: lines a block wrote (dev/CONTRACT.md). */
export const GEN_START = /^\/\/@gen\s+(\S+)\s*$/;
export const GEN_END = /^\/\/@\/gen(\s.*)?$/;
/** Where a block or the project keeps its description (blocks/storage.ts):
 *  `//@block`, `//@page`, `//@theme`, `//@layout`, and `//@+` lines that
 *  continue one. Comments to the display; never an item, never inside one. */
export const MARKER_LINE = /^\/\/@(?:(?:block|page|theme|layout)(?=\s|$)|\+)/;
/** A generated region that closes what the block's first region opened: the
 *  closing brace of a long press (`//@gen NAME.end`). */
export const isEndRegion = (name: string) => name.endsWith(".end");

const NAME = "[A-Za-z_][A-Za-z0-9_]*";
const CHAIN = new RegExp(`^${NAME}(?:\\.${NAME}){0,2}$`);
const WORD = new RegExp(`^${NAME}$`);
const ASSIGN = new RegExp(`^(${NAME}(?:\\.${NAME}){0,2})(\\+=|-=|\\*=|/=|=)(.+)$`);
const STEP = new RegExp(`^(${NAME}(?:\\.${NAME}){0,2})(\\+\\+|--)$`);
const COMPONENT_STATE = /^(vis|tsw|click) ([^\s,]+),([01])$/;
const SENDS: readonly SendWith[] = ["printh", "prints", "print", "get"];

/** The statement an action is written as. One line, no indentation, no comment. */
export function statementFor(action: Action): string {
  switch (action.kind) {
    case "page": {
      const { target } = action;
      return `page ${target.by === "name" ? target.name : target.by === "number" ? target.number : target.expression}`;
    }
    case "show":
      return `vis ${action.component},${action.show ? 1 : 0}`;
    case "touch":
      return `tsw ${action.component},${action.enable ? 1 : 0}`;
    case "click":
      return `click ${action.component},${action.press ? 1 : 0}`;
    case "set":
      return `${action.target}${action.operator}${action.value}`;
    case "run":
      return `${action.component}.en=${action.start ? 1 : 0}`;
    case "call":
      return `call ${action.macro}`;
    case "send":
      return action.with === "sendme" ? "sendme" : `${action.with} ${action.data}`;
  }
}

function read(statement: string): Action | null {
  if (statement.startsWith("page ")) {
    const rest = statement.slice(5);
    if (/^\d+$/.test(rest)) return { kind: "page", target: { by: "number", number: Number(rest) } };
    if (WORD.test(rest)) return { kind: "page", target: { by: "name", name: rest } };
    if (rest !== "" && !/\s/.test(rest)) return { kind: "page", target: { by: "expression", expression: rest } };
    return null;
  }
  const state = COMPONENT_STATE.exec(statement);
  if (state) {
    const on = state[3] === "1";
    if (state[1] === "vis") return { kind: "show", component: state[2], show: on };
    if (state[1] === "tsw") return { kind: "touch", component: state[2], enable: on };
    return { kind: "click", component: state[2], press: on };
  }
  if (statement.startsWith("call ")) {
    const macro = statement.slice(5);
    return /^\S+$/.test(macro) ? { kind: "call", macro } : null;
  }
  if (statement === "sendme") return { kind: "send", with: "sendme", data: "" };
  for (const word of SENDS) {
    if (statement.startsWith(word + " ")) {
      const data = statement.slice(word.length + 1);
      return data.trim() === "" ? null : { kind: "send", with: word, data };
    }
  }
  const step = STEP.exec(statement);
  if (step) return { kind: "set", target: step[1], operator: step[2] as SetOperator, value: "" };
  const assign = ASSIGN.exec(statement);
  if (assign && !assign[3].startsWith("=")) {
    const [, target, operator, value] = assign;
    if (operator === "=" && (value === "0" || value === "1") && target.endsWith(".en") && target.split(".").length === 2) {
      return { kind: "run", component: target.slice(0, -3), start: value === "1" };
    }
    return { kind: "set", target, operator: operator as SetOperator, value };
  }
  return null;
}

/** The action a statement is, or null if it is none (custom code). */
export function actionOf(statement: string): Action | null {
  const action = read(statement);
  return action && statementFor(action) === statement ? action : null;
}

/** True if this could be the left side of a `set`: t0.txt, main.t0.txt, sys0. */
export const isSettable = (target: string) => CHAIN.test(target);

/** `generated`: the block whose generated lines opened it (a long press
 *  wraps the short press in an `if` that way), else null. */
type Block = { condition: string; generated: string | null };

/** `if(a==1)` from "if(a==1)", "else if(a==2)" from "}else if(a==2)". */
const headerOf = (statement: string): string | null => {
  const text = statement.replace(/^}\s*/, "");
  if (/^(if|while|for)\(/.test(text)) return text;
  if (/^else(\s+if\(.*)?$/.test(text)) return text;
  return null;
};

/**
 * Read a block of code (an event, a macro, the startup script) as a list.
 * Every line of the code belongs to at most one item; lines that belong to
 * none (comments, braces, if/while/for lines, markers) only shape the items'
 * standing.
 */
export function readEvent(code: string): EventModel {
  const lines = code === "" ? [] : code.split("\n");
  const items: EventItem[] = [];
  const blocks: Block[] = [];
  /** The if/else/while/for line whose `{` has not come yet. */
  let pending: string | null = null;
  /** Set once a return or goto has been seen: what follows may be skipped. */
  let early: string | null = null;
  let afterPage = false;
  let generated: string | null = null;
  let shared: string | null = null;
  let open: Extract<EventItem, { kind: "code" }> | null = null;

  const standing = (): Standing => {
    // A brace that a block's generated lines opened and left open is the
    // block's doing, not a condition of the user's: what stands in it is what
    // the block lets run (the short press), and is read as always running.
    const wrap = generated === null ? [...blocks].reverse().find((b) => b.generated !== null) : undefined;
    const own = generated === null ? blocks.filter((b) => b.generated === null) : blocks;
    const inner = own[own.length - 1];
    return {
      conditional: inner !== undefined || early !== null,
      condition: inner ? inner.condition : early,
      afterPage,
      generated,
      shared,
      within: wrap?.generated ?? null,
    };
  };
  const sameStanding = (a: Standing, b: Standing) =>
    a.conditional === b.conditional &&
    a.condition === b.condition &&
    a.afterPage === b.afterPage &&
    a.generated === b.generated &&
    a.shared === b.shared &&
    a.within === b.within;

  lines.forEach((line, index) => {
    const trimmed = line.trim();
    if (trimmed === "") return;
    if (trimmed.startsWith("//")) {
      const gen = GEN_START.exec(trimmed);
      if (gen) generated = gen[1];
      else if (GEN_END.test(trimmed)) generated = null;
      else if (SHARED_START.test(trimmed)) shared = SHARED_START.exec(trimmed)![1];
      else if (SHARED_END.test(trimmed)) shared = null;
      // A comment is part of whatever surrounds it; a marker line is not: no
      // row of custom code reaches across one.
      else if (!MARKER_LINE.test(trimmed)) return;
      open = null;
      return;
    }
    const statement = statementOf(line);
    if (statement === "") return;

    // Structure: braces and the lines that open a block.
    if (statement === "{") {
      blocks.push({ condition: pending ?? "{", generated });
      pending = null;
      open = null;
      return;
    }
    if (statement.startsWith("}")) {
      blocks.pop();
      open = null;
      const header = headerOf(statement);
      if (header !== null) pending = header;
      else if (statement !== "}") {
        // Something else after a brace: not ours to read.
        pending = null;
        addCode(index, statement);
      }
      return;
    }
    const header = headerOf(statement);
    if (header !== null) {
      pending = header;
      open = null;
      return;
    }
    pending = null;

    const action = actionOf(statement);
    if (action) {
      open = null;
      const where = standing();
      items.push({ kind: "action", line: index, action, ...where });
      if (action.kind === "page" && !where.conditional) afterPage = true;
      return;
    }
    addCode(index, statement);
    // A return, a goto or a label: from here on the order of the lines is
    // not the order they run in.
    if (statement === "return") early ??= "after return";
    else if (statement.startsWith("goto ") || /^[^\s:="(){}.,]+:$/.test(statement)) early ??= "after goto";
  });

  return { code, lines, items };

  function addCode(index: number, statement: string) {
    const where = standing();
    if (open && sameStanding(open, where)) {
      open.to = index;
      open.statements++;
      return;
    }
    open = { kind: "code", line: index, to: index, statements: 1, preview: statement, ...where };
    items.push(open);
  }
}

/** The indentation of a line. */
export const indentOf = (line: string) => /^[ \t]*/.exec(line)![0];

/** What follows the statement on a line: spaces and a comment, or nothing. */
export function tailOf(line: string): string {
  const statement = statementOf(line);
  const start = line.indexOf(statement, indentOf(line).length);
  return statement === "" || start < 0 ? "" : line.slice(start + statement.length);
}

/**
 * The code of a model, with every action line written from its action rather
 * than copied. Reading and writing back is the identity; the tests hold every
 * event of the sample projects to that.
 */
export function writeEvent(model: EventModel): string {
  const lines = model.lines.slice();
  for (const item of model.items) {
    if (item.kind !== "action") continue;
    const line = model.lines[item.line];
    lines[item.line] = indentOf(line) + statementFor(item.action) + tailOf(line);
  }
  return lines.join("\n");
}
