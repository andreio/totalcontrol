// An equaliser drawn as its curve, with a handle a band: drag it (frequency across, gain up
// and down; Shift for fine), the wheel over a bell's handle narrows or widens it, double-
// click puts the band back to its default. The curve is the pedal's own (src/amplifire/eq.ts);
// under it another response can be drawn (the cabinet's).

import React from "react";
import { cn } from "@/lib/utils";
import { bandDb, curveDb, logFreqs, value, type Band } from "@/amplifire/eq";
import { clampRaw, toRaw, type SchemaParam } from "@/amplifire/schema";
import { getSession, useParams, useEditable } from "./store";
import { Choice, Knob } from "./controls";
import { FreqGrid } from "./plot";
import { dbToY, freqToX, pathOf, useWidth, xToFreq, yToDb } from "./geometry";

const N = 240;
const FREQS = logFreqs(N);

const bandId = (b: Band) => (b.freq ?? b.gain!).key;
const bandParams = (b: Band) => [b.freq, b.gain, b.q, b.slope].filter((p): p is SchemaParam => !!p);
const isCut = (b: Band) => b.type === "lowcut" || b.type === "highcut";

export function EqCurve({
  bands: all,
  under,
  underRight,
  range = 18,
  height = 190,
}: {
  /** The equaliser's bands, its level among them. */
  bands: Band[];
  /** Another response in dB at the frequencies of logFreqs(240), drawn under the curve. */
  under?: Float64Array | null;
  /** Right cabinet response, when the cabinet is stereo. Both channels share this EQ. */
  underRight?: Float64Array | null;
  range?: number;
  height?: number;
}) {
  const s = getSession();
  const editable = useEditable();
  const bands = React.useMemo(() => all.filter((b) => b.type !== "level"), [all]);
  const indices = React.useMemo(() => all.flatMap(bandParams).map((p) => p.index), [all]);
  const values = useParams(indices);
  const [ref, w] = useWidth<HTMLDivElement>();
  const svg = React.useRef<SVGSVGElement>(null);
  const [active, setActive] = React.useState<string | null>(null);
  const clipId = `eq-${React.useId().replace(/:/g, "")}`;
  const drag = React.useRef<{ band: Band; fine: boolean; x0: number; y0: number; f0: number; g0: number } | null>(null);
  const h = height;
  const levelDb = all.reduce((sum, b) => (b.type === "level" ? sum + value(b.gain, values) : sum), 0);
  const total = curveDb(all, values, FREQS);
  const xs = Float64Array.from(FREQS, (f) => freqToX(f, w));
  const ys = Float64Array.from(total, (d) => dbToY(Math.max(-range * 1.2, Math.min(range * 1.2, d)), h, range));
  const both = under ? Float64Array.from(total, (d, i) => d + under[i]) : null;
  const bothRight = underRight ? Float64Array.from(total, (d, i) => d + underRight[i]) : null;

  // the wheel over a bell: its Q
  React.useEffect(() => {
    const el = svg.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      const target = (e.target as Element).closest("[data-band]");
      const band = bands.find((b) => bandId(b) === target?.getAttribute("data-band"));
      if (!band?.q || !getSession().editable) return;
      e.preventDefault();
      const q = band.q;
      const raw = getSession().values[q.index];
      const factor = e.deltaY < 0 ? 1.08 : 1 / 1.08;
      s.setParam(q.index, clampRaw(q, Math.round(raw * factor) === raw ? raw + Math.sign(e.deltaY < 0 ? 1 : -1) : Math.round(raw * factor)));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [bands, s]);

  const handleAt = (b: Band) => {
    const f = value(b.freq, values, 1000);
    const x = freqToX(Math.max(20, Math.min(20000, f)), w);
    if (isCut(b)) {
      const d = bandDb(b, values, [f])[0];
      return { x, y: dbToY(Math.max(-range, d + levelDb), h, range), off: values[b.slope!.index] === 0 };
    }
    const g = value(b.gain, values);
    return { x, y: dbToY(Math.max(-range, Math.min(range, g)), h, range), off: false };
  };

  const onPointerDown = (e: React.PointerEvent, b: Band) => {
    if (!editable) return;
    (e.target as Element).setPointerCapture(e.pointerId);
    drag.current = {
      band: b,
      fine: e.shiftKey,
      x0: e.clientX,
      y0: e.clientY,
      f0: value(b.freq, values, 1000),
      g0: value(b.gain, values),
    };
    for (const p of [b.freq, b.gain]) if (p) s.beginGesture(p.index);
    setActive(bandId(b));
    e.preventDefault();
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const fine = e.shiftKey ? 0.15 : 1;
    const x = freqToX(d.f0, w) + (e.clientX - d.x0) * fine;
    s.setParam(d.band.freq!.index, toRaw(d.band.freq!, xToFreq(x, w)));
    if (d.band.gain) {
      const y = dbToY(d.g0, h, range) + (e.clientY - d.y0) * fine;
      s.setParam(d.band.gain.index, toRaw(d.band.gain, yToDb(y, h, range)));
    }
  };
  const onPointerUp = () => {
    const d = drag.current;
    if (!d) return;
    for (const p of [d.band.freq, d.band.gain]) if (p) s.endGesture(p.index);
    drag.current = null;
  };

  return (
    <div ref={ref} className="relative w-full select-none" style={{ height: h }}>
      {w > 0 && (
        <svg ref={svg} width={w} height={h} className="block overflow-visible" onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp}>
          <defs>
            <clipPath id={clipId}>
              <rect width={w} height={h} rx={6} />
            </clipPath>
          </defs>
          <rect width={w} height={h} rx={6} className="fill-slate-950" />
          <FreqGrid w={w} h={h} range={range} step={6} />
          <g clipPath={`url(#${clipId})`}>
          {under && (
            <path d={pathOf(xs, Float64Array.from(under, (d) => dbToY(Math.max(-range * 1.2, d), h, range)))} className="stroke-slate-500" strokeWidth={1.25} fill="none" />
          )}
          {underRight && (
            <path d={pathOf(xs, Float64Array.from(underRight, (d) => dbToY(Math.max(-range * 1.2, d), h, range)))} className="stroke-amber-400/50" strokeDasharray="3 3" strokeWidth={1.25} fill="none" />
          )}
          {bands.map((b) =>
            active === bandId(b) ? (
              <path
                key={bandId(b)}
                d={pathOf(xs, Float64Array.from(bandDb(b, values, FREQS), (d) => dbToY(Math.max(-range * 1.2, d), h, range)))}
                className="stroke-sky-300/50"
                strokeDasharray="4 3"
                fill="none"
              />
            ) : null
          )}
          <path d={`${pathOf(xs, ys)} L${w} ${h / 2} L0 ${h / 2} Z`} className="fill-sky-400/10" />
          <path d={pathOf(xs, ys)} className="stroke-sky-400" strokeWidth={2} fill="none" />
          {both && (
            <path d={pathOf(xs, Float64Array.from(both, (d) => dbToY(Math.max(-range * 1.2, Math.min(range * 1.2, d)), h, range)))} className="stroke-slate-100" strokeWidth={1.5} fill="none" />
          )}
          {bothRight && (
            <path d={pathOf(xs, Float64Array.from(bothRight, (d) => dbToY(Math.max(-range * 1.2, Math.min(range * 1.2, d)), h, range)))} className="stroke-amber-400" strokeWidth={1.5} fill="none" />
          )}
          </g>
          {bands.map((b, i) => {
            const at = handleAt(b);
            return (
              <g
                key={bandId(b)}
                data-band={bandId(b)}
                className={cn(editable && "cursor-grab")}
                onPointerDown={(e) => onPointerDown(e, b)}
                onPointerEnter={() => setActive(bandId(b))}
                onPointerLeave={() => !drag.current && setActive(null)}
                onDoubleClick={() => {
                  if (editable) for (const p of [b.gain, b.q, b.freq]) if (p) s.setParam(p.index, p.default);
                }}
              >
                <title>{`${b.name}: drag${b.q ? ", wheel for Q" : ""}, double-click to reset`}</title>
                <circle cx={at.x} cy={at.y} r={11} className="fill-transparent" />
                <circle
                  cx={at.x}
                  cy={at.y}
                  r={7}
                  className={cn(
                    "stroke-2",
                    at.off ? "fill-slate-950 stroke-slate-500" : active === bandId(b) ? "fill-sky-300 stroke-white" : "fill-sky-500 stroke-slate-950"
                  )}
                />
                <text x={at.x} y={at.y + 3} textAnchor="middle" className="pointer-events-none fill-slate-950 text-[9px] font-semibold">
                  {i + 1}
                </text>
              </g>
            );
          })}
        </svg>
      )}
    </div>
  );
}

/** A card a band: its slope, frequency, gain and Q as small knobs, side by side where the
 * card is wide enough; the equaliser's level last. The numbers are the handles' on the curve. */
export function BandStrip({ bands }: { bands: Band[] }) {
  let handle = 0;
  return (
    <div className="af-band-strip grid gap-2" style={{ gridTemplateColumns: `repeat(${bands.length}, minmax(0, 1fr))` }}>
      {bands.map((b) => (
        <div key={bandId(b)} className="flex flex-col items-center gap-2 rounded-lg border border-slate-800 bg-slate-900/60 px-1 py-2">
          {/* room for a name of two lines where the cards are narrow, so that the knobs stay in a row */}
          <div className="flex min-h-[30px] items-center gap-1.5 text-center text-[12px] leading-tight text-slate-300 min-[1480px]:min-h-0">
            {b.type !== "level" && (
              <span className="flex size-4 shrink-0 items-center justify-center rounded-full bg-sky-500 text-[9px] font-semibold text-slate-950">{++handle}</span>
            )}
            {b.name}
          </div>
          <div className="flex w-full flex-wrap items-center justify-center gap-2">
            {b.freq && <Knob param={b.freq} size="sm" label="Freq" />}
            {b.slope && <Choice param={b.slope} compact className="h-6 w-[92px] max-w-full px-1.5 text-[11px] [&>svg]:hidden min-[1480px]:[&>svg]:block" />}
            {b.gain && <Knob param={b.gain} size="sm" label="Gain" />}
            {b.q && <Knob param={b.q} size="sm" label="Q" />}
          </div>
        </div>
      ))}
    </div>
  );
}
