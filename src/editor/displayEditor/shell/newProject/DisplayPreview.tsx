import { DisplayModel } from "../../api";
import { screenSize, shapeWord } from "./models";

// A bank card (ISO/IEC 7810 ID-1), in inches: something everyone has held.
const CARD = { width: 3.37, height: 2.125 };
const BOX = { width: 320, height: 164 };
const GAP = 0.35;

/**
 * The screen at its real proportions and, against a bank card, its real
 * size, in the chosen direction. The size comes from the diagonal the model
 * is sold by, so it is the glass that lights up, not the board around it.
 */
export const DisplayPreview = ({ model, direction }: { model: DisplayModel | null; direction: number }) => {
  if (!model) {
    return (
      <div
        data-display-preview="none"
        className="flex items-center justify-center rounded-lg border border-dashed border-slate-700 text-xs text-slate-500"
        style={{ height: BOX.height + 34 }}
      >
        Choose a display on the left
      </div>
    );
  }
  const [pixelsWide, pixelsHigh] = screenSize(model, direction);
  const diagonal = Number.parseFloat(model.inch) || 4.3;
  const across = Math.hypot(pixelsWide, pixelsHigh);
  const wide = (diagonal * pixelsWide) / across;
  const high = (diagonal * pixelsHigh) / across;
  const scale = Math.min(BOX.width / (wide + GAP + CARD.width), BOX.height / Math.max(high, CARD.height));
  const w = wide * scale;
  const h = high * scale;
  const cardW = CARD.width * scale;
  const cardH = CARD.height * scale;
  const left = (BOX.width - (w + GAP * scale + cardW)) / 2;
  const floor = BOX.height;
  const bar = Math.max(3, Math.min(h * 0.09, 14));
  return (
    <figure data-display-preview={`${pixelsWide}x${pixelsHigh}`} className="m-0">
      <svg
        viewBox={`0 0 ${BOX.width} ${BOX.height}`}
        width="100%"
        height={BOX.height}
        role="img"
        aria-label={`${model.name}: ${pixelsWide} by ${pixelsHigh} pixels, ${model.inch} inches, next to a bank card for scale`}
      >
        <rect
          x={left + w + GAP * scale + 0.5}
          y={floor - cardH + 0.5}
          width={cardW - 1}
          height={cardH - 1}
          rx={cardW * 0.037}
          className="fill-none stroke-slate-600"
          strokeDasharray="3 3"
        />
        <text
          x={left + w + GAP * scale + cardW / 2}
          y={floor - cardH / 2 + 4}
          textAnchor="middle"
          className="fill-slate-500 text-[10px]"
        >
          bank card
        </text>
        <rect x={left - 2} y={floor - h - 2} width={w + 4} height={h + 4} rx={3} className="fill-slate-700" />
        <rect x={left} y={floor - h} width={w} height={h} rx={1.5} className="fill-slate-950" />
        {/* The way up: a bar where the top of a page is. */}
        <rect x={left} y={floor - h} width={w} height={bar} className="fill-sky-500/70" />
        <rect x={left + w * 0.08} y={floor - h + bar + h * 0.1} width={w * 0.5} height={Math.max(2, h * 0.05)} rx={1} className="fill-slate-700" />
        <rect x={left + w * 0.08} y={floor - h + bar + h * 0.22} width={w * 0.34} height={Math.max(2, h * 0.05)} rx={1} className="fill-slate-800" />
      </svg>
      <figcaption className="mt-2 flex items-baseline justify-between gap-3 text-xs text-slate-400">
        <span>
          <span data-preview-size className="font-mono text-[13px] text-slate-100">
            {pixelsWide} × {pixelsHigh}
          </span>{" "}
          pixels, {shapeWord(pixelsWide, pixelsHigh)}
        </span>
        <span>
          {model.inch}″ across the corners
        </span>
      </figcaption>
    </figure>
  );
};
