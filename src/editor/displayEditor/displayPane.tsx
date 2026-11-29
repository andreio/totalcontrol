import React from "react";
import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignStartHorizontal,
  AlignStartVertical,
  CircleHelp,
  Clipboard,
  Blocks,
  Copy,
  CopyCheck,
  CopyPlus,
  FileCode2,
  FolderOpen,
  Hammer,
  Hash,
  Images,
  Link2,
  MonitorUp,
  Palette,
  PanelTop,
  Plus,
  Redo2,
  Route,
  Save,
  Scan,
  Search,
  Sparkles,
  Terminal,
  Trash2,
  TriangleAlert,
  Undo2,
  Workflow,
  X,
} from "lucide-react";
import { TooltipProvider } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import {
  Catalog,
  CatalogComponent,
  IdChange,
  getCatalog,
  getStatus,
  pictureUrl,
  ServerStatus,
} from "./api";
import { Align, alignRects, boundsOf, distributeRects } from "./canvas/geometry";
import { catalogGroups, groupTitle } from "./canvas/catalogGroups";
import { Stage, StageHandle } from "./canvas/stage";
import {
  CodePlace,
  CompileError,
  componentNameProblem,
  EventCodeTools,
  isKeyboardPageName,
  LinkedCodePanel,
  listCode,
  locateCompileError,
  ProjectSearch,
  renameComponent,
  SearchMatch,
  sharedGroups,
} from "./code";
import { BlockOffer, FindBlocksPanel, PageBlocksCard, PartBanner } from "./blocks/ui/Adopt";
import { BlockInspector } from "./blocks/ui/BlockInspector";
import { LayoutsView } from "./blocks/ui/LayoutsView";
import { ThemeView } from "./blocks/ui/ThemeView";
import { deleteBlock, regenerateBlock } from "./blocks/blocks";
import { interfaceByComponent } from "./blocks/firmware";
import { BlockClip, clipOf, clipRects, onScreen, pasteClip } from "./blocks/clipboard";
import { renumberPictures } from "./blocks/renumber";
import { blockAt, BLOCK_PRESETS, addPreset, BlockPreset, isDrawn, presetRect, removeBlocks } from "./blocks/ui/ops";
import { paletteBlocks } from "./blocks/ui/palette";
import { useBlockNaming } from "./blocks/ui/useBlockNaming";
import { useBlockTools } from "./blocks/ui/useBlockTools";
import { checkCode } from "./codeCheck";
import { codeUsesOf } from "./codeUses";
import {
  Arrange,
  arrangeTarget,
  BLANK_TEMPLATE,
  componentIdChanges,
  deleteKeepingIds,
  freeIds,
  isPlaceholder,
  moveComponents,
  pageIdChanges,
  VariableShape,
  withComponents,
} from "./document";
import { MacroEditor, Reveal } from "./macroEditor";
import { componentName, intAttr, isVisual, Rect, rectOf, TYPE, withValues } from "./model";
import { droppedProjectFile, recallHandle } from "./projectFile";
import { PropertyPanel } from "./propertyPanel";
import { PictureImages } from "./render";
import { CanvasActions, SelectionFacts, Structure, STRUCTURE_OFF_REASON } from "./shell/actions";
import { FlowView } from "./flow";
import { useFirmware } from "./flow/useFirmware";
import { IdMap } from "./idmap";
import { AssetsView } from "./shell/assetsView";
import { BuildDrawer } from "./shell/buildDrawer";
import { CommandPalette, PaletteCommand } from "./shell/commandPalette";
import { useConfirm } from "./shell/confirm";
import { IdChangeList } from "./shell/idChanges";
import { idChangeWarning } from "./shell/idChangeWarning";
import { layerId, useLayerFlags, usePrefs } from "./shell/editorPrefs";
import { NoProject, NoServer } from "./shell/emptyStates";
import { ProjectSetup, setupCommands } from "./shell/newProject";
import { Layers } from "./shell/layers";
import { Navigator } from "./shell/navigator";
import { pipelineSteps } from "./shell/pipelineSteps";
import { ProgramView } from "./shell/programView";
import { ShortcutsSheet } from "./shell/shortcuts";
import { TopBar } from "./shell/topBar";
import { BlockArtSource, useBuild } from "./shell/useBuild";
import { useFonts } from "./shell/useFonts";
import { useDisplayEditor } from "./useDisplayEditor";

/** What was copied: blocks as blocks, anything else as components (blocks/clipboard.ts). */
type Clip = { data: BlockClip; pastes: number };

const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));

/**
 * The Display editor: open a project, shape its pages, wire behaviour, build
 * it and put it on the display. The shell around the stage follows that
 * story: structure on the left, the page in the middle, properties on the
 * right, and along the top the way from an edit to the display.
 */
export const DisplayPane = () => {
  const editor = useDisplayEditor();
  const { project, page, doc, dirty, view, pageIndex, selection, dispatch } = editor;
  const [status, setStatus] = React.useState<ServerStatus | null>(null);
  const [recent, setRecent] = React.useState<FileSystemFileHandle | null>(null);
  const [confirm, confirmDialog] = useConfirm();
  const [catalogState, setCatalogState] = React.useState<{ catalog: Catalog; preview: boolean } | null>(null);
  // Where a save finds the project's own pictures when it draws the blocks over them.
  const artSource = React.useRef<BlockArtSource>({});
  const build = useBuild(editor, status, confirm, catalogState?.catalog, artSource);
  const [images, setImages] = React.useState<PictureImages>(new Map());
  const [prefs, setPrefs] = usePrefs();
  const flags = useLayerFlags(project?.name);
  const [placing, setPlacing] = React.useState<CatalogComponent | null>(null);
  // The block the next click on the page creates (instead of a plain component).
  const [placingBlock, setPlacingBlock] = React.useState<BlockPreset | null>(null);
  const [insertOpen, setInsertOpen] = React.useState(false);
  // The free id the next new component takes; null for a new id at the end of the page.
  const [slot, setSlot] = React.useState<number | null>(null);
  const [paletteOpen, setPaletteOpen] = React.useState(false);
  const [shortcutsOpen, setShortcutsOpen] = React.useState(false);
  const [macroIndex, setMacroIndex] = React.useState(0);
  const [reveal, setReveal] = React.useState<Reveal | null>(null);
  // An event of a component that the inspector is to open, and the line to show there.
  const [eventReveal, setEventReveal] = React.useState<
    (Reveal & { page: number; component: number; section: string }) | null
  >(null);
  const [pressed, setPressed] = React.useState(false);
  const [dropping, setDropping] = React.useState(false);
  const [clip, setClip] = React.useState<Clip | null>(null);
  const stageRef = React.useRef<StageHandle>(null);
  const fontProvider = useFonts(project, status);

  // ---- the server ---------------------------------------------------------------

  const connect = React.useCallback(async () => {
    try {
      setStatus(await getStatus());
      setRecent(await recallHandle());
    } catch {
      setStatus(null);
    }
  }, []);

  // Keep looking for the server until it answers.
  React.useEffect(() => {
    if (status) return;
    connect();
    const timer = setInterval(connect, 3000);
    return () => clearInterval(timer);
  }, [status, connect]);

  const session = project?.session;
  React.useEffect(() => {
    setCatalogState(null);
    if (!session || !status) return;
    let current = true;
    getCatalog(session, status)
      .then((answer) => current && setCatalogState(answer))
      .catch(() => undefined); // structural actions then stay off
    return () => {
      current = false;
    };
  }, [session, status]);
  const catalog = catalogState?.catalog ?? null;
  const structure: Structure = status?.structural ? "on" : catalogState?.preview ? "preview" : "off";
  const off = structure === "off";

  // Pictures are drawn from the files the project was built from.
  const pictureList = project?.pictures.map((p) => `${p.available}:${pictureUrl(project, p.id)}`).join(",");
  React.useEffect(() => {
    if (!project) return;
    let current = true;
    const loaded: PictureImages = new Map();
    setImages(loaded);
    for (const picture of project.pictures) {
      if (!picture.available) continue;
      const image = new Image();
      // Asked for as the API calls are, so that a canvas the picture is drawn on can still be
      // read: the art of blocks is drawn over the project's own pictures and then read back.
      image.crossOrigin = "anonymous";
      image.onload = () => {
        if (!current) return;
        loaded.set(picture.id, image);
        setImages(new Map(loaded));
      };
      image.src = pictureUrl(project, picture.id);
    }
    return () => {
      current = false;
    };
    // Load them once per opened file, and again when the list of pictures changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session, pictureList]);

  // ---- blocks ------------------------------------------------------------------------
  // Buttons, toggles and tiles that the editor builds from components, pictures
  // and code (./blocks). `tools` is what the pane knows about them right now.

  artSource.current = { picture: (id) => images.get(id) };
  const { info: firmware } = useFirmware();
  const tools = useBlockTools({
    editor,
    project,
    catalog,
    images,
    display: prefs.display,
    firmware,
    notify: build.setNotice,
  });
  // What the blocks make of each component, in the firmware's terms, for the Ids view.
  const interfaces = React.useMemo(
    () => (view === "ids" ? doc.pages.map((_, index) => interfaceByComponent(doc, index, firmware ?? undefined)) : []),
    [view, doc, firmware]
  );
  const interfaceText = React.useCallback(
    (page: number, component: number) => {
      const target = doc.pages[page]?.components[component];
      const lines = target && interfaces[page]?.get(componentName(target));
      if (!lines || lines.length === 0) return undefined;
      // The blink mask is one component for every copy that blinks: one sentence, not one per bit.
      const blinks = lines.filter((line) => line.what === "blink");
      const said = lines.filter((line) => line.what !== "blink" || blinks.length === 1).map((line) => line.text);
      if (blinks.length > 1) {
        said.push(
          `the blink mask: each bit blinks one of ${blinks[0].instance} … ${blinks[blinks.length - 1].instance} (${blinks[0].command} blinks only ${blinks[0].instance})`
        );
      }
      return said.join("; ");
    },
    [doc, interfaces]
  );
  // "Find blocks on this page" takes the inspector's place while it is open.
  const [finding, setFinding] = React.useState(false);
  React.useEffect(() => setFinding(false), [pageIndex, view, session]);
  const blockTheme = tools.ctx?.theme;
  const blocksOffered = React.useMemo(() => (blockTheme ? paletteBlocks(blockTheme) : undefined), [blockTheme]);

  // ---- what is selected ------------------------------------------------------------

  const lockedIndexes = React.useMemo(() => {
    const set = new Set<number>();
    page?.components.forEach((c, i) => flags.locked.has(layerId(page, c)) && set.add(i));
    return set;
  }, [page, flags.locked]);
  const hiddenIndexes = React.useMemo(() => {
    const set = new Set<number>();
    page?.components.forEach((c, i) => flags.hidden.has(layerId(page, c)) && set.add(i));
    return set;
  }, [page, flags.hidden]);

  /** Selected components that can be moved: on screen, not locked, not hidden. */
  const movable = page
    ? selection.filter(
        (i) => isVisual(page.components[i]) && !lockedIndexes.has(i) && !hiddenIndexes.has(i)
      )
    : [];
  const selectedVisual = page ? selection.filter((i) => isVisual(page.components[i])) : [];
  const facts: SelectionFacts = {
    count: selection.length,
    movable: movable.length,
    locked: selectedVisual.length > 0 && selectedVisual.every((i) => lockedIndexes.has(i)),
    hidden: selectedVisual.length > 0 && selectedVisual.every((i) => hiddenIndexes.has(i)),
    canPaste: clip !== null,
    structure,
    // What a paste can put into free ids: its plain components. Blocks always get new ids at the end.
    clipCount: clip?.data.loose.length ?? 0,
    plain: page ? selection.filter((index) => (blockAt(page, index)?.block.spec.name ?? tools.openBlock) === tools.openBlock).length : 0,
    freeIds: page ? freeIds(page) : [],
  };

  const explainOff = () => build.setNotice({ text: STRUCTURE_OFF_REASON, error: false });

  // ---- ids stay where they are ---------------------------------------------------------
  // A component's id is its position, and firmware uses the numbers. Deleting
  // leaves a placeholder; whatever does move ids shows the list and asks first.

  /** What a placeholder is built like: the catalog's Variable, or one already in the project. */
  const variableShape = React.useMemo<VariableShape | null>(() => {
    const entry = catalog?.components.find((c) => c.type === TYPE.VARIABLE);
    if (entry) return entry;
    for (const p of doc.pages) {
      const variable = p.components.find((c) => c.type === TYPE.VARIABLE);
      if (variable) return variable;
    }
    return null;
  }, [catalog, doc.pages]);

  /** True if nothing saved changes id, or the user agrees to the list. */
  const agreeToIds = async (title: string, moved: IdChange[], action: string) =>
    moved.length === 0 ||
    (await confirm({
      title,
      body: (
        <>
          {idChangeWarning(moved)}
          <IdChangeList changes={moved} />
        </>
      ),
      confirm: action,
      danger: true,
    }));

  const deleteSelected = async () => {
    if (!variableShape) {
      build.setNotice({
        text: "Can't delete here: the id is kept free with a Variable, and neither the server's catalog nor this project has one to build it from.",
        error: true,
      });
      return;
    }
    // Code that names a deleted component stops the project from compiling.
    const uses = codeUsesOf(doc, pageIndex, selection);
    if (uses.length > 0) {
      const names = [...new Set(uses.map((use) => use.name))];
      const agreed = await confirm({
        title: `${names.length === 1 ? names[0] : `${names.length} of these`} ${names.length === 1 ? "is" : "are"} still used by code`,
        body: (
          <>
            After the delete this code names something that isn't there, and the project won't
            compile until it is changed.
            <ul data-code-uses className="mt-3 max-h-48 overflow-y-auto rounded-md border border-slate-800 bg-slate-950 py-1">
              {uses.map((use) => (
                <li key={`${use.name}/${use.where}`} className="px-2.5 py-0.5 text-xs text-slate-300">
                  <span className="font-mono text-slate-100">{use.name}</span> in {use.where}
                </li>
              ))}
            </ul>
          </>
        ),
        confirm: "Delete anyway",
        danger: true,
      });
      if (!agreed) return;
    }
    // A block goes as one thing: all its components, each leaving its id free.
    // The parts of the open block go one by one, unless all of it is picked along with other things.
    const whole = new Set<string>();
    const loose = new Set<number>();
    const opened = tools.blocks.find((block) => block.spec.name === tools.openBlock);
    const openWhole =
      opened !== undefined && opened.visual.every((index) => selection.includes(index)) && selection.some((index) => !opened.indexes.includes(index));
    for (const index of selection) {
      const at = page ? blockAt(page, index) : null;
      if (at && (at.block.spec.name !== tools.openBlock || openWhole)) whole.add(at.block.spec.name);
      else loose.add(index);
    }
    if (whole.size === 0) {
      editor.deleteComponents(selection, variableShape);
      return;
    }
    tools.apply(
      (current, ctx) => {
        const target = current.pages[pageIndex];
        const without: typeof current =
          loose.size === 0
            ? current
            : {
                ...current,
                pages: current.pages.map((p, i) =>
                  i === pageIndex ? withComponents(target, deleteKeepingIds(target.components, loose, variableShape)) : p
                ),
              };
        return removeBlocks(without, pageIndex, [...whole], ctx);
      },
      { select: null }
    );
  };

  /** Put components before what is now at `before`, asking first if that moves saved ids. */
  const reorder = async (indexes: number[], before: number) => {
    if (!page) return;
    const next = moveComponents(page.components, indexes, before).components;
    const moved = componentIdChanges(page.name, page.components, next);
    if (await agreeToIds("Changing the drawing order changes ids", moved, "Reorder and change ids")) {
      editor.reorderComponents(indexes, before);
    }
  };

  const compact = async () => {
    if (!page) return;
    const next = page.components.filter((c, i) => i === 0 || !isPlaceholder(c));
    const moved = componentIdChanges(page.name, page.components, next);
    if (await agreeToIds("Compacting changes ids", moved, "Compact and change ids")) editor.compactIds();
  };

  const setRects = (indexes: number[], rects: Rect[], key?: string) =>
    tools.setRects(indexes.map((index, i) => ({ index, rect: rects[i] })), key);

  const actions: CanvasActions = {
    select: tools.select,
    selectAll: () => {
      if (!page) return;
      dispatch({
        type: "select",
        selection: page.components
          .map((_, i) => i)
          .filter((i) => i > 0 && isVisual(page.components[i]) && !lockedIndexes.has(i) && !hiddenIndexes.has(i)),
      });
    },
    copy: () => {
      if (!page || selection.length === 0) return;
      // A block that is picked as one thing is copied as a block; single parts of the open block as components.
      setClip({ data: clipOf(doc, pageIndex, selection, tools.ctx, tools.openBlock), pastes: 0 });
    },
    cut: () => {
      if (off) return explainOff();
      if (selection.length === 0) return;
      actions.copy();
      deleteSelected();
    },
    paste: (at, intoFreeIds) => {
      if (!page || !clip || !project) return;
      if (off) return explainOff();
      const taken = clip.data;
      const rects = clipRects(taken);
      const bounds = boundsOf(rects);
      let offset = { x: 0, y: 0 };
      if (at && bounds) {
        offset = { x: at.x - bounds.x, y: at.y - bounds.y };
      } else if (taken.page === page.name) {
        // Each paste onto the page they came from lands a little further along.
        const step = 10 * (clip.pastes + 1);
        offset = { x: step, y: step };
        setClip({ ...clip, pastes: clip.pastes + 1 });
      }
      if (taken.blocks.length === 0) {
        editor.addCopies(taken.loose, offset, undefined, intoFreeIds);
        return;
      }
      // Blocks come back as blocks, under names of their own, built for this page; one undo step.
      const kept = onScreen(rects, offset, { w: project.width, h: project.height });
      let made: number[] = [];
      tools.apply(
        (current, ctx) => {
          const pasted = pasteClip(current, pageIndex, taken, kept, ctx, { intoFreeIds });
          made = pasted.selection;
          return pasted.doc;
        },
        { select: () => made }
      );
    },
    duplicate: (intoFreeIds) => {
      if (selection.length === 0) return;
      if (off) return explainOff();
      const taken = clipOf(doc, pageIndex, selection, tools.ctx, tools.openBlock);
      if (taken.blocks.length > 0 && project) {
        // A block is copied as a block, under a name of its own; what else is selected goes with it.
        const offset = onScreen(clipRects(taken), { x: 10, y: 10 }, { w: project.width, h: project.height });
        let made: number[] = [];
        tools.apply(
          (current, ctx) => {
            const pasted = pasteClip(current, pageIndex, taken, offset, ctx, { intoFreeIds });
            made = pasted.selection;
            return pasted.doc;
          },
          { select: () => made }
        );
        return;
      }
      editor.duplicateComponents(selection, { x: 10, y: 10 }, undefined, intoFreeIds);
    },
    remove: () => {
      if (selection.length === 0) return;
      if (off) return explainOff();
      deleteSelected();
    },
    align: (how: Align) => {
      if (!page || !project || movable.length === 0) return;
      const rects = movable.map((i) => rectOf(page.components[i]));
      // One component aligns to the page, several to each other.
      const frame =
        movable.length === 1 ? { x: 0, y: 0, w: project.width, h: project.height } : boundsOf(rects)!;
      setRects(movable, alignRects(rects, how, frame));
    },
    distribute: (axis) => {
      if (!page || movable.length < 3) return;
      setRects(movable, distributeRects(movable.map((i) => rectOf(page.components[i])), axis));
    },
    match: (dimension) => {
      if (!page || movable.length < 2) return;
      const size = rectOf(page.components[movable[movable.length - 1]])[dimension];
      setRects(movable, movable.map((i) => ({ ...rectOf(page.components[i]), [dimension]: size })));
    },
    arrange: (how: Arrange) => {
      if (selection.length === 0 || !page) return;
      if (off) return explainOff();
      reorder(selection, arrangeTarget(page.components.length, selection, how));
    },
    toggleLocked: () => {
      if (!page) return;
      flags.setFlag("locked", selectedVisual.map((i) => layerId(page, page.components[i])), !facts.locked);
    },
    toggleHidden: () => {
      if (!page) return;
      flags.setFlag("hidden", selectedVisual.map((i) => layerId(page, page.components[i])), !facts.hidden);
    },
    insert: (entry) => {
      if (off) return explainOff();
      if (view !== "page") dispatch({ type: "view", view: "page" });
      setPlacingBlock(null);
      if (entry.visual) setPlacing(entry);
      else {
        editor.insertComponent(entry, undefined, slot);
        setSlot(null);
      }
    },
    zoom: (to) => stageRef.current?.zoom(to),
  };

  /** Arm the canvas to place a block from the insert palette. */
  const insertBlock = (id: string) => {
    const preset = BLOCK_PRESETS.find((entry) => entry.id === id);
    if (!preset) return;
    if (off) return explainOff();
    if (view !== "page") dispatch({ type: "view", view: "page" });
    setPlacing(null);
    setSlot(null);
    setPlacingBlock(preset);
  };

  /** A new component, or a new block, where the user clicked or dragged on the page. */
  const place = (drawn: Partial<Rect>) => {
    if (placingBlock && project) {
      const preset = placingBlock;
      let made = "";
      const done = tools.apply(
        (current, ctx) => {
          const rect = presetRect(preset, drawn, { w: project.width, h: project.height });
          const added = addPreset(current, pageIndex, preset, rect, ctx);
          made = added.name;
          return added.doc;
        },
        { select: () => made }
      );
      if (done) setPlacingBlock(null);
      return;
    }
    if (!placing || !project) return;
    const w = drawn.w ?? intAttr(placing, "w") ?? 100;
    const h = drawn.h ?? intAttr(placing, "h") ?? 30;
    editor.insertComponent(
      placing,
      {
        // A click places the default size, kept on the page.
        x: drawn.w === undefined ? clamp(drawn.x ?? 0, 0, Math.max(0, project.width - w)) : drawn.x,
        y: drawn.h === undefined ? clamp(drawn.y ?? 0, 0, Math.max(0, project.height - h)) : drawn.y,
        w,
        h,
      },
      slot
    );
    setPlacing(null);
    setSlot(null);
  };

  const nudge = (dx: number, dy: number) => {
    if (!page || movable.length === 0) return;
    setRects(
      movable,
      movable.map((i) => {
        const rect = rectOf(page.components[i]);
        return { ...rect, x: rect.x + dx, y: rect.y + dy };
      }),
      "nudge"
    );
  };

  const selectPage = (index: number, picked?: number[]) => {
    setPlacing(null);
    setPlacingBlock(null);
    setSlot(null);
    dispatch({ type: "selectPage", pageIndex: index, selection: picked });
  };

  /** Show a place in the code: the component of an event, a macro, the startup script. */
  const jump = (place: CodePlace | SearchMatch["place"], line: number, from?: number, to?: number) => {
    if (place.kind === "event" || place.kind === "name") {
      // The inspector shows the component's events, and opens the one asked for.
      selectPage(place.page, place.component > 0 ? [place.component] : []);
      if (place.kind === "event") {
        setEventReveal({ page: place.page, component: place.component, section: place.section, line, from, to });
      }
      return;
    }
    if (place.kind === "macro") setMacroIndex(place.macro);
    dispatch({ type: "view", view: place.kind === "macro" ? "macros" : "program" });
    // Once the code box of that view is there.
    if (line > 0) setTimeout(() => setReveal({ line, from, to }), 50);
  };

  const jumpRef = React.useRef(jump);
  jumpRef.current = jump;

  // ---- names ------------------------------------------------------------------------
  // A rename goes through the code as well: what refers to the old name follows.

  const keyboardPages = React.useMemo(
    () => catalog?.pages.filter((t) => t.system).map((t) => t.template),
    [catalog]
  );

  // The keyboard pages of the project, for binding a text or number to one.
  const keyboards = React.useMemo(
    () =>
      catalog
        ? catalog.pages
            .filter((t) => (t.keyboard ?? 0) > 0 && doc.pages.some((p) => p.name === t.template))
            .map((t) => ({ value: t.keyboard!, label: t.label.replace(/^keyboard:\s*/i, "").replace(/^./, (c) => c.toUpperCase()), page: t.template }))
        : undefined,
    [catalog, doc.pages]
  );

  /** Why component `cIndex` of page `pIndex` (0: the page itself) can't be called `name`. */
  const nameProblemOf = (pIndex: number, cIndex: number, name: string) =>
    componentNameProblem(doc, pIndex, cIndex, name, keyboardPages);

  const rename = (pIndex: number, cIndex: number, name: string) => {
    const target = doc.pages[pIndex]?.components[cIndex];
    if (!target) return;
    const old = cIndex === 0 ? doc.pages[pIndex].name : componentName(target);
    if (name === old) return;
    const problem = nameProblemOf(pIndex, cIndex, name);
    if (problem) {
      build.setNotice({ text: `${old} was not renamed to “${name}”. ${problem}`, error: true });
      return;
    }
    const result = renameComponent(doc, pIndex, cIndex, name, keyboardPages);
    if (result.doc === doc) return;
    editor.applyDoc(result.doc);
    const places = new Set(result.changes.map((change) => change.title)).size;
    const count = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
    const said = [
      result.changes.length > 0
        ? `Renamed ${old} to ${name} and updated ${count(result.changes.length, "line")} of code in ${count(places, "place")}.`
        : result.notes.length > 0
          ? `Renamed ${old} to ${name}.`
          : "",
      result.notes.length > 0
        ? `${count(result.notes.length, "line")} could not be judged and ${result.notes.length === 1 ? "was" : "were"} left as ${result.notes.length === 1 ? "it is" : "they are"}:\n${result.notes
            .slice(0, 4)
            .map((note) => `${note.title}, line ${note.line}: ${note.text.trim()}  (${note.reason})`)
            .join("\n")}${result.notes.length > 4 ? `\nand ${result.notes.length - 4} more.` : ""}`
        : "",
      // Linked code that names the component no longer reads the same as its copies.
      ...sharedGroups(result.doc)
        .filter((group) => !group.inSync && sharedGroups(doc).find((was) => was.name === group.name)?.inSync)
        .map((group) => `The linked code ${group.name} now differs from its other copies, which keep the old name.`),
    ].filter(Boolean);
    // Nothing in the code refers to it: the new name on screen says it all.
    if (said.length === 0) return;
    const first = result.notes[0];
    build.setNotice({
      text: said.join(" "),
      error: false,
      action: first && { label: "Show the first", run: () => jump(first.place, first.line) },
    });
  };

  // A block's name is the name of its main part: renaming it renames its parts, markers and code.
  const naming = useBlockNaming({ editor, tools, confirm, notify: build.setNotice, jump });

  // ---- keyboard ---------------------------------------------------------------------

  const keys = React.useRef<(event: KeyboardEvent) => void>();
  keys.current = (event) => {
    const target = event.target as HTMLElement;
    const mod = event.metaKey || event.ctrlKey;
    const key = event.key.toLowerCase();
    if (mod && key === "k") {
      event.preventDefault();
      setPaletteOpen((open) => !open);
      return;
    }
    if (mod && key === "s") {
      event.preventDefault();
      build.save();
      return;
    }
    if (mod && event.shiftKey && key === "f" && project) {
      event.preventDefault();
      dispatch({ type: "view", view: "search" });
      return;
    }
    if (mod && key === "b") {
      event.preventDefault();
      build.compile();
      return;
    }
    // Menus, dialogs and text fields keep their own keys, undo included.
    if (target.closest?.("[role=dialog], [role=menu], [cmdk-root]")) return;
    if (target.closest?.("input, textarea, select, [contenteditable=true], .cm-editor")) return;
    const done = () => event.preventDefault();
    if (mod && key === "z") {
      done();
      dispatch({ type: event.shiftKey ? "redo" : "undo" });
      return;
    }
    if (event.key === "?") {
      done();
      setShortcutsOpen(true);
      return;
    }
    if (!project || view !== "page" || !page) return;
    const step = event.shiftKey ? 10 : 1;
    if (mod) {
      if (key === "a") actions.selectAll();
      else if (key === "c") actions.copy();
      else if (key === "x") actions.cut();
      else if (key === "v") actions.paste();
      else if (key === "d") actions.duplicate();
      else if (key === "]") actions.arrange("forward");
      else if (key === "[") actions.arrange("backward");
      else if (key === "0") actions.zoom(1);
      else if (key === "=" || key === "+") actions.zoom("in");
      else if (key === "-") actions.zoom("out");
      else if (event.shiftKey && key === "l") actions.toggleLocked();
      else if (event.shiftKey && key === "h") actions.toggleHidden();
      else return;
      done();
      return;
    }
    if (event.altKey) return;
    switch (event.key) {
      case "ArrowLeft":
        nudge(-step, 0);
        break;
      case "ArrowRight":
        nudge(step, 0);
        break;
      case "ArrowUp":
        nudge(0, -step);
        break;
      case "ArrowDown":
        nudge(0, step);
        break;
      case "Delete":
      case "Backspace":
        actions.remove();
        break;
      case "Escape":
        if (placing || placingBlock) {
          setPlacing(null);
          setPlacingBlock(null);
          setSlot(null);
        }
        else if (finding) setFinding(false);
        // Out of a block's parts, back to the block.
        else if (tools.openBlock !== null) tools.selectBlock(tools.openBlock);
        else if (selection.length > 0) actions.select([]);
        else return;
        break;
      case "]":
        actions.arrange("front");
        break;
      case "[":
        actions.arrange("back");
        break;
      case "+":
      case "=":
        actions.zoom("in");
        break;
      case "-":
        actions.zoom("out");
        break;
      default:
        if (event.shiftKey && event.code === "Digit1") actions.zoom("fit");
        else if (event.shiftKey && event.code === "Digit2") actions.zoom("selection");
        else if (event.shiftKey && key === "s") setPrefs({ snap: !prefs.snap });
        else if (event.shiftKey && key === "o") setPrefs({ outlines: !prefs.outlines });
        else if (event.shiftKey && key === "r") setPrefs({ rulers: !prefs.rulers });
        else if (event.shiftKey && key === "g") setPrefs({ grid: !prefs.grid });
        else if (event.shiftKey && key === "l") tools.setLit(tools.lit === "all" ? null : "all");
        else if (event.shiftKey && key === "d") setPrefs({ display: !prefs.display });
        else if (key === "i" && !event.shiftKey) {
          if (off) explainOff();
          else setInsertOpen(true);
        } else return;
    }
    done();
  };
  React.useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => keys.current?.(event);
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const unsaved = dirty || build.unwritten;
  React.useEffect(() => {
    if (!unsaved) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [unsaved]);

  // ---- code problems, counted per place so each can show a mark ---------------------------

  const macroNames = React.useMemo(() => new Set((doc.macros ?? []).map((m) => m.name)), [doc.macros]);
  const problems = React.useMemo(() => {
    const count = (code: string) => checkCode(code, macroNames).length;
    return {
      pages: doc.pages.map((p) =>
        p.components.reduce((sum, c) => sum + c.events.reduce((n, e) => n + count(e.code), 0), 0)
      ),
      program: count(doc.program),
      macros: (doc.macros ?? []).reduce((n, m) => n + count(m.code), 0),
    };
  }, [doc, macroNames]);

  // Macros and the startup script belong to no page.
  const codeContext = React.useMemo(() => ({ doc, pageIndex: null }), [doc]);
  // Event code can use the names of its own page as they are.
  const pageCodeContext = React.useMemo(() => ({ doc, pageIndex }), [doc, pageIndex]);

  /** Where a macro is run from, for the question before it is deleted. */
  const macroCallers = (name: string) => {
    if (name === "") return [];
    const call = new RegExp(`^\\s*call\\s+${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*(//.*)?$`);
    return listCode(doc)
      .filter((unit) => unit.code.split("\n").some((line) => call.test(line)))
      .map((unit) => unit.title);
  };

  /** The code a compiler message is about, and the way there. */
  const locateError = React.useCallback(
    (error: CompileError) => {
      const found = locateCompileError(doc, error);
      return (
        found && {
          title: found.title,
          line: found.line,
          others: found.others,
          go: () => jumpRef.current(found.place, found.line, found.from, found.to),
        }
      );
    },
    [doc]
  );

  // ---- the command palette ----------------------------------------------------------------

  const commands = React.useMemo<PaletteCommand[]>(() => {
    if (!paletteOpen) return [];
    const list: PaletteCommand[] = [];
    const add = (command: PaletteCommand) => list.push(command);
    const noProject = !project;
    const noPage = noProject || view !== "page";
    add({ id: "open", group: "Project", title: "Open a .HMI file…", icon: FolderOpen, run: build.openFile });
    setupCommands(!noProject).forEach(add);
    add({ id: "save", group: "Project", title: "Save", keys: "⌘S", icon: Save, disabled: noProject || !unsaved, run: build.save });
    add({ id: "compile", group: "Project", title: unsaved ? "Save and compile" : "Compile", keys: "⌘B", icon: Hammer, disabled: noProject || !status?.canCompile, run: build.compile });
    add({ id: "upload", group: "Project", title: "Upload to the display…", icon: MonitorUp, disabled: !build.tftReady || !status?.canUpload, run: build.upload });
    add({ id: "log", group: "Project", title: build.logOpen ? "Hide the build log" : "Show the build log", icon: Terminal, run: () => build.setLogOpen(!build.logOpen) });
    add({ id: "undo", group: "Project", title: "Undo", keys: "⌘Z", icon: Undo2, disabled: !editor.canUndo, run: () => dispatch({ type: "undo" }) });
    add({ id: "redo", group: "Project", title: "Redo", keys: "⌘⇧Z", icon: Redo2, disabled: !editor.canRedo, run: () => dispatch({ type: "redo" }) });
    add({ id: "shortcuts", group: "Project", title: "Show shortcuts", keys: "?", icon: CircleHelp, run: () => setShortcutsOpen(true) });
    if (project) {
      add({ id: "go-flow", group: "Go to", title: "Flow", keywords: "map navigation links touch firmware pages graph", icon: Route, run: () => dispatch({ type: "view", view: "flow" }) });
      add({ id: "go-theme", group: "Go to", title: "Theme", keywords: "colours look style blocks typeface radius", icon: Palette, run: () => dispatch({ type: "view", view: "theme" }) });
      add({ id: "go-layouts", group: "Go to", title: "Shared layout", keywords: "pages kept alike same ids performance sync", icon: CopyCheck, run: () => dispatch({ type: "view", view: "layouts" }) });
      add({ id: "go-macros", group: "Go to", title: "Macros", icon: Workflow, disabled: !doc.macros, run: () => dispatch({ type: "view", view: "macros" }) });
      add({ id: "go-program", group: "Go to", title: "Startup script", keywords: "program.s", icon: FileCode2, run: () => dispatch({ type: "view", view: "program" }) });
      add({ id: "go-search", group: "Go to", title: "Search all code", keys: "⌘⇧F", keywords: "find replace", icon: Search, run: () => dispatch({ type: "view", view: "search" }) });
      add({ id: "go-linked", group: "Go to", title: "Repeated code", keywords: "linked shared twins extract macro", icon: Link2, run: () => dispatch({ type: "view", view: "linked" }) });
      add({ id: "go-assets", group: "Go to", title: "Pictures and fonts", keywords: "assets", icon: Images, run: () => dispatch({ type: "view", view: "assets" }) });
      add({ id: "go-ids", group: "Go to", title: "Ids", keywords: "id map page component numbers firmware enum export c header touch", icon: Hash, run: () => dispatch({ type: "view", view: "ids" }) });

      const none = noPage || selection.length === 0;
      // Blocks: what the page can be made of, and what can be done with the one selected.
      add({ id: "find-blocks", group: "Blocks", title: "Find blocks on this page…", keywords: "adopt convert turn into button toggle tile suggest", icon: Sparkles, disabled: noPage || !tools.ctx, run: () => { actions.select([]); setFinding(true); } });
      if (!noPage && !off && tools.ctx) {
        for (const preset of BLOCK_PRESETS) {
          add({ id: `insert-block-${preset.id}`, group: "Blocks", title: `Insert block: ${preset.title}`, detail: preset.says, keywords: preset.keywords, icon: Blocks, run: () => insertBlock(preset.id) });
        }
      }
      if (!noPage && tools.picked) {
        const pickedName = tools.picked.block.spec.name;
        if (isDrawn(tools.picked.block.spec)) {
          add({ id: "regenerate-block", group: "Blocks", title: `Regenerate ${pickedName}`, keywords: "rebuild detached changed by hand", icon: Blocks, run: () => tools.apply((current, ctx) => regenerateBlock(current, pageIndex, pickedName, ctx), { select: pickedName }) });
        }
        add({ id: "unblock", group: "Blocks", title: `${pickedName}: not a block any more`, detail: "its components stay", keywords: "detach unwrap ungroup", icon: Blocks, run: () => tools.apply((current, ctx) => deleteBlock(current, pageIndex, pickedName, ctx, { keepParts: true })) });
      }
      if (!noPage && tools.blocks.length > 0) {
        add({ id: "blocks-lit", group: "Blocks", title: tools.lit === "all" ? "Show blocks as they are" : "Show every block lit", keys: "⇧L", keywords: "pressed on state preview", run: () => tools.setLit(tools.lit === "all" ? null : "all") });
        add({ id: "blocks-display", group: "Blocks", title: prefs.display ? "Show block art as drawn" : "Show block art as on the display", keys: "⇧D", keywords: "rgb565 dither colours truth", run: () => setPrefs({ display: !prefs.display }) });
      }
      add({ id: "duplicate", group: "Selection", title: "Duplicate", keys: "⌘D", icon: CopyPlus, disabled: none || off, run: () => actions.duplicate() });
      add({ id: "copy", group: "Selection", title: "Copy", keys: "⌘C", icon: Copy, disabled: none, run: actions.copy });
      add({ id: "paste", group: "Selection", title: "Paste", keys: "⌘V", icon: Clipboard, disabled: noPage || !clip || off, run: () => actions.paste() });
      if (!noPage && !off && facts.freeIds.length > 0) {
        // The ids deleted components left free can be taken by copies too.
        const ids = (count: number) => {
          const taken = facts.freeIds.slice(0, count);
          return `free id${taken.length === 1 ? "" : "s"} ${taken.join(", ")}`;
        };
        if (facts.plain > 0) add({ id: "duplicate-free", group: "Selection", title: `Duplicate into ${ids(facts.plain)}`, keywords: "placeholder slot", icon: CopyPlus, run: () => actions.duplicate(true) });
        if (clip && clip.data.loose.length > 0) add({ id: "paste-free", group: "Selection", title: `Paste into ${ids(clip.data.loose.length)}`, keywords: "placeholder slot", icon: Clipboard, run: () => actions.paste(undefined, true) });
      }
      add({ id: "delete", group: "Selection", title: "Delete", keys: "⌫", icon: Trash2, disabled: none || off, run: actions.remove });
      add({ id: "select-all", group: "Selection", title: "Select everything on the page", keys: "⌘A", disabled: noPage, run: actions.selectAll });
      const aligns: [Align, string, typeof AlignStartVertical][] = [
        ["left", "Align left", AlignStartVertical],
        ["centerX", "Centre horizontally", AlignCenterVertical],
        ["right", "Align right", AlignEndVertical],
        ["top", "Align top", AlignStartHorizontal],
        ["centerY", "Centre vertically", AlignCenterHorizontal],
        ["bottom", "Align bottom", AlignEndHorizontal],
      ];
      for (const [how, title, icon] of aligns) {
        add({ id: `align-${how}`, group: "Selection", title, icon, disabled: noPage || movable.length === 0, run: () => actions.align(how) });
      }
      add({ id: "distribute-x", group: "Selection", title: "Space out evenly, left to right", disabled: noPage || movable.length < 3, run: () => actions.distribute("x") });
      add({ id: "distribute-y", group: "Selection", title: "Space out evenly, top to bottom", disabled: noPage || movable.length < 3, run: () => actions.distribute("y") });
      add({ id: "match-w", group: "Selection", title: "Same width as the one selected last", disabled: noPage || movable.length < 2, run: () => actions.match("w") });
      add({ id: "match-h", group: "Selection", title: "Same height as the one selected last", disabled: noPage || movable.length < 2, run: () => actions.match("h") });
      add({ id: "front", group: "Selection", title: "Bring to front", keys: "]", disabled: none || off, run: () => actions.arrange("front") });
      add({ id: "forward", group: "Selection", title: "Bring forward", keys: "⌘]", disabled: none || off, run: () => actions.arrange("forward") });
      add({ id: "backward", group: "Selection", title: "Send backward", keys: "⌘[", disabled: none || off, run: () => actions.arrange("backward") });
      add({ id: "back", group: "Selection", title: "Send to back", keys: "[", disabled: none || off, run: () => actions.arrange("back") });
      add({ id: "compact", group: "Selection", title: "Compact ids on this page…", keywords: "free placeholder renumber", disabled: noPage || off || !page?.components.some(isPlaceholder), run: compact });
      add({ id: "lock", group: "Selection", title: facts.locked ? "Unlock" : "Lock", keys: "⌘⇧L", disabled: none, run: actions.toggleLocked });
      add({ id: "hide", group: "Selection", title: facts.hidden ? "Show" : "Hide while editing", keys: "⌘⇧H", disabled: none, run: actions.toggleHidden });

      add({ id: "zoom-fit", group: "View", title: "Fit the page", keys: "⇧1", icon: Scan, disabled: noPage, run: () => actions.zoom("fit") });
      add({ id: "zoom-selection", group: "View", title: "Zoom to selection", keys: "⇧2", disabled: none, run: () => actions.zoom("selection") });
      add({ id: "zoom-100", group: "View", title: "Zoom to 100%", keys: "⌘0", disabled: noPage, run: () => actions.zoom(1) });
      add({ id: "zoom-200", group: "View", title: "Zoom to 200%", disabled: noPage, run: () => actions.zoom(2) });
      add({ id: "snap", group: "View", title: prefs.snap ? "Turn snapping off" : "Turn snapping on", keys: "⇧S", run: () => setPrefs({ snap: !prefs.snap }) });
      add({ id: "outlines", group: "View", title: prefs.outlines ? "Hide outlines" : "Show outlines", keys: "⇧O", run: () => setPrefs({ outlines: !prefs.outlines }) });
      add({ id: "rulers", group: "View", title: prefs.rulers ? "Hide rulers" : "Show rulers", keys: "⇧R", run: () => setPrefs({ rulers: !prefs.rulers }) });
      add({ id: "grid", group: "View", title: prefs.grid ? "Hide the pixel grid" : "Show the pixel grid when zoomed in", keys: "⇧G", run: () => setPrefs({ grid: !prefs.grid }) });

      if (!off) {
        add({ id: "add-page", group: "Add", title: "Add a blank page", icon: Plus, run: () => editor.addPage(BLANK_TEMPLATE, catalog) });
        for (const template of catalog?.pages ?? []) {
          if (template.template === BLANK_TEMPLATE) continue;
          add({ id: `add-page-${template.template}`, group: "Add", title: `Add page: ${template.label}`, icon: Plus, run: () => editor.addPage(template.template, catalog) });
        }
        if (catalog) {
          for (const [group, entries] of catalogGroups(catalog)) {
            for (const entry of entries) {
              add({ id: `insert-${entry.type}`, group: "Add", title: `Insert ${entry.label}`, detail: groupTitle(group), keywords: entry.typeName, icon: Plus, run: () => actions.insert(entry) });
            }
          }
        }
      }
      doc.pages.forEach((p, index) => {
        add({ id: `page-${index}`, group: "Pages", title: p.name, detail: `page ${index}`, icon: PanelTop, run: () => selectPage(index) });
      });
      (doc.macros ?? []).forEach((macro, index) => {
        add({
          id: `macro-${index}`,
          group: "Macros",
          title: macro.name || "(unnamed)",
          detail: "macro",
          icon: Workflow,
          run: () => {
            setMacroIndex(index);
            dispatch({ type: "view", view: "macros" });
          },
        });
      });
      doc.pages.forEach((p, pIndex) => {
        p.components.forEach((component, index) => {
          if (index === 0 || isPlaceholder(component)) return;
          add({
            id: `component-${pIndex}-${index}`,
            group: "Components",
            title: componentName(component),
            detail: `${component.typeName} on ${p.name}, id ${index}`,
            run: () => {
              selectPage(pIndex, [index]);
              // Once the page is on the stage.
              setTimeout(() => stageRef.current?.zoom("fit"), 0);
            },
          });
        });
      });
    }
    return list;
    // Built when the palette opens, from what is on screen at that moment.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paletteOpen]);

  // ---- the page ------------------------------------------------------------------------------

  // The height the layers list needs to show everything on this page (it is
  // never under 180 px), and the gap above it.
  const layersRoom = page
    ? 8 +
      Math.max(
        180,
        60 + 28 * page.components.filter((c) => !isPlaceholder(c)).length +
          (page.components.some((c, i) => i > 0 && !isVisual(c) && !isPlaceholder(c)) ? 34 : 0) +
          (page.components.some(isPlaceholder) ? 40 : 0)
      )
    : 0;
  const steps = pipelineSteps(project, dirty, status, build, Date.now());
  const selectedComponent = page?.components[editor.selected];
  const selectedComponents = page && selection.length > 1 ? selection.map((i) => page.components[i]) : undefined;

  const onDrop = async (event: React.DragEvent) => {
    event.preventDefault();
    setDropping(false);
    const picked = await droppedProjectFile(event.dataTransfer);
    if (picked) build.openDropped(picked.file, picked.handle);
    else build.setNotice({ text: "That isn't a .HMI file.", error: true });
  };

  return (
    <TooltipProvider delayDuration={350} skipDelayDuration={200}>
      <div
        data-display-pane
        // contain:inline-size: nothing a panel holds (one long line of code is
        // enough) may widen the pane, and with it the whole window. The pane
        // takes the width its container gives it.
        className="relative flex h-full min-h-0 w-full min-w-0 flex-col bg-slate-950 text-left text-[13px] text-slate-200 antialiased [contain:inline-size]"
        onDragOver={(event) => {
          if (!status || !event.dataTransfer.types.includes("Files")) return;
          event.preventDefault();
          setDropping(true);
        }}
        onDragLeave={(event) => {
          if (event.currentTarget === event.target) setDropping(false);
        }}
        onDrop={onDrop}
      >
        <TopBar
          project={project}
          recent={recent}
          build={build}
          steps={steps}
          structure={structure}
          canUndo={editor.canUndo}
          canRedo={editor.canRedo}
          onUndo={() => dispatch({ type: "undo" })}
          onRedo={() => dispatch({ type: "redo" })}
          onRevert={() => dispatch({ type: "revert" })}
          onPalette={() => setPaletteOpen(true)}
          onShortcuts={() => setShortcutsOpen(true)}
        />

        {build.notice && (
          <div
            data-notice={build.notice.error ? "error" : "info"}
            role={build.notice.error ? "alert" : "status"}
            className={cn(
              "flex shrink-0 items-start gap-2 border-b px-4 py-2 text-[13px] leading-5",
              build.notice.error
                ? "border-red-400/20 bg-red-400/10 text-red-200"
                : "border-slate-800 bg-slate-900 text-slate-300"
            )}
          >
            {build.notice.error && <TriangleAlert className="mt-0.5 size-4 shrink-0 text-red-400" />}
            <span className="min-w-0 flex-1 whitespace-pre-wrap break-words">{build.notice.text}</span>
            {build.notice.action && (
              <button
                onClick={build.notice.action.run}
                data-action="notice-action"
                className={cn(
                  "shrink-0 rounded-md border px-2 text-xs leading-6 outline-none focus-visible:ring-1",
                  build.notice.error
                    ? "border-red-400/40 text-red-100 hover:bg-red-400/15 focus-visible:ring-red-300"
                    : "border-slate-600 text-slate-100 hover:bg-slate-800 focus-visible:ring-sky-500"
                )}
              >
                {build.notice.action.label}
              </button>
            )}
            <button
              aria-label="Dismiss"
              data-action="dismiss-notice"
              onClick={() => build.setNotice(null)}
              className="shrink-0 rounded-md p-1 opacity-70 outline-none hover:bg-white/10 hover:opacity-100 focus-visible:ring-1 focus-visible:ring-sky-500"
            >
              <X className="size-3.5" />
            </button>
          </div>
        )}

        {!status ? (
          <NoServer onRetry={connect} />
        ) : !project || !page ? (
          <NoProject
            recent={recent}
            busy={build.busy === "open"}
            onOpen={build.openFile}
            onReopen={build.reopen}
          />
        ) : (
          <div className="flex min-h-0 flex-1 gap-2 p-2">
            <aside className="flex w-[264px] shrink-0 flex-col gap-2">
              <Navigator
                className={view === "page" ? "shrink-0" : "max-h-full"}
                // Up to 60% of the column, and more where the page being shown has few layers to list.
                style={view === "page" ? { maxHeight: `max(64%, calc(100% - ${layersRoom}px))` } : undefined}
                project={project}
                doc={doc}
                drawn={tools.preview.pages}
                images={tools.preview.images}
                fontProvider={fontProvider}
                view={view}
                pageIndex={pageIndex}
                problems={problems}
                structure={structure}
                catalog={catalog}
                onSelectPage={(index) => selectPage(index)}
                onView={(next) => dispatch({ type: "view", view: next })}
                onAddPage={(template) => editor.addPage(template, catalog)}
                onDuplicatePage={editor.duplicatePage}
                onDeletePage={async (index) => {
                  const target = doc.pages[index];
                  const count = target.components.filter((c, i) => i > 0 && !isPlaceholder(c)).length;
                  const moved = pageIdChanges(doc.pages, doc.pages.filter((_, i) => i !== index));
                  const ok =
                    (count === 0 && moved.length === 0) ||
                    (await confirm({
                      title: `Delete the page ${target.name}?`,
                      body: (
                        <>
                          {count > 0 &&
                            `Its ${count} component${count === 1 ? "" : "s"} and their code go with it. `}
                          Undo brings it back.
                          {moved.length > 0 && (
                            <>
                              {" "}
                              {idChangeWarning(moved)}
                              <IdChangeList changes={moved} />
                            </>
                          )}
                        </>
                      ),
                      confirm: moved.length > 0 ? "Delete and change ids" : "Delete page",
                      danger: true,
                    }));
                  if (ok) editor.deletePage(index);
                }}
                onMovePage={async (from, before) => {
                  const next = doc.pages.slice();
                  const [moving] = next.splice(from, 1);
                  next.splice(before > from ? before - 1 : before, 0, moving);
                  const moved = pageIdChanges(doc.pages, next);
                  if (await agreeToIds("Moving the page changes page ids", moved, "Move and change ids")) {
                    editor.movePage(from, before);
                  }
                }}
                onRenamePage={(index, name) => rename(index, 0, name)}
                pageNameProblem={(index, name) => nameProblemOf(index, 0, name)}
              />
              {view === "page" && (
                <Layers
                  page={page}
                  blocks={tools.blocks.map((block) => ({
                    name: block.spec.name,
                    kind: block.spec.kind,
                    copies: block.spec.repeat?.count ?? 0,
                    state: tools.statuses.get(block.spec.name)?.state,
                    indexes: block.indexes,
                  }))}
                  openBlock={tools.openBlock}
                  onSelectBlock={tools.selectBlock}
                  onSelectPart={tools.selectPart}
                  selection={selection}
                  locked={lockedIndexes}
                  hidden={hiddenIndexes}
                  structure={structure}
                  onSelect={actions.select}
                  onRename={(index, name) => rename(pageIndex, index, name)}
                  nameProblem={(index, name) => nameProblemOf(pageIndex, index, name)}
                  onRenameBlock={tools.ctx ? naming.rename : undefined}
                  blockNameProblem={naming.problem}
                  onReorder={reorder}
                  onUseFreeId={(id) => {
                    setSlot(id);
                    setInsertOpen(true);
                  }}
                  onCompact={compact}
                  onSetFlag={(flag, indexes, on) =>
                    flags.setFlag(flag, indexes.map((i) => layerId(page, page.components[i])), on)
                  }
                />
              )}
            </aside>

            <main className="flex min-w-0 flex-1 flex-col gap-2">
              {view === "macros" && doc.macros ? (
                <MacroEditor
                  macros={doc.macros}
                  selected={macroIndex}
                  onSelect={setMacroIndex}
                  context={codeContext}
                  reveal={reveal}
                  renderTools={(index, selectedLines) => (
                    <EventCodeTools
                      doc={doc}
                      place={{ kind: "macro", macro: index }}
                      selection={selectedLines}
                      synced={editor.propagated}
                      onApply={(next) => editor.applyDoc(next)}
                      onJump={jump}
                    />
                  )}
                  onChange={editor.editMacros}
                  onEditEnd={() => dispatch({ type: "endEdit" })}
                  confirm={confirm}
                  callersOf={macroCallers}
                />
              ) : view === "program" ? (
                <ProgramView
                  code={doc.program}
                  macroNames={macroNames}
                  context={codeContext}
                  reveal={reveal}
                  renderTools={(selectedLines) => (
                    <EventCodeTools
                      doc={doc}
                      place={{ kind: "program" }}
                      selection={selectedLines}
                      synced={editor.propagated}
                      onApply={(next) => editor.applyDoc(next)}
                      onJump={jump}
                    />
                  )}
                  onChange={editor.editProgram}
                  onEditEnd={() => dispatch({ type: "endEdit" })}
                />
              ) : view === "assets" && status ? (
                <AssetsView
                  project={project}
                  doc={doc}
                  status={status}
                  dirty={dirty}
                  onProjectChanged={(next, change) => {
                    // Ids that were free are taken out by a compaction: a block that still remembers one forgets it.
                    const gone = project.pictures.filter((picture) => picture.free).map((picture) => picture.id);
                    build.resourcesChanged(next, change);
                    const moves = change.action === "compacted" ? change.moves : undefined;
                    if (!moves) return;
                    // What the blocks remember about pictures is in comment lines and generated
                    // code, which the server leaves alone: they follow here, as an edit to save.
                    dispatch({ type: "change", apply: (state) => ({ doc: renumberPictures(state.doc, moves, gone) }) });
                  }}
                  onShowComponent={(pageIndex, index) =>
                    dispatch({ type: "selectPage", pageIndex, selection: index > 0 ? [index] : [] })
                  }
                />
              ) : view === "ids" ? (
                <IdMap
                  pages={doc.pages}
                  opened={build.openedIds ?? undefined}
                  projectName={project.name}
                  project={project}
                  interfaceText={interfaceText}
                  onShowPage={(pageIndex) => dispatch({ type: "selectPage", pageIndex })}
                  onShowComponent={(pageIndex, index) => dispatch({ type: "selectPage", pageIndex, selection: [index] })}
                />
              ) : view === "flow" ? (
                <FlowView
                  project={project}
                  doc={doc}
                  status={status}
                  // As the canvas draws them: blocks show before their pictures are made.
                  images={tools.preview.images}
                  drawn={tools.preview.pages}
                  fontProvider={fontProvider}
                  onApply={(next) => editor.applyDoc(next)}
                  onShowPage={(pageIndex) => dispatch({ type: "selectPage", pageIndex })}
                  onShowComponent={(pageIndex, index) =>
                    dispatch({ type: "selectPage", pageIndex, selection: index > 0 ? [index] : [] })
                  }
                  onJump={jump}
                />
              ) : view === "theme" ? (
                <ThemeView
                  project={project}
                  doc={doc}
                  tools={tools}
                  fontProvider={fontProvider}
                  display={prefs.display}
                  onDisplay={(display) => setPrefs({ display })}
                  onApply={(next, key) => editor.applyDoc(next, key)}
                  onEditEnd={() => dispatch({ type: "endEdit" })}
                  onShowPage={(index) => dispatch({ type: "selectPage", pageIndex: index })}
                />
              ) : view === "layouts" ? (
                <LayoutsView
                  project={project}
                  doc={doc}
                  drawn={tools.preview.pages}
                  images={tools.preview.images}
                  fontProvider={fontProvider}
                  onApply={(next) => editor.applyDoc(next)}
                  onNotice={build.setNotice}
                  onShowPage={(index) => dispatch({ type: "selectPage", pageIndex: index })}
                  onShowComponent={(index, component) => dispatch({ type: "selectPage", pageIndex: index, selection: [component] })}
                />
              ) : view === "search" ? (
                <section
                  data-view="search"
                  className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border border-slate-800 bg-slate-900"
                >
                  <ProjectSearch
                    className="min-h-0 flex-1"
                    doc={doc}
                    autoFocus
                    onJump={(match) => jump(match.place, match.line, match.from, match.to)}
                    onReplace={(next) => editor.applyDoc(next)}
                  />
                </section>
              ) : view === "linked" ? (
                <section
                  data-view="linked"
                  className="flex min-h-0 flex-1 flex-col overflow-y-auto rounded-lg border border-slate-800 bg-slate-900 p-5"
                >
                  <header className="mb-4 max-w-2xl shrink-0">
                    <h1 className="text-base font-semibold text-slate-50">Repeated code</h1>
                    <p className="mt-1 text-[13px] leading-relaxed text-slate-400">
                      Pages that look alike often carry the same event code. Here it can be kept
                      the same everywhere, or moved into a macro that each event calls.
                    </p>
                  </header>
                  <LinkedCodePanel doc={doc} onApply={(next) => editor.applyDoc(next)} onJump={jump} />
                </section>
              ) : (
                <Stage
                  ref={stageRef}
                  project={project}
                  page={page}
                  images={tools.preview.images}
                  shown={tools.shown.page ? { page: tools.shown.page, pressed: tools.shown.pressed } : undefined}
                  unitOf={tools.unit}
                  unitLabel={tools.unitLabel}
                  onOpenUnit={(index) => blockAt(page, index) && tools.selectPart(index)}
                  blocks={blocksOffered}
                  onPickBlock={insertBlock}
                  blockView={
                    tools.blocks.length > 0
                      ? {
                          lit: tools.lit === "all",
                          onLit: (lit) => tools.setLit(lit ? "all" : null),
                          display: tools.blocks.some((block) => isDrawn(block.spec)) ? prefs.display : null,
                          onDisplay: (display) => setPrefs({ display }),
                        }
                      : undefined
                  }
                  fontProvider={fontProvider}
                  pressed={pressed}
                  selection={selection}
                  locked={lockedIndexes}
                  hidden={hiddenIndexes}
                  prefs={prefs}
                  onPrefs={setPrefs}
                  catalog={catalog}
                  facts={facts}
                  actions={actions}
                  placing={
                    placingBlock
                      ? {
                          label: placingBlock.title,
                          hint: `Click on the page to place the ${placingBlock.title.toLowerCase()}, or drag to give it a size. Its parts get new ids from ${page.components.length} on; no existing id moves. Esc cancels.`,
                        }
                      : placing
                  }
                  insertOpen={insertOpen}
                  onInsertOpenChange={setInsertOpen}
                  slot={slot}
                  onSlot={setSlot}
                  onPlace={place}
                  onRectsChange={tools.setRects}
                  onDuplicate={(indexes, key) => editor.duplicateComponents(indexes, undefined, key)}
                  onEditEnd={() => dispatch({ type: "endEdit" })}
                  textOf={tools.textOf}
                  onTextCommit={(index, text) => {
                    // A block's label is the block's to change; any other text is the component's own.
                    if (!tools.commitText(index, text)) editor.editComponent(index, (c) => withValues(c, { txt: text }));
                  }}
                />
              )}
              {build.logOpen && (
                <BuildDrawer job={build.job} onClose={() => build.setLogOpen(false)} locate={locateError} />
              )}
            </main>

            {view === "page" && selectedComponent && (
              <aside
                data-inspector
                className="flex w-[360px] shrink-0 flex-col overflow-hidden rounded-lg border border-slate-800 bg-slate-900"
              >
                {finding ? (
                  <FindBlocksPanel
                    project={project}
                    doc={doc}
                    page={page}
                    pageIndex={pageIndex}
                    tools={tools}
                    images={images}
                    fontProvider={fontProvider}
                    onClose={() => setFinding(false)}
                  />
                ) : (
                <div className="min-h-0 flex-1 overflow-y-auto p-3">
                  {tools.picked ? (
                    <BlockInspector
                      key={`${pageIndex}/${tools.picked.block.spec.name}`}
                      project={project}
                      doc={doc}
                      page={page}
                      pageIndex={pageIndex}
                      picked={tools.picked}
                      tools={tools}
                      images={images}
                      display={prefs.display}
                      macroNames={macroNames}
                      naming={naming}
                      onFontAdded={(next) => build.resourcesChanged(next, { renumbered: false })}
                      onEventChange={(index, section, code) => editor.editEventCode(index, section, code)}
                      onEditEnd={() => dispatch({ type: "endEdit" })}
                      renderEventTools={(index, section, selectedLines) => (
                        <EventCodeTools
                          doc={doc}
                          place={{ kind: "event", page: pageIndex, component: index, section }}
                          selection={selectedLines}
                          synced={editor.propagated}
                          onApply={(next) => editor.applyDoc(next)}
                          onJump={jump}
                        />
                      )}
                    />
                  ) : (
                  <>
                  {selection.length === 0 && tools.ctx && (
                    <PageBlocksCard
                      doc={doc}
                      page={page}
                      pageIndex={pageIndex}
                      tools={tools}
                      onFind={() => setFinding(true)}
                      onShowLayouts={() => dispatch({ type: "view", view: "layouts" })}
                      onInsert={() => setInsertOpen(true)}
                      system={isKeyboardPageName(page.name, keyboardPages)}
                    />
                  )}
                  {tools.partOf && (
                    <PartBanner
                      name={componentName(page.components[selection[0]])}
                      blockName={tools.partOf.block.spec.name}
                      kind={tools.partOf.block.spec.kind}
                      roles={Object.keys(tools.partOf.copy.instance.parts).filter(
                        (role) => tools.partOf!.copy.instance.parts[role] === componentName(page.components[selection[0]])
                      )}
                      drawn={isDrawn(tools.partOf.block.spec)}
                      onBack={() => tools.selectBlock(tools.partOf!.block.spec.name)}
                    />
                  )}
                  {selection.length > 0 && selection.every((index) => index < page.components.length && !blockAt(page, index)) && (
                    <BlockOffer doc={doc} page={page} pageIndex={pageIndex} selection={selection} tools={tools} />
                  )}
                  <PropertyPanel
                    key={`${pageIndex}/${editor.selected}`}
                    project={project}
                    component={selectedComponent}
                    components={selectedComponents}
                    page={page}
                    pages={doc.pages}
                    macroNames={macroNames}
                    codeContext={pageCodeContext}
                    onRename={(name) => rename(pageIndex, editor.selected, name)}
                    nameProblemOf={(name) => nameProblemOf(pageIndex, editor.selected, name)}
                    nameLocked={
                      editor.selected === 0 && isKeyboardPageName(page.name, keyboardPages)
                        ? "Nextion Editor finds its keyboard pages by name, so this one can't be renamed."
                        : tools.partOf
                          ? `A part of the block ${tools.partOf.block.spec.name}: the block, its code and the firmware know it by this name. Rename the block, and its parts follow.`
                          : undefined
                    }
                    keyboards={keyboards}
                    renderEventTools={(section, selectedLines) => (
                      <EventCodeTools
                        doc={doc}
                        place={{ kind: "event", page: pageIndex, component: editor.selected, section }}
                        selection={selectedLines}
                        synced={editor.propagated}
                        onApply={(next) => editor.applyDoc(next)}
                        onJump={jump}
                      />
                    )}
                    reveal={
                      eventReveal && eventReveal.page === pageIndex && eventReveal.component === editor.selected
                        ? eventReveal
                        : null
                    }
                    onRevealed={() => setEventReveal(null)}
                    pressedPreview={pressed}
                    onPressedPreviewChange={setPressed}
                    onChange={(values, key) =>
                      selection.length > 1
                        ? editor.editComponents(selection, (c) => withValues(c, values), `multi/${key}`)
                        : editor.editComponent(editor.selected, (c) => withValues(c, values), key)
                    }
                    onEventChange={(section, code) => editor.editEventCode(editor.selected, section, code)}
                    onEditEnd={() => dispatch({ type: "endEdit" })}
                  />
                  </>
                  )}
                </div>
                )}
              </aside>
            )}
          </div>
        )}

        {dropping && (
          <div className="pointer-events-none absolute inset-2 z-40 flex items-center justify-center rounded-lg border-2 border-dashed border-sky-400 bg-slate-950/80">
            <p className="text-base font-medium text-sky-100">Drop the .HMI file to open it</p>
          </div>
        )}

        <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} commands={commands} />
        <ProjectSetup editor={editor} build={build} status={status} />
        <ShortcutsSheet open={shortcutsOpen} onOpenChange={setShortcutsOpen} />
        {confirmDialog}
      </div>
    </TooltipProvider>
  );
};
