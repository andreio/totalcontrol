// The delay drawn as what it does: the dry sound, then the repeats on a time line, left and
// right, each quieter by the feedback, at the time set or at the note of the tempo. A
// known multi-tap pattern shows each nominal pan and time in the repeating group. The
// Doubler (amplifire-nam docs/notes/fx-doubler.md) has no repeats: the guitar and one or two
// doubles a few tens of milliseconds behind it, each where its offset puts it, the stretch its
// looseness lets a note's double land in shaded round it. Until firmware 1.2.0 it is the delay's
// mode; from 1.3 a block of its own (DoublerView), with Detune: each double's cents beside it.

import React from "react";
import { Wand2 } from "lucide-react";
import type { SchemaParam } from "@/amplifire/schema";
import { rackTaps, type DelayTap } from "@/amplifire/rackPresets";
import { Button } from "@/components/ui/button";
import { BLOCK_KEYS, DETUNE_OFFSET_MAX_MS, MICROPITCH, MICROPITCH_TEXT, MODE_KEYS, SLAPBACK_MS, SLAPBACK_TEXT, doublerLayout, offsetTop } from "@/amplifire/doubler";
import { getSession, useEditable, useParam, useParams, useReducedMotion } from "./store";
import { useWidth } from "./geometry";

/** What the picture is drawn from; without the time or the feedback there is none. */
const PARAMS = {
  on: "delay.on",
  time: "delay.time",
  sync: "delay.sync",
  tempo: "delay.tempo",
  fbk: "delay.fbk",
  mix: "delay.mix",
  mode: "delay.mode",
  ratio: "delay.ratio",
  pattern: "delay.pattern",
  diffusion: "delay.diffusion",
  // the Doubler mode's own (schema/blocks/delay.toml, 1.2.0 and before)
  ...MODE_KEYS,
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
  // (on 1.3 the mode is a shortcut to the Doubler block, which the firmware puts back to Digital)
  if (!P.time || !P.fbk) return null;
  const syncName = P.sync ? P.sync.values[values[P.sync.index]] ?? "Off" : "Off";
  const beats = noteBeats(syncName);
  const bpm = v(P.tempo, 120);
  let timeMs = beats !== null ? (60000 / bpm) * beats : v(P.time, 400);
  while (timeMs > 4000 && Number.isFinite(timeMs)) timeMs /= 2;
  const fbk = Math.min(1.2, v(P.fbk, 30) / 100);
  const mix = v(P.mix, 30) / 100;
  const on = !P.on || values[P.on.index] !== 0;
  const ratio = /digital|ping/i.test(modeName) ? v(P.ratio, 100) / 100 : 1;
  const pingPong = /ping/i.test(modeName);
  const reverse = /reverse/i.test(modeName);
  const multi = /multi/i.test(modeName);
  const pattern = P.pattern?.values[values[P.pattern.index]] ?? "";
  const diffuse = multi && pattern === "Circular" ? v(P.diffusion, 0) : 0;
  const group = multi ? rackTaps(pattern, timeMs, mix, fbk, v(P.spread, 100) / 100) : null;
  const lastTap = (() => {
    let n = 1;
    while (n < 40 && mix * Math.pow(fbk, n - 1) >= 0.015) n++;
    return (n - 1) * timeMs * Math.max(1, pingPong ? 1 : ratio);
  })();
  const span = Math.min(8000, Math.max(lastTap * 1.15, timeMs * Math.max(1, ratio) * 2.5, 300));
  const H = 120;
  const lane = { L: 34, R: 92 };
  const x = (ms: number) => 36 + ((w - 48) * ms) / span;
  const taps: DelayTap[] = group ?? [];
  for (let n = 1; !multi && n < 40; n++) {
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
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-[12px] text-slate-400">
        <span className="text-[20px] font-semibold tabular-nums text-slate-100">{Math.round(timeMs)} ms</span>
        {beats !== null && <span>{`${syncName} at ${bpm.toFixed(1)} bpm`}</span>}
        {fbk >= 1 && <span className="text-amber-300">The repeats do not die away</span>}
        {multi && P.pattern && <span>{pattern} pattern{group === null ? ", taps not drawn" : ""}</span>}
        {diffuse > 0 && fbk > 0 && <span>Feedback diffusion {diffuse}% · nominal taps</span>}
      </div>
      <div ref={ref} className="w-full" style={{ height: H }}>
        {w > 0 && (
          <svg width={w} height={H} className="block" style={{ opacity: on ? 1 : 0.4 }} aria-label={`Delay repeats every ${Math.round(timeMs)} ms`}>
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
            <DelayMotion width={w} span={span} taps={taps} on={on} />
          </svg>
        )}
      </div>
    </div>
  );
}

/** Illustrates a note travelling through the repeats; no audio or parameter writes. */
function DelayMotion({ width, span, taps, on }: { width: number; span: number; taps: DelayTap[]; on: boolean }) {
  const reduced = useReducedMotion();
  const cursor = React.useRef<SVGLineElement>(null);
  const pulses = React.useRef<SVGGElement>(null);
  const live = React.useRef({ width, span, taps });
  live.current = { width, span, taps };
  React.useEffect(() => {
    if (!on || reduced) return;
    let raf = 0;
    const start = performance.now();
    const frame = (now: number) => {
      const { width, span, taps } = live.current;
      const t = (now - start) % Math.max(1500, span + 600);
      const x = 36 + (width - 48) * Math.min(t, span) / span;
      cursor.current?.setAttribute("x1", String(x));
      cursor.current?.setAttribute("x2", String(x));
      cursor.current?.setAttribute("opacity", t <= span ? "0.45" : "0");
      const circles = pulses.current?.children;
      if (circles) Array.from(circles).forEach((el, i) => {
        const tap = i < 2 ? { t: 0, a: 1 } : taps[i - 2];
        const age = t - tap.t;
        const glow = age >= 0 && age < 240 ? (1 - age / 240) * Math.min(1, Math.sqrt(tap.a)) : 0;
        el.setAttribute("opacity", String(glow));
        el.setAttribute("r", String(3 + 4 * glow));
      });
      raf = requestAnimationFrame(frame);
    };
    const visibility = () => {
      cancelAnimationFrame(raf);
      if (!document.hidden) raf = requestAnimationFrame(frame);
    };
    visibility();
    document.addEventListener("visibilitychange", visibility);
    return () => { cancelAnimationFrame(raf); document.removeEventListener("visibilitychange", visibility); };
  }, [on, reduced]);
  const marks: DelayTap[] = [{ lane: "L", t: 0, a: 1 }, { lane: "R", t: 0, a: 1 }, ...taps];
  return (
    <g className="af-delay-motion" aria-hidden="true" style={{ visibility: on && !reduced ? "visible" : "hidden" }}>
      <line ref={cursor} x1={36} x2={36} y1={8} y2={106} className="stroke-sky-300" opacity={0} />
      <g ref={pulses}>
        {marks.map((tap, i) => <circle key={i} cx={36 + (width - 48) * tap.t / span} cy={(tap.lane === "L" ? 34 : 92) - Math.max(3, 22 * Math.sqrt(Math.min(1, tap.a)))} r={3} opacity={0} className="fill-sky-200" style={{ display: tap.t <= span ? undefined : "none" }} />)}
      </g>
    </g>
  );
}

/** The Doubler block (firmware 1.3): its picture, with Detune, and a micropitch to start from. */
export function DoublerView() {
  const s = getSession();
  const mode = s.schema.param("dbl.mode");
  const rawMode = useParam(mode?.index);
  const pitch = mode?.values[rawMode] === "MicroPitch";
  const P = React.useMemo(
    () => Object.fromEntries(Object.entries(BLOCK_KEYS).map(([k, key]) => [k, key ? s.schema.param(key) : undefined])) as DoublerParams,
    [s]
  );
  const list = Object.values(P).filter((p): p is SchemaParam => !!p);
  const values = useParams(list.map((p) => p.index));
  const [ref, w] = useWidth<HTMLDivElement>();
  const editable = useEditable();
  const v = (p: SchemaParam | undefined, d: number) => (p ? values[p.index] * p.step : d);
  if (pitch) return <MicroPitchView />;
  if (!P.offset) return null;
  const micropitch = () => {
    for (const [key, value] of Object.entries(MICROPITCH)) {
      const p = s.schema.param(key);
      if (p) s.setParam(p.index, Math.round(value / p.step));
    }
  };
  return (
    <DoublerPicture
      P={P}
      v={v}
      values={values}
      w={w}
      wref={ref}
      extra={
        P.detune && !mode ? (
          <Button size="sm" variant="secondary" className="ml-auto h-7" disabled={!editable} onClick={micropitch} title={`Micropitch: ${MICROPITCH_TEXT} (the block switched on)`}>
            <Wand2 />
            Micropitch
          </Button>
        ) : null
      }
    />
  );
}

function MicroPitchView() {
  const { schema } = getSession();
  const params = schema.blockParams(schema.block("dbl")!);
  const values = useParams(params.map((p) => p.index));
  const read = (key: string) => {
    const p = schema.param(`dbl.${key}`)!;
    return values[p.index] * p.step;
  };
  const mix = read("mix");
  const span = Math.max(40, read("delay_a"), read("delay_b"));
  return (
    <div className="rounded-md border border-slate-700 bg-slate-950 px-4 py-3 font-mono text-xs tabular-nums">
      <div className="mb-3 flex flex-wrap justify-between gap-2 text-slate-400">
        <span className="tracking-widest">MICROPITCH</span>
        <span>{mix === 100 ? "Wet only" : `${100 - mix}% dry · ${mix}% wet`}</span>
      </div>
      {["a", "b"].map((id, i) => {
        const cents = read(`pitch_${id}`);
        const time = read(`delay_${id}`);
        return (
          <div key={id} className={`grid grid-cols-[3rem_4rem_minmax(1rem,1fr)_4rem] items-center gap-1 py-1.5 ${i ? "text-sky-300" : "text-amber-300"}`}>
            <span>{i ? "B · R" : "A · L"}</span>
            <span>{cents > 0 ? "+" : ""}{cents} ct</span>
            <div className="h-1.5 rounded-sm bg-slate-800" aria-hidden>
              <div className="h-full rounded-sm border-r-2 border-current" style={{ width: `${100 * time / span}%`, background: "repeating-linear-gradient(90deg, currentColor 0 3px, transparent 3px 5px)" }} />
            </div>
            <span className="text-right">{time} ms</span>
          </div>
        );
      })}
    </div>
  );
}

type DoublerParams = Record<keyof typeof MODE_KEYS, SchemaParam | undefined>;

function DoublerPicture({
  P,
  v,
  values,
  w,
  wref,
  extra,
}: {
  P: DoublerParams;
  v: (p: SchemaParam | undefined, d: number) => number;
  values: ArrayLike<number>;
  w: number;
  wref: React.RefObject<HTMLDivElement>;
  extra?: React.ReactNode;
}) {
  const two = !!P.voices && values[P.voices.index] === 1;
  const loose = v(P.loose, 50) / 100;
  const cents = Math.round(v(P.detune, 0));
  const asked = v(P.offset, 25);
  const top = offsetTop(P.offset ? P.offset.max * P.offset.step : undefined, cents);
  const lay = doublerLayout({
    two,
    offset: asked,
    second: v(P.second, 35),
    loose,
    level: v(P.level, 100) / 100,
    spread: v(P.spread, 100) / 100,
    maxOffset: top,
    detune: cents,
  });
  // the firmware holds the Offset to 98 ms while detuned: the knob may say more
  const held = cents > 0 && asked > DETUNE_OFFSET_MAX_MS;
  const H = 120;
  const lane = { L: 34, R: 92 };
  const x = (ms: number) => 36 + ((w - 48) * ms) / lay.span;
  const ticks: number[] = [];
  for (let t = 0; t <= lay.span; t += lay.span > 120 ? 20 : 10) ticks.push(t);
  const round = (ms: number) => Math.round(ms);
  const lands = (ms: number) => `${round(ms * (1 - 0.5 * loose))}-${round(ms * (1 + 0.5 * loose))} ms`;
  const ct = (c: number) => `${c > 0 ? "+" : "\u2212"}${Math.abs(c)} ct`;
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-[12px] text-slate-400">
        <span className="whitespace-nowrap text-[20px] font-semibold tabular-nums text-slate-100">
          {!two ? `${round(lay.off1)} ms` : round(lay.off2) === round(lay.off1) ? `both ${round(lay.off1)} ms` : `${round(lay.off1)} and ${round(lay.off2)} ms`}
        </span>
        <span>{two ? "two doubles, the guitar on both sides" : "one double: the guitar left, the double right"}</span>
        {cents > 0 && <span className="text-slate-200">{two ? `detuned ${ct(cents)} and ${ct(-cents)}` : `detuned ${ct(cents)}`}</span>}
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
        {held && <span className="text-amber-300">{`Offset ${round(asked)} ms plays as ${DETUNE_OFFSET_MAX_MS} ms while Detune is above 0`}</span>}
        {extra}
      </div>
      <div ref={wref} className="w-full" style={{ height: H }}>
        {w > 0 && (
          <svg width={w} height={H} className="block" aria-label={`Doubler: ${two ? "two doubles" : "one double"} ${round(lay.off1)} ms behind${cents > 0 ? `, detuned ${cents} cents` : ""}`}>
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
            {lay.marks
              .filter((m) => m.cents)
              .map((m, i) => (
                <text key={`c${i}`} x={x(m.t) + 5} y={lane[m.lane] - 15} className="fill-sky-300 text-[10px] tabular-nums">
                  {ct(m.cents!)}
                </text>
              ))}
          </svg>
        )}
      </div>
    </div>
  );
}
