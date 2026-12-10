// The tri chorus's three voices, left, centre and right, each swept by its own phase of one
// slow wave (a third of a turn apart), as wide as its intensity; the left output takes the
// left and centre voices, the right one the centre and right voices. Drawn by hand each
// frame (no re-render); still when the person asked for less motion or the mode is Static. In the
// Rotary mode (firmware 1.3) the block is the rotary speaker instead: its horn and drum seen from above, turning as
// the pedal reports them where it does (rotors.ts), else at the speeds set as an illustration (RotaryPicture).

import React from "react";
import type { SchemaParam } from "@/amplifire/schema";
import { DRUM_RAMP_S, HORN_RAMP_S, ROTOR_TAU, rotorStep, rotorTargets } from "@/amplifire/rotary";
import { RotorsFollower, micLevels } from "@/amplifire/rotors";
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

  if (/^rotary$/i.test(mode)) return <RotaryPicture />;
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

/** The rotor's colour: the tri chorus's sky blue, warming towards amber as the amplifier is driven. */
function driveTint(drive: number): string {
  const t = Math.min(1, Math.max(0, drive)) * 0.85;
  const mix = (a: number, b: number) => Math.round(a + (b - a) * t);
  return `rgb(${mix(56, 251)}, ${mix(189, 191)}, ${mix(248, 36)})`;
}

const hzText = (x: number) => `${x < 1 ? x.toFixed(2) : x.toFixed(1)} Hz \u00b7 ${Math.round(x * 60)} rpm`;

/** The rotary speaker seen from above: the horn (left) and the drum (right), a microphone each side. Where the pedal
 * reports its rotors (firmware 1.3 of 2026-12-10: METERS word 4, rotors.ts) the two turn as the pedal's do, carried
 * on between its reports and steered towards each (never a jump, never backwards), and the bars L and R show what
 * each microphone hears of them by the firmware's convention (a rotor at angle 0 faces the left microphone), by
 * Depth, one rotor fainter by Horn/drum. Where it does not (a firmware without it, the demo, no pedal, the rotary
 * not running) they turn at the speeds the parameters give, changing speed as the model does, as an illustration:
 * no bars, no L and R. Warmer by Drive. Still (and dimmed) while the block is off; still for less motion. */
function RotaryPicture() {
  const s = getSession();
  const P = React.useMemo(() => {
    const get = (k: string) => s.schema.param(k);
    return {
      on: get("tri.on"),
      speed: get("tri.rt_speed"),
      slow: get("tri.rt_slow"),
      fast: get("tri.rt_fast"),
      ramp: get("tri.rt_ramp"),
      bal: get("tri.rt_bal"),
      depth: get("tri.rt_depth"),
      drive: get("tri.rt_drive"),
    };
  }, [s]);
  const values = useParams(Object.values(P).flatMap((p) => (p ? [p.index] : [])));
  const reduced = useReducedMotion();
  const [ref, w] = useWidth<HTMLDivElement>();
  const v = (p: SchemaParam | undefined, d: number) => (p ? values[p.index] * p.step : d);
  const on = !P.on || values[P.on.index] !== 0;
  const speed = P.speed ? values[P.speed.index] : 0;
  const target = rotorTargets(speed, v(P.slow, 0.8), v(P.fast, 6.67));
  const ramp = v(P.ramp, 100) / 100;
  const bal = v(P.bal, 0) / 100;
  const depth = v(P.depth, 100) / 100;
  const tint = driveTint(v(P.drive, 0) / 100);
  const hornW = Math.max(0.15, Math.min(1, 1 + bal));
  const drumW = Math.max(0.15, Math.min(1, 1 - bal));
  const H = 132;
  const cy = 60;
  const geo = { cxH: 48 + (w - 96) * 0.3, cxD: 48 + (w - 96) * 0.72, rH: 34, rD: 40 };
  const live = React.useRef({ target, ramp, depth, hornW, drumW, geo });
  live.current = { target, ramp, depth, hornW, drumW, geo };
  // the model's speeds (Hz): the illustration's, and what the follower takes a ramp from; they start at the speeds set
  const motion = React.useRef({ horn: target.horn, drum: target.drum });
  const follow = React.useRef<RotorsFollower | null>(null);
  follow.current ??= new RotorsFollower();
  // whether the angles drawn are the pedal's (the bars and the microphones' names are drawn only then)
  const [following, setFollowing] = React.useState(false);
  const followingNow = React.useRef(false);
  const horn = React.useRef<SVGGElement>(null);
  const drum = React.useRef<SVGGElement>(null);
  const meters = [React.useRef<SVGRectElement>(null), React.useRef<SVGRectElement>(null)];
  const texts = [React.useRef<SVGTextElement>(null), React.useRef<SVGTextElement>(null)];

  // every read of the meters: the pedal's rotors, or that it has none to report
  React.useEffect(() => {
    const off = s.onRotors((r) => {
      const m = motion.current;
      follow.current!.report(r, { horn: m.horn, drum: m.drum });
    });
    return () => {
      off();
    };
  }, [s]);

  React.useEffect(() => {
    if (reduced || !on) return;
    let raf = 0;
    let last = performance.now();
    const frame = (now: number) => {
      const dt = Math.min(0.1, Math.max(0, now - last) / 1000);
      last = now;
      const m = motion.current;
      const L = live.current;
      const f = follow.current!;
      m.horn = rotorStep(m.horn, L.target.horn, dt, ROTOR_TAU.horn, L.ramp);
      m.drum = rotorStep(m.drum, L.target.drum, dt, ROTOR_TAU.drum, L.ramp);
      const a = f.step(now, dt, { horn: m.horn, drum: m.drum });
      const isLive = f.live(now);
      if (isLive !== followingNow.current) {
        followingNow.current = isLive;
        setFollowing(isLive);
      }
      // a rotor at angle 0 faces the left microphone (the picture's 180 degrees), and turns clockwise as seen here
      horn.current?.setAttribute("transform", `rotate(${180 + 360 * (a.horn % 1)} ${L.geo.cxH} ${cy})`);
      drum.current?.setAttribute("transform", `rotate(${180 + 360 * (a.drum % 1)} ${L.geo.cxD} ${cy})`);
      if (isLive) {
        const lv = micLevels({ horn: a.horn % 1, drum: a.drum % 1 }, L.depth, L.hornW, L.drumW);
        [lv.left, lv.right].forEach((g, i) => {
          meters[i].current?.setAttribute("height", String(56 * g));
          meters[i].current?.setAttribute("y", String(cy + 28 - 56 * g));
        });
      }
      const hz = (r: number | null, model: number) => (isLive && r !== null ? r : model);
      if (texts[0].current) texts[0].current.textContent = `horn ${hzText(hz(f.horn.reported, m.horn))}`;
      if (texts[1].current) texts[1].current.textContent = `drum ${hzText(hz(f.drum.reported, m.drum))}`;
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
    // the refs are stable; the values come through `live`
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reduced, on]);

  if (!P.speed) return null;
  const name = P.speed.values[speed] ?? "";
  const still = reduced || !on;
  const shownLive = following && !still;
  // (still: the speeds set, the rotors where they stopped)
  const shown = still ? target : motion.current;
  const angles = { horn: follow.current.horn.angle % 1, drum: follow.current.drum.angle % 1 };
  const meterLow = 56 * (1 - depth);
  const what = shownLive ? "as the pedal turns them" : still ? "" : "an illustration at the speeds set";
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-baseline gap-3 overflow-hidden whitespace-nowrap text-[12px] text-slate-400">
        <span className="text-[20px] font-semibold text-slate-100">{name}</span>
        <span>{`a change of speed takes the horn about ${(HORN_RAMP_S * ramp).toFixed(1)} s, the drum about ${(DRUM_RAMP_S * ramp).toFixed(1)} s`}</span>
        {what && <span className="ml-auto text-[11px] text-slate-500">{what}</span>}
      </div>
      <div ref={ref} className={on ? "w-full" : "w-full opacity-50"} style={{ height: H }}>
        {w > 0 && (
          <svg
            width={w}
            height={H}
            className="block"
            aria-label={`Rotary speaker, ${name}: horn ${hzText(target.horn)}, drum ${hzText(target.drum)}${shownLive ? ", turning as the pedal's rotors" : ""}`}
          >
            <rect width={w} height={H} rx={6} className="fill-slate-950" />
            <rect x={36} y={8} width={w - 72} height={cy * 2 - 16} rx={10} className="fill-none stroke-slate-800" />
            {/* the microphones, left and right; while the pedal reports its rotors, the level each hears (the band:
                Depth's swing) */}
            {[0, 1].map((i) => {
              const x = i === 0 ? 12 : w - 24;
              return (
                <g key={i}>
                  <rect x={x} y={cy - 28} width={12} height={56} rx={2} className="fill-slate-900" />
                  {shownLive && (
                    <>
                      <rect x={x} y={cy - 28} width={12} height={56 - meterLow} rx={2} className="fill-sky-400/10" />
                      <rect ref={meters[i]} x={x + 3} y={cy - 28 + meterLow / 2} width={6} height={56 - meterLow / 2} rx={1} style={{ fill: tint }} opacity={0.8} />
                      <text x={x + 6} y={cy + 42} textAnchor="middle" className="fill-slate-500 text-[11px]">
                        {i === 0 ? "L" : "R"}
                      </text>
                    </>
                  )}
                </g>
              );
            })}
            {/* the horn: its mouth and, opposite, the dummy that balances it */}
            <g opacity={hornW}>
              <circle cx={geo.cxH} cy={cy} r={geo.rH} className="fill-none stroke-slate-700" strokeDasharray="2 4" />
              <g ref={horn} transform={`rotate(${180 + 360 * angles.horn} ${geo.cxH} ${cy})`}>
                <line x1={geo.cxH - geo.rH + 8} x2={geo.cxH + geo.rH - 12} y1={cy} y2={cy} style={{ stroke: tint }} strokeWidth={4} strokeLinecap="round" />
                <path d={`M ${geo.cxH + geo.rH - 14} ${cy - 3} L ${geo.cxH + geo.rH} ${cy - 11} L ${geo.cxH + geo.rH} ${cy + 11} L ${geo.cxH + geo.rH - 14} ${cy + 3} Z`} style={{ fill: tint }} />
                <rect x={geo.cxH - geo.rH + 2} y={cy - 4} width={8} height={8} rx={2} className="fill-slate-500" />
              </g>
              <circle cx={geo.cxH} cy={cy} r={3} className="fill-slate-300" />
            </g>
            {/* the drum: its scoop, the opening that throws the sound */}
            <g opacity={drumW}>
              <circle cx={geo.cxD} cy={cy} r={geo.rD} className="fill-slate-900 stroke-slate-700" />
              <g ref={drum} transform={`rotate(${180 + 360 * angles.drum} ${geo.cxD} ${cy})`}>
                <path
                  d={`M ${geo.cxD} ${cy} L ${geo.cxD + geo.rD * Math.cos(-0.5)} ${cy + geo.rD * Math.sin(-0.5)} A ${geo.rD} ${geo.rD} 0 0 1 ${geo.cxD + geo.rD * Math.cos(0.5)} ${cy + geo.rD * Math.sin(0.5)} Z`}
                  style={{ fill: tint }}
                  opacity={0.75}
                />
              </g>
              <circle cx={geo.cxD} cy={cy} r={3} className="fill-slate-300" />
            </g>
            <text ref={texts[0]} x={geo.cxH} y={H - 5} textAnchor="middle" className="fill-slate-500 text-[10px] tabular-nums">
              {`horn ${hzText(shown.horn)}`}
            </text>
            <text ref={texts[1]} x={geo.cxD} y={H - 5} textAnchor="middle" className="fill-slate-500 text-[10px] tabular-nums">
              {`drum ${hzText(shown.drum)}`}
            </text>
          </svg>
        )}
      </div>
    </div>
  );
}
