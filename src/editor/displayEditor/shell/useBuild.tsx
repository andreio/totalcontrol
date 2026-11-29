// The way from an edit to the display: save into the file, compile, upload.
// This holds what the steps need to know about each other, so the pipeline
// in the top bar can show where the current version of the project has got to.

import React from "react";
import {
  ApiError,
  Catalog,
  DisplayProject,
  getJob,
  getProjectFile,
  isSessionGone,
  Job,
  openProject,
  refusedIdChanges,
  SaveAnswer,
  saveProject,
  ServerStatus,
  startCompile,
  startUpload,
} from "../api";
import { materialiseOnServer } from "../blocks/browser";
import { Change, describeChanges, Doc, pagesToSave } from "../document";
import { blockChanges } from "../blocks/changes";
import { allow, downloadFile, pickProjectFile, writeProjectFile } from "../projectFile";
import { IdSnapshot, snapshotIds } from "../idmap/ids";
import { DisplayEditor } from "../useDisplayEditor";
import { STRUCTURE_OFF_REASON } from "./actions";
import { Confirm } from "./confirm";
import { IdChangeList } from "./idChanges";
import { idChangeWarning } from "./idChangeWarning";

const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** The file on disk that the open project came from. */
type DiskFile = {
  handle: FileSystemFileHandle | null;
  /** The file's modification time when it was last read or written here. */
  lastModified: number;
};

export type Notice = {
  text: string;
  error: boolean;
  /** Something to do about it. */
  action?: { label: string; run: () => void };
};

export type Busy = "open" | "save" | "compile" | "upload" | null;

/** What the save is doing right now: drawing the blocks' pictures comes before writing the file. */
export type SaveStage = "art" | "file" | null;

/** What the blocks' pictures are drawn with at a save. */
export type BlockArtSource = {
  /** One of the project's own pictures, decoded, if the pane has it. */
  picture?: (id: number) => CanvasImageSource | null | undefined;
};

/** The pictures of the blocks could not be made; the save stops there. */
class BlockArtError extends Error {}

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;

/** A compile or upload that didn't work, and the project version it was for. */
type Failure = { kind: Job["kind"]; version: number };

const COMPILE_ESTIMATE_KEY = "displayEditor.compileSeconds";

const compileEstimate = () => {
  const stored = Number(localStorage.getItem(COMPILE_ESTIMATE_KEY));
  return stored >= 5 && stored <= 300 ? stored : 25;
};

export function useBuild(
  editor: DisplayEditor,
  status: ServerStatus | null,
  confirm: Confirm,
  /** What the server builds new components from; a save leaves out what it lacks. */
  catalog: Catalog | null = null,
  /** Where the blocks' art gets the project's own pictures from. */
  art: React.RefObject<BlockArtSource> | null = null
) {
  const { project, doc, saved, dirty, dispatch } = editor;
  const [busy, setBusy] = React.useState<Busy>(null);
  const [saveStage, setSaveStage] = React.useState<SaveStage>(null);
  const [notice, setNotice] = React.useState<Notice | null>(null);
  const [job, setJob] = React.useState<Job | null>(null);
  const [jobStarted, setJobStarted] = React.useState(0);
  const [logOpen, setLogOpen] = React.useState(false);
  // The project version the last successful compile / upload was made from.
  const [compiled, setCompiled] = React.useState<number | null>(null);
  const [uploaded, setUploaded] = React.useState<number | null>(null);
  const [failure, setFailure] = React.useState<Failure | null>(null);
  // Changes are applied on the server but not yet written to the file.
  const [unwritten, setUnwritten] = React.useState(false);
  const [savedAt, setSavedAt] = React.useState<Date | null>(null);
  const [handle, setHandle] = React.useState<FileSystemFileHandle | null>(null);
  // The page and component ids of the file as it was opened, for the id map.
  const [openedIds, setOpenedIds] = React.useState<IdSnapshot | null>(null);
  const disk = React.useRef<DiskFile | null>(null);

  // What a save would change: pages and components, and the blocks described on them.
  const changes = React.useMemo(() => [...describeChanges(saved, doc), ...blockChanges(saved, doc)], [saved, doc]);
  const structural = React.useMemo(() => changes.filter((c) => c.structural), [changes]);
  /** There are changes this server can't save. */
  const blocked = structural.length > 0 && !status?.structural;

  const fail = (error: unknown) => setNotice({ text: errorText(error), error: true });

  const load = React.useCallback(
    async (file: File, fileHandle: FileSystemFileHandle | null) => {
      setBusy("open");
      try {
        const loaded = await openProject(file.name, file);
        disk.current = { handle: fileHandle, lastModified: file.lastModified };
        setHandle(fileHandle);
        dispatch({ type: "loaded", project: loaded });
        setOpenedIds(snapshotIds(loaded.pages));
        setJob(null);
        setLogOpen(false);
        setCompiled(null);
        setUploaded(null);
        setFailure(null);
        setUnwritten(false);
        setSavedAt(null);
        setNotice(null);
      } catch (error) {
        setNotice({ text: errorText(error), error: true });
      } finally {
        setBusy(null);
      }
    },
    [dispatch]
  );

  const discardOk = async () =>
    !(dirty || unwritten) ||
    (await confirm({
      title: "Discard unsaved changes?",
      body: `${changes.length > 0 ? `${changes.length} unsaved change${changes.length === 1 ? "" : "s"} to` : "Changes to"} ${project?.name ?? "the project"} will be lost.`,
      confirm: "Discard changes",
      danger: true,
    }));

  const openFile = async () => {
    if (!(await discardOk())) return;
    try {
      const picked = await pickProjectFile();
      if (picked) await load(picked.file, picked.handle);
    } catch (error) {
      fail(error);
    }
  };

  /** Open a file that was dropped on the window. */
  const openDropped = async (file: File, fileHandle: FileSystemFileHandle | null) => {
    if (await discardOk()) await load(file, fileHandle);
  };

  /** Read the file again from disk, through a handle the pane already has. */
  const reopen = async (fileHandle: FileSystemFileHandle) => {
    if (!(await discardOk())) return;
    try {
      if (!(await allow(fileHandle, "read"))) {
        setNotice({ text: "The browser was not allowed to read the file.", error: true });
        return;
      }
      await load(await fileHandle.getFile(), fileHandle);
    } catch (error) {
      fail(error);
    }
  };

  const reopenRef = React.useRef(reopen);
  reopenRef.current = reopen;

  const save = React.useCallback(async () => {
    if (!project || !disk.current) return false;
    const file = disk.current.handle;
    if (blocked) {
      setNotice({
        text: `Not saved. ${STRUCTURE_OFF_REASON} Undo ${
          structural.length === 1 ? "this change" : "these changes"
        } to save the rest: ${structural.map((c) => c.text).join("; ")}.`,
        error: true,
      });
      return false;
    }
    setBusy("save");
    try {
      if (file) {
        // Someone else, such as Nextion Editor, may have saved the file.
        const onDisk = await file.getFile();
        if (onDisk.lastModified !== disk.current.lastModified) {
          setNotice({
            text: `${project.name} changed on disk since it was opened, so it was not saved. Reloading it loses the edits made here.`,
            error: true,
            action: { label: "Reload from disk", run: () => reopenRef.current(file) },
          });
          return false;
        }
      }
      let current = project;
      let changed = 0;
      let warnings: string[] = [];
      // Pictures drawn for blocks at this save, and what there is to say about them.
      let drawn: { id: number; fileName: string; replaced: boolean }[] = [];
      let artNotes: string[] = [];
      if (dirty) {
        let target: DisplayProject = project;
        // The blocks' pictures first: they exist only on the server, and their
        // ids go into the components before the document is sent (blocks/README.md,
        // "At save time"). A picture that is up to date is not drawn again, so a
        // second save does nothing here.
        const prepare = async (): Promise<{ doc: Doc; pages: ReturnType<typeof pagesToSave> }> => {
          if (!catalog) return { doc, pages: pagesToSave(doc, catalog) };
          setSaveStage("art");
          try {
            const made = await materialiseOnServer(doc, target, catalog, { picture: art?.current?.picture });
            if (made.put.length > 0) {
              // They are in the working copy now, whatever happens to the rest of the save.
              target = made.project;
              current = made.project;
              drawn = [...drawn, ...made.put];
              dispatch({ type: "refreshed", project: made.project });
              setUnwritten(true);
            }
            artNotes = made.notes;
            return { doc: made.doc, pages: pagesToSave(made.doc, catalog) };
          } catch (error) {
            if (isSessionGone(error)) throw error;
            throw new BlockArtError(
              `Not saved. The pictures of the blocks could not be made: ${errorText(error)}. Nothing in your file changed.`
            );
          } finally {
            setSaveStage("file");
          }
        };
        const reopened = async () => {
          // The server was restarted: give it the file again.
          if (!file) return false;
          target = await openProject(project.name, await file.getFile());
          drawn = [];
          return true;
        };
        let prepared: Awaited<ReturnType<typeof prepare>>;
        try {
          prepared = await prepare();
        } catch (error) {
          if (!isSessionGone(error) || !(await reopened())) throw error;
          prepared = await prepare();
        }
        const send = async (allowIdChanges: boolean): Promise<SaveAnswer> => {
          try {
            return await saveProject(target.session, prepared.pages, prepared.doc.program, prepared.doc.macros, allowIdChanges);
          } catch (error) {
            // Restarted between the pictures and the save: once more from the start.
            if (!isSessionGone(error) || !(await reopened())) throw error;
            prepared = await prepare();
            return saveProject(target.session, prepared.pages, prepared.doc.program, prepared.doc.macros, allowIdChanges);
          }
        };
        let answer: SaveAnswer;
        try {
          answer = await send(false);
        } catch (error) {
          // The server never moves an existing id unasked: it says which would
          // move, and takes the save again only with the user's agreement.
          const moved = refusedIdChanges(error);
          if (!moved) throw error;
          const agreed = await confirm({
            title: "Saving changes ids",
            body: (
              <>
                {idChangeWarning(moved)}
                <IdChangeList changes={moved} />
              </>
            ),
            confirm: "Save with the new ids",
            cancel: "Don't save",
            danger: true,
          });
          if (!agreed) {
            setNotice({ text: "Not saved: the ids were left as they are. Undo the reordering to save without changing ids.", error: false });
            return false;
          }
          answer = await send(true);
        }
        current = answer.project;
        warnings = answer.warnings ?? [];
        changed = answer.changes.length + drawn.length;
        // Keys are renumbered by a save that moved things, which makes the
        // documents in the undo history unusable.
        dispatch({ type: "saved", project: current, keepHistory: structural.length === 0 });
        setUnwritten(changed > 0);
      }
      if (changed > 0 || unwritten) {
        const data = await getProjectFile(current.session);
        if (file) {
          await writeProjectFile(file, data);
          disk.current = { handle: file, lastModified: (await file.getFile()).lastModified };
        } else {
          downloadFile(data, current.name);
        }
        setUnwritten(false);
        setSavedAt(new Date());
        const added = drawn.filter((picture) => !picture.replaced);
        const said = [
          ...(file ? [] : [`Downloaded the new ${current.name}; replace your file with it.`]),
          ...(warnings.length > 0 ? [`Saved. To check by hand: ${warnings.join("; ")}.`] : []),
          // New pictures get new ids at the end; firmware that lights a block by number needs to know them.
          ...(added.length > 0
            ? [
                `Saved. The blocks got ${plural(added.length, "new picture")}: ${added
                  .map((picture) => `${picture.id} (${picture.fileName.replace(/^_gen\./, "").replace(/\.[0-9a-f]+\.png$/, "").replace(/\./g, " ")})`)
                  .join(", ")}. No existing picture moved.`,
              ]
            : []),
          ...(artNotes.length > 0 ? [`About the blocks' pictures: ${artNotes.join("; ")}.`] : []),
        ];
        setNotice(said.length > 0 ? { text: said.join(" "), error: false } : null);
      } else {
        setNotice(null);
      }
      return true;
    } catch (error) {
      setNotice({
        text:
          error instanceof ApiError && error.status === 501
            ? `Not saved. ${STRUCTURE_OFF_REASON}`
            : errorText(error),
        error: true,
      });
      return false;
    } finally {
      setBusy(null);
      setSaveStage(null);
    }
  }, [project, doc, dirty, unwritten, blocked, structural, dispatch, confirm, catalog, art]);

  /**
   * The server changed the project's pictures or fonts (the assets view asked
   * it to). That is done at once and outside undo; the file on disk follows
   * with the next save. A delete renumbers what the pages point at, so the
   * document is then taken from the server and the undo history let go.
   */
  const resourcesChanged = React.useCallback(
    (next: DisplayProject, change: { renumbered: boolean }) => {
      dispatch(change.renumbered ? { type: "saved", project: next, keepHistory: false } : { type: "refreshed", project: next });
      setUnwritten(true);
    },
    [dispatch]
  );

  const latestProject = React.useRef(project);
  latestProject.current = project;

  const run = async (kind: Job["kind"]) => {
    if (!project || busy) return;
    if ((dirty || unwritten) && !(await save())) return;
    setBusy(kind);
    setFailure(null);
    // `save` may have replaced the project.
    let target = latestProject.current ?? project;
    const started = Date.now();
    try {
      let current: Job;
      try {
        current = await (kind === "compile" ? startCompile : startUpload)(target.session);
      } catch (error) {
        // The server was restarted and has forgotten the project. Everything
        // here is in the file by now, so the file can simply be given again.
        const file = disk.current?.handle;
        if (!isSessionGone(error) || !file) throw error;
        if (kind === "upload") {
          // The compiled .tft went with the session.
          setCompiled(null);
          throw new Error("hmi-server was restarted since the compile. Compile again, then upload.");
        }
        const onDisk = await file.getFile();
        if (onDisk.lastModified !== disk.current?.lastModified) {
          throw new Error(
            `hmi-server was restarted, and ${project.name} changed on disk meanwhile. Reload it from disk (the menu at the top left).`
          );
        }
        target = await openProject(project.name, onDisk);
        dispatch({ type: "saved", project: target, keepHistory: true });
        current = await startCompile(target.session);
      }
      setJobStarted(started);
      setJob(current);
      while (current.running) {
        await new Promise((resolve) => setTimeout(resolve, 700));
        current = await getJob(current.id);
        setJob(current);
      }
      if (kind === "compile") {
        setCompiled(current.ok ? target.version : null);
        setUploaded(null);
        if (current.ok) {
          localStorage.setItem(COMPILE_ESTIMATE_KEY, String(Math.round((Date.now() - started) / 1000)));
        }
      } else if (current.ok) {
        setUploaded(target.version);
      }
      if (current.ok) {
        setNotice(null);
      } else {
        setFailure({ kind, version: target.version });
        setLogOpen(true);
      }
    } catch (error) {
      fail(error);
    } finally {
      setBusy(null);
    }
  };

  const tftReady = project !== null && compiled === project.version && !dirty;

  const upload = async () => {
    if (!project || !tftReady) return;
    const ok = await confirm({
      title: "Upload to the display?",
      body: (
        <>
          This sends the compiled {project.name.replace(/\.hmi$/i, ".tft")} to the display. It
          takes a few minutes; keep the display and the controller powered until it finishes.
        </>
      ),
      confirm: "Upload",
    });
    if (ok) run("upload");
  };

  return {
    busy,
    saveStage,
    notice,
    setNotice,
    job,
    jobStarted,
    logOpen,
    setLogOpen,
    compiled,
    uploaded,
    failure,
    unwritten,
    savedAt,
    handle,
    openedIds,
    resourcesChanged,
    changes,
    blocked,
    tftReady,
    compileEstimate: compileEstimate(),
    load,
    openFile,
    openDropped,
    reopen,
    save,
    compile: () => run("compile"),
    upload,
  };
}

export type Build = ReturnType<typeof useBuild>;
export type { Change };
