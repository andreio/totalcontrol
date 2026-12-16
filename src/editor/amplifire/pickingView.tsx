import { ArrowLeftRight } from "lucide-react";
import { pedals, pedalTarget, pickPosition, pickTarget } from "@/amplifire/expression";
import { formatValue } from "@/amplifire/schema";
import { Choice, Fader, Knob, RefPicker, Toggle } from "./controls";
import { getSession, useEditable, useMeters, useValues } from "./store";

export function PickingView() {
  const session = getSession();
  const { schema } = session;
  const values = useValues();
  const editable = useEditable();
  const meters = useMeters();
  const p = (name: string) => schema.param(`exp.pick_${name}`)!;
  const on = !!values[p("on").index];
  const level = on ? Math.min(1000, ((meters?.words.clip ?? 0) >>> 4) & 1023) : 0;
  return (
    <section aria-label="Picking dynamics" className="flex min-w-0 flex-col gap-4 rounded-md border border-slate-700 bg-slate-950 p-3 text-xs text-slate-300">
      <header className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <h3 className="font-semibold text-slate-100">Picking dynamics</h3>
        <Toggle param={p("on")} compact />
        <div role="meter" aria-label="Picking strength" aria-valuemin={0} aria-valuemax={1000} aria-valuenow={level}
          className="relative h-2 min-w-24 flex-1 overflow-hidden rounded-sm bg-slate-800">
          <div className="absolute inset-0 bg-gradient-to-r from-teal-500 via-lime-300 to-amber-400" style={{ clipPath: `inset(0 ${100 - level / 10}% 0 0)` }} />
          <div className="absolute inset-0" style={{ background: "repeating-linear-gradient(90deg, transparent 0 6px, #020617 6px 8px)" }} />
        </div>
        <span className="w-12 text-right font-mono text-teal-200">{on ? `${Math.round(level / 10)}%` : "Off"}</span>
      </header>
      <div className="flex flex-wrap items-center gap-4">
        <Knob param={p("sens")} label="Sensitivity" />
        <Knob param={p("attack")} label="Attack" />
        <Knob param={p("release")} label="Release" />
        <Choice param={p("curve")} label="Curve" />
      </div>
      <div className="grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(min(100%,19rem),1fr))]">
        {[0, 1].map((n) => {
          const ref = p(`target${n}`);
          const id = values[ref.index];
          const dest = schema.unref(id);
          const min = p(`min${n}`);
          const max = p(`max${n}`);
          const soft = values[min.index];
          const hard = values[max.index];
          const supported = dest && pickTarget(schema, dest);
          const duplicate = n === 1 && id !== -1 && values[p("target0").index] === id;
          const shared = dest && pedals(schema).some((i) => {
            const assignment = pedalTarget(schema, i, values);
            return assignment && values[assignment.ref.index] === id;
          });
          const at = (x: number) => dest && formatValue(dest, pickPosition(dest, soft, hard, x).raw);
          const live = on && supported && !duplicate && meters;
          return (
            <fieldset key={n} className="flex min-w-0 flex-col gap-2 rounded border border-slate-800 px-3 pb-3 pt-1">
              <legend className="px-1 font-mono text-[11px] uppercase tracking-widest text-slate-400">Route {n + 1}</legend>
              <div className="flex flex-wrap items-center justify-between gap-1">
                <RefPicker param={ref} compact />
                {supported && <button type="button" disabled={!editable} aria-label={`Reverse route ${n + 1}`} title="Swap soft and hard"
                  className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-white disabled:opacity-50"
                  onClick={() => {
                    session.setParam(min.index, hard);
                    session.setParam(max.index, soft);
                  }}><ArrowLeftRight size={16} /></button>}
              </div>
              {id === -1 ? <span className="text-slate-500">Select a control to follow your playing.</span>
                : !supported ? <span className="text-amber-300">Unavailable destination. Select another control.</span>
                : <>
                  <div className="flex justify-between gap-1 font-mono tabular-nums">
                    <span>{at(0)}</span>
                    <span className="text-teal-200">{live ? at(level) : null}</span>
                    <span>{at(1000)}</span>
                  </div>
                  <div className="relative h-1 rounded bg-slate-800" aria-hidden>
                    <div className="absolute h-full bg-teal-700" style={{ left: `${Math.min(soft, hard) / 10}%`, width: `${Math.abs(hard - soft) / 10}%` }} />
                    {live && <div className="absolute -top-1 h-3 w-0.5 bg-teal-100" style={{ left: `${pickPosition(dest, soft, hard, level).fraction * 100}%` }} />}
                  </div>
                  <Fader param={min} label="Soft" />
                  <Fader param={max} label="Hard" />
                  {duplicate ? <span className="text-amber-300">Route 1 takes priority on this control.</span>
                    : shared && <span className="text-amber-300">Picking overrides the expression pedal while active.</span>}
                </>}
            </fieldset>
          );
        })}
      </div>
      <p className="text-slate-400">Set the range from soft to hard picking (0–1000). Swap the ends to duck an effect. The clean input drives both routes without changing the saved knob values.</p>
    </section>
  );
}
