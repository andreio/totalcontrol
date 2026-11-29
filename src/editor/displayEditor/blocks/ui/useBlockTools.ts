// What the pane knows about blocks at any moment: the blocks of the page
// being shown and whether each still is what it describes, which block the
// selection is, how the pages are to be drawn, and the way block operations
// reach the document (one undo step each, a refusal said in plain words).

import React from "react";
import type { Catalog, DisplayPage, DisplayProject, FirmwareInfo } from "../../api";
import type { Doc } from "../../document";
import { componentName, isVisual, Rect, rectOf } from "../../model";
import type { PictureImages } from "../../render";
import type { DisplayEditor } from "../../useDisplayEditor";
import type { TextTarget } from "../../canvas/textTarget";
import { componentText } from "../../canvas/textTarget";
import { lookFields } from "../art";
import { BlockStatus, checkPage, updateBlock } from "../blocks";
import { blockContext } from "../browser";
import { lookOf } from "../plan";
import { BlockConsent, BlockContext, BlockError } from "../types";
import { blockAt, BlockCopy, boxOf, isDrawn, PageBlock, pageBlocksInfo, placeParts, unitOf } from "./ops";
import { buildPreview, litPage, Preview } from "./preview";

/** The block the selection is, when it is one. */
export type Picked = {
  block: PageBlock;
  /** The copies the selection touches; all of them for a grid or a single block. */
  copies: BlockCopy[];
  status: BlockStatus | undefined;
};

type Notify = (notice: { text: string; error: boolean; action?: { label: string; run: () => void } } | null) => void;

type Args = {
  editor: DisplayEditor;
  project: DisplayProject | null;
  catalog: Catalog | null;
  images: PictureImages;
  /** Show the display's own colours (RGB565, dithered). */
  display: boolean;
  firmware: FirmwareInfo | null | undefined;
  notify: Notify;
};

const NO_BLOCKS: PageBlock[] = [];
const NO_STATUS = new Map<string, BlockStatus>();

export function useBlockTools({ editor, project, catalog, images, display, firmware, notify }: Args) {
  const { doc, page, pageIndex, selection } = editor;
  // The block whose parts are picked one by one (it was "entered"); null: blocks are picked whole.
  const [openBlock, setOpenBlock] = React.useState<string | null>(null);
  // Blocks shown pressed / on / chosen on the canvas: names, or everything.
  const [lit, setLit] = React.useState<ReadonlySet<string> | "all" | null>(null);

  const fonts = project?.fonts;
  const pictures = project?.pictures;
  const ctx = React.useMemo<BlockContext | null>(
    () => (project && catalog ? blockContext(project, catalog, doc) : null),
    // The context reads the fonts, the pictures and the theme (the startup script holds it).
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [fonts, pictures, catalog, doc.program]
  );

  const blocks = page ? pageBlocksInfo(page) : NO_BLOCKS;
  const statuses = React.useMemo(() => {
    if (!ctx || blocks.length === 0) return NO_STATUS;
    return new Map(checkPage(doc, pageIndex, ctx).map((status) => [status.name, status]));
    // `blocks` follows from the page, which follows from the document.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc, pageIndex, ctx]);

  // Another page: nothing is entered or lit any more.
  const pageName = page?.name;
  React.useEffect(() => {
    setOpenBlock(null);
    setLit(null);
  }, [pageName, project?.session]);

  // ---- how the pages are drawn -------------------------------------------------------

  const preview = React.useMemo<Preview>(() => buildPreview(doc, ctx, images, display), [doc, ctx, images, display]);
  const shown = React.useMemo(() => {
    const drawn = preview.pages[pageIndex] ?? page;
    if (!drawn || !ctx || lit === null) return { page: drawn, pressed: [] as number[] };
    return litPage(drawn, lit, ctx);
  }, [preview, pageIndex, page, ctx, lit]);

  // ---- what the selection is -----------------------------------------------------------

  const picked = React.useMemo<Picked | null>(() => {
    if (!page || selection.length === 0) return null;
    let found: PageBlock | null = null;
    const copies = new Set<BlockCopy>();
    for (const index of selection) {
      const at = blockAt(page, index);
      if (!at || (found && at.block !== found)) return null;
      found = at.block;
      copies.add(at.copy);
    }
    if (!found || found.spec.name === openBlock) return null;
    const whole = !found.spec.repeat || found.spec.repeat.cols !== undefined;
    return {
      block: found,
      copies: whole ? found.copies : found.copies.filter((copy) => copies.has(copy)),
      status: statuses.get(found.spec.name),
    };
  }, [page, selection, openBlock, statuses]);

  /** The block a single selected part belongs to, while that block is open. */
  const partOf = React.useMemo(() => {
    if (!page || selection.length !== 1 || picked) return null;
    return blockAt(page, selection[0]);
  }, [page, selection, picked]);

  // ---- changing the document -------------------------------------------------------------

  /**
   * Run a block operation on the document as one undo step. `select` names
   * the block to select afterwards (or lists the components; a function is
   * asked after the operation ran). A `BlockError` is shown as a notice and
   * nothing changes. Returns whether it worked.
   */
  const apply = (
    change: (doc: Doc, ctx: BlockContext) => Doc,
    options: { key?: string; select?: string | number[] | null | (() => string | number[]); agreed?: boolean } = {}
  ): boolean => {
    if (!ctx) {
      notify({ text: "Blocks need a server that can add components (hmi-server with the catalog).", error: true });
      return false;
    }
    try {
      const next = change(doc, options.agreed ? { ...ctx, allowMoves: true } : ctx);
      let place: { selection: number[] } | undefined;
      if (options.select !== undefined) {
        const after = next.pages[pageIndex];
        const name = typeof options.select === "function" ? options.select() : options.select;
        place = {
          selection:
            name === null || !after
              ? []
              : Array.isArray(name)
                ? name
                : (pageBlocksInfo(after).find((block) => block.spec.name === name)?.visual ?? []),
        };
        if (typeof name === "string" && name === openBlock) setOpenBlock(null);
      }
      if (next === doc && !place) return true;
      editor.applyDoc(next, options.key, place);
      return true;
    } catch (error) {
      if (!(error instanceof BlockError)) throw error;
      const text = error.message.replace(/^./, (c) => c.toUpperCase()).replace(/([^.?!])$/, "$1.");
      // A change the firmware would notice is only made once the user has said so.
      if (error instanceof BlockConsent) {
        notify({
          text,
          error: true,
          action: {
            label: "Change it anyway",
            run: () => {
              notify(null);
              apply(change, { ...options, agreed: true });
            },
          },
        });
      } else notify({ text, error: true });
      return false;
    }
  };

  /** Components put somewhere (drag, nudge, align): blocks move as one thing. */
  const setRects = (rects: { index: number; rect: Rect }[], key?: string) => {
    const next = placeParts(doc, pageIndex, rects, ctx, openBlock);
    if (next !== doc) editor.applyDoc(next, key);
  };

  /** Select components as the canvas and the lists ask for it; leaving an open block closes it. */
  const select = (indexes: number[]) => {
    if (openBlock !== null && page) {
      const inside = indexes.some((index) => blockAt(page, index)?.block.spec.name === openBlock);
      if (!inside) setOpenBlock(null);
    }
    editor.dispatch({ type: "select", selection: indexes });
  };

  const selectBlock = (name: string, copy?: number) => {
    const block = blocks.find((entry) => entry.spec.name === name);
    if (!block) return;
    if (openBlock !== null) setOpenBlock(null);
    const whole = !block.spec.repeat || block.spec.repeat.cols !== undefined;
    const indexes = whole || copy === undefined ? block.visual : (block.copies[copy]?.visual ?? block.visual);
    // A block with nothing on screen (it can't be, but a broken one may) is picked by what is left of it.
    editor.dispatch({ type: "select", selection: indexes.length > 0 ? indexes : block.indexes });
  };

  /** Pick one part of a block by itself: the block is opened for that. */
  const selectPart = (index: number) => {
    if (!page) return;
    const at = blockAt(page, index);
    setOpenBlock(at ? at.block.spec.name : null);
    editor.dispatch({ type: "select", selection: [index] });
  };

  /** The components picked together with one (see `unitOf`). */
  const unit = React.useCallback(
    (index: number) => (page ? unitOf(page, index, openBlock) : [index]),
    [page, openBlock]
  );

  /** What the canvas says about a selection that is a block; null for anything else. */
  const unitLabel = (indexes: number[]): string | null => {
    if (!page || indexes.length === 0) return null;
    const at = blockAt(page, indexes[0]);
    if (!at || at.block.spec.name === openBlock) return null;
    if (!indexes.every((index) => at.block.indexes.includes(index))) return null;
    const box = boxOf(page, at.block);
    const { spec } = at.block;
    // Copies that were placed one by one are one thing only when all of them are picked.
    const whole = !spec.repeat || spec.repeat.cols !== undefined;
    if (!whole && !at.block.visual.every((index) => indexes.includes(index))) return null;
    const copies = spec.repeat ? `  × ${spec.repeat.count}` : "";
    return `${spec.name}  ${spec.kind}${copies}${box ? `  ${box.x}, ${box.y}  ${box.w} × ${box.h}` : ""}`;
  };

  /**
   * What a double click on a component edits. A block's label is the block's
   * to say (the art holds it, or its text component follows it); any other
   * text is the component's own.
   */
  const textOf = (index: number): TextTarget | null | undefined => {
    if (!page || !ctx) return undefined;
    const at = blockAt(page, index);
    if (!at || at.block.spec.name === openBlock || !isDrawn(at.block.spec)) return undefined;
    const { spec } = at.block;
    if (!lookFields(spec.kind).some((field) => field.key === "label")) return null;
    const look = lookOf(spec, ctx);
    const anchor = at.copy.anchor > 0 ? page.components[at.copy.anchor] : null;
    if (!anchor) return null;
    const labelName = at.copy.instance.parts.label;
    const label = labelName ? page.components.find((c, i) => i > 0 && componentName(c) === labelName) : undefined;
    const live = label ? componentText(label, project?.fonts ?? [], labelName!) : null;
    const rect = rectOf(anchor);
    return {
      rect: live?.rect ?? rect,
      value: look.label ?? "",
      max: live?.max,
      multiline: false,
      align: live?.align ?? "center",
      size: live?.size ?? Math.max(12, Math.min(28, Math.round(rect.h * 0.45))),
      colour: live?.colour,
      label: `Label of ${spec.name}`,
    };
  };

  /** A text typed on the canvas: into the block's label, or the component's `txt`. Returns false if it was not a block's. */
  const commitText = (index: number, text: string): boolean => {
    if (!page || !ctx) return false;
    const at = blockAt(page, index);
    if (!at || at.block.spec.name === openBlock || !isDrawn(at.block.spec)) return false;
    const name = at.block.spec.name;
    apply((current, context) => updateBlock(current, pageIndex, name, (spec) => ({ ...spec, look: { ...spec.look, label: text } }), context));
    return true;
  };

  return {
    ctx,
    firmware: firmware ?? undefined,
    blocks,
    statuses,
    preview,
    shown,
    picked,
    partOf,
    openBlock,
    setOpenBlock,
    lit,
    setLit,
    apply,
    setRects,
    select,
    selectBlock,
    selectPart,
    unit,
    unitLabel,
    textOf,
    commitText,
  };
}

export type BlockTools = ReturnType<typeof useBlockTools>;

/** The visual components of a page that belong to no block. */
export const looseComponents = (page: DisplayPage) => {
  const owned = new Set(pageBlocksInfo(page).flatMap((block) => block.indexes));
  return page.components.map((_, index) => index).filter((index) => index > 0 && !owned.has(index) && isVisual(page.components[index]));
};
