import React from "react";
import { Rect } from "../model";

export const RULER = 20;

const STEPS = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000];

type Props = {
  /** Size of the canvas area the rulers run along, in screen pixels. */
  size: { w: number; h: number };
  zoom: number;
  /** Where page pixel 0,0 is within that area. */
  origin: { x: number; y: number };
  page: { w: number; h: number };
  /** The selection's bounds, marked on both rulers. */
  marked: Rect | null;
};

function draw(
  canvas: HTMLCanvasElement,
  horizontal: boolean,
  { size, zoom, origin, page, marked }: Props
) {
  const length = horizontal ? size.w : size.h;
  const ratio = window.devicePixelRatio || 1;
  canvas.width = Math.max(1, Math.round((horizontal ? length : RULER) * ratio));
  canvas.height = Math.max(1, Math.round((horizontal ? RULER : length) * ratio));
  const context = canvas.getContext("2d");
  if (!context) return;
  context.setTransform(ratio, 0, 0, ratio, 0, 0);
  // `along` runs with the ruler, `across` is its thickness.
  const fill = (along: number, across: number, span: number, thickness: number) =>
    horizontal
      ? context.fillRect(along, across, span, thickness)
      : context.fillRect(across, along, thickness, span);
  const start = horizontal ? origin.x : origin.y;
  const extent = horizontal ? page.w : page.h;
  context.fillStyle = "#0f172a"; // slate-900
  fill(0, 0, length, RULER);
  context.fillStyle = "#1e293b"; // slate-800: the page's own stretch
  fill(start, 0, extent * zoom, RULER);
  if (marked) {
    const from = horizontal ? marked.x : marked.y;
    const span = horizontal ? marked.w : marked.h;
    context.fillStyle = "rgb(14 165 233 / 0.35)"; // sky-500
    fill(start + from * zoom, 0, span * zoom, RULER);
  }
  const step = STEPS.find((s) => s * zoom >= 48) ?? 1000;
  const minor = step >= 10 ? step / 5 : step >= 5 ? 1 : 0;
  const first = Math.floor(-start / zoom / step) * step;
  context.font = "10px ui-sans-serif, system-ui, sans-serif";
  context.textBaseline = "top";
  for (let value = first; start + value * zoom < length; value += step) {
    const at = Math.round(start + value * zoom);
    context.fillStyle = "#64748b"; // slate-500
    fill(at, RULER - 8, 1, 8);
    if (minor) {
      for (let m = value + minor; m < value + step; m += minor) {
        fill(Math.round(start + m * zoom), RULER - 4, 1, 4);
      }
    }
    context.fillStyle = "#94a3b8"; // slate-400
    if (horizontal) {
      context.textAlign = "left";
      context.fillText(String(value), at + 3, 2);
    } else {
      // Read from the bottom up, ending at the tick.
      context.save();
      context.translate(2, at + 3);
      context.rotate(-Math.PI / 2);
      context.textAlign = "right";
      context.fillText(String(value), 0, 0);
      context.restore();
    }
  }
}

/** Rulers along the top and left of the canvas area, in display pixels. */
export const Rulers = (props: Props) => {
  const top = React.useRef<HTMLCanvasElement>(null);
  const left = React.useRef<HTMLCanvasElement>(null);
  React.useEffect(() => {
    if (top.current) draw(top.current, true, props);
    if (left.current) draw(left.current, false, props);
  });
  return (
    <>
      <canvas
        ref={top}
        data-ruler="x"
        className="absolute top-0 border-b border-slate-800"
        style={{ left: RULER, width: props.size.w, height: RULER }}
      />
      <canvas
        ref={left}
        data-ruler="y"
        className="absolute left-0 border-r border-slate-800"
        style={{ top: RULER, width: RULER, height: props.size.h }}
      />
      <div
        className="absolute left-0 top-0 border-b border-r border-slate-800 bg-slate-900"
        style={{ width: RULER, height: RULER }}
      />
    </>
  );
};
