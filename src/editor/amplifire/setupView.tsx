// The pedal's settings, the same in every preset, in the sections a player looks for
// (src/amplifire/settings.ts): the input (the guitar's trim and the hand-over between its two
// channels, with "Back to defaults"), outputs, footswitches (the mode, the Stomp and Hybrid lists),
// knobs, expression pedals with their calibration, MIDI, system, tuner, backup. What only the
// hardware or a developer needs (the panel's map and its learning, the inputs' raw
// calibration, the diagnostics' settings) is under "Advanced / hardware", closed at first.

import React from "react";
import { Check, ChevronRight, RotateCcw } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { groupParams, type SchemaParam } from "@/amplifire/schema";
import { expressionTable, settingsSections, switchLabel, switchLayout, switchLists, type SettingsSection } from "@/amplifire/settings";
import { INPUT_HELP, inputExplanation, inputOf, resetInput } from "@/amplifire/input";
import { START_LAST_TEXT, startOf } from "@/amplifire/startup";
import { getSession, useParam, useView, useEditable } from "./store";
import { ParamGroups } from "./blockEditor";
import { BackupRestore } from "./library";
import { Choice, ParamCell, ParamRow, RefPicker } from "./controls";
import { useSendTaken } from "./loopView";
import { LooperSettings } from "./looperView";

function Card({ title, note, children, className }: { title: string; note?: string; children: React.ReactNode; className?: string }) {
  return (
    <section className={cn("flex break-inside-avoid flex-col gap-3 border-t border-slate-800 py-4", className)}>
      <div className="flex items-baseline gap-3">
        <h3 className="text-[14px] font-semibold text-slate-100">{title}</h3>
        {note && <span className="text-[12px] text-slate-500">{note}</span>}
      </div>
      {children}
    </section>
  );
}

/** The panel test and the panel's learning (the hardware's: Advanced). */
function PanelTools() {
  const s = getSession();
  const view = useView();
  const editable = useEditable();
  const testing = view.flags.has("panel_test");
  const learning = view.flags.has("learn");
  const canLearn = s.schema.proto.flag.learn !== undefined;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button
        size="sm"
        variant={testing ? "default" : "secondary"}
        disabled={!editable}
        onClick={() => void s.panelTest(!testing)}
        title="The pedal's display shows each control as you use it; the pedal does not act on them meanwhile."
      >
        {testing ? "End the panel test" : "Panel test"}
      </Button>
      {canLearn && (
        <Button
          size="sm"
          variant={learning ? "default" : "secondary"}
          disabled={!editable}
          onClick={() => void s.panelLearn(!learning)}
          title="The pedal asks on its display for each control in turn. Only for a pedal whose controls are not the AmpliFIRE 12's."
        >
          {learning ? "Stop learning" : "Learn the panel"}
        </Button>
      )}
    </div>
  );
}

/** The expression inputs' raw values, and their heel and toe taken from them. */
function ExpressionCalibration() {
  const s = getSession();
  const editable = useEditable();
  const [raw, setRaw] = React.useState<[number | null, number | null]>([null, null]);
  const [taken, setTaken] = React.useState<{ heel?: number; toe?: number }[]>([{}, {}]);
  React.useEffect(() => {
    if (!editable) return;
    let live = true;
    const tick = async () => {
      const r = await s.expr();
      if (live && r) setRaw(r);
      if (live) timer = setTimeout(tick, 150);
    };
    let timer = setTimeout(tick, 0);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [s, editable]);
  const lo = [useParam(s.schema.param("panel.ex_min0")?.index), useParam(s.schema.param("panel.ex_min1")?.index)];
  const hi = [useParam(s.schema.param("panel.ex_max0")?.index), useParam(s.schema.param("panel.ex_max1")?.index)];
  return (
    <div className="grid grid-cols-2 gap-3">
      {[0, 1].map((n) => {
        const r = raw[n];
        const t = taken[n];
        const take = (which: "heel" | "toe") => r !== null && setTaken(taken.map((x, i) => (i === n ? { ...x, [which]: r } : x)));
        return (
          <div key={n} className="flex flex-col gap-2 rounded-md border border-slate-800 p-3">
            <div className="flex items-baseline justify-between">
              <span className="text-[13px] text-slate-200">Pedal {n + 1}</span>
              <span className="text-[12px] tabular-nums text-slate-400">{r === null ? "no pedal" : `${r} of 1023`}</span>
            </div>
            <div className="relative h-2 rounded-full bg-slate-800">
              {r !== null && <div className="absolute top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-sky-400" style={{ left: `${(r / 1023) * 100}%` }} />}
              {lo[n] !== hi[n] && (
                <div
                  className="absolute inset-y-0 rounded-full bg-sky-400/25"
                  style={{ left: `${(Math.min(lo[n], hi[n]) / 1023) * 100}%`, width: `${(Math.abs(hi[n] - lo[n]) / 1023) * 100}%` }}
                />
              )}
            </div>
            <span className="text-[11px] text-slate-500">{lo[n] === 0 && hi[n] === 0 ? "Not calibrated: ignored" : `Calibrated ${lo[n]} to ${hi[n]}`}</span>
            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" variant="secondary" disabled={!editable || r === null} onClick={() => take("heel")} title="Rock the pedal back, then click">
                Heel {t.heel ?? ""}
              </Button>
              <Button size="sm" variant="secondary" disabled={!editable || r === null} onClick={() => take("toe")} title="Rock the pedal forward, then click">
                Toe {t.toe ?? ""}
              </Button>
              <Button size="sm" disabled={!editable || t.heel === undefined || t.toe === undefined} onClick={() => void s.exprCalibrate(n, t.heel!, t.toe!)}>
                Calibrate
              </Button>
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** One footswitch: what it does, and what it toggles when it toggles. `taken`: the mode in force
 * gives its switch to something else (the looper's, in Looper mode). */
function SwitchRow({ fn, par, label, taken }: { fn: SchemaParam; par?: SchemaParam; label?: string | null; taken?: string }) {
  const does = useParam(fn.index);
  const toggles = /toggle/i.test(fn.values[does] ?? "");
  return (
    <tr
      className={cn("border-b border-slate-900 last:border-0", (label === null || taken) && "opacity-40")}
      title={label === null ? "This pedal has no switch for this entry" : taken}
    >
      <td className="w-8 px-2 py-1 text-center tabular-nums text-slate-300">{label === undefined ? switchLabel(fn) : label ?? "-"}</td>
      <td className="px-2 py-1">
        <Choice param={fn} compact className="w-28" />
      </td>
      <td className="px-2 py-1">{par && toggles ? <RefPicker param={par} compact /> : <span className="text-slate-600">-</span>}</td>
    </tr>
  );
}

/** `labels`: the printed switch of each entry where the pedal's are not the settings' own (the 6);
 * an entry past them has no switch on this pedal. `taken`: why a printed switch does something
 * else in the mode in force (null: it does its entry). */
function SwitchTable({
  title,
  rows,
  dim,
  labels,
  taken,
}: {
  title: string;
  rows: [SchemaParam, SchemaParam | undefined][];
  dim: boolean;
  labels?: string[] | null;
  taken?: (label: string) => string | undefined;
}) {
  return (
    <div className={cn("flex min-w-0 flex-col gap-1.5", dim && "opacity-50")}>
      <span className="text-[12px] text-slate-400">{title}</span>
      <div className="overflow-x-auto rounded-md border border-slate-800">
        <table className="text-[12px]">
          <tbody>
            {rows.map(([fn, par], k) => (
              <SwitchRow
                key={fn.key}
                fn={fn}
                par={par}
                label={labels ? labels[k] ?? null : undefined}
                taken={taken?.(labels ? labels[k] ?? "" : switchLabel(fn))}
              />
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function Footswitches({ section }: { section: SettingsSection }) {
  const s = getSession();
  const view = useView();
  const layout = switchLayout(view.versions?.model, view.hello?.firmware);
  const mode = s.schema.param("panel.fs_mode");
  const raw = useParam(mode?.index);
  const lists = switchLists(s.schema);
  const listed = new Set([mode?.key, ...[...lists.stomp, ...lists.hybrid].flatMap(([a, b]) => [a.key, b?.key])]);
  const rest = section.params.filter((p) => !listed.has(p.key));
  const name = mode?.values[raw]?.toLowerCase() ?? "";
  // the Looper mode (firmware 1.5): Stomp with the first switches the looper's
  const looper = name === "looper";
  const stompLive =
    name === "stomp" ||
    (looper &&
      lists.stomp.some(([fn], k) => {
        const label = layout.stomp ? layout.stomp[k] : switchLabel(fn);
        return label !== undefined && !layout.looper[label];
      }));
  const takenBy = (label: string) => (looper && layout.looper[label] ? `In Looper mode this switch is the looper's ${layout.looper[label].toUpperCase()}` : undefined);
  // no Hybrid on this pedal (the 3): its list not shown, the mode shown but not chosen
  const noHybrid = layout.hybrid?.length === 0;
  return (
    <Card title="Footswitches" className="col-span-2">
      {mode && (
        <div className="flex flex-wrap items-center gap-3">
          <Choice param={mode} label="Mode" why={noHybrid ? (i) => (/hybrid/i.test(mode.values[i] ?? "") ? layout.notes.hybrid : null) : undefined} />
          <span className="text-[12px] text-slate-500">{layout.notes[name] ?? ""}</span>
        </div>
      )}
      <div className="flex flex-wrap gap-6">
        {lists.stomp.length > 0 && <SwitchTable title="Stomp list" rows={lists.stomp} dim={!stompLive} labels={layout.stomp} taken={takenBy} />}
        {lists.hybrid.length > 0 && !noHybrid && <SwitchTable title={layout.hybridTitle} rows={lists.hybrid} dim={name !== "hybrid"} labels={layout.hybrid} />}
      </div>
      {rest.length > 0 && <ParamGroups groups={groupParams(rest)} columns={2} />}
      <span className="text-[11px] text-slate-500">{layout.hold}</span>
    </Card>
  );
}

function ExpressionSettings({ section }: { section: SettingsSection }) {
  const s = getSession();
  const { rows, rest } = expressionTable(s.schema, section);
  const n = Math.max(0, ...rows.map((r) => r.params.length));
  return (
    <>
      <p className="text-[12px] text-slate-500">Preset: each preset's Expression block sets what a pedal moves. Global: the same in every preset, set here.</p>
      <div className="overflow-x-auto rounded-md border border-slate-800">
        <table className="w-full text-[12px]">
          <thead>
            <tr className="border-b border-slate-800 bg-slate-900/60 text-left text-slate-400">
              <th className="px-2 py-1.5 font-normal" />
              {Array.from({ length: n }, (_, i) => (
                <th key={i} className="px-2 py-1.5 font-normal">
                  Pedal {i + 1}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.label} className="border-b border-slate-900 last:border-0">
                <td className="whitespace-nowrap px-2 py-1 text-slate-400">{r.label}</td>
                {r.params.map((p) => (
                  <td key={p.key} className="px-2 py-1">
                    <ParamCell param={p} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {rest.length > 0 && <ParamGroups groups={groupParams(rest)} columns={1} />}
    </>
  );
}

/** The input: the two channels in a few words, the trim and the hand-over's four settings each
 * with what it does, and "Back to defaults" for the five (live, as when they are moved). */
function InputSettings({ section }: { section: SettingsSection }) {
  const s = getSession();
  const editable = useEditable();
  const p = React.useMemo(() => inputOf(s.schema), [s]);
  const ratio = useParam(p?.ratio?.index);
  if (!p) return <ParamGroups groups={groupParams(section.params)} columns={1} />;
  return (
    <>
      <p className="text-[12px] leading-snug text-slate-400">{inputExplanation(p.ratio ? ratio * p.ratio.step : undefined)}</p>
      <div className="flex flex-col gap-3">
        {section.params.map((x) => (
          <div key={x.key} className="flex flex-col gap-1">
            <ParamRow param={x} />
            <span className="text-[11px] leading-snug text-slate-500">{INPUT_HELP[x.key as keyof typeof INPUT_HELP]}</span>
          </div>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-3 border-t border-slate-800 pt-3">
        <Button size="sm" variant="secondary" disabled={!editable} onClick={() => resetInput(s, p)} title="The trim and the hand-over as the pedal comes; its calibration stays">
          <RotateCcw />
          Back to defaults
        </Button>
        <span className="text-[11px] text-slate-500">Heard at once, and saved on the pedal by themselves.</span>
      </div>
    </>
  );
}

/** The system's settings; where the schema has "Start on" (1.1.2 on), it beside the start preset as
 * one two-way choice: Start preset n, or The last one used (the number dimmed then). */
function SystemSettings({ section }: { section: SettingsSection }) {
  const s = getSession();
  const view = useView();
  const editable = useEditable();
  const st = React.useMemo(() => startOf(s.schema), [s]);
  const last = useParam(st?.last.index);
  const start = useParam(st?.start.index);
  if (!st) return <ParamGroups groups={groupParams(section.params)} columns={1} />;
  const rest = section.params.filter((p) => p !== st.start && p !== st.last);
  const lastUsed = last === st.lastUsed;
  const name = view.presets?.[start]?.state === "ok" ? view.presets[start].name.trim() : "";
  const radio = (on: boolean, raw: number) => (
    <input
      type="radio"
      name="start-on"
      className="accent-sky-500"
      checked={on}
      disabled={!editable}
      onChange={() => s.setParam(st.last.index, raw)}
    />
  );
  return (
    <>
      <div role="radiogroup" aria-label={st.last.name} className="flex flex-col gap-1.5">
        <span className="text-[12px] text-slate-400">{st.last.name}</span>
        <label className="flex items-center gap-2 text-[12px] text-slate-200">
          {radio(!lastUsed, st.fixed)}
          Start preset
          <span className={cn("flex items-center gap-2", lastUsed && "opacity-40")}>
            <span className="flex h-7 items-center rounded-md border border-slate-700 bg-slate-900">
              <button
                type="button"
                disabled={!editable || lastUsed || start <= st.start.min}
                className="h-full w-6 text-slate-400 hover:text-slate-100 disabled:opacity-30"
                onClick={() => s.setParam(st.start.index, start - 1)}
                aria-label="Start preset down"
              >
                -
              </button>
              <span className="w-8 text-center tabular-nums text-slate-100">{start + 1}</span>
              <button
                type="button"
                disabled={!editable || lastUsed || start >= st.start.max}
                className="h-full w-6 text-slate-400 hover:text-slate-100 disabled:opacity-30"
                onClick={() => s.setParam(st.start.index, start + 1)}
                aria-label="Start preset up"
              >
                +
              </button>
            </span>
            <span className="truncate text-slate-400">{name}</span>
          </span>
        </label>
        <label className="flex items-center gap-2 text-[12px] text-slate-200">
          {radio(lastUsed, st.lastUsed)}
          The last one used
        </label>
        <span className="text-[11px] leading-snug text-slate-500">{START_LAST_TEXT}</span>
      </div>
      {rest.length > 0 && <ParamGroups groups={groupParams(rest)} columns={1} />}
    </>
  );
}

/** The settings save themselves on the pedal: their state, quietly. */
export function SettingsSaved() {
  const view = useView();
  const state = view.settingsSave;
  return (
    <span
      className={cn("flex items-center gap-1.5 text-[12px]", state === "failed" ? "text-amber-300" : "text-slate-400")}
      title="A setting you change is saved on the pedal two seconds after the last change"
    >
      {state === "failed" ? (
        "Not saved on the pedal (see the message above)"
      ) : state === "saved" && !view.flags.has("settings") ? (
        <>
          <Check className="size-3.5 text-green-400" />
          Saved on the pedal
        </>
      ) : (
        "Saving on the pedal..."
      )}
    </span>
  );
}

const advancedOpen = { now: false };

export function SetupView() {
  const s = getSession();
  const sendDim = useSendTaken();
  const [open, setOpen] = React.useState(advancedOpen.now);
  const sections = React.useMemo(() => settingsSections(s.schema), [s]);
  const hasExpr = s.has("expr") && !!s.schema.param("panel.ex_min0");
  const plain = sections.filter((x) => !x.advanced);
  const advanced = sections.filter((x) => x.advanced);
  const wide = (x: SettingsSection) => x.id === "midi";
  const card = (x: SettingsSection) =>
    x.id === "footswitches" ? (
      <Footswitches key={x.id} section={x} />
    ) : (
      <Card key={x.id} title={x.title}>
        {x.id === "expression" ? (
          <ExpressionSettings section={x} />
        ) : x.id === "input" ? (
          <InputSettings section={x} />
        ) : x.id === "system" ? (
          <SystemSettings section={x} />
        ) : x.id === "looper" ? (
          <LooperSettings />
        ) : (
          <ParamGroups groups={groupParams(x.params)} columns={wide(x) ? 3 : 1} dim={x.id === "outputs" ? sendDim : undefined} />
        )}
        {x.id === "expression" && hasExpr && (
          <div className="flex flex-col gap-2 border-t border-slate-800 pt-3">
            <span className="text-[12px] text-slate-400">Move the pedal to each end, capture Heel and Toe, then press Calibrate.</span>
            <ExpressionCalibration />
          </div>
        )}
        {x.id === "panel" && <PanelTools />}
      </Card>
    );
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-4 border-b border-slate-800 pb-3">
        <div className="flex items-baseline gap-3">
          <span className="text-[14px] font-semibold text-slate-100">Settings</span>
          <span className="text-[12px] text-slate-500">The same in every preset</span>
        </div>
        <div className="ml-auto">
          <SettingsSaved />
        </div>
      </div>
      {plain.filter((x) => x.id === "footswitches").map(card)}
      <div className="gap-6 space-y-4 md:columns-2">
        {plain.filter((x) => x.id !== "footswitches" && !wide(x)).map(card)}
        <Card title="Backup" note="Presets, settings, cabinets and amp models in one file">
          <BackupRestore />
        </Card>
      </div>
      {plain.filter(wide).map(card)}
      {advanced.length > 0 && (
        <Collapsible
          open={open}
          onOpenChange={(o) => {
            advancedOpen.now = o;
            setOpen(o);
          }}
          className="border-t border-slate-800 py-3"
        >
          <CollapsibleTrigger className="flex items-center gap-1.5 rounded text-[13px] text-slate-400 hover:text-slate-100 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-sky-500">
            <ChevronRight className={cn("size-4 transition-transform", open && "rotate-90")} />
            Advanced / hardware
            <span className="text-[12px] text-slate-600">right by default on an AmpliFIRE 12: change only if you know why</span>
          </CollapsibleTrigger>
          <CollapsibleContent className="pt-3">
            <div className="gap-6 space-y-4 md:columns-2">{advanced.map(card)}</div>
          </CollapsibleContent>
        </Collapsible>
      )}
    </div>
  );
}
