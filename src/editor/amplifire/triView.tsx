// The tri chorus's three voices, left, centre and right, each swept by its own phase of one
// slow wave (a third of a turn apart), as wide as its intensity; the left output takes the
// left and centre voices, the right one the centre and right voices. Drawn by hand each
// frame (no re-render); still when the person asked for less motion or the mode is Static. In the
// Rotary mode (firmware 1.3) the block is the rotary speaker instead: its rotors' speeds.

import React from "react";
import type { SchemaParam } from "@/amplifire/schema";
import { DRUM_RAMP_S, HORN_RAMP_S, rotorSpeeds } from "@/amplifire/rotary";
import { getSession, useParams, useReducedMotion } from "./store";
import { useWidth } from "./geometry";

/** What the picture is drawn from; without the three voices there is none. */
const VOICES = ["tri.int_l", "tri.int_c", "tri.int_r"];
const PARAMS = { rate: "tri.rate", top: "tri.rate_max", slow: "tri.slow_hz", mode: "tri.mode" };

const NAMES = ["L", "C", "R"];

export function TriView() {
  const s = getSession();
  const P = React.useMemo(() => {
    const get = (k: string) => s.schema.param(k);
    return { voices: VOICES.map(get), rate: get(PARAMS.rate), top: get(PARAMS.top), slow: get(PARAMS.slow), mode: get(PARAMS.mode) };
  }, [s]);
  const all = [...P.voices, P.rate, P.top, P.slow, P.mode].filter((p): p is SchemaParam => !!p);
  const values = useParams(all.map((p) => p.index));
  const reduced = useReducedMotion();
  const [ref, w] = useWidth<HTMLDivElement>();
  const dots = [React.useRef<SVGCircleElement>(null), React.useRef<SVGCircleElement>(null), React.useRef<SVGCircleElement>(null)];
  const v = (p: SchemaParam | undefined, d: number) => (p ? values[p.index] * p.step : d);
  const mode = P.mode ? P.mode.values[values[P.mode.index]] ?? "" : "";
  // the rate of the sweep: the preset wave's slow rate, or the manual rate up to its top
  const top = v(P.top, 8);
  const manualHz = 0.03 * Math.pow(top / 0.03, v(P.rate, 50) / 100);
  const presetHz = v(P.slow, 0.235);
  const hz = /static/i.test(mode) ? 0 : /manual/i.test(mode) ? manualHz : /both/i.test(mode) ? (manualHz + presetHz) / 2 : presetHz;
  const depth = P.voices.map((p) => v(p, 50) / 100);
  const state = React.useRef({ hz, depth, w });
  state.current = { hz, depth, w };

  React.useEffect(() => {
    if (reduced) return;
    let raf = 0;
    const t0 = performance.now();
    const frame = (now: number) => {
      const { hz: f, depth: d, w: width } = state.current;
      const t = (now - t0) / 1000;
      dots.forEach((ref, i) => {
        const el = ref.current;
        if (!el) return;
        const swing = d[i] * Math.sin(2 * Math.PI * f * t + (i * 2 * Math.PI) / 3);
        el.setAttribute("cx", String(70 + (width - 190) * (0.5 + 0.45 * swing)));
      });
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
    // dots are refs: stable
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reduced]);

  if (/^rotary$/i.test(mode)) return <RotaryHeadline />;
  if (P.voices.some((p) => !p)) return null;
  const H = 132;
  const laneY = (i: number) => 28 + i * 36;
  const outX = w - 60;
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-baseline gap-3 text-[12px] text-slate-400">
        <span className="text-[20px] font-semibold tabular-nums text-slate-100">{hz ? `${hz < 1 ? hz.toFixed(3) : hz.toFixed(2)} Hz` : "still"}</span>
        {mode && hz > 0 && <span>{mode} sweep</span>}
      </div>
      <div ref={ref} className="w-full" style={{ height: H }}>
        {w > 0 && (
          <svg width={w} height={H} className="block" aria-label="The three voices of the tri chorus">
            <rect width={w} height={H} rx={6} className="fill-slate-950" />
            {NAMES.map((n, i) => {
              const y = laneY(i);
              const cx = 70 + (w - 190) * 0.5;
              const half = (w - 190) * 0.45 * depth[i];
              return (
                <g key={n}>
                  <text x={14} y={y + 4} className="fill-slate-400 text-[11px]">
                    {n}
                  </text>
                  <line x1={70} x2={w - 120} y1={y} y2={y} className="stroke-slate-800" />
                  <line x1={cx - half} x2={cx + half} y1={y} y2={y} className="stroke-sky-400/30" strokeWidth={6} strokeLinecap="round" />
                  <circle ref={dots[i]} cx={cx} cy={y} r={6} className="fill-sky-400" />
                  <text x={w - 112} y={y + 4} className="fill-slate-500 text-[10px] tabular-nums">
                    {Math.round(depth[i] * 100)}%
                  </text>
                </g>
              );
            })}
            {/* L out: voices L and C; R out: voices C and R */}
            {[
              { y: laneY(0) + 10, from: [0, 1], name: "L out" },
              { y: laneY(2) - 10, from: [1, 2], name: "R out" },
            ].map((o) => (
              <g key={o.name}>
                {o.from.map((i) => (
                  <path key={i} d={`M ${w - 84} ${laneY(i)} C ${outX - 6} ${laneY(i)}, ${outX - 12} ${o.y}, ${outX} ${o.y}`} className="stroke-slate-600" fill="none" />
                ))}
                <circle cx={outX + 4} cy={o.y} r={3} className="fill-slate-300" />
                <text x={outX + 12} y={o.y + 4} className="fill-slate-400 text-[10px]">
                  {o.name}
                </text>
              </g>
            ))}
          </svg>
        )}
      </div>
    </div>
  );
}

/** The rotary speaker: the speed it is switched to and what the horn and the drum turn at, and how
 * long they take to get there (Ramp time scales both: fx-rotary.md 3). */
function RotaryHeadline() {
  const s = getSession();
  const P = React.useMemo(() => {
    const get = (k: string) => s.schema.param(k);
    return { speed: get("tri.rt_speed"), slow: get("tri.rt_slow"), fast: get("tri.rt_fast"), ramp: get("tri.rt_ramp") };
  }, [s]);
  const values = useParams(Object.values(P).flatMap((p) => (p ? [p.index] : [])));
  if (!P.speed) return null;
  const v = (p: SchemaParam | undefined, d: number) => (p ? values[p.index] * p.step : d);
  const speed = values[P.speed.index];
  const name = P.speed.values[speed] ?? "";
  const r = rotorSpeeds(speed, v(P.slow, 0.8), v(P.fast, 6.67));
  const ramp = v(P.ramp, 100) / 100;
  const secs = (x: number) => (x < 10 ? x.toFixed(1) : Math.round(x).toString());
  const hz = (x: number) => `${x < 1 ? x.toFixed(2) : x.toFixed(1)} Hz (${Math.round(x * 60)} rpm)`;
  return (
    <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-[12px] text-slate-400">
      <span className="text-[20px] font-semibold text-slate-100">{name}</span>
      {r ? <span>{`horn ${hz(r.horn)}, drum ${hz(r.drum)}`}</span> : <span>the rotors coast to a halt where they are</span>}
      <span>{`a change of speed takes the horn about ${secs(HORN_RAMP_S * ramp)} s, the drum about ${secs(DRUM_RAMP_S * ramp)} s`}</span>
    </div>
  );
}
