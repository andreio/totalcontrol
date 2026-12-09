// The reverb drawn as what it does to a sound over time (src/amplifire/reverbShape.ts), beside the
// delay's repeats and the Room block's decay: the input at 0, the pre-delay as a gap, the early
// reflections where the engine has them (Hall, Room), the tail falling 60 dB in its decay time on a
// dB scale, the Hall's bass and treble falling at their own rates, the Spring's round trips and
// reflections. A pulse rides the tail in real time, the time it takes the sound to die away, and
// starts again; the Spring's pulses at its round trip. Still and dimmed while the block is off, still
// for less motion; nothing runs while the block is not open (the view is not mounted).

import React from "react";
import { reverbShape, tailDb } from "@/amplifire/reverbShape";
import type { SchemaParam } from "@/amplifire/schema";
import { getSession, useParams, useReducedMotion } from "./store";
import { useWidth } from "./geometry";

const FLOOR = -66;
const H = 132;

const secs = (t: number) => (t < 1 ? `${Math.round(t * 1000)} ms` : `${t < 10 ? t.toFixed(2) : t.toFixed(1)} s`);
/** A step for the time ticks: about six of them. */
function tickStep(span: number): number {
  for (const s of [0.01, 0.02, 0.05, 0.1, 0.2, 0.25, 0.5, 1, 2, 5, 10]) if (span / s <= 7) return s;
  return 20;
}

export function ReverbView() {
  const s = getSession();
  const params = React.useMemo(() => {
    const own = s.schema.block("reverb");
    if (!own) return [] as SchemaParam[];
    return [own, ...s.schema.partsOf(own)].flatMap((b) => s.schema.blockParams(b));
  }, [s]);
  const values = useParams(params.map((p) => p.index));
  const reduced = useReducedMotion();
  const [ref, w] = useWidth<HTMLDivElement>();
  const shape = reverbShape(s.schema, values);
  const onP = s.schema.param("reverb.on");
  const on = !onP || values[onP.index] !== 0;
  const dot = React.useRef<SVGCircleElement>(null);
  const input = React.useRef<SVGLineElement>(null);
  const live = React.useRef({ shape, w });
  live.current = { shape, w };

  const x = (t: number, width = w, span = shape?.span ?? 1) => 36 + ((width - 48) * t) / span;
  const y = (db: number) => 10 + (H - 26) * Math.min(1, Math.max(0, db / FLOOR));

  React.useEffect(() => {
    if (reduced || !on) return;
    let raf = 0;
    const t0 = performance.now();
    const frame = (now: number) => {
      const { shape: sh, w: width } = live.current;
      if (sh) {
        const period = Math.max(1.5, sh.span + 0.6);
        const t = ((now - t0) / 1000) % period;
        const db = tailDb(sh.tail, t);
        const shown = t >= sh.tail.start && t <= sh.span && db > FLOOR;
        let glow = Math.min(1, Math.max(0, (db - FLOOR) / -FLOOR));
        // the spring: a pulse at each round trip
        if (sh.spring && shown) glow *= 0.45 + 0.55 * Math.cos((Math.PI * (t - sh.tail.start)) / sh.spring.loop) ** 2;
        const el = dot.current;
        if (el) {
          el.setAttribute("cx", String(x(Math.min(t, sh.span), width, sh.span)));
          el.setAttribute("cy", String(y(Math.max(db, FLOOR))));
          el.setAttribute("opacity", shown ? String(0.25 + 0.75 * glow) : "0");
        }
        input.current?.setAttribute("opacity", String(Math.max(0.35, 1 - t / 0.25)));
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
    // the refs are stable; the shape comes through `live`
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reduced, on]);

  if (!shape) return null;
  const { tail, span } = shape;
  const step = tickStep(span);
  const ticks: number[] = [];
  for (let t = 0; t <= span + 1e-9; t += step) ticks.push(+t.toFixed(3));
  const rt = tail.rt;
  const end = rt ?? tail.atLeast ?? null;
  // (a tail at Level or Late level 0 is below the picture's floor: not drawn)
  const audible = tail.db > FLOOR;
  // the tail's line: to -60 dB below its start at its time, or flat (it does not decay)
  const tailEnd = end ? Math.min(span, tail.start + (end * (tail.db - FLOOR)) / 60) : span;
  const tailLine = `M ${x(tail.start)} ${y(tail.db)} L ${x(tailEnd)} ${y(tailDb(tail, tailEnd))}`;
  const headline = rt !== null ? secs(rt) : tail.atLeast ? `over ${secs(tail.atLeast)}` : "no decay";
  const said = [
    `${shape.engine}${rt !== null ? `: falls 60 dB in ${tail.measured ? "about" : "roughly"} ${secs(rt)}` : tail.atLeast ? ": longer than the notes measure" : ": rings until changed"}`,
    `pre-delay ${secs(shape.predelay)}`,
    shape.early.length ? `early reflections ${secs(shape.early[0].t - shape.predelay)} to ${secs(shape.early[shape.early.length - 1].t - shape.predelay)}` : "",
  ].filter(Boolean);
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-baseline gap-3 overflow-hidden whitespace-nowrap text-[12px] text-slate-400">
        <span className="text-[20px] font-semibold tabular-nums text-slate-100">{headline}</span>
        {said.map((t) => (
          <span key={t}>{t}</span>
        ))}
      </div>
      <div ref={ref} className={on ? "w-full" : "w-full opacity-50"} style={{ height: H }}>
        {w > 0 && (
          <svg width={w} height={H} className="block" aria-label={`${shape.engine} reverb: ${said.join(", ")}`}>
            <rect width={w} height={H} rx={6} className="fill-slate-950" />
            {[-20, -40, -60].map((d) => (
              <g key={d}>
                <line x1={36} x2={w - 8} y1={y(d)} y2={y(d)} className="stroke-slate-800" />
                <text x={6} y={y(d) + 3} className="fill-slate-600 text-[9px]">
                  {d}
                </text>
              </g>
            ))}
            {ticks.map((t) => (
              <g key={t}>
                <line x1={x(t)} x2={x(t)} y1={8} y2={H - 14} className="stroke-slate-800" />
                <text x={x(t) + 2} y={H - 4} className="fill-slate-600 text-[9px]">
                  {secs(t)}
                </text>
              </g>
            ))}
            {/* the pre-delay: the gap before the engine hears the input */}
            {shape.predelay > 0 && <rect x={x(0)} y={8} width={Math.max(1, x(shape.predelay) - x(0))} height={H - 22} className="fill-slate-800/40" />}
            {/* the input */}
            <line ref={input} x1={x(0)} x2={x(0)} y1={y(0)} y2={y(FLOOR)} className="stroke-slate-300" strokeWidth={3} strokeLinecap="round" />
            {/* the early reflections */}
            {shape.early.map((e, i) => (
              <line key={i} x1={x(e.t)} x2={x(e.t)} y1={y(FLOOR)} y2={y(e.db)} className="stroke-sky-300" strokeWidth={2} strokeLinecap="round" />
            ))}
            {/* the Spring's four reflections, where they fall (their levels the notes do not give) */}
            {shape.spring?.reflections.map((t, i) => (
              <path key={i} d={`M ${x(t) - 3} ${H - 14} L ${x(t) + 3} ${H - 14} L ${x(t)} ${H - 19} Z`} className="fill-sky-300/70" />
            ))}
            {/* the tail, and the Hall's bass and treble at their own rates */}
            {audible && <path d={`${tailLine} L ${x(tailEnd)} ${y(FLOOR)} L ${x(tail.start)} ${y(FLOOR)} Z`} className="fill-sky-400/10" />}
            {audible && shape.bands.map((b, i) => {
              const bt = Math.min(span, tail.start + (b.rt * (tail.db - FLOOR)) / 60);
              const db = tail.db - (60 * (bt - tail.start)) / b.rt;
              return (
                <g key={b.label}>
                  <path d={`M ${x(tail.start)} ${y(tail.db)} L ${x(bt)} ${y(db)}`} className={i === 0 ? "stroke-slate-400" : "stroke-sky-200"} strokeWidth={1.25} strokeDasharray="4 3" fill="none" />
                  <text x={x(bt) - 4} y={y(db) - 4} textAnchor="end" className={i === 0 ? "fill-slate-400 text-[9px]" : "fill-sky-200 text-[9px]"}>
                    {b.label}
                  </text>
                </g>
              );
            })}
            {audible && <path d={tailLine} className="stroke-sky-400" strokeWidth={2} fill="none" strokeDasharray={rt === null && tail.atLeast ? "6 4" : undefined} />}
            {/* the Spring's round trips along its tail */}
            {audible && shape.spring &&
              Array.from({ length: Math.min(60, Math.floor((tailEnd - tail.start) / shape.spring.loop)) }, (_, n) => {
                const t = tail.start + (n + 1) * shape.spring!.loop;
                return <line key={n} x1={x(t)} x2={x(t)} y1={y(tailDb(tail, t)) - 4} y2={y(tailDb(tail, t)) + 4} className="stroke-sky-300/60" />;
              })}
            {/* what is set but not drawn: the notes do not say by how much */}
            <text x={w - 8} y={18} textAnchor="end" className="fill-slate-500 text-[9px]">
              {[`level ${shape.levelDb > -100 ? `${shape.levelDb.toFixed(1)} dB` : "off"}`, ...shape.notes].join(" · ")}
            </text>
            <circle ref={dot} cx={x(tail.start)} cy={y(tail.db)} r={4} className="fill-sky-300" opacity={0} />
          </svg>
        )}
      </div>
    </div>
  );
}
