// The delay drawn as what it does: the dry sound, then the repeats on a time line, left and
// right, each quieter by the feedback, at the time set or at the note of the tempo. A
// multi-tap pattern's taps are the firmware's and are not drawn (the pattern is named). The
// Doubler (amplifire-nam docs/notes/fx-doubler.md) has no repeats: the guitar and one or two
// doubles a few tens of milliseconds behind it, each where its offset puts it, the stretch its
// looseness lets a note's double land in shaded round it.

import React from "react";
import type { SchemaParam } from "@/amplifire/schema";
import { SLAPBACK_MS, SLAPBACK_TEXT, doublerLayout } from "@/amplifire/doubler";
import { getSession, useParams } from "./store";
import { useWidth } from "./geometry";

/** What the picture is drawn from; without the time or the feedback there is none. */
const PARAMS = {
  time: "delay.time",
  sync: "delay.sync",
  tempo: "delay.tempo",
  fbk: "delay.fbk",
  mix: "delay.mix",
  mode: "delay.mode",
  ratio: "delay.ratio",
  pattern: "delay.pattern",
  spread: "delay.spread",
  // the Doubler's own (schema/blocks/delay.toml)
  voices: "delay.d_voices",
  offset: "delay.d_offset",
  second: "delay.d_second",
  loose: "delay.d_loose",
  drift: "delay.d_rate",
  level: "delay.d_level",
};


/** A note value as a share of a beat: "1/4" 1, "1/8D" 0.75, "1/4T" 2/3, "1/1" 4. */
function noteBeats(name: string): number | null {
  const m = /^1\/(\d+)([DT]?)$/.exec(name.trim());
  if (!m) return null;
  const base = 4 / Number(m[1]);
  return m[2] === "D" ? base * 1.5 : m[2] === "T" ? (base * 2) / 3 : base;
}

export function DelayView() {
  const s = getSession();
  const P = React.useMemo(
    () => Object.fromEntries(Object.entries(PARAMS).map(([k, key]) => [k, s.schema.param(key)])) as Record<keyof typeof PARAMS, SchemaParam | undefined>,
    [s]
  );
  const list = Object.values(P).filter((p): p is SchemaParam => !!p);
  const values = useParams(list.map((p) => p.index));
  const [ref, w] = useWidth<HTMLDivElement>();
  const v = (p: SchemaParam | undefined, d: number) => (p ? values[p.index] * p.step : d);
  const modeName = P.mode ? P.mode.values[values[P.mode.index]] ?? "" : "";
  if (/doubl/i.test(modeName) && P.offset) return <DoublerPicture P={P} v={v} values={values} w={w} wref={ref} />;
  if (!P.time || !P.fbk) return null;
  const syncName = P.sync ? P.sync.values[values[P.sync.index]] ?? "Off" : "Off";
  const beats = noteBeats(syncName);
  const bpm = v(P.tempo, 120);
  const timeMs = beats !== null ? (60000 / bpm) * beats : v(P.time, 400);
  const fbk = Math.min(1.2, v(P.fbk, 30) / 100);
  const mix = v(P.mix, 30) / 100;
  const ratio = v(P.ratio, 100) / 100;
  const pingPong = /ping/i.test(modeName);
  const reverse = /reverse/i.test(modeName);
  const multi = /multi/i.test(modeName);
  const lastTap = (() => {
    let n = 1;
    while (n < 40 && mix * Math.pow(fbk, n - 1) >= 0.015) n++;
    return (n - 1) * timeMs * Math.max(1, pingPong ? 1 : ratio);
  })();
  const span = Math.min(8000, Math.max(lastTap * 1.15, timeMs * Math.max(1, ratio) * 2.5, 300));
  const H = 120;
  const lane = { L: 34, R: 92 };
  const x = (ms: number) => 36 + ((w - 48) * ms) / span;
  const taps: { lane: "L" | "R"; t: number; a: number }[] = [];
  for (let n = 1; n < 40; n++) {
    const a = mix * Math.pow(fbk, n - 1);
    if (a < 0.015) break;
    if (pingPong) taps.push({ lane: n % 2 ? "L" : "R", t: n * timeMs, a });
    else {
      taps.push({ lane: "L", t: n * timeMs, a });
      taps.push({ lane: "R", t: n * timeMs * ratio, a });
    }
  }
  const ticks: number[] = [];
  const step = span > 4000 ? 1000 : span > 1500 ? 500 : span > 600 ? 200 : 100;
  for (let t = 0; t <= span; t += step) ticks.push(t);
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-baseline gap-3 text-[12px] text-slate-400">
        <span className="text-[20px] font-semibold tabular-nums text-slate-100">{Math.round(timeMs)} ms</span>
        {beats !== null && <span>{`${syncName} at ${bpm.toFixed(1)} bpm`}</span>}
        {fbk >= 1 && <span className="text-amber-300">The repeats do not die away</span>}
        {multi && P.pattern && <span>{P.pattern.values[values[P.pattern.index]]} pattern, taps not drawn</span>}
      </div>
      <div ref={ref} className="w-full" style={{ height: H }}>
        {w > 0 && (
          <svg width={w} height={H} className="block" aria-label={`Delay repeats every ${Math.round(timeMs)} ms`}>
            <rect width={w} height={H} rx={6} className="fill-slate-950" />
            {ticks.map((t) => (
              <g key={t}>
                <line x1={x(t)} x2={x(t)} y1={8} y2={H - 14} className="stroke-slate-800" />
                <text x={x(t) + 2} y={H - 4} className="fill-slate-600 text-[9px]">
                  {t >= 1000 ? `${t / 1000} s` : `${t} ms`}
                </text>
              </g>
            ))}
            {(["L", "R"] as const).map((l) => (
              <g key={l}>
                <line x1={36} x2={w - 8} y1={lane[l]} y2={lane[l]} className="stroke-slate-700" />
                <text x={10} y={lane[l] + 4} className="fill-slate-500 text-[11px]">
                  {l}
                </text>
                <line x1={x(0)} x2={x(0)} y1={lane[l]} y2={lane[l] - 22} className="stroke-slate-300" strokeWidth={3} strokeLinecap="round" />
              </g>
            ))}
            {taps
              .filter((tp) => tp.t <= span)
              .map((tp, i) => {
                const hgt = Math.max(3, 22 * Math.sqrt(Math.min(1, tp.a)));
                const x0 = x(tp.t);
                return reverse ? (
                  <path
                    key={i}
                    d={`M ${x0 - 10} ${lane[tp.lane]} L ${x0} ${lane[tp.lane] - hgt} L ${x0} ${lane[tp.lane]} Z`}
                    className="fill-sky-400/80"
                  />
                ) : (
                  <line
                    key={i}
                    x1={x0}
                    x2={x0}
                    y1={lane[tp.lane]}
                    y2={lane[tp.lane] - hgt}
                    className="stroke-sky-400"
                    strokeWidth={3}
                    strokeLinecap="round"
                  />
                );
              })}
          </svg>
        )}
      </div>
    </div>
  );
}

function DoublerPicture({
  P,
  v,
  values,
  w,
  wref,
}: {
  P: Record<keyof typeof PARAMS, SchemaParam | undefined>;
  v: (p: SchemaParam | undefined, d: number) => number;
  values: ArrayLike<number>;
  w: number;
  wref: React.RefObject<HTMLDivElement>;
}) {
  const two = !!P.voices && values[P.voices.index] === 1;
  const loose = v(P.loose, 50) / 100;
  const lay = doublerLayout({
    two,
    offset: v(P.offset, 25),
    second: v(P.second, 35),
    loose,
    level: v(P.level, 100) / 100,
    spread: v(P.spread, 100) / 100,
    maxOffset: P.offset ? P.offset.max * P.offset.step : undefined,
  });
  const H = 120;
  const lane = { L: 34, R: 92 };
  const x = (ms: number) => 36 + ((w - 48) * ms) / lay.span;
  const ticks: number[] = [];
  for (let t = 0; t <= lay.span; t += lay.span > 120 ? 20 : 10) ticks.push(t);
  const round = (ms: number) => Math.round(ms);
  const lands = (ms: number) => `${round(ms * (1 - 0.5 * loose))}-${round(ms * (1 + 0.5 * loose))} ms`;
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-[12px] text-slate-400">
        <span className="whitespace-nowrap text-[20px] font-semibold tabular-nums text-slate-100">
          {!two ? `${round(lay.off1)} ms` : round(lay.off2) === round(lay.off1) ? `both ${round(lay.off1)} ms` : `${round(lay.off1)} and ${round(lay.off2)} ms`}
        </span>
        <span>{two ? "two doubles, the guitar on both sides" : "one double: the guitar left, the double right"}</span>
        <span>
          {loose === 0
            ? "a fixed copy"
            : !two
              ? `a note's double lands within ${lands(lay.off1)}`
              : round(lay.off2) === round(lay.off1)
                ? `a note's two doubles land within ${lands(lay.off1)}, each at its own point`
                : `a note's doubles land within ${lands(lay.off1)} and ${lands(lay.off2)}`}
        </span>
        {P.drift && loose > 0 && <span>{`drifting at ${v(P.drift, 0.5).toFixed(2)} Hz`}</span>}
        {lay.off1 > SLAPBACK_MS && <span>{SLAPBACK_TEXT}</span>}
      </div>
      <div ref={wref} className="w-full" style={{ height: H }}>
        {w > 0 && (
          <svg width={w} height={H} className="block" aria-label={`Doubler: ${two ? "two doubles" : "one double"} ${round(lay.off1)} ms behind`}>
            <rect width={w} height={H} rx={6} className="fill-slate-950" />
            {ticks.map((t) => (
              <g key={t}>
                <line x1={x(t)} x2={x(t)} y1={8} y2={H - 14} className="stroke-slate-800" />
                <text x={x(t) + 2} y={H - 4} className="fill-slate-600 text-[9px]">
                  {`${t} ms`}
                </text>
              </g>
            ))}
            {(["L", "R"] as const).map((l) => (
              <g key={l}>
                <line x1={36} x2={w - 8} y1={lane[l]} y2={lane[l]} className="stroke-slate-700" />
                <text x={10} y={lane[l] + 4} className="fill-slate-500 text-[11px]">
                  {l}
                </text>
              </g>
            ))}
            {lay.marks
              .filter((m) => m.range && m.range[1] > m.range[0])
              .map((m, i) => (
                <rect key={`r${i}`} x={x(m.range![0])} y={lane[m.lane] - 24} width={Math.max(1, x(m.range![1]) - x(m.range![0]))} height={24} rx={2} className="fill-sky-400/15" />
              ))}
            {lay.marks.map((m, i) => {
              const hgt = Math.max(3, 22 * Math.sqrt(Math.min(1, m.a)));
              return (
                <line
                  key={i}
                  x1={x(m.t)}
                  x2={x(m.t)}
                  y1={lane[m.lane]}
                  y2={lane[m.lane] - hgt}
                  className={m.double ? "stroke-sky-400" : "stroke-slate-300"}
                  strokeWidth={3}
                  strokeLinecap="round"
                />
              );
            })}
          </svg>
        )}
      </div>
    </div>
  );
}
