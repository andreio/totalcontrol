// Drawing picture jobs on a canvas, in the browser. The art code is handed in
// (`import * as art from "./art"`), so this file and the rest of the engine
// don't depend on how blocks are drawn.

import type { Theme } from "./art/types";
import type { PictureJob, RenderedPicture } from "./materialise";
import type { ArtDrawApi } from "./types";

export type CanvasRendererOptions = {
  /** Spread the colour steps of RGB565 with a dither pattern. Default true. */
  dither?: boolean;
  /**
   * One of the project's own pictures, decoded, for jobs that draw blocks
   * over the user's art. The pane's picture cache (`PictureImages`) has them.
   */
  picture?: (id: number) => CanvasImageSource | null | undefined | Promise<CanvasImageSource | null | undefined>;
};

/**
 * A `render` for `materialise`: draws a job with the art code, brings it to
 * the display's colours and encodes it as PNG. The same job always gives the
 * same bytes.
 */
export function canvasRenderer(art: ArtDrawApi, theme: Theme, options: CanvasRendererOptions = {}) {
  return async (job: PictureJob): Promise<RenderedPicture> => {
    const canvas =
      typeof OffscreenCanvas !== "undefined"
        ? new OffscreenCanvas(job.width, job.height)
        : Object.assign(document.createElement("canvas"), { width: job.width, height: job.height });
    const ctx = canvas.getContext("2d", { willReadFrequently: true }) as
      | CanvasRenderingContext2D
      | OffscreenCanvasRenderingContext2D
      | null;
    if (!ctx) throw new Error("this browser can't draw off screen");
    for (const op of job.ops) {
      if (op.op === "backdrop") art.drawBackdrop(ctx, theme, job.width, job.height);
      else if (op.op === "picture") {
        const image = await options.picture?.(op.id);
        if (!image) throw new Error(`picture ${op.id}, which ${job.fileName} is drawn over, is not loaded`);
        ctx.drawImage(image, 0, 0);
      } else art.drawBlock(ctx, op.request, op.x, op.y);
    }
    const image = art.quantise565(ctx.getImageData(0, 0, job.width, job.height), options.dither ?? true);
    return { width: job.width, height: job.height, rgba: image.data, png: await art.encodePng(image) };
  };
}
