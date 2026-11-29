// Sizes the nodes and the lines agree on. A page node places its thumbnail
// by these numbers, and the lines find a control's place on it by the same.

import type { Rect } from "./graph";
import type { Point } from "./layout";

export const NODE_W = 256;
export const NODE_PAD = 8;
export const HEADER_H = 30;
export const THUMB_W = NODE_W - NODE_PAD * 2;
export const THUMB_X = NODE_PAD;
export const THUMB_Y = HEADER_H;

export const GHOST_W = 168;
export const FIRMWARE_MIN_W = 820;
export const FIRMWARE_MAX_W = 1180;

export const thumbHeight = (width: number, height: number) => Math.round((THUMB_W * height) / width);

/** A first guess at a page node's height, until it has been measured. */
export const pageNodeHeight = (width: number, height: number) => HEADER_H + thumbHeight(width, height) + 62;

/** Where the middle of a component is on its page's node, from the node's corner. */
export function controlPoint(rect: Rect, width: number, height: number): Point {
  const scale = THUMB_W / width;
  const clamp = (value: number, max: number) => Math.max(3, Math.min(max - 3, value));
  return {
    x: THUMB_X + clamp((rect.x + rect.w / 2) * scale, THUMB_W),
    y: THUMB_Y + clamp((rect.y + rect.h / 2) * scale, thumbHeight(width, height)),
  };
}
