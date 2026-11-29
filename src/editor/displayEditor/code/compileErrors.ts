// From a line of Nextion Editor's compile output to the place in the code.
//
// The compiler names what it could not make sense of, but not where it is:
//
//     Page:main Memory Occupied:48+2716=2764
//     Page:performance Memory Occupied:48+2728=2776
//     Error:Invalid Variables:nosuch.val( Double click to jump to code)
//     Error:the macro is invalid:nomacro( Double click to jump to code)
//     Error:Compile failed! 2 Errors, 0 Warnings,
//
// As observed with editor 1.68.2: an error in the code of a component follows
// the "Page:" line of its page, while an error in the page's own events comes
// before that page's line (so after the line of the page before it), and
// errors in Program.s come before every page. So the last "Page:" line only
// narrows the place down: the error is on that page or on the next one.
//
// The place is found by searching the code for the named token. Where it is
// written more than once, a line that our own checker also objects to wins,
// then the pages the log points at, in that order.
//
// Pure, so it runs under Node for the tests.

import { checkCode } from "../codeCheck";
import { CodeDoc, CodePlace, getCode, pageOfPlace, placeKey } from "./context";
import { searchProject } from "./search";

export type CompileError = {
  /** The message without "Error:" and the editor's "( Double click ...)". */
  message: string;
  /** What the message names: the text after its first colon, "" if there is none. */
  token: string;
  /** The page of the last "Page:" line before the error; null before the first. */
  pageBefore: string | null;
  /** Index of the line in the log, from 0. */
  logLine: number;
};

const ERROR_LINE = /^error:/i;
const SUMMARY = /compile failed!/i;
const PAGE_LINE = /^Page:(.+?) Memory Occupied:/;

/** The compiler's own message in a log line, or null if the line is not one. */
export function compilerMessage(line: string): string | null {
  const text = line.trim();
  if (!ERROR_LINE.test(text) || SUMMARY.test(text)) return null;
  return text.replace(/\(\s*Double click to jump to code\s*\)/i, "").replace(ERROR_LINE, "").trim();
}

/** Nextion Editor's error messages in a compile log, in order, each one once per page hint. */
export function parseCompileLog(log: string): CompileError[] {
  const errors: CompileError[] = [];
  const seen = new Set<string>();
  let pageBefore: string | null = null;
  log.split("\n").forEach((line, logLine) => {
    const page = PAGE_LINE.exec(line.trim());
    if (page) {
      pageBefore = page[1];
      return;
    }
    const message = compilerMessage(line);
    if (message === null || message === "") return;
    const key = `${pageBefore}\n${message}`;
    if (seen.has(key)) return;
    seen.add(key);
    const colon = message.indexOf(":");
    errors.push({ message, token: colon < 0 ? "" : message.slice(colon + 1).trim(), pageBefore, logLine });
  });
  return errors;
}

export type ErrorPlace = {
  place: CodePlace;
  /** "main › loop0 › touch release", "Macro blink_all", "Program.s". */
  title: string;
  /** From 1. */
  line: number;
  from: number;
  to: number;
  /** Other places where the same token is written. */
  others: number;
};

/** Where the code that a compile error is about most likely is; null if the
 *  token it names is nowhere in the code. */
export function locateCompileError(doc: CodeDoc, error: CompileError): ErrorPlace | null {
  if (error.token === "") return null;
  const found = searchProject(doc, { query: error.token, caseSensitive: true, wholeWord: true, names: false });
  const hits = found.groups.flatMap((group) =>
    group.matches.map((match) => ({ place: group.place as CodePlace, title: group.title, match }))
  );
  if (hits.length === 0) return null;

  // The pages the log points at: the one named last, then the one after it.
  const named = error.pageBefore === null ? -1 : doc.pages.findIndex((page) => page.name === error.pageBefore);
  const rank = (place: CodePlace) => {
    const page = pageOfPlace(place);
    if (page === null) return error.pageBefore === null && place.kind === "program" ? 0 : 3;
    if (named < 0) return page === 0 ? 1 : 3;
    return page === named ? 0 : page === named + 1 ? 1 : 3;
  };
  const macroNames = new Set((doc.macros ?? []).map((macro) => macro.name));
  // The lines of each block of code that our own checker objects to.
  const problemLines = new Map<string, Set<number>>();
  const objected = (place: CodePlace, line: number) => {
    const key = placeKey(place);
    let lines = problemLines.get(key);
    if (!lines) {
      lines = new Set(
        checkCode(getCode(doc, place) ?? "", macroNames, { doc, pageIndex: pageOfPlace(place) })
          .filter((problem) => problem.severity !== "warning")
          .map((problem) => problem.line)
      );
      problemLines.set(key, lines);
    }
    return lines.has(line);
  };

  const scored = hits.map((hit, order) => ({
    hit,
    order,
    score: (objected(hit.place, hit.match.line) ? 0 : 10) + rank(hit.place),
  }));
  scored.sort((a, b) => a.score - b.score || a.order - b.order);
  const best = scored[0].hit;
  return {
    place: best.place,
    title: best.title,
    line: best.match.line,
    from: best.match.from,
    to: best.match.to,
    others: hits.length - 1,
  };
}
