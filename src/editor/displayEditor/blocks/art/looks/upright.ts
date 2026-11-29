// Sliders and meters stand upright when their box is tall: the same drawing,
// turned a quarter so that it runs from the bottom to the top.

import { Job } from "../paint";
import { Box } from "../text";
import { Ctx2D } from "../types";

export function isUpright(job: Job): boolean {
  return job.h > job.w * 1.3;
}

/** The job as if it lay flat: width and height exchanged. */
export function laidFlat(job: Job): Job {
  const m = job.body.x;
  return { ...job, w: job.h, h: job.w, body: { x: m, y: job.body.y, w: job.h - 2 * m, h: job.w - 2 * job.body.y } };
}

/** Turn the context so that a flat drawing of `laidFlat(job)` comes out upright. */
export function turn(ctx: Ctx2D, job: Job): void {
  ctx.translate(0, job.h);
  ctx.rotate(-Math.PI / 2);
}

/** A box of the flat drawing, where it ends up in the upright one. */
export function turned(job: Job, b: Box): Box {
  return { x: b.y, y: job.h - (b.x + b.w), w: b.h, h: b.w };
}
