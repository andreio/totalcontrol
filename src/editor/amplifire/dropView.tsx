// The Drop (firmware 1.5; src/amplifire/drop.ts, amplifire-nam docs/notes/fx-drop.md): its picture
// is what it makes of a guitar in standard tuning, the six strings as tuned and as they sound with
// the tuning's name, and how late a picked note comes; its control the original's one knob with its
// nine positions, and the footswitch mode (Latching or Momentary) with the footswitches it acts on.

import React from "react";
import { cn } from "@/lib/utils";
import type { SchemaParam } from "@/amplifire/schema";
import { dropOf, dropShift, dropSwitches, dropTuning } from "@/amplifire/drop";
import { switchLayout } from "@/amplifire/settings";
import { getSession, useParams, useValues, useView } from "./store";
import { Segmented, useValueControl } from "./controls";

/** A string's gauge, low E to high E, as the width of its line. */
const GAUGE = [3.4, 2.8, 2.2, 1.7, 1.3, 1];

/** In the block's display: the tuning's name and the interval, the strings as tuned and as heard. */
export function DropView() {
  const s = getSession();
  const d = React.useMemo(() => dropOf(s.schema), [s]);
  const values = useParams(d ? [d.on.index, d.shift.index] : []);
  if (!d) return null;
  const shift = dropShift(d.shift.values[values[d.shift.index]] ?? "");
  if (!shift) return null;
  const t = dropTuning(shift);
  const on = values[d.on.index] !== 0;
  const interval = shift.semitones === 12 ? "an octave down" : `${shift.semitones} semitone${shift.semitones > 1 ? "s" : ""} down`;
  const note = (n: (typeof t.strings)[number], lit: boolean, big: boolean) => (
    <span
      className={cn(
        "relative rounded bg-[#151917] px-1.5 leading-none",
        big ? "py-1 text-[26px] font-semibold" : "py-0.5 text-[15px] font-medium",
        lit ? (big ? "text-slate-50" : "text-slate-200") : "text-slate-500"
      )}
    >
      {n.name}
      <sub className={cn("ml-px align-baseline font-normal", big ? "text-[12px]" : "text-[10px]", lit ? "text-slate-400" : "text-slate-600")}>{n.octave}</sub>
    </span>
  );
  const label = (text: string, lit: boolean) => (
    <span className={cn("self-center pr-2 text-[10px] font-semibold uppercase tracking-[0.12em]", lit ? "text-slate-300" : "text-slate-500")}>{text}</span>
  );
  return (
    <div className="af-drop-view flex flex-col gap-2" style={{ opacity: on ? 1 : 0.45 }} aria-label={`${t.name}: ${t.strings.map((n) => n.name).join(" ")}`}>
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-[12px] text-slate-400">
        <span className="text-[20px] font-semibold text-slate-100">{t.name}</span>
        <span>{t.dry ? "the octave below and the dry guitar, in equal parts" : interval}</span>
        <span className="ml-auto tabular-nums" title="From the pick to the shifted sound. Held chords run further behind and catch up at every new attack.">
          picked note {t.pickMs.toFixed(1)} ms
        </span>
      </div>
      <div className="grid grid-cols-[auto_repeat(6,minmax(0,1fr))] grid-rows-[auto_auto] gap-y-2 py-1">
        <span style={{ gridColumn: 1, gridRow: 1 }} className="flex">{label(t.dry ? "Dry" : "Tuned", t.dry)}</span>
        <span style={{ gridColumn: 1, gridRow: 2 }} className="flex">{label(t.dry ? "Octave" : "Sounds", true)}</span>
        {t.open.map((o, i) => (
          <React.Fragment key={i}>
            {/* the string, thick to thin, behind its two notes */}
            <span aria-hidden className="flex justify-center" style={{ gridColumn: i + 2, gridRow: "1 / span 2" }}>
              <span className="h-full rounded-full" style={{ width: GAUGE[i], background: "linear-gradient(90deg, #6d6c66, #d8d5c9 45%, #77756e)" }} />
            </span>
            <span className="relative flex items-center justify-center" style={{ gridColumn: i + 2, gridRow: 1 }}>
              {note(o, t.dry, false)}
            </span>
            <span className="relative flex items-center justify-center" style={{ gridColumn: i + 2, gridRow: 2 }}>
              {note(t.strings[i], true, true)}
            </span>
          </React.Fragment>
        ))}
      </div>
    </div>
  );
}

/** The original's knob: nine positions round it, the one in force lit; drag, the keys or a click
 * on a position. */
export function DropDial({ param: p }: { param: SchemaParam }) {
  const s = getSession();
  const c = useValueControl(p, "vertical", 150);
  const n = p.values.length;
  const DIAL = 92;
  const R = DIAL / 2 + 20;
  const W = 236;
  const cx = W / 2;
  const cy = R + 12;
  const H = Math.round(cy + 0.71 * R + 12);
  const deg = (i: number) => -135 + (270 * i) / Math.max(1, n - 1);
  const pos = c.raw / Math.max(1, n - 1);
  return (
    <div className="af-knob af-drop-dial flex flex-col items-center" data-size="lg" data-param={p.key} title={`${p.name}: ${p.values[c.raw] ?? ""}`}>
      <div className="relative" style={{ width: W, height: H }}>
        {p.values.map((name, i) => {
          const a = (deg(i) * Math.PI) / 180;
          const x = cx + R * Math.sin(a);
          const y = cy - R * Math.cos(a);
          const side = Math.sin(a);
          const lit = i === c.raw;
          return (
            <button
              key={name}
              type="button"
              tabIndex={-1}
              disabled={!c.editable}
              onClick={() => s.setParam(p.index, i)}
              aria-label={name}
              className={cn(
                "absolute whitespace-nowrap rounded px-1 py-0.5 font-mono text-[11px] font-bold tracking-wide transition-colors",
                lit ? "text-[color:var(--silk)]" : "opacity-75 hover:opacity-100"
              )}
              style={{
                left: x,
                top: y,
                transform: `translate(${side > 0.35 ? "-25%" : side < -0.35 ? "-75%" : "-50%"}, -50%)`,
                color: lit ? undefined : "var(--print)",
              }}
            >
              {dropShift(name)?.dial ?? name}
            </button>
          );
        })}
        <div
          ref={c.ref}
          {...c.a11y}
          aria-valuetext={p.values[c.raw]}
          {...c.handlers}
          className={cn(
            "absolute rounded-full outline-none focus-visible:ring-2 focus-visible:ring-sky-500",
            c.editable ? "cursor-ns-resize" : "opacity-50"
          )}
          style={{ width: DIAL, height: DIAL, left: cx - DIAL / 2, top: cy - DIAL / 2, touchAction: "none" }}
        >
          <span
            className="af-hw-dial"
            aria-hidden
            style={{ "--angle": `${-135 + 270 * pos}deg`, "--start": "-135deg", "--sweep": "0deg", "--dial-ink": "transparent" } as React.CSSProperties}
          >
            <span className="af-cap"><i /></span>
          </span>
        </div>
      </div>
      <div className="flex h-[22px] items-center justify-center">
        <span className="whitespace-nowrap rounded bg-[#161613] px-1.5 py-[3px] font-mono text-[12px] leading-[1.3] text-[#f7e6bf] shadow-[0_1px_#ffffff52,inset_0_2px_3px_#000b]">
          {p.values[c.raw]}
        </span>
      </div>
      <div className="af-knob-label text-center text-[12px] leading-tight text-slate-400">{p.name}</div>
    </div>
  );
}

/** The footswitch mode, and the footswitches it acts on (those set to toggle the Drop). */
function DropSwitch({ param: p }: { param: SchemaParam }) {
  const s = getSession();
  const view = useView();
  const values = useValues();
  const momentary = p.values[values[p.index]] === "Momentary";
  const layout = switchLayout(view.versions?.model, view.hello?.firmware);
  const switches = dropSwitches(s.schema, values, layout);
  return (
    <div className="af-choice-bank flex min-w-[220px] flex-col gap-2.5 self-center">
      <div className="flex items-center justify-between gap-3">
        <span className="truncate text-[12px] text-slate-400">Footswitch</span>
        <Segmented param={p} />
      </div>
      {momentary && <span className="text-[11px] leading-snug text-slate-400">Hold to engage it; while it is on, hold to bypass it.</span>}
      <span className="text-[11px] leading-snug text-slate-500">
        {switches.length ? `Toggled by ${switches.join(", ")}` : "No footswitch toggles it (Setup, Footswitches)"}
      </span>
    </div>
  );
}

/** The Drop's controls in its panel: the knob, then the footswitch mode. */
export function DropControls() {
  const s = getSession();
  const d = React.useMemo(() => dropOf(s.schema), [s]);
  if (!d) return null;
  return (
    <div className="af-main-controls flex flex-wrap items-center gap-x-6 gap-y-4">
      <DropDial param={d.shift} />
      {d.mom && <DropSwitch param={d.mom} />}
    </div>
  );
}
