// Block art: pictures of buttons, toggles, tiles and the rest, drawn on a
// canvas from a description. See README.md.

import { ICON_NAMES as ICONS } from "./icons";
import { KINDS } from "./looks";
import { BlockKind, LookField } from "./types";

export type {
  ArtRequest,
  BlockKind,
  BlockLook,
  BlockState,
  Ctx2D,
  LabelBox,
  LookField,
  NamedLabelBox,
  PartBox,
  SheetItem,
  Theme,
  Tone,
} from "./types";

export { DEFAULT_THEME, THEMES, THEME_FIELDS, THEME_STAGE, THEME_VALVE, THEME_DAYLIGHT } from "./theme";
export {
  blockCanvas,
  clearArtCache,
  defaultLook,
  drawBackdrop,
  drawBlock,
  drawSheet,
  labelBox,
  labelBoxes,
  partBoxes,
  renderBlock,
  renderSheet,
  statesOf,
} from "./render";
export type { Finish, SheetOptions } from "./render";
export { quantise565 } from "./quantise";
export type { DitherMode } from "./quantise";
export { encodePng, pngBytes } from "./png";
export { ART_VERSION, artHash } from "./hash";
export { drawIcon, hasIcon } from "./icons";
export { TYPEFACES } from "./text";
export { parseColour, to565, toHex } from "./colour";

/** Which kinds can be drawn today. */
export const DRAWABLE_KINDS: BlockKind[] = Object.keys(KINDS) as BlockKind[];

export const ICON_NAMES: string[] = ICONS;

/** What the inspector offers for a look: label, control, choices, default. */
export function lookFields(kind: BlockKind): LookField[] {
  return KINDS[kind]?.fields ?? [];
}
