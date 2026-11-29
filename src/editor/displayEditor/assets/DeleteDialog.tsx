import React from "react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { ApiError } from "../api";
import { GeneratedOwner } from "./generated";
import { AttributeRows, CodeRows, FirmwareRows, RowBox, ShowComponent } from "./parts";
import { plural } from "./text";
import { deleteEffect, FirmwarePictureUse, ResourceKind, Usage, usageOfId, usersInRefusal } from "./usage";

type Props = {
  kind: ResourceKind;
  id: number;
  /** A font's name, to say beside its id. */
  name?: string;
  /** How many pictures (or fonts) the project has. */
  count: number;
  /**
   * The server keeps every other id where it is: the deleted picture leaves a
   * free slot (`status.stablePictureIds`). False for fonts, and for pictures
   * on an older server: there every later one moves down and attributes are
   * renumbered.
   */
  keepsIds?: boolean;
  /** What each later one is called in the list of ids that move: its name, or nothing. */
  nameOf?: (id: number) => string | undefined;
  usage: Usage;
  /** The picture was drawn by the editor for a block: what for, and whether the block still wants it. */
  generated?: GeneratedOwner;
  /** Lines of the firmware that send a picture id as a number (all of them; the dialog picks). */
  firmware?: FirmwarePictureUse[];
  /** The document has unsaved edits; a delete that renumbers then has to wait. */
  dirty: boolean;
  preview?: React.ReactNode;
  onShowComponent?: ShowComponent;
  /** Does it; rejects with the server's ApiError. */
  onDelete: (force: boolean) => Promise<void>;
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
 * Asks before a picture or font is deleted, and says exactly what it does to
 * everything else. Where ids are kept (pictures, on a server with stable
 * picture ids) that is: nothing moves, and what still names the id is listed.
 * Where they are not (fonts) it lists the ids that move, the attributes that
 * are rewritten to follow, and the code that is not. A picture or font still
 * in use is refused by the server first; only then is deleting it anyway on
 * offer.
 */
export const DeleteDialog = ({
  kind,
  id,
  name,
  count,
  keepsIds = false,
  nameOf,
  usage,
  generated,
  firmware = [],
  dirty,
  preview,
  onShowComponent,
  onDelete,
  onClose,
}: Props) => {
  const [refusal, setRefusal] = React.useState<string[] | null>(null);
  const [agreed, setAgreed] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const own = usageOfId(usage, id);
  const effect = deleteEffect(usage, id, count, keepsIds);
  const last = id === count - 1;
  const things = kind === "picture" ? "pictures" : "fonts";
  const inUse = own.shown.length > 0 || own.code.length > 0;
  const refused = React.useRef<HTMLDivElement>(null);
  // The refusal arrives below what was being read; bring it into view.
  React.useEffect(() => {
    if (refusal !== null) refused.current?.scrollIntoView({ block: "nearest" });
  }, [refusal]);
  // What the number means once the picture or font is gone.
  const successor = keepsIds
    ? last
      ? "no picture at all"
      : "a free id, which shows nothing (one transparent pixel)"
    : last
      ? `no ${kind} at all`
      : `the ${kind} that is now ${id + 1}`;
  // A delete that renumbers replaces the document with the server's; one that keeps ids leaves it alone.
  const mustWait = dirty && !keepsIds;
  const sent = firmware.filter((use) => (keepsIds ? use.id === id : use.id >= id && use.id < count));

  const run = async () => {
    setBusy(true);
    setError(null);
    try {
      await onDelete(refusal !== null);
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 409) {
        setRefusal(usersInRefusal(caught.message));
        setAgreed(false);
      } else {
        setError(caught instanceof Error ? caught.message : String(caught));
      }
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent hideClose data-delete-asset={`${kind}-${id}`} data-keeps-ids={keepsIds} className="max-w-xl">
        <DialogTitle>
          Delete {kind} {id}
          {name ? ` (${name})` : ""}?
        </DialogTitle>
        <DialogDescription asChild>
          <div className="-mr-2 flex min-h-0 flex-col gap-4 overflow-y-auto pr-2">
            <div className="flex items-start gap-3">
              {preview}
              <p className="min-w-0 flex-1 leading-relaxed">
                It is taken out of the project right away, and undo does not bring it back. Your file on disk keeps it
                until the next save.
              </p>
            </div>

            {generated && (
              <p data-asset-generated className="rounded-md border border-sky-500/30 bg-sky-500/10 px-3 py-2 leading-relaxed text-sky-100">
                The editor drew this picture: it is {generated.words}.{" "}
                {generated.remembered
                  ? `The block still uses it, so the next save draws it again${keepsIds ? ` and puts it back at id ${id}` : ""}. To be rid of it, change or delete the block.`
                  : "No block uses it any more, so nothing draws it again."}
              </p>
            )}

            {inUse && refusal === null && (
              <Section
                title={
                  <span className="text-amber-200">
                    It is still in use
                    {own.shown.length > 0 ? `: ${plural(own.shown.length, "component")} ${kind === "picture" ? "show" : "use"}${own.shown.length === 1 ? "s" : ""} it` : ""}
                    {own.code.length > 0 ? `${own.shown.length > 0 ? " and" : ":"} ${plural(own.code.length, "line")} of code ${own.code.length === 1 ? "names" : "name"} it` : ""}
                    . The server will refuse to delete it unless you insist.
                  </span>
                }
              >
                {own.shown.length > 0 && (
                  <RowBox>
                    <AttributeRows uses={own.shown} onShow={onShowComponent} />
                  </RowBox>
                )}
              </Section>
            )}

            {keepsIds ? (
              <Section
                title={
                  <span data-asset-ids-kept>
                    {last ? (
                      <>It is the last of the pictures, so its id goes with it. No other picture changes its id.</>
                    ) : (
                      <>
                        <span className="text-slate-100">Every other picture keeps its id.</span> Id {id} stays taken by a
                        free slot, which you can fill with another picture later; nothing is renumbered, in attributes
                        or in code.
                      </>
                    )}
                  </span>
                }
              />
            ) : (
              <Section
                title={
                  last ? (
                    <>It is the last of the {things}, so no other id changes.</>
                  ) : (
                    <>
                      Ids are positions, so the {plural(effect.moved.length, kind)} after it {effect.moved.length === 1 ? "moves" : "move"} down by one:
                    </>
                  )
                }
              >
                {!last && (
                  <div data-asset-id-changes className="max-h-40 overflow-y-auto rounded-md border border-slate-800 bg-slate-950">
                    <table className="w-full border-separate border-spacing-0 text-left text-xs">
                      <thead>
                        <tr className="text-slate-500">
                          <th className="sticky top-0 border-b border-slate-800 bg-slate-950 px-2.5 py-1.5 font-normal capitalize">{kind}</th>
                          <th className="sticky top-0 border-b border-slate-800 bg-slate-950 px-2.5 py-1.5 text-right font-normal">Id now</th>
                          <th className="sticky top-0 border-b border-slate-800 bg-slate-950 px-2.5 py-1.5 text-right font-normal">Id after</th>
                        </tr>
                      </thead>
                      <tbody>
                        {effect.moved.map((move) => (
                          <tr key={move.from}>
                            <td className="px-2.5 py-1 text-slate-200">{nameOf?.(move.from) ?? `${kind} ${move.from}`}</td>
                            <td className="px-2.5 py-1 text-right tabular-nums text-slate-400">{move.from}</td>
                            <td className="px-2.5 py-1 text-right tabular-nums text-amber-200">{move.to}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </Section>
            )}

            {effect.followed.length > 0 && (
              <Section
                title={
                  <>
                    {plural(effect.followed.length, "attribute")} that {effect.followed.length === 1 ? "names" : "name"} a
                    later {kind} {effect.followed.length === 1 ? "is" : "are"} renumbered to follow, so{" "}
                    {effect.followed.length === 1 ? "it keeps" : "they keep"} showing the same {kind}:
                  </>
                }
              >
                <RowBox>
                  <AttributeRows
                    uses={effect.followed}
                    onShow={onShowComponent}
                    note={(use) => (
                      <>
                        {use.id} → <span className="text-amber-200">{use.id - 1}</span>
                      </>
                    )}
                  />
                </RowBox>
              </Section>
            )}

            {own.held.length > 0 && (
              <Section
                title={
                  <>
                    {plural(own.held.length, "component")} {own.held.length === 1 ? "keeps" : "keep"} the number {id} without
                    showing it ({own.held.length === 1 ? "its" : "their"} fill is set to something else). The number stays, and from then on means {successor}:
                  </>
                }
              >
                <RowBox>
                  <AttributeRows uses={own.held} onShow={onShowComponent} />
                </RowBox>
              </Section>
            )}

            {effect.code.length > 0 && (
              <Section
                title={
                  <span className="text-amber-200">
                    Code is not rewritten. {plural(effect.code.length, "line")} {effect.code.length === 1 ? "names" : "name"}{" "}
                    {kind} {id}
                    {last || keepsIds ? "" : " or a later one"} and must be changed by hand:
                  </span>
                }
              >
                <RowBox>
                  <CodeRows
                    uses={effect.code}
                    note={(use) => (use.id === id ? (keepsIds ? "then a free id" : "deleted") : `${use.id} becomes ${use.id - 1}`)}
                  />
                </RowBox>
              </Section>
            )}

            {sent.length > 0 && (
              <Section
                title={
                  <span data-asset-firmware className="text-amber-200">
                    The firmware is not rewritten either. {plural(sent.length, "line")} of it {sent.length === 1 ? "sends" : "send"}{" "}
                    {keepsIds || last ? `the number ${id}` : `${id} or a later number`} to a picture attribute:
                  </span>
                }
              >
                <RowBox>
                  <FirmwareRows uses={sent} note={(use) => (use.id === id ? (keepsIds ? `${id}: then a free id` : `${id}: deleted`) : `${use.id} becomes ${use.id - 1}`)} />
                </RowBox>
              </Section>
            )}

            {refusal !== null && (
              <div ref={refused} data-asset-refusal className="rounded-md border border-red-400/40 bg-red-400/10 p-3">
                <p className="text-[13px] leading-relaxed text-red-200">
                  The server did not delete it: {kind} {id} is still used by
                </p>
                <ul className="mt-1.5 max-h-32 overflow-y-auto font-mono text-xs leading-5 text-red-100">
                  {refusal.map((user) => (
                    <li key={user}>{user}</li>
                  ))}
                </ul>
                <label className="mt-3 flex cursor-pointer items-start gap-2 text-[13px] leading-relaxed text-slate-200">
                  <input
                    type="checkbox"
                    data-asset-force
                    className="mt-1 size-3.5 shrink-0 accent-red-400"
                    checked={agreed}
                    onChange={(event) => setAgreed(event.target.checked)}
                  />
                  <span>
                    Delete it anyway. These keep the number {id}, which from then on means {successor}
                    {last || keepsIds ? "" : `, and every later ${kind} moves down one id as listed above`}.
                  </span>
                </label>
              </div>
            )}

            {mustWait && (
              <p data-asset-save-first className="rounded-md border border-amber-400/30 bg-amber-400/10 px-3 py-2 leading-relaxed text-amber-200">
                Save or revert your unsaved edits first. Deleting renumbers what the saved project points at, and the
                editor then takes the project as the server has it.
              </p>
            )}
            {!dirty && !keepsIds && (
              <p className="text-xs leading-relaxed text-slate-500">
                The editor's undo history is cleared by this, since older states would name the old ids.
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
          <button
            type="button"
            data-asset-cancel
            className={cn(button, "border border-slate-700 text-slate-200 hover:bg-slate-800")}
            disabled={busy}
            onClick={onClose}
          >
            {refusal !== null ? "Keep it" : "Cancel"}
          </button>
          <button
            type="button"
            data-asset-confirm
            className={cn(button, "bg-red-500 text-white hover:bg-red-400")}
            disabled={busy || mustWait || (refusal !== null && !agreed)}
            onClick={run}
          >
            {busy ? "Deleting…" : refusal !== null ? "Delete anyway" : last || keepsIds ? `Delete ${kind} ${id}` : "Delete and change ids"}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
};
