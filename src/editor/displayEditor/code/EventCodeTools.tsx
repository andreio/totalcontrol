import React from "react";
import { Link2, SquareFunction } from "lucide-react";
import { cn } from "@/lib/utils";
import { CodeDoc, CodePlace, getCode } from "./context";
import { ExtractMacroDialog } from "./ExtractMacroDialog";
import { LineRange } from "./extract";
import { SharedCard, TwinCard } from "./LinkedCode";
import { parseShared, sharedGroups } from "./shared";
import { twinsOf } from "./twins";
import { Btn, Modal, ModalBody } from "./ui";

type Props<D extends CodeDoc> = {
  doc: D;
  /** The event, macro or Program.s the tools are for. */
  place: CodePlace;
  /** The lines selected in that code's editor, if any:
   *  () => editorRef.current?.selectedLines() ?? null */
  selection?: () => LineRange | null;
  /** A changed document and what was done, for one undo step. */
  onApply: (doc: D, description: string) => void;
  onJump?: (place: CodePlace, line: number) => void;
  /** Linked blocks whose other copies the last edit rewrote (the editor's
   *  `propagated`), so the strip can say so while the user types. */
  synced?: { name: string; copies: number }[] | null;
  className?: string;
};

/**
 * A one-line strip to put under a code box: says whether the code is linked
 * or repeats on other pages (and opens the choices), and offers "Extract to
 * macro". Renders nothing when there is nothing to offer.
 */
export function EventCodeTools<D extends CodeDoc>({
  doc,
  place,
  selection,
  onApply,
  onJump,
  synced,
  className,
}: Props<D>) {
  const [extract, setExtract] = React.useState<{ range: LineRange | null } | null>(null);
  const [showing, setShowing] = React.useState<"shared" | "twins" | null>(null);
  const code = getCode(doc, place) ?? "";
  if (code.trim() === "") return null;

  const names = [...new Set(parseShared(code).blocks.map((b) => b.name))];
  const shared = sharedGroups(doc).filter((g) => names.includes(g.name));
  const twins = place.kind === "event" && shared.length === 0 ? twinsOf(doc, place) : null;
  const differs = shared.some((g) => !g.inSync);
  const others = twins ? twins.members.length - 1 : 0;
  // What typing here just carried over to the other copies.
  const followed = (synced ?? []).filter((s) => names.includes(s.name)).reduce((sum, s) => sum + s.copies, 0);
  const canExtract = doc.macros !== null && place.kind !== "program";
  if (shared.length === 0 && !twins && !canExtract) return null;
  const apply = (next: D, description: string) => {
    setShowing(null);
    onApply(next, description);
  };
  // Going to another copy leaves this one, and its dialog.
  const jump =
    onJump &&
    ((to: CodePlace, line: number) => {
      setShowing(null);
      onJump(to, line);
    });

  return (
    <div data-code-tools className={cn("flex min-h-6 flex-wrap items-center gap-x-2 gap-y-1 text-xs", className)}>
      {shared.length > 0 && (
        <button
          type="button"
          data-linked={differs ? "differs" : "same"}
          onClick={() => setShowing("shared")}
          className={cn(
            "inline-flex h-6 items-center gap-1.5 rounded px-1.5 outline-none focus-visible:ring-1 focus-visible:ring-sky-500",
            differs ? "bg-amber-400/10 text-amber-400 hover:bg-amber-400/20" : "bg-sky-500/10 text-sky-300 hover:bg-sky-500/20"
          )}
        >
          <Link2 className="size-3.5" />
          {differs
            ? "Linked copies differ"
            : `Linked: ${shared.map((g) => g.name).join(", ")} (${shared[0].copies.length} ${shared[0].copies.length === 1 ? "copy" : "copies"})`}
        </button>
      )}
      {followed > 0 && !differs && (
        <span data-linked-synced role="status" className="inline-flex h-6 items-center text-emerald-400">
          {followed === 1 ? "the other copy" : `the other ${followed} copies`} updated
        </span>
      )}
      {twins && (
        <button
          type="button"
          onClick={() => setShowing("twins")}
          className="inline-flex h-6 items-center gap-1.5 rounded px-1.5 text-slate-400 outline-none hover:bg-slate-800 hover:text-slate-100 focus-visible:ring-1 focus-visible:ring-sky-500"
        >
          <Link2 className="size-3.5" />
          {twins.identical ? "Same" : "Nearly the same"} on {others} other page{others === 1 ? "" : "s"}
        </button>
      )}
      {canExtract && (
        <Btn
          tone="quiet"
          className="ml-auto h-6 px-1.5 font-normal"
          title="Move the selected lines, or all of this code, into a macro"
          onClick={() => setExtract({ range: selection?.() ?? null })}
        >
          <SquareFunction /> Extract to macro
        </Btn>
      )}

      <ExtractMacroDialog
        open={extract !== null}
        onOpenChange={(open) => !open && setExtract(null)}
        doc={doc}
        place={place}
        range={extract?.range}
        onApply={(next, result) => onApply(next, result.description)}
      />
      <Modal
        open={showing !== null}
        onOpenChange={(open) => !open && setShowing(null)}
        title={showing === "shared" ? "Linked code" : "The same code on other pages"}
        description={
          showing === "shared"
            ? "Linked code is kept the same wherever it appears: edit one copy and the others follow."
            : "Link the pages to keep this code the same from now on, or move it to a macro they all call."
        }
        width={620}
      >
        <ModalBody>
          {showing === "shared" &&
            shared.map((group) => (
              <SharedCard key={group.name} doc={doc} group={group} open onToggle={() => {}} onApply={apply} onJump={jump} />
            ))}
          {showing === "twins" && twins && (
            <TwinCard doc={doc} group={twins} open onToggle={() => {}} onApply={apply} onJump={jump} />
          )}
        </ModalBody>
      </Modal>
    </div>
  );
}
