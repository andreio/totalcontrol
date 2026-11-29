// What the insert palette shows for each block it offers.

import type { PaletteBlock } from "../../canvas/insertPalette";
import { defaultLook } from "../art";
import type { Theme } from "../art/types";
import { BLOCK_PRESETS } from "./ops";

/** The palette's blocks, drawn in the project's theme. */
export function paletteBlocks(theme: Theme): PaletteBlock[] {
  return BLOCK_PRESETS.map((preset) => {
    const size = preset.shown ?? preset.size;
    const repeat = preset.spec.repeat;
    return {
      id: preset.id,
      title: preset.title,
      says: preset.says,
      keywords: preset.keywords,
      art: {
        kind: preset.kind,
        look: { ...defaultLook(preset.kind, theme), ...preset.spec.look },
        theme,
        state: "normal",
        width: size.w,
        height: size.h,
        // What shows a choice or a level shows one, so that it reads as what it is.
        ...(preset.kind === "segmented" ? { value: 0 } : preset.kind === "meter" ? { value: 0.6 } : {}),
      },
      copies: repeat ? { count: repeat.count, cols: repeat.cols ?? repeat.count } : undefined,
    };
  });
}
