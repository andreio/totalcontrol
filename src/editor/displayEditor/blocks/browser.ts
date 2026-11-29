// The block engine joined to the real art code and the real server: what the
// pane calls. Kept out of index.ts so that the engine itself stays free of
// both (the tests run it under Node with stand-ins).

import { Catalog, DisplayProject, pictureUrl, putPicture } from "../api";
import type { Doc } from "../document";
import * as art from "./art";
import { materialise, Materialised, PictureIo } from "./materialise";
import { canvasRenderer } from "./renderer";
import { themeOf } from "./storage";
import type { ArtDrawApi, BlockContext } from "./types";

/** The art code, as the engine sees it. */
export const ART: ArtDrawApi = art;

/** What the block functions need to know about the open project: pass it as their `ctx`. */
export const blockContext = (project: DisplayProject, catalog: Catalog, doc: Pick<Doc, "program">): BlockContext => ({
  catalog,
  art: ART,
  theme: themeOf(doc) ?? art.DEFAULT_THEME,
  fonts: project.fonts,
  pictures: project.pictures,
});

function base64(bytes: Uint8Array | Uint8ClampedArray): string {
  let text = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(text);
}

export type MaterialiseOptions = {
  /** Dither the art to the display's colours. Default true. */
  dither?: boolean;
  /** Draw and upload every picture again, also those that look up to date. */
  force?: boolean;
  /**
   * One of the project's own pictures, decoded (the pane's picture cache has
   * them). Without it they are fetched from the server when a sheet is drawn
   * over the user's art.
   */
  picture?: (id: number) => CanvasImageSource | null | undefined;
};

/**
 * The save step for blocks: draw the pictures the blocks need, put them on
 * the server (`POST /api/picture`) and write their ids into the document.
 * Call it before `saveProject`, and save the document it returns. `project`
 * in the answer is the server's project after the uploads (its picture list
 * has the new ones); it is the one given if nothing was uploaded.
 */
export async function materialiseOnServer(
  doc: Doc,
  project: DisplayProject,
  catalog: Catalog,
  options: MaterialiseOptions = {}
): Promise<Materialised & { project: DisplayProject }> {
  const ctx = blockContext(project, catalog, doc);
  let current = project;
  const render = canvasRenderer(ART, ctx.theme, {
    dither: options.dither,
    picture: async (id) =>
      options.picture?.(id) ?? createImageBitmap(await (await fetch(pictureUrl(project, id))).blob()),
  });
  const io: PictureIo = {
    render,
    async put({ id, fileName, rendered }) {
      const answer = await putPicture(project.session, {
        id,
        fileName,
        file: base64(rendered.png),
        width: rendered.width,
        height: rendered.height,
        rgba: base64(rendered.rgba),
      });
      current = answer.project;
      if (answer.id === undefined) throw new Error("the server did not say which id the picture got");
      return answer.id;
    },
  };
  const result = await materialise(doc, ctx, io, { force: options.force });
  return { ...result, project: current };
}
