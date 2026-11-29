import React from "react";
import { cn } from "@/lib/utils";
import { macroNameProblem } from "../codeCheck";
import { CodeDoc, CodePlace, pageOfPlace, placeTitle } from "./context";
import { analyseExtract, extractToMacro, LineRange, Qualify, qualifyLines, suggestMacroName } from "./extract";
import { Btn, CodeBlock, Heading, Modal, ModalBody, ModalFooter, TextField } from "./ui";

type Props<D extends CodeDoc> = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  doc: D;
  /** The event, macro or Program.s the lines are in. */
  place: CodePlace;
  /** Lines to move (from 1, inclusive). Absent: the whole of the code. */
  range?: LineRange | null;
  /** The document with the new macro and the call in place; one undo step. */
  onApply: (doc: D, result: { name: string; macroIndex: number; description: string }) => void;
};

/**
 * Asks for a name, shows what the macro will contain and what in it only
 * means something on the page, and applies the change.
 */
export function ExtractMacroDialog<D extends CodeDoc>(props: Props<D>) {
  const { open, onOpenChange, doc, place, range } = props;
  const lines = open && range ? analyseExtract(doc, place, range).range : null;
  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title="Extract to macro"
      description={
        lines
          ? `Lines ${lines.fromLine} to ${lines.toLine} of ${placeTitle(doc, place)} become a macro, and a call takes their place.`
          : `All of ${placeTitle(doc, place)} becomes a macro, and a call takes its place.`
      }
    >
      <ExtractForm {...props} />
    </Modal>
  );
}

// Rendered only while the dialog is open, so it starts afresh each time.
function ExtractForm<D extends CodeDoc>({ onOpenChange, doc, place, range, onApply }: Props<D>) {
  const analysis = React.useMemo(() => analyseExtract(doc, place, range ?? undefined), [doc, place, range]);
  const [name, setName] = React.useState(() => suggestMacroName(doc, place));
  const [chosen, setChosen] = React.useState<Qualify | null>(null);
  const qualify = chosen && analysis.qualify.includes(chosen) ? chosen : analysis.qualify[0];

  const pageIndex = pageOfPlace(place);
  const pageName = pageIndex === null ? "" : doc.pages[pageIndex].name;
  const body = pageIndex === null ? analysis.body : qualifyLines(doc, pageIndex, analysis.body, qualify);
  const nameProblem = macroNameProblem(name, (doc.macros ?? []).map((m) => m.name));
  const blocked = analysis.blockers.length > 0;
  const locals = analysis.locals.filter((l) => !l.asParameter);
  const localOnly = locals.filter((l) => !l.global).map((l) => l.name);

  const apply = () => {
    const result = extractToMacro(doc, place, { name, range: range ?? undefined, qualify });
    if (!result.ok) return;
    onApply(result.doc, {
      name,
      macroIndex: result.macroIndex,
      description: `Extract macro ${name} from ${placeTitle(doc, place)}`,
    });
    onOpenChange(false);
  };

  const option = (value: Qualify, label: React.ReactNode, note: string, disabledNote?: string) => {
    const disabled = !analysis.qualify.includes(value);
    return (
      <label
        className={cn(
          "flex cursor-pointer items-start gap-2 rounded-md border px-2.5 py-2",
          qualify === value ? "border-sky-500 bg-sky-500/10" : "border-slate-800 hover:border-slate-700",
          disabled && "cursor-not-allowed opacity-60 hover:border-slate-800"
        )}
      >
        <input
          type="radio"
          name="qualify"
          className="mt-0.5 accent-sky-500"
          checked={qualify === value}
          disabled={disabled}
          onChange={() => setChosen(value)}
        />
        <span className="min-w-0">
          <span className="block font-mono text-xs text-slate-100">{label}</span>
          <span className="block text-xs text-slate-400">{disabled && disabledNote ? disabledNote : note}</span>
        </span>
      </label>
    );
  };

  return (
    <>
      <ModalBody>
        <form
          className="flex flex-col gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            if (!blocked && nameProblem === null) apply();
          }}
        >
          <label className="flex flex-col gap-1 text-xs text-slate-400">
            Macro name
            <span className="flex items-center gap-2">
              <TextField
                className="w-48"
                mono
                autoFocus
                maxLength={14}
                invalid={nameProblem !== null}
                value={name}
                onChange={(event) => setName(event.target.value)}
              />
              {nameProblem ? (
                <span className="text-red-400">{nameProblem}</span>
              ) : (
                <span>
                  The code will read <code className="font-mono text-slate-200">call {name}</code>
                </span>
              )}
            </span>
          </label>

          {blocked && (
            <ul className="flex flex-col gap-1 rounded-md border border-red-400/40 bg-red-400/10 px-3 py-2 text-xs text-red-300">
              {analysis.blockers.map((text) => (
                <li key={text}>{text}</li>
              ))}
            </ul>
          )}
          {analysis.warnings.map((text) => (
            <p key={text} className="rounded-md border border-amber-400/30 bg-amber-400/10 px-3 py-2 text-xs text-amber-300">
              {text}
            </p>
          ))}

          {locals.length > 0 && (
            <div className="flex flex-col gap-1.5">
              <Heading>Names of page {pageName}</Heading>
              <p className="text-xs text-slate-400">
                A macro belongs to no page, so{" "}
                <span className="font-mono text-slate-300">{locals.map((l) => l.name).join(", ")}</span>{" "}
                {locals.length === 1 ? "has" : "have"} to say which page {locals.length === 1 ? "it is" : "they are"} on.
              </p>
              <div className="grid grid-cols-2 gap-2">
                {option(
                  "current",
                  <>p[dp].{locals[0].name}</>,
                  "The page being shown when the macro runs. Right for pages that share these names."
                )}
                {option(
                  "page",
                  <>
                    {pageName}.{locals[0].name}
                  </>,
                  `Always page ${pageName}.`,
                  `Needs vscope global on ${localOnly.join(", ")}.`
                )}
              </div>
            </div>
          )}

          <div className="flex flex-col gap-1.5">
            <Heading>The macro</Heading>
            <CodeBlock lines={body.map((text) => ({ text }))} maxLines={14} />
          </div>
        </form>
      </ModalBody>
      <ModalFooter>
        <Btn tone="quiet" onClick={() => onOpenChange(false)}>
          Cancel
        </Btn>
        <Btn tone="primary" disabled={blocked || nameProblem !== null} onClick={apply}>
          Extract to macro
        </Btn>
      </ModalFooter>
    </>
  );
}
