import React from "react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { ApiError, PictureIdChange, refusedPictureIdChanges } from "../api";
import { AttributeRows, CodeRows, FirmwareRows, RowBox, ShowComponent } from "./parts";
import { plural } from "./text";
import { compactEffect, FirmwarePictureUse, Usage } from "./usage";

type Props = {
  /** The picture ids that are free now. */
  free: number[];
  usage: Usage;
  /** Lines of the firmware that send a picture id as a number. */
  firmware: FirmwarePictureUse[];
  /**
   * Pictures the editor drew that a block (or a page's sheets) remembers by
   * id. That record is a comment line the server does not read; the pane
   * rewrites it right after the ids changed (an edit the user then saves).
   */
  remembered?: { id: number; words: string }[];
  /** True once the server's answer about the firmware is in (or there is none to wait for). */
  firmwareKnown: boolean;
  /** The document has unsaved edits; compacting then has to wait. */
  dirty: boolean;
  onShowComponent?: ShowComponent;
  /**
   * Asks the server to close the gaps. Without `allow` the server only
   * answers with what would move (it rejects with a 409 that carries the
   * list); with it, it does it.
   */
  onCompact: (allow: boolean) => Promise<void>;
  onClose: () => void;
};

const button = "h-8 rounded-md px-3 text-[13px] font-medium outline-none focus-visible:ring-2 focus-visible:ring-sky-400 disabled:pointer-events-none disabled:opacity-40";

const Section = ({ title, children }: { title: React.ReactNode; children?: React.ReactNode }) => (
  <div>
    <p className={cn("text-[13px] leading-relaxed text-slate-300", children ? "mb-1.5" : "")}>{title}</p>
    {children}
  </div>
);

/**
 * Closing the gaps that deleted pictures left renumbers every picture after
 * the first gap. That is the one thing here that moves picture ids, so it is
 * asked about the way a change of component ids is: the server is asked
 * first and refuses with the list of what would move; the list is shown with
 * everything that names those numbers (attributes, which follow; code and
 * firmware, which do not); only an explicit yes sends the request again with
 * the permission.
 */
export const CompactDialog = ({ free, usage, firmware, remembered = [], firmwareKnown, dirty, onShowComponent, onCompact, onClose }: Props) => {
  const [moves, setMoves] = React.useState<PictureIdChange[] | null>(null);
  const [agreed, setAgreed] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const asked = React.useRef(false);
  const ask = React.useRef(onCompact);
  ask.current = onCompact;

  // The server's own list of what would move: its refusal.
  React.useEffect(() => {
    if (asked.current || dirty) return;
    asked.current = true;
    ask.current(false).catch((caught: unknown) => {
      const refused = refusedPictureIdChanges(caught);
      if (refused) setMoves(refused);
      else setError(caught instanceof Error ? caught.message : String(caught));
    });
  }, [dirty]);

  const effect = React.useMemo(() => compactEffect(usage, moves ?? [], free), [usage, moves, free]);
  const target = new Map((moves ?? []).map((move) => [move.from, move.to]));
  const gone = new Set(free);
  const sent = firmware.filter((use) => target.has(use.id) || gone.has(use.id));
  const redrawn = remembered.filter((picture) => target.has(picture.id));
  const byHand = effect.code.length + sent.length + effect.stale.length;

  const run = async () => {
    setBusy(true);
    setError(null);
    try {
      await onCompact(true);
    } catch (caught) {
      setError(caught instanceof ApiError || caught instanceof Error ? caught.message : String(caught));
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent hideClose data-compact-pictures className="max-w-xl">
        <DialogTitle>Close the gaps in the picture ids?</DialogTitle>
        <DialogDescription asChild>
          <div className="-mr-2 flex min-h-0 flex-col gap-4 overflow-y-auto pr-2">
            <p className="leading-relaxed">
              {plural(free.length, "picture id")} ({free.join(", ")}) {free.length === 1 ? "is" : "are"} free. Taking{" "}
              {free.length === 1 ? "it" : "them"} out gives every picture after {free.length === 1 ? "it" : "the first of them"} a
              lower id. <span className="text-slate-200">Nothing needs this:</span> a free id costs one transparent pixel,
              and a new picture can be put into it. Do it only if whatever names pictures by number can follow.
            </p>

            {moves === null && !error && !dirty && <p className="text-xs text-slate-500">Asking the server what would move…</p>}

            {moves !== null && (
              <Section
                title={
                  <span className="text-amber-200">
                    {plural(moves.length, "picture")} {moves.length === 1 ? "gets" : "get"} another id. Code and firmware
                    that use {moves.length === 1 ? "this number" : "these numbers"} have to follow.
                  </span>
                }
              >
                <div data-picture-id-changes className="max-h-40 overflow-y-auto rounded-md border border-slate-800 bg-slate-950">
                  <table className="w-full border-separate border-spacing-0 text-left text-xs">
                    <thead>
                      <tr className="text-slate-500">
                        <th className="sticky top-0 border-b border-slate-800 bg-slate-950 px-2.5 py-1.5 font-normal">Picture</th>
                        <th className="sticky top-0 border-b border-slate-800 bg-slate-950 px-2.5 py-1.5 text-right font-normal">Id now</th>
                        <th className="sticky top-0 border-b border-slate-800 bg-slate-950 px-2.5 py-1.5 text-right font-normal">Id after</th>
                      </tr>
                    </thead>
                    <tbody>
                      {moves.map((move) => (
                        <tr key={move.from} data-picture-move={`${move.from}-${move.to}`}>
                          <td className="px-2.5 py-1 font-mono text-slate-200">{move.picture}</td>
                          <td className="px-2.5 py-1 text-right tabular-nums text-slate-400">{move.from}</td>
                          <td className="px-2.5 py-1 text-right tabular-nums text-amber-200">{move.to}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Section>
            )}

            {effect.followed.length > 0 && (
              <Section
                title={
                  <>
                    {plural(effect.followed.length, "attribute")} {effect.followed.length === 1 ? "follows" : "follow"} by{" "}
                    {effect.followed.length === 1 ? "itself" : "themselves"}: the server rewrites{" "}
                    {effect.followed.length === 1 ? "it" : "them"}, so {effect.followed.length === 1 ? "it keeps" : "they keep"} showing
                    the same picture.
                  </>
                }
              >
                <RowBox>
                  <AttributeRows
                    uses={effect.followed}
                    onShow={onShowComponent}
                    note={(use) => {
                      const to = target.get(use.id);
                      return (
                        <>
                          {use.id} → <span className="text-amber-200">{to}</span>
                        </>
                      );
                    }}
                  />
                </RowBox>
              </Section>
            )}

            {effect.stale.length > 0 && (
              <Section
                title={
                  <span className="text-amber-200">
                    {plural(effect.stale.length, "attribute")} still {effect.stale.length === 1 ? "names" : "name"} a free id.{" "}
                    {effect.stale.length === 1 ? "It keeps its" : "They keep their"} number, which afterwards means another
                    picture or none:
                  </span>
                }
              >
                <RowBox>
                  <AttributeRows uses={effect.stale} onShow={onShowComponent} note={(use) => `says ${use.id}`} />
                </RowBox>
              </Section>
            )}

            {effect.code.length > 0 && (
              <Section
                title={
                  <span data-compact-code className="text-amber-200">
                    Code is not rewritten. {plural(effect.code.length, "line")} {effect.code.length === 1 ? "names" : "name"} one
                    of these numbers and must be changed by hand:
                  </span>
                }
              >
                <RowBox>
                  <CodeRows uses={effect.code} note={(use) => (target.has(use.id) ? `${use.id} becomes ${target.get(use.id)}` : `${use.id} was free`)} />
                </RowBox>
              </Section>
            )}

            {sent.length > 0 && (
              <Section
                title={
                  <span data-compact-firmware className="text-amber-200">
                    The firmware is not rewritten. {plural(sent.length, "line")} of it {sent.length === 1 ? "sends" : "send"} one of
                    these numbers to a picture attribute and must be changed, then built and flashed:
                  </span>
                }
              >
                <RowBox>
                  <FirmwareRows uses={sent} note={(use) => (target.has(use.id) ? `${use.id} becomes ${target.get(use.id)}` : `${use.id} was free`)} />
                </RowBox>
              </Section>
            )}
            {redrawn.length > 0 && (
              <Section
                title={
                  <span data-compact-generated className="text-sky-100">
                    {plural(redrawn.length, "picture")} that the editor drew for blocks {redrawn.length === 1 ? "moves" : "move"}. The
                    blocks follow: what they remember about {redrawn.length === 1 ? "it" : "them"}, and the code the editor wrote for
                    them, is rewritten to the new {redrawn.length === 1 ? "id" : "ids"} right after. That is an edit for you to save;
                    no picture is drawn again:
                  </span>
                }
              >
                <RowBox>
                  {redrawn.map((picture) => (
                    <div key={picture.id} className="flex min-h-6 items-baseline gap-2 px-2.5 py-0.5 text-xs">
                      <span className="shrink-0 font-mono tabular-nums text-slate-400">
                        {picture.id} → <span className="text-amber-200">{target.get(picture.id)}</span>
                      </span>
                      <span className="min-w-0 flex-1 truncate text-slate-200">{picture.words}</span>
                    </div>
                  ))}
                </RowBox>
              </Section>
            )}
            {moves !== null && sent.length === 0 && (
              <p className="text-xs leading-relaxed text-slate-500">
                {firmwareKnown
                  ? "No line of the firmware that hmi-server could read sends one of these numbers. It reads shapes, not C: check the sources yourself if pictures are set from there."
                  : "hmi-server has no firmware sources to look through, so whether the firmware sends one of these numbers is for you to check."}
              </p>
            )}

            {moves !== null && (
              <label className="flex cursor-pointer items-start gap-2 rounded-md border border-amber-400/30 bg-amber-400/10 px-3 py-2 text-[13px] leading-relaxed text-slate-200">
                <input
                  type="checkbox"
                  data-compact-agree
                  className="mt-1 size-3.5 shrink-0 accent-amber-400"
                  checked={agreed}
                  onChange={(event) => setAgreed(event.target.checked)}
                />
                <span>
                  Change the ids.{" "}
                  {byHand > 0
                    ? `I will put right the ${plural(byHand, "place")} listed above that ${byHand === 1 ? "is" : "are"} not rewritten.`
                    : "Nothing I know of names these numbers outside the project's attributes."}
                </span>
              </label>
            )}

            {dirty && (
              <p data-asset-save-first className="rounded-md border border-amber-400/30 bg-amber-400/10 px-3 py-2 leading-relaxed text-amber-200">
                Save or revert your unsaved edits first. This renumbers what the saved project points at, and the editor
                then takes the project as the server has it.
              </p>
            )}
            {!dirty && moves !== null && (
              <p className="text-xs leading-relaxed text-slate-500">
                It is done right away and undo does not bring the old ids back; the editor's undo history is cleared.
                Your file on disk keeps the old ids until the next save.
              </p>
            )}
            {error && (
              <p role="alert" className="rounded-md border border-red-400/40 bg-red-400/10 px-3 py-2 text-red-200">
                {error}
              </p>
            )}
          </div>
        </DialogDescription>
        <div className="flex justify-end gap-2">
          <button type="button" data-compact-cancel className={cn(button, "border border-slate-700 text-slate-200 hover:bg-slate-800")} disabled={busy} onClick={onClose}>
            Keep the ids
          </button>
          <button
            type="button"
            data-compact-confirm
            className={cn(button, "bg-red-500 text-white hover:bg-red-400")}
            disabled={busy || dirty || moves === null || !agreed}
            onClick={run}
          >
            {busy ? "Changing ids…" : "Close the gaps and change ids"}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
};
