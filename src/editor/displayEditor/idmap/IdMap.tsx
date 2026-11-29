import React from "react";
import { Check, Copy, Cpu, Download, FileCode2, Search, Sparkles } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { DisplayPage, DisplayProject, FirmwareInfo, Picture, pictureUrl } from "../api";
import { generatedName } from "../assets/generated";
import { Btn, Chip, Heading, TextField } from "../code/ui";
import { useFirmware } from "../flow/useFirmware";
import { Toggle } from "../inspector/ui";
import { downloadFile } from "../projectFile";
import { ComponentFacts, FirmwareFacts, firmwareFacts, Mismatch, PageFacts, SetFact, setWords, sourceText, touchWords } from "./firmware";
import { cEnums, changedIds, IdPage, idPages, idPictures, IdRow, IdSnapshot, PictureRow } from "./ids";

type Props = {
  /** The pages as they are in the editor now, in page-id order. */
  pages: DisplayPage[];
  /**
   * The ids when the file was opened (`snapshotIds` of its pages then). Ids
   * that have changed since are marked with the one they had.
   */
  opened?: IdSnapshot;
  /** The project's file name, for the export. */
  projectName?: string;
  /**
   * The project as the server has it. With it the pictures and their ids are
   * listed (free ids included) and exported.
   */
  project?: DisplayProject;
  /**
   * What the server read from the firmware's sources (`GET /api/firmware`).
   * Left out, the view asks the server itself; null means there is none.
   */
  firmware?: FirmwareInfo | null;
  /**
   * What a block makes of a component, in the firmware's terms ("lights up
   * when the firmware sends r3.picc=3"); shown under the component's name.
   */
  interfaceText?: (pageIndex: number, componentIndex: number) => string | undefined;
  /** Go to a component, by page and position in the page. */
  onShowComponent?: (pageIndex: number, componentIndex: number) => void;
  onShowPage?: (pageIndex: number) => void;
  className?: string;
};

const SHOW_NON_VISUAL_KEY = "displayEditor.idMap.nonVisual";

const remembered = (key: string, fallback: boolean) => {
  try {
    const stored = localStorage.getItem(key);
    return stored === null ? fallback : stored === "1";
  } catch {
    return fallback;
  }
};

const remember = (key: string, value: boolean) => {
  try {
    localStorage.setItem(key, value ? "1" : "0");
  } catch {
    // Remembered for this visit only.
  }
};

const matches = (row: IdRow, page: IdPage, words: string[], facts?: ComponentFacts) => {
  const firmware = facts ? `${facts.touch?.touch.name ?? ""} ${facts.unnamed ? "no name" : ""} ${facts.sets.map((set) => set.command.format).join(" ")}` : "";
  const text = `${row.id} ${row.name} ${row.type} ${row.kind === "free" ? "free" : ""} ${row.reports} ${page.name} ${firmware}`.toLowerCase();
  return words.every((word) => text.includes(word));
};

/** The attributes the firmware sets on one component, each once: ".picc", ".txt". */
const setsOnce = (sets: SetFact[]) => [...new Map(sets.map((set) => [set.attribute, sets.filter((other) => other.attribute === set.attribute)])).entries()];

const TOUCH_TONE = {
  handled: "text-emerald-400",
  elsewhere: "text-emerald-400/60",
  named: "text-slate-400",
  silent: "text-amber-300",
} as const;

/** What the firmware calls a component's id and does with the component. */
const FirmwareCell = ({ facts }: { facts?: ComponentFacts }) => {
  if (!facts || (!facts.touch && !facts.unnamed && facts.sets.length === 0)) return null;
  return (
    <span className="flex min-w-0 flex-wrap items-baseline gap-x-1.5">
      {facts.touch && (
        <span
          data-firmware-touch={facts.touch.touch.name}
          data-firmware-state={facts.touch.state}
          title={touchWords(facts.touch)}
          className={cn("truncate font-mono", TOUCH_TONE[facts.touch.state])}
        >
          {facts.touch.touch.name}
          {facts.touch.state === "silent" && <span className="font-sans"> · not reported</span>}
        </span>
      )}
      {facts.unnamed && (
        <span data-firmware-unnamed title="It reports its touch, and the firmware has no name for this id." className="text-amber-300/90">
          no name
        </span>
      )}
      {setsOnce(facts.sets).map(([attribute, sets]) => (
        <span key={attribute} data-firmware-sets={attribute} title={sets.map(setWords).join("\n")} className="font-mono text-sky-300/80">
          .{attribute}
        </span>
      ))}
    </span>
  );
};

const Was = ({ was }: { was: number }) => (
  <span data-was={was} className="shrink-0 whitespace-nowrap rounded bg-amber-400/10 px-1.5 font-sans text-[11px] font-normal leading-[15px] text-amber-300">
    was {was}
  </span>
);

const arrows = (reports: IdRow["reports"]) => (reports === "press and release" ? "↓↑" : reports === "press" ? "↓" : reports === "release" ? "↑" : "");

const cell = "border-b border-slate-800/60 px-2 py-[3px] align-baseline";

const PageTable = ({
  page,
  rows,
  facts,
  interfaceText,
  onShowComponent,
  onShowPage,
}: {
  page: IdPage;
  rows: IdRow[];
  /** The firmware's side of this page; absent when there are no firmware sources. */
  facts?: PageFacts;
  interfaceText?: (componentIndex: number) => string | undefined;
  onShowComponent?: (componentIndex: number) => void;
  onShowPage?: () => void;
}) => {
  const free = page.rows.filter((row) => row.kind === "free").length;
  const count = page.rows.length - 1 - free;
  return (
    <section data-id-page={page.name} className="min-w-0 overflow-hidden rounded-lg border border-slate-800 bg-slate-950">
      <header className="flex items-baseline gap-2 border-b border-slate-800 px-2.5 py-2">
        <span data-page-id={page.id} className="font-mono text-[13px] tabular-nums text-sky-300">
          {page.id}
        </span>
        <button
          type="button"
          disabled={!onShowPage}
          className="shrink-0 rounded font-mono text-[13px] font-medium text-slate-100 outline-none enabled:hover:text-sky-300 focus-visible:ring-1 focus-visible:ring-sky-500"
          onClick={onShowPage}
        >
          {page.name}
        </button>
        {facts?.names.map((entry) => (
          <span
            key={entry.name}
            data-firmware-page={entry.name}
            title={`The firmware calls page id ${entry.value} ${entry.name} (${sourceText(entry.at)}).`}
            className="min-w-0 truncate font-mono text-xs text-emerald-400"
          >
            {entry.name}
          </span>
        ))}
        {page.was !== undefined && <Was was={page.was} />}
        {page.isNew && <Chip tone="accent">new</Chip>}
        <span className="ml-auto min-w-0 truncate text-xs text-slate-500">
          {count} component{count === 1 ? "" : "s"}
          {free > 0 ? `, ${free} free` : ""}
        </span>
      </header>
      <table className="w-full table-fixed border-separate border-spacing-0 text-left text-xs">
        <colgroup>
          <col className="w-10" />
          <col />
          <col className={facts ? "w-[24%]" : "w-[36%]"} />
          {facts && <col className="w-[34%]" />}
        </colgroup>
        <tbody>
          {rows.map((row) => {
            const note = row.kind === "component" ? interfaceText?.(row.id) : undefined;
            const border = note ? "border-b-0" : "";
            return (
            <React.Fragment key={row.id}>
            <tr
              data-id-row={row.id}
              data-id-name={row.name}
              data-id-kind={row.kind}
              tabIndex={onShowComponent && row.kind !== "free" ? 0 : undefined}
              className={cn(
                "outline-none",
                onShowComponent && row.kind !== "free" && "cursor-pointer hover:bg-slate-800/60 focus-visible:bg-slate-800/60",
                row.was !== undefined && "bg-amber-400/[0.06]"
              )}
              onClick={() => row.kind !== "free" && onShowComponent?.(row.id)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && row.kind !== "free") onShowComponent?.(row.id);
              }}
            >
              <td className={cn(cell, row.kind === "component" && border, "text-right font-mono tabular-nums", row.kind === "free" ? "text-slate-600" : "text-slate-300")}>
                {row.id}
              </td>
              {row.kind === "free" ? (
                <td colSpan={facts ? 3 : 2} className={cn(cell, "italic text-slate-600")}>
                  free id
                </td>
              ) : row.kind === "page" ? (
                <td colSpan={facts ? 3 : 2} className={cn(cell, "text-slate-500")}>
                  the page itself
                  {row.reports !== "" && <span className="ml-1.5 text-emerald-400/90">{arrows(row.reports)}</span>}
                </td>
              ) : (
                <>
                  <td className={cn(cell, border)}>
                    <span className="flex min-w-0 items-baseline gap-1.5">
                      <span className={cn("truncate font-mono", row.visual ? "text-slate-100" : "text-slate-400")}>{row.name}</span>
                      {row.was !== undefined && <Was was={row.was} />}
                      {row.isNew && (
                        <span data-new className="shrink-0 rounded bg-sky-500/15 px-1.5 font-sans text-[11px] leading-[15px] text-sky-300">
                          new
                        </span>
                      )}
                    </span>
                  </td>
                  <td className={cn(cell, border, "truncate text-slate-500")} title={row.reports ? `Reports ${row.reports} to the controller` : undefined}>
                    {row.type.toLowerCase()}
                    {row.reports !== "" && (
                      <span data-reports={row.reports} className="ml-1.5 text-emerald-400/90">
                        {arrows(row.reports)}
                      </span>
                    )}
                  </td>
                  {facts && (
                    <td data-firmware-cell className={cn(cell, border)}>
                      <FirmwareCell facts={facts.components[row.id]} />
                    </td>
                  )}
                </>
              )}
            </tr>
            {note && (
              <tr data-id-interface={row.id} className={cn(row.was !== undefined && "bg-amber-400/[0.06]")}>
                <td className={cn(cell, "pt-0")} />
                <td colSpan={facts ? 3 : 2} className={cn(cell, "pt-0 text-[11px] leading-snug text-slate-500")}>
                  {note}
                </td>
              </tr>
            )}
            </React.Fragment>
            );
          })}
        </tbody>
      </table>
      {page.gone.length > 0 && (
        <p data-id-gone className="px-2.5 py-1.5 text-xs leading-relaxed text-amber-300/90">
          No longer here: {page.gone.map((gone) => `${gone.name} (was ${gone.was})`).join(", ")}
        </p>
      )}
    </section>
  );
};

const pictureCell = "border-b border-slate-800/60 px-2 py-[3px] align-middle";

/** What a picture the editor drew is, from its file name: "lit sheet of main", "save, pressed". */
const generatedWords = (fileName: string | undefined) => {
  const named = generatedName(fileName);
  if (!named || named.page === null || named.state === null) return "drawn by the editor";
  return named.block === null ? `${named.state} sheet of ${named.page}, drawn by the editor` : `${named.block} on ${named.page}, ${named.state}, drawn by the editor`;
};

/** The pictures and their ids: free ids, what the editor drew, and the numbers the firmware sends. */
const PictureTable = ({
  rows,
  project,
  sent,
}: {
  rows: PictureRow[];
  project: DisplayProject;
  /** By picture id: the firmware commands that send that number. */
  sent?: Map<number, SetFact[]>;
}) => (
  <section data-id-pictures className="min-w-0 max-w-3xl shrink-0 overflow-hidden rounded-lg border border-slate-800 bg-slate-950">
    <table className="w-full table-fixed border-separate border-spacing-0 text-left text-xs">
      <colgroup>
        <col className="w-10" />
        <col className="w-14" />
        <col />
        <col className="w-[38%]" />
      </colgroup>
      <tbody>
        {rows.map((row) => {
          const commands = sent?.get(row.id) ?? [];
          return (
            <tr key={row.id} data-picture-row={row.id} data-picture-kind={row.free ? "free" : row.generated ? "generated" : "picture"}>
              <td className={cn(pictureCell, "text-right font-mono tabular-nums", row.free ? "text-slate-600" : "text-slate-300")}>{row.id}</td>
              <td className={cn(pictureCell, "py-1")}>
                {!row.free && project.pictures[row.id]?.available && (
                  <img
                    src={pictureUrl(project, row.id)}
                    alt=""
                    loading="lazy"
                    draggable={false}
                    className="h-6 w-11 rounded-sm border border-slate-800 bg-slate-900 object-contain"
                  />
                )}
              </td>
              {row.free ? (
                <td className={cn(pictureCell, "italic text-slate-600")}>free id</td>
              ) : (
                <td className={cn(pictureCell, "truncate")} title={row.generated ? `Drawn by the editor for a block (${row.name}).` : row.name}>
                  {row.generated ? (
                    <span data-generated className="inline-flex items-baseline gap-1 text-sky-300/90">
                      <Sparkles className="size-3 self-center" /> {generatedWords(row.name)}
                    </span>
                  ) : row.name ? (
                    <span className="font-mono text-slate-200">{row.name}</span>
                  ) : (
                    <span className="text-slate-400">picture</span>
                  )}
                  <span className="ml-2 text-slate-500">{row.size}</span>
                </td>
              )}
              <td data-firmware-cell className={cn(pictureCell, "truncate")}>
                {commands.length > 0 && (
                  <span
                    data-firmware-sends={row.id}
                    title={commands.map(setWords).join("\n")}
                    className={cn("font-mono", row.free ? "text-amber-300" : "text-emerald-400")}
                  >
                    <span className="font-sans text-slate-500">the firmware sends {row.id}: </span>
                    {[...new Set(commands.map((set) => set.command.format))].join(", ")}
                    {row.free && <span className="font-sans"> · a free id</span>}
                  </span>
                )}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  </section>
);

/** Where the firmware and the project disagree, and where to look. */
const MismatchList = ({
  facts,
  onShow,
}: {
  facts: FirmwareFacts;
  onShow?: (mismatch: Mismatch) => void;
}) => {
  const expects = facts.mismatches.filter((mismatch) => mismatch.severity === "expects");
  const notes = facts.mismatches.filter((mismatch) => mismatch.severity === "note");
  const { counts } = facts;
  const read = `${counts.pages} page id${counts.pages === 1 ? "" : "s"}, ${counts.touches} touch id${counts.touches === 1 ? "" : "s"} and ${counts.commands} command${counts.commands === 1 ? "" : "s"}`;
  const row = (mismatch: Mismatch, index: number) => {
    const reachable = onShow && mismatch.page !== undefined;
    return (
      <li
        key={`${mismatch.kind}/${index}`}
        data-mismatch={mismatch.kind}
        data-mismatch-severity={mismatch.severity}
        role={reachable ? "button" : undefined}
        tabIndex={reachable ? 0 : undefined}
        className={cn(
          "flex items-baseline gap-3 px-3 py-1.5 text-[13px] leading-snug outline-none",
          reachable && "cursor-pointer hover:bg-slate-800/60 focus-visible:bg-slate-800/60"
        )}
        onClick={() => reachable && onShow(mismatch)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && reachable) onShow(mismatch);
        }}
      >
        <span className={cn("mt-1.5 size-1.5 shrink-0 self-start rounded-full", mismatch.severity === "expects" ? "bg-amber-400" : "bg-slate-500")} />
        <span className={cn("min-w-0 flex-1", mismatch.severity === "expects" ? "text-amber-100" : "text-slate-300")}>{mismatch.text}</span>
        {mismatch.at && <span className="shrink-0 font-mono text-xs text-slate-500">{sourceText(mismatch.at)}</span>}
      </li>
    );
  };
  return (
    <section data-id-firmware data-mismatches={facts.mismatches.length} className="mt-3 max-w-3xl shrink-0 overflow-hidden rounded-lg border border-slate-800 bg-slate-950">
      <header className="flex flex-wrap items-baseline gap-x-2 gap-y-1 px-3 py-2">
        <Cpu className="size-3.5 shrink-0 self-center text-emerald-400" />
        <span className="text-[13px] font-medium text-slate-100">Firmware</span>
        <span className="min-w-0 flex-1 truncate text-xs text-slate-500" title={facts.root}>
          {read} read from {facts.root ?? "its sources"}
        </span>
        {expects.length > 0 && <Chip tone="warn">{expects.length} the project lacks</Chip>}
        {notes.length > 0 && <Chip>{notes.length} to look at</Chip>}
        {facts.mismatches.length === 0 && <Chip tone="good">all found</Chip>}
      </header>
      {facts.mismatches.length === 0 ? (
        <p className="border-t border-slate-800 px-3 py-2 text-xs leading-relaxed text-slate-500">
          Every page id, touch id, component name and picture number the firmware uses is there in the project.
        </p>
      ) : (
        <ul className="border-t border-slate-800 py-1">
          {expects.map(row)}
          {notes.map(row)}
        </ul>
      )}
      <p className="border-t border-slate-800 px-3 py-2 text-xs leading-relaxed text-slate-500">
        Beside each id below: the firmware's name for it, <span className="text-emerald-400">green</span> where a{" "}
        <code className="font-mono">case</code> acts on the touch, grey where the id is only named, and{" "}
        <span className="font-mono text-sky-300/80">.attribute</span> for what the firmware sets on the component. The
        sources are read as shapes, not as C: what is not recognised is left out.
      </p>
    </section>
  );
};

/** The export: the text, what goes into it, and the two ways out. */
const ExportDialog = ({
  pages,
  pictures,
  projectName,
  onClose,
}: {
  pages: DisplayPage[];
  pictures?: Picture[];
  projectName?: string;
  onClose: () => void;
}) => {
  const [nonVisual, setNonVisual] = React.useState(false);
  const [reportingOnly, setReportingOnly] = React.useState(false);
  const [copied, setCopied] = React.useState(false);
  const text = React.useMemo(
    () => cEnums(pages, { nonVisual, reportingOnly, projectName, pictures }),
    [pages, nonVisual, reportingOnly, projectName, pictures]
  );
  const fileName = `${(projectName ?? "nextion").replace(/\.hmi$/i, "").replace(/[^A-Za-z0-9_-]+/g, "_") || "nextion"}_ids.h`;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // Without clipboard permission: the old way, through a selection.
      const area = document.createElement("textarea");
      area.value = text;
      document.body.append(area);
      area.select();
      document.execCommand("copy");
      area.remove();
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent data-id-export className="max-w-2xl">
        <DialogTitle>Ids as C enums</DialogTitle>
        <DialogDescription asChild>
          <div className="flex min-h-0 flex-col gap-3">
            <p className="leading-relaxed">
              One enum for the pages, one per page for its components{pictures ? " and one for the pictures" : ""}, for
              the firmware that talks to the display: the text <code className="font-mono text-xs text-slate-300">hmi ids --format c</code>{" "}
              prints. Component names carry their page's name, because all enumerators share one namespace in C. Free
              ids and the page's own component (always 0) are left out.
            </p>
            <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-[13px] text-slate-300">
              <label className="flex items-center gap-2">
                <Toggle checked={nonVisual} ariaLabel="Include timers and variables" onChange={setNonVisual} />
                Include timers and variables
              </label>
              <label className="flex items-center gap-2">
                <Toggle checked={reportingOnly} ariaLabel="Only components that report touches" onChange={setReportingOnly} />
                Only components that report touches
              </label>
            </div>
            <pre
              data-id-export-text
              className="max-h-[46vh] min-h-32 overflow-auto rounded-md border border-slate-800 bg-slate-950 p-3 font-mono text-xs leading-[18px] text-slate-200"
            >
              {text}
            </pre>
          </div>
        </DialogDescription>
        <div className="flex items-center justify-end gap-2">
          <span className="mr-auto font-mono text-xs text-slate-500">{fileName}</span>
          <Btn data-action="download-ids" className="h-8 px-3 text-[13px]" onClick={() => downloadFile(new Blob([text], { type: "text/x-c" }), fileName)}>
            <Download /> Download
          </Btn>
          <Btn data-action="copy-ids" tone="primary" className="h-8 px-3 text-[13px]" onClick={copy}>
            {copied ? <Check /> : <Copy />} {copied ? "Copied" : "Copy"}
          </Btn>
        </div>
      </DialogContent>
    </Dialog>
  );
};

/**
 * Every page, component and picture id of the project, to read off for the
 * firmware that talks to the display: a table per page and one for the
 * pictures, free ids included, the ids that changed since the file was
 * opened marked, what the firmware calls each id and does with it, where the
 * two disagree, and an export as C enums.
 */
export const IdMap = ({ pages, opened, projectName, project, firmware, interfaceText, onShowComponent, onShowPage, className }: Props) => {
  const [filter, setFilter] = React.useState("");
  const [nonVisual, setNonVisual] = React.useState(() => remembered(SHOW_NON_VISUAL_KEY, true));
  const [exporting, setExporting] = React.useState(false);
  const listed = React.useMemo(() => idPages(pages, opened), [pages, opened]);
  const pictures = project?.pictures;
  const pictureRows = React.useMemo(() => (pictures ? idPictures(pictures) : []), [pictures]);
  const { info } = useFirmware(firmware);
  const facts = React.useMemo(() => firmwareFacts(pages, pictures, info), [pages, pictures, info]);
  const changed = changedIds(listed);
  const words = filter.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = listed
    .map((page) => ({
      page,
      rows: page.rows.filter(
        (row) =>
          (nonVisual || row.visual || row.kind === "free" || row.was !== undefined) &&
          (words.length === 0 || (row.kind !== "page" && matches(row, page, words, facts?.pages[page.id]?.components[row.id])))
      ),
    }))
    .filter(({ rows }) => words.length === 0 || rows.length > 0);
  const shownPictures = pictureRows.filter((row) => {
    if (words.length === 0) return true;
    const sent = facts?.pictures.get(row.id) ?? [];
    const text = `${row.id} ${row.name ?? ""} ${row.size} picture ${row.free ? "free" : ""} ${row.generated ? "drawn by the editor generated" : ""} ${sent.map((set) => set.command.format).join(" ")}`.toLowerCase();
    return words.every((word) => text.includes(word));
  });
  const freePictures = pictureRows.filter((row) => row.free).length;

  return (
    <section
      data-view="ids"
      data-firmware={facts ? "read" : "none"}
      className={cn("flex min-h-0 flex-1 flex-col overflow-y-auto rounded-lg border border-slate-800 bg-slate-900 p-5", className)}
    >
      <header className="max-w-3xl">
        <h1 className="text-base font-semibold text-slate-50">Ids</h1>
        <p className="mt-1 text-[13px] leading-relaxed text-slate-400">
          The display knows pages and components by number, and the number is the position: page ids follow the order
          of the pages, component ids the order within a page. A touch is reported as page id and component id, so
          firmware that listens for touches uses exactly these numbers.{" "}
          <span className="text-emerald-400/90">↓</span> and <span className="text-emerald-400/90">↑</span> mark
          components whose press or release the display reports by itself.
          {pictures ? " A picture's id is its position among the pictures; code and firmware write it as a plain number." : ""}
        </p>
      </header>

      {opened && (
        <p
          data-id-changes-summary={changed}
          className={cn(
            "mt-3 max-w-3xl rounded-md border px-3 py-2 text-[13px] leading-relaxed",
            changed > 0 ? "border-amber-400/30 bg-amber-400/10 text-amber-200" : "border-slate-800 bg-slate-950 text-slate-400"
          )}
        >
          {changed > 0
            ? `${changed} id${changed === 1 ? " is" : "s are"} not what ${changed === 1 ? "it was" : "they were"} when the file was opened. Firmware that uses the old ${changed === 1 ? "number" : "numbers"} has to follow.`
            : "Every page and component id is what it was when the file was opened."}
        </p>
      )}

      {facts && (
        <MismatchList
          facts={facts}
          onShow={
            onShowComponent &&
            ((mismatch) => {
              if (mismatch.page === undefined) return;
              if (mismatch.component !== undefined && mismatch.component > 0) onShowComponent(mismatch.page, mismatch.component);
              else if (onShowPage) onShowPage(mismatch.page);
            })
          }
        />
      )}

      <div className="mb-3 mt-5 flex flex-wrap items-center gap-3">
        <Heading>Pages ({pages.length})</Heading>
        <span className="h-px min-w-4 flex-1 bg-slate-800" />
        <label className="flex items-center gap-2 text-xs text-slate-400">
          <Toggle
            checked={nonVisual}
            ariaLabel="Show timers and variables"
            onChange={(next) => {
              setNonVisual(next);
              remember(SHOW_NON_VISUAL_KEY, next);
            }}
          />
          Timers and variables
        </label>
        <span className="relative">
          <Search className="pointer-events-none absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-slate-500" />
          <TextField
            data-id-filter
            aria-label="Filter ids"
            className={cn("pl-7", facts ? "w-72" : "w-56")}
            placeholder={facts ? "Filter by name, type, id or firmware name" : "Filter by name, type or id"}
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
          />
        </span>
        <Btn data-action="export-ids" onClick={() => setExporting(true)}>
          <FileCode2 /> Export as C enums
        </Btn>
      </div>

      {shown.length === 0 ? (
        <p className="text-xs text-slate-500">{shownPictures.length > 0 ? "No page or component" : "Nothing"} matches “{filter}”.</p>
      ) : (
        <div className={cn("grid items-start gap-3", facts ? "grid-cols-[repeat(auto-fill,minmax(330px,1fr))]" : "grid-cols-[repeat(auto-fill,minmax(250px,1fr))]")}>
          {shown.map(({ page, rows }) => (
            <PageTable
              key={page.id}
              page={page}
              rows={rows}
              facts={facts?.pages[page.id]}
              interfaceText={interfaceText && ((index) => interfaceText(page.id, index))}
              onShowPage={onShowPage && (() => onShowPage(page.id))}
              onShowComponent={onShowComponent && ((index) => (index === 0 && onShowPage ? onShowPage(page.id) : onShowComponent(page.id, index)))}
            />
          ))}
        </div>
      )}

      {project && pictures && (
        <>
          <div className="mb-3 mt-7 flex items-center gap-3">
            <Heading>
              Pictures ({pictureRows.length - freePictures}
              {freePictures > 0 ? ` · ${freePictures} free id${freePictures === 1 ? "" : "s"}` : ""})
            </Heading>
            <span className="h-px min-w-4 flex-1 bg-slate-800" />
          </div>
          {pictureRows.length === 0 ? (
            <p className="text-xs text-slate-500">This project has no pictures.</p>
          ) : shownPictures.length === 0 ? (
            <p className="text-xs text-slate-500">No picture matches “{filter}”.</p>
          ) : (
            <PictureTable rows={shownPictures} project={project} sent={facts?.pictures} />
          )}
          <p className="mt-2 max-w-3xl text-xs leading-relaxed text-slate-500">
            {freePictures > 0 ? "A free id is what a deleted picture leaves, so that the others stay where they are. " : ""}
            Pictures are added, replaced and deleted under Pictures and fonts.
          </p>
        </>
      )}

      {exporting && <ExportDialog pages={pages} pictures={pictures} projectName={projectName} onClose={() => setExporting(false)} />}
    </section>
  );
};
