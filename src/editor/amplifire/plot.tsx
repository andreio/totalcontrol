// The frequency grid the pictures share.

import { dbToY, freqLabel, freqToX } from "./geometry";

/** The frequency grid: decades and their halves, labelled along the bottom. */
export function FreqGrid({ w, h, range, step }: { w: number; h: number; range: number; step: number }) {
  const lines = [50, 100, 200, 500, 1000, 2000, 5000, 10000];
  const dbs: number[] = [];
  for (let d = -range + step; d < range; d += step) dbs.push(d);
  return (
    <g aria-hidden>
      {dbs.map((d) => (
        <g key={d}>
          <line x1={0} x2={w} y1={dbToY(d, h, range)} y2={dbToY(d, h, range)} className={d === 0 ? "stroke-slate-600" : "stroke-slate-800"} strokeWidth={1} />
          <text x={4} y={dbToY(d, h, range) - 3} className="fill-slate-600 text-[9px]">
            {d > 0 ? `+${d}` : d}
          </text>
        </g>
      ))}
      {lines.map((f) => (
        <g key={f}>
          <line x1={freqToX(f, w)} x2={freqToX(f, w)} y1={0} y2={h} className="stroke-slate-800" strokeWidth={1} />
          <text x={freqToX(f, w) + 3} y={h - 4} className="fill-slate-600 text-[9px]">
            {freqLabel(f)}
          </text>
        </g>
      ))}
    </g>
  );
}

