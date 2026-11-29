import React from "react";
import { ImageOff, ImagePlus, Plus, Replace, Sparkles, Trash2, Type, Wand2 } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import {
  addFont,
  ApiError,
  compactPictures,
  deleteFont,
  deletePicture,
  DisplayProject,
  Font,
  Picture,
  PictureIdChange,
  pictureUrl,
  putPicture,
  ServerStatus,
} from "../api";
import { Btn, Heading, TextField } from "../code/ui";
import { Doc } from "../document";
import { useFirmware } from "../flow/useFirmware";
import { invalidateFonts } from "../fonts/fontStore";
import { FontGenerator } from "../fonts/generate";
import { CompactDialog } from "./CompactDialog";
import { decodePictureFile, fileBase64, isPictureFile, PICTURE_ACCEPT, toBase64 } from "./decodePicture";
import { DeleteDialog } from "./DeleteDialog";
import { FontSample } from "./FontSample";
import { GeneratedOwner, generatedOwners, isFreePicture } from "./generated";
import { AttributeRows, CodeRows, FirmwareRows, IconButton, Notice, NoticeStrip, RowBox, ShowComponent } from "./parts";
import { CHECKER, isUsed, plural, usageText } from "./text";
import { FirmwarePictureUse, firmwarePictureUses, ResourceKind, usageOf, usageOfId, UsageOfOne } from "./usage";

/** What a call to the server did, for whoever holds the project. */
export type AssetChange = {
  kind: ResourceKind;
  /** "compacted": the free picture ids were taken out (`id` is then the first id that moved). */
  action: "added" | "replaced" | "deleted" | "compacted";
  id: number;
  /**
   * True when ids moved and the server rewrote the attributes that named
   * them, so the pages of the returned project differ from the document:
   * after deleting a font, after compacting the pictures, and after deleting
   * a picture on a server without stable picture ids. Take the returned
   * project as the document then. False after deleting a picture on a server
   * that keeps picture ids: nothing in the pages changed.
   */
  renumbered: boolean;
  warnings: string[];
  /**
   * After "compacted": the pictures whose id moved, as the server answered
   * them. What blocks remember about pictures is in comment lines the server
   * does not rewrite; the holder of the document makes them follow
   * (`renumberPictures` in blocks/renumber.ts).
   */
  moves?: PictureIdChange[];
};

type Props = {
  project: DisplayProject;
  /**
   * The document as it is in the editor, unsaved edits included. Who uses
   * what is counted from it.
   */
  doc: Doc;
  /**
   * What the server can do: `pictures`, `fonts` (changing them), `fontAtlas`
   * (drawing the samples), `stablePictureIds` (a deleted picture leaves a
   * free id and nothing moves; without it later pictures move down).
   */
  status: Pick<ServerStatus, "pictures" | "fonts" | "fontAtlas" | "stablePictureIds">;
  /** The document has unsaved edits. What renumbers then waits, because it changes the saved pages. */
  dirty?: boolean;
  /**
   * Called after every change with the project as the server now has it.
   * The change is already made there, at once and outside undo.
   */
  onProjectChanged: (project: DisplayProject, change: AssetChange) => void;
  /** Go to a component that uses a picture or font. */
  onShowComponent?: ShowComponent;
  className?: string;
};

const DEFAULT_SAMPLE = "Hamburg 0123456789 äöü";
const SAMPLE_KEY = "displayEditor.fontSample";
const REUSE_FREE_KEY = "displayEditor.assets.reuseFree";

const remembered = (key: string) => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};

const remember = (key: string, value: string) => {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Remembered for this visit only.
  }
};

const errorText = (error: unknown) =>
  error instanceof ApiError && error.status === 410
    ? "The server no longer has this project open (it was restarted). Save or reopen the file, then try again."
    : error instanceof Error
      ? error.message
      : String(error);

const sizeOf = (picture: Picture) =>
  picture.width && picture.height ? `${picture.width} × ${picture.height}` : "size unknown";

const fontMeta = (font: Font) =>
  [
    font.height ? `${font.height} px` : null,
    font.encoding || null,
    font.glyphs !== undefined ? plural(font.glyphs, "glyph") : null,
  ]
    .filter(Boolean)
    .join(" · ");

const PictureImage = ({ project, picture, className }: { project: DisplayProject; picture: Picture; className?: string }) =>
  picture.available ? (
    <img
      src={pictureUrl(project, picture.id)}
      alt={`Picture ${picture.id}`}
      draggable={false}
      className={cn("max-h-full max-w-full object-contain", className)}
    />
  ) : (
    <span className="flex flex-col items-center gap-1 text-xs text-slate-500">
      <ImageOff className="size-5" /> source not in the file
    </span>
  );

/** Everything that uses one picture or font, each a way to get there. */
const Uses = ({
  usage,
  kind,
  firmware = [],
  onShow,
}: {
  usage: UsageOfOne;
  kind: ResourceKind;
  /** Lines of the firmware that send this picture's id. */
  firmware?: FirmwarePictureUse[];
  onShow?: ShowComponent;
}) => (
  <div className="flex flex-col gap-3">
    {!isUsed(usage) && firmware.length === 0 && <p className="text-xs text-slate-500">Nothing uses it.</p>}
    {usage.shown.length > 0 && (
      <div>
        <Heading className="mb-1.5">
          {kind === "picture" ? "Shown by" : "Used by"} {plural(usage.shown.length, "component")}
        </Heading>
        <RowBox className="max-h-52">
          <AttributeRows uses={usage.shown} onShow={onShow} />
        </RowBox>
      </div>
    )}
    {usage.held.length > 0 && (
      <div>
        <Heading className="mb-1.5">Kept without being shown</Heading>
        <RowBox>
          <AttributeRows uses={usage.held} onShow={onShow} />
        </RowBox>
        <p className="mt-1 text-xs leading-relaxed text-slate-500">
          These hold its id, but their fill is set to something else.
        </p>
      </div>
    )}
    {usage.code.length > 0 && (
      <div>
        <Heading className="mb-1.5">Named in code</Heading>
        <RowBox>
          <CodeRows uses={usage.code} />
        </RowBox>
      </div>
    )}
    {firmware.length > 0 && (
      <div data-firmware-uses>
        <Heading className="mb-1.5">Sent by the firmware</Heading>
        <RowBox>
          <FirmwareRows uses={firmware} />
        </RowBox>
        <p className="mt-1 text-xs leading-relaxed text-slate-500">
          The controller writes this id as a plain number, so the picture has to stay at it.
        </p>
      </div>
    )}
  </div>
);

/** "the lit sheet of page main: …" shortened for a tile: what stands before the colon. */
const shortOwner = (owner: GeneratedOwner) => owner.words.split(":")[0];

/** One line on who still names a free id. */
const staleText = (usage: UsageOfOne, sent: number) => {
  const parts: string[] = [];
  const attributes = usage.shown.length + usage.held.length;
  if (attributes > 0) parts.push(plural(attributes, "component"));
  if (usage.code.length > 0) parts.push(plural(usage.code.length, "code line"));
  if (sent > 0) parts.push("the firmware");
  return parts.length > 0 ? `still named by ${parts.join(" · ")}` : "nothing names it";
};

type Target = { kind: ResourceKind; id: number };

/**
 * The project's pictures and fonts: what there is, who uses each, and adding,
 * replacing and deleting. Components, code and the firmware name them by id,
 * and an id is the position in these lists. A deleted picture leaves its id
 * free (shown as a free slot that can be filled), so no other picture moves
 * unless the gaps are closed on request; pictures the editor drew for blocks
 * are marked as such; fonts can be made here from a typeface.
 *
 * Every change is made to the server's working copy at once and is not part
 * of the editor's undo; `onProjectChanged` hands back the project as it then
 * is.
 */
export const AssetsManager = ({ project, doc, status, dirty = false, onProjectChanged, onShowComponent, className }: Props) => {
  const [busy, setBusy] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<Notice | null>(null);
  const [detail, setDetail] = React.useState<Target | null>(null);
  const [deleting, setDeleting] = React.useState<Target | null>(null);
  const [dropping, setDropping] = React.useState(false);
  const [compacting, setCompacting] = React.useState(false);
  const [makingFont, setMakingFont] = React.useState(false);
  // A picture the editor drew, about to be replaced by hand: asked about first.
  const [replacingGenerated, setReplacingGenerated] = React.useState<number | null>(null);
  const [reuseFree, setReuseFree] = React.useState(() => remembered(REUSE_FREE_KEY) === "1");
  const [sample, setSample] = React.useState(() => remembered(SAMPLE_KEY) ?? DEFAULT_SAMPLE);
  const pictureInput = React.useRef<HTMLInputElement>(null);
  const fontInput = React.useRef<HTMLInputElement>(null);
  // The picture the next chosen file replaces; null to add.
  const replacing = React.useRef<number | null>(null);

  const pictureUsage = React.useMemo(() => usageOf(doc, "picture"), [doc]);
  const fontUsage = React.useMemo(() => usageOf(doc, "font"), [doc]);
  const { session } = project;
  const canPictures = status.pictures === true;
  const canFonts = status.fonts === true;
  // A deleted picture leaves a free id and nothing moves. Without it (an
  // older server) later pictures move down, as fonts always do.
  const stable = status.stablePictureIds === true;
  const firmware = useFirmware();
  const sentByFirmware = React.useMemo(() => firmwarePictureUses(firmware.info), [firmware.info]);
  const owners = React.useMemo(() => generatedOwners(doc.pages, project.pictures), [doc.pages, project.pictures]);
  const freeIds = project.pictures.filter(isFreePicture).map((picture) => picture.id);
  const pictureCount = project.pictures.length - freeIds.length;

  const changeSample = (text: string) => {
    setSample(text);
    remember(SAMPLE_KEY, text);
  };

  /** Runs one call to the server; false if it failed (the notice says why). */
  const perform = async (what: string, run: () => Promise<Notice>) => {
    setBusy(what);
    try {
      setNotice(await run());
      return true;
    } catch (error) {
      setNotice({ tone: "bad", text: `${what}: ${errorText(error)}` });
      return false;
    } finally {
      setBusy(null);
    }
  };

  const putPictures = async (files: File[], replaceId: number | null) => {
    const usable = files.filter(isPictureFile);
    if (usable.length === 0) {
      setNotice({ tone: "bad", text: "Pictures are PNG, JPEG, BMP or GIF files." });
      return;
    }
    const before = replaceId === null ? undefined : project.pictures.find((p) => p.id === replaceId);
    const filling = before !== undefined && isFreePicture(before);
    for (const file of replaceId === null ? usable : usable.slice(0, 1)) {
      const what = replaceId === null ? `Adding ${file.name}` : filling ? `Putting ${file.name} into id ${replaceId}` : `Replacing picture ${replaceId}`;
      const ok = await perform(what, async () => {
        const decoded = await decodePictureFile(file);
        // On request a new picture takes the lowest free id instead of a new highest one.
        const intoFree = replaceId === null && reuseFree && stable && freeIds.length > 0;
        const answer = await putPicture(session, { id: replaceId, ...(intoFree ? { reuseFree: true } : {}), ...decoded });
        const id = answer.id ?? replaceId ?? answer.project.pictures.length - 1;
        onProjectChanged(answer.project, {
          kind: "picture",
          action: replaceId === null ? "added" : "replaced",
          id,
          renumbered: false,
          warnings: [],
        });
        const size = `${decoded.width} × ${decoded.height}`;
        const resized = before && !filling && (before.width !== decoded.width || before.height !== decoded.height);
        const tookFree = replaceId === null && freeIds.includes(id);
        return {
          tone: "good",
          text:
            replaceId === null
              ? `Added ${file.name} as picture ${id} (${size})${tookFree ? `, in the id that was free` : ""}.`
              : filling
                ? `Picture ${id} is ${file.name} now (${size}). The id was free; no other picture moved.`
                : `Picture ${id} is now ${file.name} (${size}${resized ? `; it was ${sizeOf(before)}` : ""}).`,
        };
      });
      if (!ok) break;
    }
  };

  const addFonts = async (files: File[]) => {
    for (const file of files) {
      if (!/\.zi$/i.test(file.name)) {
        setNotice({
          tone: "bad",
          text: `${file.name} is not a .zi file. A display font is a .zi: make one here from a typeface ("Make a font"), or with Nextion Editor's font generator.`,
        });
        return;
      }
      const ok = await perform(`Adding ${file.name}`, async () => {
        const answer = await addFont(session, file.name, await fileBase64(file));
        invalidateFonts(session);
        const id = answer.id ?? answer.project.fonts.length - 1;
        onProjectChanged(answer.project, { kind: "font", action: "added", id, renumbered: false, warnings: [] });
        const added = answer.project.fonts.find((f) => f.id === id);
        return { tone: "good", text: `Added ${added?.name ?? file.name} as font ${id}.` };
      });
      if (!ok) break;
    }
  };

  /** Adds a font made here (fonts/generate); the generator shows a rejection itself. */
  const addGeneratedFont = async ({ fileName, bytes }: { fileName: string; bytes: Uint8Array }) => {
    const answer = await addFont(session, fileName, toBase64(bytes));
    invalidateFonts(session);
    const id = answer.id ?? answer.project.fonts.length - 1;
    onProjectChanged(answer.project, { kind: "font", action: "added", id, renumbered: false, warnings: [] });
    const added = answer.project.fonts.find((f) => f.id === id);
    setMakingFont(false);
    setNotice({ tone: "good", text: `Made ${added?.name ?? fileName} and added it as font ${id}. Give a text component this font to use it.` });
  };

  /** Deletes; the dialog that asked shows a refusal itself. */
  const remove = async ({ kind, id }: Target, force: boolean) => {
    const answer = await (kind === "picture" ? deletePicture : deleteFont)(session, id, force);
    if (kind === "font") invalidateFonts(session);
    const warnings = answer.warnings ?? [];
    const keptIds = kind === "picture" && stable;
    setDeleting(null);
    setDetail(null);
    onProjectChanged(answer.project, { kind, action: "deleted", id, renumbered: !keptIds, warnings });
    const count = (kind === "picture" ? answer.project.pictures : answer.project.fonts).length;
    setNotice({
      tone: "good",
      text:
        `Deleted ${kind} ${id}.` +
        (keptIds
          ? id < count
            ? ` Id ${id} is free now; every other picture kept its id.`
            : " It was the last one, so no id is left free and no other picture moved."
          : id < count
            ? ` The ${kind}s after it moved down one id (${id + 1} is now ${id}, and so on).`
            : "") +
        (warnings.length > 0 ? " Left for you to put right:" : ""),
      details: warnings,
    });
  };

  /**
   * Closes the gaps in the picture ids. Without `allow` the server refuses
   * with the list of what would move (the dialog shows it); if it has nothing
   * to move it just answers, and there is nothing to ask.
   */
  const compact = async (allow: boolean) => {
    const answer = await compactPictures(session, allow);
    const moved = answer.idChanges ?? [];
    const warnings = answer.warnings ?? [];
    setCompacting(false);
    if (moved.length > 0 || warnings.length > 0 || answer.project.pictures.length !== project.pictures.length) {
      onProjectChanged(answer.project, { kind: "picture", action: "compacted", id: moved[0]?.from ?? 0, renumbered: true, warnings, moves: moved });
    }
    setNotice({
      tone: moved.length > 0 ? "good" : "plain",
      text:
        moved.length > 0
          ? `Closed the gaps: ${moved.map((move) => `picture ${move.from} is now ${move.to}`).join(", ")}.` +
            (warnings.length > 0 ? " Left for you to put right:" : "")
          : "No picture id was free, so nothing moved.",
      details: warnings,
    });
  };

  const choosePictures = (replaceId: number | null) => {
    replacing.current = replaceId;
    pictureInput.current?.click();
  };

  /** Replace by hand; a picture the editor drew is asked about first. */
  const replacePicture = (id: number) => {
    if (owners.has(id)) setReplacingGenerated(id);
    else choosePictures(id);
  };

  const onDrop = (event: React.DragEvent) => {
    if (!event.dataTransfer.types.includes("Files")) return;
    event.preventDefault();
    event.stopPropagation();
    setDropping(false);
    const files = Array.from(event.dataTransfer.files);
    const fonts = files.filter((file) => /\.zi$/i.test(file.name));
    const pictures = files.filter(isPictureFile);
    if (fonts.length + pictures.length === 0) {
      setNotice({ tone: "bad", text: "Drop PNG, JPEG, BMP or GIF pictures, or .zi fonts, here." });
      return;
    }
    void (async () => {
      if (pictures.length > 0 && canPictures) await putPictures(pictures, null);
      if (fonts.length > 0 && canFonts) await addFonts(fonts);
    })();
  };

  const detailPicture = detail?.kind === "picture" ? project.pictures.find((p) => p.id === detail.id) : undefined;
  const detailFont = detail?.kind === "font" ? project.fonts.find((f) => f.id === detail.id) : undefined;
  const deletingPicture = deleting?.kind === "picture" ? project.pictures.find((p) => p.id === deleting.id) : undefined;
  const deletingFont = deleting?.kind === "font" ? project.fonts.find((f) => f.id === deleting.id) : undefined;
  const readOnly = [!canPictures && "pictures", !canFonts && "fonts"].filter(Boolean).join(" or ");

  return (
    <section
      data-view="assets"
      data-assets-busy={busy ? "true" : "false"}
      className={cn(
        "relative flex min-h-0 flex-1 flex-col overflow-y-auto rounded-lg border border-slate-800 bg-slate-900 p-5",
        className
      )}
      onDragOver={(event) => {
        if (!event.dataTransfer.types.includes("Files") || !(canPictures || canFonts)) return;
        event.preventDefault();
        event.stopPropagation();
        setDropping(true);
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDropping(false);
      }}
      onDrop={onDrop}
    >
      <header className="max-w-3xl">
        <h1 className="text-base font-semibold text-slate-50">Pictures and fonts</h1>
        <p className="mt-1 text-[13px] leading-relaxed text-slate-400">
          Components and code name these by id (<code className="font-mono text-xs text-slate-300">b0.pic=2</code>,{" "}
          <code className="font-mono text-xs text-slate-300">t0.font=7</code>), and the id is the position in the list
          below. Adding puts a new one at the end.{" "}
          {stable ? (
            <span data-note="assets-ids">
              Deleting a picture leaves its id free, so every other picture keeps its id. Deleting a font moves every
              later font down.
            </span>
          ) : (
            <span data-note="assets-ids">Deleting moves every later one down.</span>
          )}
        </p>
        <p data-note="assets-immediate" className="mt-2 text-[13px] leading-relaxed text-slate-400">
          <span className="text-slate-200">Changes here are made to the project right away and are not part of undo.</span>{" "}
          They reach your file with the next save.
        </p>
        {readOnly !== "" && (
          <p data-note="assets-read-only" className="mt-2 text-xs leading-relaxed text-slate-500">
            This hmi-server can't add, replace or delete {readOnly} yet, so they are shown as they are in the file.
          </p>
        )}
      </header>

      {notice && <NoticeStrip notice={notice} onClose={() => setNotice(null)} />}

      {/* ---- pictures ---- */}
      <div className="mb-2.5 mt-6 flex items-center gap-3">
        <Heading>
          Pictures ({pictureCount}
          {freeIds.length > 0 ? ` · ${plural(freeIds.length, "free id")}` : ""})
        </Heading>
        <span className="h-px flex-1 bg-slate-800" />
        {busy && <span className="text-xs text-slate-400">{busy}…</span>}
        {canPictures && stable && freeIds.length > 0 && (
          <>
            <Btn data-action="compact-pictures" tone="quiet" disabled={busy !== null} onClick={() => setCompacting(true)}>
              Close the gaps…
            </Btn>
            <label
              className="flex cursor-pointer items-center gap-1.5 text-xs text-slate-400"
              title={`A new picture then takes the lowest free id (${freeIds[0]}) instead of a new highest one.`}
            >
              <input
                type="checkbox"
                data-action="reuse-free"
                className="size-3.5 accent-sky-500"
                checked={reuseFree}
                onChange={(event) => {
                  setReuseFree(event.target.checked);
                  remember(REUSE_FREE_KEY, event.target.checked ? "1" : "0");
                }}
              />
              New pictures take free ids
            </label>
          </>
        )}
        {canPictures && (
          <Btn data-action="add-picture" disabled={busy !== null} onClick={() => choosePictures(null)}>
            <Plus /> Add picture
          </Btn>
        )}
      </div>
      <ul className="grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-3">
        {project.pictures.map((picture) => {
          const usage = usageOfId(pictureUsage, picture.id);
          const sent = sentByFirmware.filter((use) => use.id === picture.id);
          if (isFreePicture(picture)) {
            return (
              <li
                key={`${picture.id}:${picture.entry}`}
                data-picture={picture.id}
                data-picture-free
                className="flex flex-col overflow-hidden rounded-lg border border-dashed border-slate-700 bg-slate-950/40"
              >
                <div className="flex aspect-[16/9] w-full flex-col items-center justify-center gap-1.5 px-4 text-center">
                  <p className="text-[13px] font-medium text-slate-300">
                    Free id <span className="font-mono">{picture.id}</span>
                  </p>
                  <p className="text-xs leading-snug text-slate-500">
                    Its picture was deleted. The id is kept, so the pictures after it stay where they are.
                  </p>
                  {canPictures && (
                    <Btn data-action="fill-picture" className="mt-1" disabled={busy !== null} onClick={() => choosePictures(picture.id)}>
                      <ImagePlus /> Put a picture here
                    </Btn>
                  )}
                </div>
                <p
                  data-usage
                  className={cn(
                    "border-t border-dashed border-slate-700 px-2.5 py-1.5 text-xs leading-snug",
                    isUsed(usage) || sent.length > 0 ? "text-amber-300/90" : "text-slate-500"
                  )}
                  title={isUsed(usage) || sent.length > 0 ? "What names this number shows nothing (one transparent pixel) until a picture is put here." : undefined}
                >
                  {staleText(usage, sent.length)}
                </p>
              </li>
            );
          }
          const owner = owners.get(picture.id);
          const usageLine = `${usageText(usage, "shown")}${sent.length > 0 ? " · sent by the firmware" : ""}`;
          return (
            <li
              key={`${picture.id}:${picture.entry}`}
              data-picture={picture.id}
              data-picture-size={`${picture.width}x${picture.height}`}
              data-picture-generated={owner ? (owner.remembered ? "used" : "left") : undefined}
              className="overflow-hidden rounded-lg border border-slate-800 bg-slate-950"
            >
              <button
                type="button"
                aria-label={`Look at picture ${picture.id}`}
                className="relative flex aspect-[16/9] w-full items-center justify-center outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-sky-500"
                style={CHECKER}
                onClick={() => setDetail({ kind: "picture", id: picture.id })}
              >
                <PictureImage project={project} picture={picture} />
                {owner && (
                  <span className="absolute left-1.5 top-1.5 flex items-center gap-1 rounded bg-slate-950/85 px-1.5 py-0.5 text-[11px] text-sky-300">
                    <Sparkles className="size-3" /> drawn by the editor
                  </span>
                )}
              </button>
              <div className="flex items-start gap-1 border-t border-slate-800 py-1.5 pl-2.5 pr-1.5">
                <div className="min-w-0 flex-1">
                  <p className="flex items-baseline gap-2 text-[13px] font-medium text-slate-100">
                    <span>
                      Picture <span className="font-mono">{picture.id}</span>
                    </span>
                    <span className="truncate text-xs font-normal text-slate-500">
                      {sizeOf(picture)}
                      {picture.extension ? ` ${picture.extension}` : ""}
                    </span>
                  </p>
                  {owner ? (
                    <p data-generated-owner className="truncate text-xs text-sky-300/90" title={`The editor drew it: ${owner.words}.`}>
                      {shortOwner(owner)}
                      {owner.remembered ? "" : " · no block uses it now"}
                    </p>
                  ) : (
                    picture.fileName && (
                      <p data-picture-file className="truncate font-mono text-[11px] leading-4 text-slate-500" title={picture.fileName}>
                        {picture.fileName}
                      </p>
                    )
                  )}
                  <p data-usage className={cn("text-xs leading-snug", isUsed(usage) || sent.length > 0 ? "text-slate-400" : "text-slate-500")}>
                    {usageLine}
                  </p>
                </div>
                {canPictures && (
                  <>
                    <IconButton label="Replace with another file" data-action="replace-picture" disabled={busy !== null} onClick={() => replacePicture(picture.id)}>
                      <Replace />
                    </IconButton>
                    <IconButton label="Delete" danger data-action="delete-picture" disabled={busy !== null} onClick={() => setDeleting({ kind: "picture", id: picture.id })}>
                      <Trash2 />
                    </IconButton>
                  </>
                )}
              </div>
            </li>
          );
        })}
        {canPictures && (
          <li>
            <button
              type="button"
              data-action="add-picture-tile"
              disabled={busy !== null}
              className="flex h-full min-h-[140px] w-full flex-col items-center justify-center gap-1.5 rounded-lg border border-dashed border-slate-700 text-slate-500 outline-none transition-colors hover:border-slate-500 hover:text-slate-300 focus-visible:border-sky-500 disabled:pointer-events-none disabled:opacity-40"
              onClick={() => choosePictures(null)}
            >
              <ImagePlus className="size-5" />
              <span className="text-[13px]">Add a picture</span>
              <span className="text-xs text-slate-500">or drop PNG, JPEG, BMP or GIF files here</span>
            </button>
          </li>
        )}
      </ul>
      {project.pictures.length === 0 && !canPictures && <p className="text-xs text-slate-500">This project has no pictures.</p>}
      {reuseFree && stable && freeIds.length > 0 && canPictures && (
        <p data-note="reuse-free" className="mt-2 text-xs text-slate-500">
          The next picture you add or drop here takes free id {freeIds[0]}, not a new id at the end.
        </p>
      )}

      {/* ---- fonts ---- */}
      <div className="mb-1.5 mt-8 flex items-center gap-3">
        <Heading>Fonts ({project.fonts.length})</Heading>
        <span className="h-px flex-1 bg-slate-800" />
        <label className="flex items-center gap-2 text-xs text-slate-400">
          Sample
          <TextField
            data-font-sample-text
            aria-label="Sample text"
            className="w-64"
            value={sample}
            placeholder={DEFAULT_SAMPLE}
            onChange={(event) => changeSample(event.target.value)}
          />
        </label>
        {canFonts && (
          <>
            <Btn data-action="make-font" disabled={busy !== null} onClick={() => setMakingFont(true)}>
              <Wand2 /> Make a font
            </Btn>
            <Btn data-action="add-font" disabled={busy !== null} onClick={() => fontInput.current?.click()}>
              <Plus /> Add font
            </Btn>
          </>
        )}
      </div>
      <p data-note="fonts" className="mb-2.5 max-w-3xl text-xs leading-relaxed text-slate-500">
        A display font is a .zi file: one size of one typeface, with a chosen set of characters.{" "}
        {canFonts
          ? "Make one here from a typeface on this computer or a font file (Make a font), or add a .zi made elsewhere, such as with Nextion Editor's font generator (Add font). "
          : ""}
        The samples are drawn with each font's own glyphs, pixel for pixel as the display draws them; a character the
        font lacks leaves a gap.
      </p>
      {project.fonts.length === 0 ? (
        <p className="text-xs text-slate-500">This project has no fonts{canFonts ? "; text needs at least one." : "."}</p>
      ) : (
        <ul className="flex shrink-0 flex-col overflow-hidden rounded-lg border border-slate-800 bg-slate-950">
          {project.fonts.map((font, index) => {
            const usage = usageOfId(fontUsage, font.id);
            return (
              <li
                key={`${font.id}:${font.entry}`}
                data-font={font.id}
                data-font-name={font.name}
                className={cn("grid grid-cols-[2.25rem_minmax(9rem,14rem)_minmax(0,1fr)_auto] items-center gap-x-3 px-2.5 py-2", index > 0 && "border-t border-slate-800")}
              >
                <span className="text-right font-mono text-[13px] tabular-nums text-slate-400">{font.id}</span>
                <button
                  type="button"
                  className="min-w-0 rounded text-left outline-none focus-visible:ring-1 focus-visible:ring-sky-500"
                  onClick={() => setDetail({ kind: "font", id: font.id })}
                >
                  <span className="block truncate text-[13px] font-medium text-slate-100">{font.name}</span>
                  <span className="block truncate text-xs text-slate-500">{fontMeta(font)}</span>
                  <span data-usage className={cn("block truncate text-xs", isUsed(usage) ? "text-slate-400" : "text-slate-500")}>
                    {usageText(usage, "used")}
                  </span>
                </button>
                <FontSample session={session} font={font} text={sample || DEFAULT_SAMPLE} enabled={status.fontAtlas === true} />
                {canFonts ? (
                  <IconButton label="Delete" danger data-action="delete-font" disabled={busy !== null} onClick={() => setDeleting({ kind: "font", id: font.id })}>
                    <Trash2 />
                  </IconButton>
                ) : (
                  <span />
                )}
              </li>
            );
          })}
        </ul>
      )}

      <input
        ref={pictureInput}
        data-input="picture"
        type="file"
        accept={PICTURE_ACCEPT}
        multiple
        hidden
        onChange={(event) => {
          const files = Array.from(event.target.files ?? []);
          event.target.value = "";
          if (files.length > 0) void putPictures(files, replacing.current);
        }}
      />
      <input
        ref={fontInput}
        data-input="font"
        type="file"
        accept=".zi"
        multiple
        hidden
        onChange={(event) => {
          const files = Array.from(event.target.files ?? []);
          event.target.value = "";
          if (files.length > 0) void addFonts(files);
        }}
      />

      {dropping && (
        <div className="pointer-events-none sticky bottom-0 left-0 z-10 -mb-5 flex h-0 items-end justify-center">
          <p className="mb-6 rounded-md border border-sky-500 bg-slate-950 px-3 py-1.5 text-[13px] text-sky-100 shadow-lg shadow-black/50">
            Drop to add to the project
          </p>
        </div>
      )}

      {/* ---- one picture or font, large ---- */}
      <Dialog open={detailPicture !== undefined || detailFont !== undefined} onOpenChange={(open) => !open && setDetail(null)}>
        {detailPicture && (
          <DialogContent data-asset-detail={`picture-${detailPicture.id}`} className="max-w-3xl">
            <DialogTitle>
              Picture <span className="font-mono">{detailPicture.id}</span>
            </DialogTitle>
            <DialogDescription asChild>
              <div className="-mr-2 flex min-h-0 flex-col gap-4 overflow-y-auto pr-2">
                <div className="flex max-h-[46vh] min-h-40 items-center justify-center overflow-hidden rounded-md border border-slate-800 p-2" style={CHECKER}>
                  <PictureImage project={project} picture={detailPicture} className="max-h-[calc(46vh-1rem)]" />
                </div>
                {owners.has(detailPicture.id) && (
                  <p data-asset-generated className="rounded-md border border-sky-500/30 bg-sky-500/10 px-3 py-2 text-[13px] leading-relaxed text-sky-100">
                    The editor drew this picture: it is {owners.get(detailPicture.id)!.words}.{" "}
                    {owners.get(detailPicture.id)!.remembered
                      ? "It is drawn again whenever the block changes; change the block, not the picture."
                      : "No block uses it any more, so it can be deleted."}
                  </p>
                )}
                <p className="text-xs text-slate-400">
                  {sizeOf(detailPicture)}
                  {detailPicture.fileName
                    ? ` · from ${detailPicture.fileName}`
                    : detailPicture.extension
                      ? ` · imported from a ${detailPicture.extension} file`
                      : ""}{" "}
                  · stored as{" "}
                  <span className="font-mono">{detailPicture.entry}</span>
                  {detailPicture.width === project.width && detailPicture.height === project.height
                    ? " · as large as the display, so crops can use it"
                    : ""}
                </p>
                <Uses
                  usage={usageOfId(pictureUsage, detailPicture.id)}
                  kind="picture"
                  firmware={sentByFirmware.filter((use) => use.id === detailPicture.id)}
                  onShow={onShowComponent && ((p, c) => { setDetail(null); onShowComponent(p, c); })}
                />
              </div>
            </DialogDescription>
            {canPictures && (
              <div className="flex justify-end gap-2">
                <Btn tone="danger" className="h-8 px-3 text-[13px]" disabled={busy !== null} onClick={() => setDeleting({ kind: "picture", id: detailPicture.id })}>
                  <Trash2 /> Delete…
                </Btn>
                <Btn className="h-8 px-3 text-[13px]" disabled={busy !== null} onClick={() => replacePicture(detailPicture.id)}>
                  <Replace /> Replace with another file…
                </Btn>
              </div>
            )}
          </DialogContent>
        )}
        {detailFont && (
          <DialogContent data-asset-detail={`font-${detailFont.id}`} className="max-w-3xl">
            <DialogTitle>
              Font <span className="font-mono">{detailFont.id}</span> · {detailFont.name}
            </DialogTitle>
            <DialogDescription asChild>
              <div className="-mr-2 flex min-h-0 flex-col gap-4 overflow-y-auto pr-2">
                <div className="rounded-md border border-slate-800 bg-slate-950 p-3">
                  <FontSample session={session} font={detailFont} text={sample || DEFAULT_SAMPLE} enabled={status.fontAtlas === true} />
                </div>
                <p className="text-xs text-slate-400">
                  {fontMeta(detailFont)} · stored as <span className="font-mono">{detailFont.entry}</span>
                </p>
                <Uses usage={usageOfId(fontUsage, detailFont.id)} kind="font" onShow={onShowComponent && ((p, c) => { setDetail(null); onShowComponent(p, c); })} />
              </div>
            </DialogDescription>
            {canFonts && (
              <div className="flex justify-end gap-2">
                <Btn tone="danger" className="h-8 px-3 text-[13px]" disabled={busy !== null} onClick={() => setDeleting({ kind: "font", id: detailFont.id })}>
                  <Trash2 /> Delete…
                </Btn>
              </div>
            )}
          </DialogContent>
        )}
      </Dialog>

      {deleting && (deletingPicture || deletingFont) && (
        <DeleteDialog
          key={`${deleting.kind}-${deleting.id}`}
          kind={deleting.kind}
          id={deleting.id}
          name={deletingFont?.name}
          count={(deleting.kind === "picture" ? project.pictures : project.fonts).length}
          keepsIds={deleting.kind === "picture" && stable}
          generated={deleting.kind === "picture" ? owners.get(deleting.id) : undefined}
          firmware={deleting.kind === "picture" ? sentByFirmware : undefined}
          nameOf={(id) =>
            deleting.kind === "font"
              ? project.fonts.find((f) => f.id === id)?.name
              : `Picture ${id}${(() => {
                  const p = project.pictures.find((picture) => picture.id === id);
                  return p ? ` (${sizeOf(p)})` : "";
                })()}`
          }
          usage={deleting.kind === "picture" ? pictureUsage : fontUsage}
          dirty={dirty}
          preview={
            deletingPicture ? (
              <span className="flex h-14 w-24 shrink-0 items-center justify-center overflow-hidden rounded-md border border-slate-800" style={CHECKER}>
                <PictureImage project={project} picture={deletingPicture} />
              </span>
            ) : (
              <span className="flex size-9 shrink-0 items-center justify-center rounded-md border border-slate-800 bg-slate-950 text-slate-400">
                <Type className="size-4" />
              </span>
            )
          }
          onShowComponent={
            onShowComponent &&
            ((p, c) => {
              setDeleting(null);
              setDetail(null);
              onShowComponent(p, c);
            })
          }
          onDelete={(force) => remove(deleting, force)}
          onClose={() => setDeleting(null)}
        />
      )}

      {compacting && (
        <CompactDialog
          free={freeIds}
          usage={pictureUsage}
          firmware={sentByFirmware}
          remembered={[...owners.entries()].flatMap(([id, owner]) => (owner.remembered ? [{ id, words: owner.words }] : []))}
          firmwareKnown={firmware.info?.available === true}
          dirty={dirty}
          onShowComponent={
            onShowComponent &&
            ((p, c) => {
              setCompacting(false);
              onShowComponent(p, c);
            })
          }
          onCompact={compact}
          onClose={() => setCompacting(false)}
        />
      )}

      {/* ---- replacing a picture the editor drew ---- */}
      <Dialog open={replacingGenerated !== null} onOpenChange={(open) => !open && setReplacingGenerated(null)}>
        {replacingGenerated !== null && owners.has(replacingGenerated) && (
          <DialogContent hideClose data-replace-generated={replacingGenerated} className="max-w-lg">
            <DialogTitle>
              Replace a picture the editor drew?
            </DialogTitle>
            <DialogDescription asChild>
              <div className="flex flex-col gap-3 leading-relaxed">
                <p>
                  Picture <span className="font-mono text-slate-200">{replacingGenerated}</span> is{" "}
                  {owners.get(replacingGenerated)!.words}.
                </p>
                {owners.get(replacingGenerated)!.remembered ? (
                  <p className="rounded-md border border-amber-400/30 bg-amber-400/10 px-3 py-2 text-amber-200">
                    Your file will not stay what the block shows. At the next save the block is drawn again as a new
                    picture with a new id and its components are pointed there; your file stays at id {replacingGenerated},
                    shown by nothing. To change how the block looks, change the block.
                  </p>
                ) : (
                  <p>No block uses it any more, so your file simply takes its id.</p>
                )}
              </div>
            </DialogDescription>
            <div className="flex justify-end gap-2">
              <Btn data-action="keep-generated" className="h-8 px-3 text-[13px]" onClick={() => setReplacingGenerated(null)}>
                Keep it
              </Btn>
              <Btn
                data-action="replace-generated"
                tone="danger"
                className="h-8 px-3 text-[13px]"
                onClick={() => {
                  const id = replacingGenerated;
                  setReplacingGenerated(null);
                  choosePictures(id);
                }}
              >
                <Replace /> Replace anyway…
              </Btn>
            </div>
          </DialogContent>
        )}
      </Dialog>

      {/* ---- making a font from a typeface ---- */}
      <Dialog open={makingFont} onOpenChange={(open) => !open && setMakingFont(false)}>
        {makingFont && (
          <DialogContent data-make-font className="max-w-[600px] overflow-y-auto">
            <DialogTitle>Make a font</DialogTitle>
            <DialogDescription>
              A typeface from this computer, or a font file, turned into a display font: one size, the characters you
              choose. The previews are the font's own pixels.
            </DialogDescription>
            <FontGenerator
              onAdd={addGeneratedFont}
              onCancel={() => setMakingFont(false)}
              takenNames={project.fonts.map((font) => font.name)}
              initial={{ sample: sample || undefined }}
            />
          </DialogContent>
        )}
      </Dialog>
    </section>
  );
};
