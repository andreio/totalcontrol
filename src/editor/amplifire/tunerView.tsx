// The tuner (the firmware's next image; src/amplifire/tuner.ts, docs/notes/tuner.md 9 (c)): a
// switch, the strobe, the note large, the cents to a tenth and a coarse needle, the frequency
// in small print; the reference pitch, the mains and what the outputs do beside it. Shown only
// for a pedal whose schema has the tuner.
//
// Opening the view switches the tuner on, leaving it switches it off again if the view did; the
// pedal's footswitch switches it from its side and the view follows. While it is on the view
// asks for a reading every 40 ms (session.ts); between readings the strobe moves by itself and
// the needle eases, the number changes at most five times a second.

import React from "react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { NUMBER_HOLD_MS, TunerDisplay, centsText, needleShare, type TunerState } from "@/amplifire/tuner";
import { getSession, useEditable, useParam, useReducedMotion } from "./store";
import { ParamRow } from "./controls";

/** What is drawn by React (the strobe and the needle are moved by hand, every frame). */
interface Shown {
  state: TunerState;
  name: string;
  octave: number | null;
  number: number | null;
  inTune: boolean;
  hz: number;
}

const shownOf = (d: TunerDisplay): Shown => ({
  state: d.reading.state,
  name: d.reading.name,
  octave: d.reading.octave,
  number: d.number,
  inTune: d.inTune,
  hz: Math.round(d.hz * 100) / 100,
});
const same = (a: Shown, b: Shown) =>
  a.state === b.state && a.name === b.name && a.octave === b.octave && a.number === b.number && a.inTune === b.inTune && a.hz === b.hz;

/** The strobe's bars by what the reading is. */
function barColour(s: Shown) {
  if (s.state === 3) return s.inTune ? "rgba(52, 211, 153, 0.75)" : "rgba(252, 211, 77, 0.55)";
  if (s.state >= 1) return "rgba(148, 163, 184, 0.22)";
  return "transparent";
}

const TICKS = [-50, -20, -10, -5, 0, 5, 10, 20, 50];

export function TunerView() {
  const s = getSession();
  const t = s.tunerParams!;
  const editable = useEditable();
  const on = useParam(t.on.index) !== 0;
  const refRaw = useParam(t.ref?.index);
  const reduced = useReducedMotion();
  const display = React.useRef<TunerDisplay | null>(null);
  display.current ??= new TunerDisplay();
  const d = display.current;
  const [shown, setShown] = React.useState<Shown>(() => shownOf(d));
  const strobe = React.useRef<HTMLDivElement>(null);
  const needle = React.useRef<HTMLDivElement>(null);

  // opening the view switches the tuner on; leaving it switches it off, if the view did
  const switched = React.useRef(false);
  React.useEffect(() => {
    if (s.editable && s.values[t.on.index] === 0) {
      s.setParam(t.on.index, 1);
      switched.current = true;
    }
    return () => {
      if (switched.current && s.values[t.on.index] !== 0) s.setParam(t.on.index, 0);
      switched.current = false;
    };
  }, [s, t]);

  // the readings, and a look every NUMBER_HOLD_MS so that a held number comes when its time is up
  React.useEffect(() => {
    const show = () => {
      const next = shownOf(d);
      setShown((prev) => (same(prev, next) ? prev : next));
    };
    const off = s.subscribeTuner(() => {
      d.reply(s.getTuner(), performance.now());
      show();
    });
    const timer = setInterval(show, NUMBER_HOLD_MS);
    return () => {
      off();
      clearInterval(timer);
    };
  }, [s, d]);

  // the strobe and the needle, every frame
  React.useEffect(() => {
    let id = 0;
    const frame = () => {
      d.advance(performance.now());
      const el = strobe.current;
      if (el) el.style.backgroundPosition = `${(reduced ? 0 : d.phase) * (el.clientWidth / 8)}px 0`;
      if (needle.current) needle.current.style.left = `${needleShare(d.needle) * 100}%`;
      id = requestAnimationFrame(frame);
    };
    id = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(id);
  }, [d, reduced]);

  const a4 = t.ref ? (refRaw * t.ref.step).toFixed(1) : "440.0";
  const locked = shown.state === 3;
  const tone = locked ? (shown.inTune ? "text-emerald-400" : "text-amber-300") : "text-slate-400";
  const word = !locked || shown.number === null ? "" : shown.inTune ? "In tune" : shown.number < 0 ? "Flat" : "Sharp";
  const status = !on ? "Off" : ["Starting", "No note", "Finding the pitch", shown.inTune ? "In tune" : "Locked"][shown.state];
  const setOn = (v: boolean) => {
    switched.current = v;
    s.setParam(t.on.index, v ? 1 : 0);
  };

  return (
    <div className="af-tuner grid grid-cols-[minmax(0,1fr)_360px] items-start gap-4">
      <section aria-label="Tuner" className="flex flex-col gap-5 rounded-xl border border-slate-800 bg-slate-900 p-4">
        <header className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <h2 className="text-[17px] font-semibold text-slate-100">Tuner</h2>
          <label className="flex items-center gap-2 text-[12px] text-slate-300">
            <Switch checked={on} disabled={!editable} onCheckedChange={setOn} aria-label="Tuner on" className="data-[state=checked]:bg-sky-500" />
            {on ? "On" : "Off"}
          </label>
          <span className={cn("text-[12px]", locked ? tone : "text-slate-500")}>{status}</span>
          <span className="ml-auto text-[13px] tabular-nums text-slate-400">A4 = {a4} Hz</span>
        </header>

        {/* the strobe: 8 bars over the width, a turn of the phase moves them a bar, right when sharp */}
        <div className="relative h-14 overflow-hidden rounded-lg border border-slate-800 bg-slate-950">
          <div
            ref={strobe}
            aria-hidden
            className="absolute inset-0"
            style={{
              backgroundImage: `repeating-linear-gradient(90deg, ${barColour(shown)} 0 6.25%, transparent 6.25% 12.5%)`,
              backgroundSize: "100% 100%",
            }}
          />
          <div className="pointer-events-none absolute inset-y-0 left-1/2 w-px bg-slate-500/40" />
        </div>
        <div className="-mt-4 flex justify-between px-1 text-[11px] text-slate-500" aria-hidden>
          <span>← flat: the bars run left</span>
          <span>sharp: the bars run right →</span>
        </div>

        {/* the note and the cents */}
        <div className="af-tuner-note flex min-h-[132px] items-center justify-center gap-10">
          {!on ? (
            <div className="flex flex-col items-center gap-3">
              <span className="text-[40px] font-semibold text-slate-600">Tuner off</span>
              <Button disabled={!editable} onClick={() => setOn(true)}>
                Switch the tuner on
              </Button>
            </div>
          ) : shown.state < 2 ? (
            <div className="flex flex-col items-center gap-1">
              <span className="text-[112px] font-semibold leading-none text-slate-700">–</span>
              <span className="text-[13px] text-slate-500">{shown.state === 1 ? "Play a string" : "Starting"}</span>
            </div>
          ) : (
            <>
              <div className="flex items-baseline" aria-label={`Note ${shown.name}${shown.octave ?? ""}`}>
                <span className={cn("text-[120px] font-semibold leading-none tracking-tight", locked ? "text-slate-50" : "text-slate-300")}>
                  {shown.name}
                </span>
                <span className="ml-1 text-[36px] font-medium text-slate-500">{shown.octave}</span>
              </div>
              <div className="flex w-44 flex-col items-start">
                <span className={cn("text-[48px] font-semibold leading-none tabular-nums", tone)}>
                  {shown.number === null ? "" : centsText(shown.number, locked)}
                </span>
                <span className="mt-1 text-[13px] text-slate-500">{locked ? "cents" : "cents, about"}</span>
                <span className={cn("mt-1 h-5 text-[15px] font-medium", tone)}>{word}</span>
              </div>
            </>
          )}
        </div>

        {/* the coarse needle: -50 to +50 cents, the middle spread out */}
        <div className="flex flex-col gap-1 px-2" aria-hidden>
          <div className="relative h-6">
            <div className="absolute inset-x-0 top-1/2 h-px bg-slate-700" />
            <div
              className="absolute inset-y-1 rounded bg-emerald-500/20"
              style={{ left: `${needleShare(-5) * 100}%`, width: `${(needleShare(5) - needleShare(-5)) * 100}%` }}
            />
            {TICKS.map((c) => (
              <div key={c} className={cn("absolute top-1/2 w-px -translate-y-1/2 bg-slate-600", c === 0 ? "h-6 bg-slate-400" : "h-3")} style={{ left: `${needleShare(c * 10) * 100}%` }} />
            ))}
            <div
              ref={needle}
              className={cn(
                "absolute inset-y-0 w-1 -translate-x-1/2 rounded-full transition-colors",
                !on || shown.state < 2 ? "bg-transparent" : locked ? (shown.inTune ? "bg-emerald-400" : "bg-amber-300") : "bg-slate-400"
              )}
              style={{ left: "50%" }}
            />
          </div>
          <div className="relative h-4 text-[10px] tabular-nums text-slate-500">
            {TICKS.map((c) => (
              <span key={c} className="absolute -translate-x-1/2" style={{ left: `${needleShare(c * 10) * 100}%` }}>
                {c > 0 ? `+${c}` : c}
              </span>
            ))}
          </div>
        </div>
        <p className="text-center text-[12px] tabular-nums text-slate-500">{on && shown.state >= 2 && shown.hz > 0 ? `${shown.hz.toFixed(2)} Hz` : "\u00a0"}</p>
      </section>

      <section aria-label="Tuner settings" className="flex flex-col gap-3 rounded-xl border border-slate-800 bg-slate-900 p-4">
        <div className="flex items-baseline gap-3">
          <h3 className="text-[14px] font-semibold text-slate-100">Settings</h3>
          <span className="text-[12px] text-slate-500">the same in every preset</span>
        </div>
        {t.ref && <ParamRow param={t.ref} label="Reference A4" />}
        {t.mains && (
          <div className="flex flex-col gap-1">
            <ParamRow param={t.mains} label="Mains" />
            <span className="text-[11px] leading-snug text-slate-500">Your mains frequency: the tuner ignores its hum.</span>
          </div>
        )}
        {t.out && (
          <div className="flex flex-col gap-1">
            <ParamRow param={t.out} label="Outputs while tuning" />
            <span className="text-[11px] leading-snug text-slate-500">Mute: the guitar is silent while you tune (the AUX input still plays). Thru: you hear it.</span>
          </div>
        )}
        <span className="border-t border-slate-800 pt-2 text-[11px] leading-snug text-slate-500">Saved on the pedal by themselves.</span>
      </section>
    </div>
  );
}
