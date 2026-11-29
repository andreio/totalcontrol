import React from "react";
import { DisplayPage, DisplayProject } from "../api";
import { isPendingTemplate } from "../document";
import { drawPage, FontProvider, PictureImages } from "../render";

type Props = {
  project: DisplayProject;
  page: DisplayPage;
  images: PictureImages;
  fontProvider?: FontProvider;
  /** Width on screen; the height follows the display's shape. */
  width: number;
};

/** A small live picture of a page, drawn the same way as the canvas. */
export const PageThumb = React.memo(function PageThumb({ project, page, images, fontProvider, width }: Props) {
  const ref = React.useRef<HTMLCanvasElement>(null);
  const { fonts } = project;
  const pending = isPendingTemplate(page);
  React.useEffect(() => {
    const context = ref.current?.getContext("2d");
    if (context && !pending) {
      drawPage(context, page, project.width, project.height, images, fonts, { fontProvider, hints: false });
    }
  }, [page, project.width, project.height, images, fonts, fontProvider, pending]);
  const height = Math.round((width * project.height) / project.width);
  if (pending) {
    return (
      <span
        className="flex shrink-0 items-center justify-center rounded-[3px] border border-dashed border-slate-600 text-[9px] text-slate-500"
        style={{ width, height }}
      >
        on save
      </span>
    );
  }
  return (
    <canvas
      ref={ref}
      width={project.width}
      height={project.height}
      className="shrink-0 rounded-[3px] bg-slate-950 ring-1 ring-slate-700"
      style={{ width, height }}
    />
  );
});
