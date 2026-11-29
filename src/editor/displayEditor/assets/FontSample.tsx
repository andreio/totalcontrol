import React from "react";
import { Font } from "../api";
import { drawGlyphs } from "../fonts/atlas";
import { useFontAtlas } from "../shell/useFonts";

/** The characters of a sample typed here, as the font would be handed them. */
const sampleCodes = (text: string) => Array.from(text, (character) => character.codePointAt(0) ?? 0);

/**
 * A line of text in one of the project's fonts, drawn with the font's own
 * glyphs at their own size, one canvas pixel per font pixel. Characters the
 * font lacks leave the gap they leave on the display.
 */
export const FontSample = ({
  session,
  font,
  text,
  enabled = true,
  colour = "#e2e8f0",
}: {
  session: string;
  font: Font;
  text: string;
  /** False when the server can't decode fonts. */
  enabled?: boolean;
  colour?: string;
}) => {
  const { atlas, loading, error } = useFontAtlas(session, font, enabled);
  const frame = React.useRef<HTMLDivElement>(null);
  const canvas = React.useRef<HTMLCanvasElement>(null);
  const [width, setWidth] = React.useState(0);

  React.useLayoutEffect(() => {
    const element = frame.current;
    if (!element) return;
    const measure = () => setWidth(Math.floor(element.clientWidth));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const height = atlas?.height ?? font.height ?? 16;
  React.useEffect(() => {
    const context = canvas.current?.getContext("2d");
    if (!context || !atlas || width <= 0) return;
    context.clearRect(0, 0, width, height);
    drawGlyphs(context, atlas, sampleCodes(text), 0, 0, colour, 0);
  }, [atlas, text, width, height, colour]);

  return (
    <div ref={frame} data-font-sample={font.id} data-font-sample-state={atlas ? "drawn" : loading ? "loading" : "none"} className="min-w-0 overflow-hidden" style={{ height }}>
      {atlas ? (
        <canvas ref={canvas} width={Math.max(1, width)} height={height} className="block" style={{ width: Math.max(1, width), height, imageRendering: "pixelated" }} />
      ) : (
        <p className="flex h-full items-center text-xs text-slate-500">
          {loading ? "Reading the font…" : enabled ? `No preview: ${error ?? "the font could not be read"}.` : "This hmi-server can't draw fonts."}
        </p>
      )}
    </div>
  );
};
