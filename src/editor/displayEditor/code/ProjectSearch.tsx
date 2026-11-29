import React from "react";
import { CaseSensitive, ChevronDown, ChevronRight, Regex, Replace, ReplaceAll, Search, WholeWord, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { CodeDoc } from "./context";
import {
  expandReplacement,
  matchKey,
  ReplaceChange,
  replaceInProject,
  SearchGroup,
  SearchMatch,
  SearchOptions,
  searchPlaceKey,
  searchProject,
} from "./search";
import { Btn, CodeLine, TextField, Toggle } from "./ui";

export type ReplaceSummary = {
  /** Matches replaced. */
  count: number;
  /** Events, macros and Program.s that changed. */
  places: number;
  changes: ReplaceChange[];
  /** "Replace aphV with level (37 in 3 places)", for an undo label or a toast. */
  description: string;
};

type Props<D extends CodeDoc> = {
  doc: D;
  /** Go to a result. `match.place` says where: an event (page, component and
   *  section), a macro, Program.s, or a component name (line 0). `match.line`
   *  is from 1; `match.from` and `match.to` are the columns to select. */
  onJump: (match: SearchMatch) => void;
  /** The document after a replace; apply it as one undo step. */
  onReplace: (doc: D, summary: ReplaceSummary) => void;
  /** Shows a close button. */
  onClose?: () => void;
  initialQuery?: string;
  autoFocus?: boolean;
  className?: string;
};

const SHOWN_AT_FIRST = 300;

/** The line as it will read after the replace: old text struck out, new text beside it. */
const ReplacedLine = ({ match, replacement }: { match: SearchMatch; replacement: string }) => (
  <>
    <CodeLine text={match.text.slice(0, match.from).trimStart()} />
    <del className="rounded-sm bg-red-400/15 text-red-300 decoration-red-400/70">
      {match.text.slice(match.from, match.to)}
    </del>
    <ins className="rounded-sm bg-emerald-400/15 text-emerald-300 no-underline">{replacement}</ins>
    <span className="text-slate-200">{match.text.slice(match.to)}</span>
  </>
);

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : word.endsWith("ch") ? "es" : "s"}`;

/**
 * Search and replace over all the code of the project: events, macros and
 * Program.s, plus component names (found, never replaced). Self-contained:
 * give it the document and two callbacks.
 */
export function ProjectSearch<D extends CodeDoc>({
  doc,
  onJump,
  onReplace,
  onClose,
  initialQuery = "",
  autoFocus,
  className,
}: Props<D>) {
  const [query, setQuery] = React.useState(initialQuery);
  const [replacement, setReplacement] = React.useState("");
  const [replacing, setReplacing] = React.useState(false);
  const [caseSensitive, setCaseSensitive] = React.useState(false);
  const [wholeWord, setWholeWord] = React.useState(false);
  const [regex, setRegex] = React.useState(false);
  const [collapsed, setCollapsed] = React.useState<ReadonlySet<string>>(new Set());
  const [showAll, setShowAll] = React.useState(false);
  const [active, setActive] = React.useState<string | null>(null);

  const deferredQuery = React.useDeferredValue(query);
  const options: SearchOptions = React.useMemo(
    () => ({ query: deferredQuery, regex, caseSensitive, wholeWord }),
    [deferredQuery, regex, caseSensitive, wholeWord]
  );
  const result = React.useMemo(() => searchProject(doc, options), [doc, options]);

  const names = result.groups.filter((g) => g.place.kind === "name");
  const code = result.groups.filter((g) => g.place.kind !== "name");
  const codeCount = code.reduce((n, g) => n + g.matches.length, 0);
  const ordered = React.useMemo(
    () => [...result.groups.filter((g) => g.place.kind !== "name"), ...result.groups.filter((g) => g.place.kind === "name")].flatMap((g) => g.matches),
    [result]
  );

  const jump = (match: SearchMatch) => {
    const key = matchKey(match);
    setActive(key);
    // Rows of names show an adapted text; hand out the match as found.
    onJump(ordered.find((m) => matchKey(m) === key) ?? match);
  };
  const step = (by: number) => {
    if (ordered.length === 0) return;
    const at = ordered.findIndex((m) => matchKey(m) === active);
    jump(ordered[(at + by + ordered.length) % ordered.length] ?? ordered[0]);
  };

  const replace = (only: ((match: SearchMatch) => boolean) | undefined, what: string) => {
    const done = replaceInProject(doc, options, replacement, only);
    if (done.count === 0) return;
    const places = new Set(done.changes.map((c) => searchPlaceKey(c.place))).size;
    onReplace(done.doc, {
      count: done.count,
      places,
      changes: done.changes,
      description: `Replace ${what} with ${replacement === "" ? "nothing" : replacement} (${done.count} in ${plural(places, "place")})`,
    });
  };

  const toggleGroup = (key: string) =>
    setCollapsed((current) => {
      const next = new Set(current);
      if (!next.delete(key)) next.add(key);
      return next;
    });

  let budget = showAll ? Infinity : SHOWN_AT_FIRST;
  const hidden = showAll ? 0 : Math.max(0, result.count - SHOWN_AT_FIRST);

  const renderGroup = (group: SearchGroup, title: React.ReactNode, key: string, canReplace: boolean) => {
    if (budget <= 0) return null;
    const matches = group.matches.slice(0, budget);
    budget -= matches.length;
    const open = !collapsed.has(key);
    return (
      <section key={key}>
        <div className="group/head sticky top-0 z-10 flex h-7 items-center gap-1 bg-slate-900 pr-1">
          <button
            type="button"
            aria-expanded={open}
            onClick={() => toggleGroup(key)}
            className="flex min-w-0 flex-1 items-center gap-1 rounded px-1 text-left text-xs text-slate-300 outline-none hover:text-slate-100 focus-visible:ring-1 focus-visible:ring-sky-500"
          >
            {open ? <ChevronDown className="size-3.5 shrink-0 text-slate-500" /> : <ChevronRight className="size-3.5 shrink-0 text-slate-500" />}
            <span className="truncate">{title}</span>
            <span className="ml-1 shrink-0 tabular-nums text-slate-500">{group.matches.length}</span>
          </button>
          {canReplace && replacing && (
            <button
              type="button"
              title="Replace all in this place"
              aria-label={`Replace all in ${group.title}`}
              onClick={() => replace((m) => searchPlaceKey(m.place) === key, `${query} in ${group.title}`)}
              className="hidden size-6 items-center justify-center rounded text-slate-400 outline-none hover:bg-slate-800 hover:text-slate-100 focus-visible:flex focus-visible:ring-1 focus-visible:ring-sky-500 group-hover/head:flex"
            >
              <ReplaceAll className="size-3.5" />
            </button>
          )}
        </div>
        {open &&
          matches.map((match) => {
            const id = matchKey(match);
            return (
              <div
                key={id}
                className={cn(
                  "group/row flex h-6 items-center pr-1",
                  id === active ? "bg-sky-500/15" : "hover:bg-slate-800/70"
                )}
              >
                <button
                  type="button"
                  onClick={() => jump(match)}
                  title={match.line ? `Line ${match.line}` : "Component name"}
                  className="flex h-6 min-w-0 flex-1 items-center gap-2 pl-6 text-left font-mono text-xs outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-sky-500"
                >
                  {match.line > 0 && (
                    <span className="w-6 shrink-0 text-right tabular-nums text-slate-600">{match.line}</span>
                  )}
                  <span className="truncate whitespace-pre">
                    {canReplace && replacing ? (
                      <ReplacedLine match={match} replacement={expandReplacement(replacement, match, regex)} />
                    ) : (
                      <CodeLine
                        text={match.text.trimStart()}
                        highlight={{
                          from: match.from - (match.text.length - match.text.trimStart().length),
                          to: match.to - (match.text.length - match.text.trimStart().length),
                        }}
                      />
                    )}
                  </span>
                </button>
                {canReplace && replacing && (
                  <button
                    type="button"
                    title="Replace this one"
                    aria-label={`Replace on line ${match.line}`}
                    onClick={() => replace((m) => matchKey(m) === id, query)}
                    className="hidden size-6 shrink-0 items-center justify-center rounded text-slate-400 outline-none hover:bg-slate-700 hover:text-slate-100 focus-visible:flex focus-visible:ring-1 focus-visible:ring-sky-500 group-hover/row:flex"
                  >
                    <Replace className="size-3.5" />
                  </button>
                )}
              </div>
            );
          })}
      </section>
    );
  };

  const status = result.error
    ? null
    : deferredQuery === ""
      ? "Searches every event, macro and Program.s, and component names."
      : result.count === 0
        ? "Nothing found."
        : [
            codeCount > 0 ? `${plural(codeCount, "match")} in ${plural(code.length, "place")}` : "Not in any code",
            names.length > 0 ? plural(names.length, "component name") : "",
          ]
            .filter(Boolean)
            .join(", ");

  return (
    <div className={cn("flex min-h-0 flex-col rounded-lg border border-slate-800 bg-slate-900 text-[13px] text-slate-200", className)}>
      <div className="flex flex-col gap-1.5 border-b border-slate-800 p-2">
        <div className="flex items-center gap-1">
          <button
            type="button"
            title={replacing ? "Hide replace" : "Replace"}
            aria-label="Replace"
            aria-expanded={replacing}
            onClick={() => setReplacing(!replacing)}
            className="inline-flex size-7 shrink-0 items-center justify-center rounded-md text-slate-400 outline-none hover:bg-slate-800 hover:text-slate-100 focus-visible:ring-1 focus-visible:ring-sky-500"
          >
            {replacing ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
          </button>
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute left-2 top-1.5 size-4 text-slate-500" />
            <TextField
              className="w-full pl-7"
              mono
              invalid={result.error !== null}
              placeholder="Search the project's code"
              aria-label="Search the project's code"
              autoFocus={autoFocus}
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setShowAll(false);
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  step(event.shiftKey ? -1 : 1);
                } else if (event.key === "Escape" && onClose) {
                  onClose();
                }
              }}
            />
          </div>
          <Toggle pressed={caseSensitive} onPressedChange={setCaseSensitive} label="Match case">
            <CaseSensitive />
          </Toggle>
          <Toggle pressed={wholeWord} onPressedChange={setWholeWord} label="Whole names only">
            <WholeWord />
          </Toggle>
          <Toggle pressed={regex} onPressedChange={setRegex} label="Regular expression">
            <Regex />
          </Toggle>
          {onClose && (
            <button
              type="button"
              aria-label="Close search"
              title="Close"
              onClick={onClose}
              className="inline-flex size-7 shrink-0 items-center justify-center rounded-md text-slate-400 outline-none hover:bg-slate-800 hover:text-slate-100 focus-visible:ring-1 focus-visible:ring-sky-500"
            >
              <X className="size-4" />
            </button>
          )}
        </div>
        {replacing && (
          <div className="flex items-center gap-1 pl-8">
            <TextField
              className="min-w-0 flex-1"
              mono
              placeholder={regex ? "Replace with ($1 for a group)" : "Replace with"}
              aria-label="Replace with"
              value={replacement}
              onChange={(event) => setReplacement(event.target.value)}
            />
            <Btn
              tone="primary"
              disabled={codeCount === 0 || result.error !== null}
              onClick={() => replace(undefined, query)}
            >
              <ReplaceAll /> Replace all{codeCount > 0 ? ` ${codeCount}` : ""}
            </Btn>
          </div>
        )}
        <p className={cn("min-h-4 pl-8 text-xs", result.error ? "text-red-400" : "text-slate-400")} role="status">
          {result.error ?? status}
        </p>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto pb-1">
        {code.map((group) => renderGroup(group, <PlaceTitle title={group.title} />, searchPlaceKey(group.place), true))}
        {names.length > 0 &&
          renderGroup(
            {
              place: names[0].place,
              title: "Component names",
              matches: names.flatMap((g) => g.matches.map((m) => ({ ...m, text: g.title.replace(/ \((page )?name\)$/, "") }))).map(relocate),
            },
            <span className="text-slate-400">
              Component names{replacing && <span className="ml-2 text-slate-500">not replaced here: rename the component instead</span>}
            </span>,
            "names",
            false
          )}
        {hidden > 0 && (
          <div className="px-3 py-2">
            <Btn tone="quiet" onClick={() => setShowAll(true)}>
              Show {hidden} more
            </Btn>
          </div>
        )}
      </div>
    </div>
  );
}

/** "main › loop0 › touch release" with the page dimmed. */
const PlaceTitle = ({ title }: { title: string }) => {
  const parts = title.split(" › ");
  if (parts.length === 1) return <>{title}</>;
  return (
    <>
      <span className="text-slate-500">{parts[0]} › </span>
      <span className="font-medium text-slate-200">{parts[1]}</span>
      {parts[2] && <span className="text-slate-400"> › {parts[2]}</span>}
    </>
  );
};

/** A name match shown as "page › name": move the highlight to the name's place in that text. */
const relocate = (match: SearchMatch): SearchMatch => {
  const offset = match.text.lastIndexOf(" › ") + 3;
  const shift = offset >= 3 ? offset : 0;
  return { ...match, from: match.from + shift, to: match.to + shift };
};
