// A cabinet's impulse response drawn two ways: its waveform (the taps over time) and its
// frequency response. Used for the cabinet in a slot and for each step of preparing a WAV; and a
// room response's level over time (Decay), for the Room IR.

import React from "react";
import { RESP_FREQS } from "@/amplifire/response";
import { FreqGrid } from "./plot";
import { dbToY, freqToX, pathOf, useWidth } from "./geometry";

/** The taps over time, the first `ms` milliseconds, scaled to their peak. */
export function Waveform({ h, fs = 48000, ms, height = 120, label, scalePeak, curveClassName = "fill-sky-400/70 stroke-sky-400" }: { h: ArrayLike<number>; fs?: number; ms?: number; height?: number; label?: string; scalePeak?: number; curveClassName?: string }) {
  const [ref, w] = useWidth<HTMLDivElement>();
  const span = Math.min(h.length, Math.round(((ms ?? (1000 * h.length) / fs) * fs) / 1000));
  let peak = 1e-12;
  for (let i = 0; i < span; i++) peak = Math.max(peak, Math.abs(h[i]));
  if (scalePeak !== undefined) peak = Math.max(peak, scalePeak);
  const step = Math.max(1, Math.floor(span / Math.max(1, w)));
  // min and max a pixel column, so that nothing is lost when there are more taps than pixels
  const top: number[] = [];
  const bottom: number[] = [];
  const xs: number[] = [];
  for (let i = 0; i < span; i += step) {
    let lo = Infinity;
    let hi = -Infinity;
    for (let j = i; j < Math.min(span, i + step); j++) {
      lo = Math.min(lo, h[j]);
      hi = Math.max(hi, h[j]);
    }
    xs.push((i / span) * w);
    top.push(height / 2 - (hi / peak) * (height / 2 - 6));
    bottom.push(height / 2 - (lo / peak) * (height / 2 - 6));
  }
  const d = `${pathOf(xs, top)} ${pathOf([...xs].reverse(), [...bottom].reverse()).replace(/^M/, "L")} Z`;
  const msTotal = (1000 * span) / fs;
  return (
    <div ref={ref} className="w-full" style={{ height }}>
      {w > 0 && (
        <svg width={w} height={height} className="block" aria-label={label ?? "Impulse response"}>
          <rect width={w} height={height} rx={6} className="fill-slate-950" />
          <line x1={0} x2={w} y1={height / 2} y2={height / 2} className="stroke-slate-800" />
          <path d={d} className={curveClassName} strokeWidth={0.75} />
          <text x={6} y={12} className="fill-slate-500 text-[9px]">
            {label}
          </text>
          <text x={w - 6} y={height - 5} textAnchor="end" className="fill-slate-600 text-[9px]">
            {msTotal.toFixed(1)} ms
          </text>
        </svg>
      )}
    </div>
  );
}

/** Levels over time in dB under their loudest stretch (a point every `hop` seconds), each with
 * its colour: how a room response decays, and where it ends. `mark`: a time to show (where a
 * fade begins). */
export function Decay({
  curves,
  hop,
  seconds,
  height = 130,
  floor = -80,
  mark,
  label = "Decay",
}: {
  curves: { db: ArrayLike<number>; className: string }[];
  hop: number;
  seconds: number;
  height?: number;
  floor?: number;
  mark?: number;
  label?: string;
}) {
  const [ref, w] = useWidth<HTMLDivElement>();
  const x = (t: number) => 6 + ((w - 12) * t) / seconds;
  const y = (d: number) => 8 + ((height - 22) * Math.min(1, Math.max(0, d / floor)));
  const ticks: number[] = [];
  for (let t = 0.1; t < seconds; t += 0.1) ticks.push(t);
  const dbs: number[] = [];
  for (let d = -20; d > floor; d -= 20) dbs.push(d);
  return (
    <div ref={ref} className="w-full" style={{ height }}>
      {w > 0 && (
        <svg width={w} height={height} className="block" aria-label={label}>
          <rect width={w} height={height} rx={6} className="fill-slate-950" />
          {dbs.map((d) => (
            <g key={d}>
              <line x1={0} x2={w} y1={y(d)} y2={y(d)} className="stroke-slate-800" />
              <text x={4} y={y(d) - 3} className="fill-slate-600 text-[9px]">
                {d}
              </text>
            </g>
          ))}
          {ticks.map((t) => (
            <line key={t} x1={x(t)} x2={x(t)} y1={0} y2={height - 14} className="stroke-slate-800" />
          ))}
          {mark !== undefined && <line x1={x(mark)} x2={x(mark)} y1={0} y2={height - 14} className="stroke-slate-600" strokeDasharray="3 3" />}
          {curves.map((c, i) => (
            <path
              key={i}
              d={pathOf(
                Array.from({ length: c.db.length }, (_, k) => x((k + 0.5) * hop)),
                Array.from({ length: c.db.length }, (_, k) => y(c.db[k]))
              )}
              className={c.className}
              fill="none"
              strokeWidth={1.25}
            />
          ))}
          {/* (top right: the curves start at the top left) */}
          <text x={w - 6} y={12} textAnchor="end" className="fill-slate-500 text-[9px]">
            {label}
          </text>
          <text x={w - 6} y={height - 3} textAnchor="end" className="fill-slate-600 text-[9px]">
            {seconds.toFixed(3)} s
          </text>
        </svg>
      )}
    </div>
  );
}

/** A waveform from columns of its lowest and highest values (-1 .. 1): a response's thumbnail. */
export function Thumb({ lo, hi, seconds, height = 56, label }: { lo: ArrayLike<number>; hi: ArrayLike<number>; seconds: number; height?: number; label?: string }) {
  const [ref, w] = useWidth<HTMLDivElement>();
  const n = lo.length;
  const xs = Array.from({ length: n }, (_, c) => ((c + 0.5) / n) * w);
  const top = Array.from(hi, (v) => height / 2 - v * (height / 2 - 4));
  const bottom = Array.from(lo, (v) => height / 2 - v * (height / 2 - 4));
  const d = `${pathOf(xs, top)} ${pathOf([...xs].reverse(), [...bottom].reverse()).replace(/^M/, "L")} Z`;
  return (
    <div ref={ref} className="w-full" style={{ height }}>
      {w > 0 && (
        <svg width={w} height={height} className="block" aria-label={label ?? "Waveform"}>
          <rect width={w} height={height} rx={6} className="fill-slate-950" />
          <line x1={0} x2={w} y1={height / 2} y2={height / 2} className="stroke-slate-800" />
          <path d={d} className="fill-sky-400/70 stroke-sky-400" strokeWidth={0.75} />
          <text x={6} y={12} className="fill-slate-500 text-[9px]">
            {label}
          </text>
          <text x={w - 6} y={height - 5} textAnchor="end" className="fill-slate-600 text-[9px]">
            {(1000 * seconds).toFixed(1)} ms
          </text>
        </svg>
      )}
    </div>
  );
}

/** Frequency responses in dB (at RESP_FREQS), each with its colour. */
export function Response({
  curves,
  range = 24,
  height = 120,
  centre = 0,
}: {
  curves: { db: Float64Array; className: string }[];
  range?: number;
  height?: number;
  /** The dB at the middle of the picture. */
  centre?: number;
}) {
  const [ref, w] = useWidth<HTMLDivElement>();
  const xs = React.useMemo(() => Float64Array.from(RESP_FREQS, (f) => freqToX(f, w)), [w]);
  return (
    <div ref={ref} className="w-full" style={{ height }}>
      {w > 0 && (
        <svg width={w} height={height} className="block" aria-label="Frequency response">
          <rect width={w} height={height} rx={6} className="fill-slate-950" />
          <FreqGrid w={w} h={height} range={range} step={12} />
          {curves.map((c, i) => (
            <path
              key={i}
              d={pathOf(xs, Float64Array.from(c.db, (d) => dbToY(Math.max(-range * 1.1, Math.min(range * 1.1, d - centre)), height, range)))}
              className={c.className}
              fill="none"
              strokeWidth={1.5}
            />
          ))}
        </svg>
      )}
    </div>
  );
}
