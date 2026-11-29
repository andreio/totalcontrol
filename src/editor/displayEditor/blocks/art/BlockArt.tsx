import React from "react";
import { css } from "./colour";
import { quantise565 } from "./quantise";
import { drawBlock } from "./render";
import { resolveTheme } from "./theme";
import { ArtRequest } from "./types";

type Props = {
  request: ArtRequest;
  /** How many screen pixels one display pixel takes; default 1. */
  scale?: number;
  /** What lies behind the block: the theme's page colour (default) or nothing. */
  ground?: "page" | "none";
  /** Show the display's colours (RGB565, dithered) instead of the drawing as it is. */
  display?: boolean;
  /**
   * Texts that a live component will show are drawn too, in the art's own
   * typeface, so a palette entry or a thumbnail is not an empty body (default).
   * False draws exactly the picture the display gets.
   */
  sampleText?: boolean;
  className?: string;
  title?: string;
};

/** A picture of one block, pixel for pixel: for previews and palettes. */
export const BlockArt = React.memo(function BlockArt({ request, scale = 1, ground = "page", display = false, sampleText = true, className, title }: Props) {
  const ref = React.useRef<HTMLCanvasElement>(null);
  const width = Math.max(1, Math.round(request.width));
  const height = Math.max(1, Math.round(request.height));
  React.useEffect(() => {
    const ctx = ref.current?.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, width, height);
    if (ground === "page") {
      ctx.fillStyle = css(resolveTheme(request.theme).surface);
      ctx.fillRect(0, 0, width, height);
    }
    const shown = sampleText && (request.look.labelLive || request.look.detailLive) ? { ...request, look: { ...request.look, labelLive: false, detailLive: false } } : request;
    drawBlock(ctx, shown, 0, 0);
    if (display) ctx.putImageData(quantise565(ctx.getImageData(0, 0, width, height), true), 0, 0);
  }, [request, width, height, ground, display, sampleText]);
  return (
    <canvas
      ref={ref}
      width={width}
      height={height}
      title={title}
      className={className}
      style={{ width: width * scale, height: height * scale, imageRendering: "pixelated" }}
    />
  );
});
