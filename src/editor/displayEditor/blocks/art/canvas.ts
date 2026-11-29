// Canvases the art draws into before it reaches the caller's.

import { Ctx2D } from "./types";

export type AnyCanvas = OffscreenCanvas | HTMLCanvasElement;

export function makeCanvas(width: number, height: number): AnyCanvas {
  const w = Math.max(1, Math.round(width));
  const h = Math.max(1, Math.round(height));
  if (typeof OffscreenCanvas !== "undefined") return new OffscreenCanvas(w, h);
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  return canvas;
}

export function contextOf(canvas: AnyCanvas, readBack = false): Ctx2D {
  const ctx = canvas.getContext("2d", readBack ? { willReadFrequently: true } : undefined) as Ctx2D | null;
  if (!ctx) throw new Error("no 2D canvas context");
  return ctx;
}

let measuring: Ctx2D | null = null;

/** A context for measuring text; nothing is ever drawn to it. */
export function measureContext(): Ctx2D {
  if (!measuring) measuring = contextOf(makeCanvas(1, 1));
  return measuring;
}
