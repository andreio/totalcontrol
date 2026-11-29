import { CatalogComponent } from "../api";
import { Align } from "../canvas/geometry";
import { Arrange } from "../document";

/**
 * Whether pages and components can be added, removed and reordered:
 * "on" with a server that can save it, "preview" with the development
 * catalog (works here, can't be saved), "off" otherwise.
 */
export type Structure = "on" | "preview" | "off";

export const STRUCTURE_OFF_REASON =
  "This hmi-server can't add, delete or reorder components and pages yet.";

export type ZoomTarget = "fit" | "selection" | "in" | "out" | number;

/** Everything that can be done to the selection and the view of a page. */
export type CanvasActions = {
  select: (indexes: number[]) => void;
  selectAll: () => void;
  copy: () => void;
  cut: () => void;
  /**
   * At a page position, or where the copies came from. The copies get new ids
   * at the end of the page; with `intoFreeIds` they first take the ids that
   * deleted components left free.
   */
  paste: (at?: { x: number; y: number }, intoFreeIds?: boolean) => void;
  duplicate: (intoFreeIds?: boolean) => void;
  remove: () => void;
  align: (how: Align) => void;
  distribute: (axis: "x" | "y") => void;
  /** Give the selection the width or height of the component selected last. */
  match: (dimension: "w" | "h") => void;
  arrange: (how: Arrange) => void;
  toggleLocked: () => void;
  toggleHidden: () => void;
  /** Arm the canvas to place a new component (or add it at once if it has no place). */
  insert: (entry: CatalogComponent) => void;
  zoom: (to: ZoomTarget) => void;
};

/** What the current selection allows, for enabling buttons and menu items. */
export type SelectionFacts = {
  count: number;
  /** Selected components that can be moved: on screen, not locked, not hidden. */
  movable: number;
  locked: boolean;
  hidden: boolean;
  canPaste: boolean;
  structure: Structure;
  /** How many plain components a paste adds: what it can put into free ids (a block's parts always get new ids). */
  clipCount: number;
  /** Selected components that a duplicate copies as components, not as part of a block: what it can put into free ids. */
  plain: number;
  /** The ids deleted components left free on the page being shown. */
  freeIds: number[];
};
