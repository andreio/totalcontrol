// The signal path: the guitar coming in, every block in its order as a unit on one cable
// (its switch, its model, mode or engine, what it plays from a slot), the gate listening at
// the input and acting after the amp, the cable doubling where the path turns stereo, the
// outputs; the input and output meters at its ends and, under it, what the processing costs
// before the amp model, in the amp's own DSP and in all: measured, and as the load account
// books it against its limit. Over a block that runs below what was asked for, what was asked
// and what runs (the account stepped it down), or that the account keeps it off.
//
// No label is cut: a unit is never narrower than its words (a name of several words takes
// two lines) or than the longest name its chooser can show, and the units share what room
// is left evenly. Should a schema's names not fit the window at all, the strip scrolls.
//
// Its sizes, by the window's width: from 1680 px (where the pane has its full width) the names
// in 12 px, the choosers with their arrow, 6 px between the tiles; below that 11 px, no arrow,
// 4 px; below 1440 3 px, and less padding at the ends (the pane's own too: amplifirePane.tsx).
// The whole chain of the merged image (16 tiles, the meters at its ends) then fits every width
// the app takes (it is 1280 px at the least: App.css); measured 2026-12-05 for the owner's
// 16-inch MacBook (1728), the 14-inch (1512) and 1440. Before, the first size began at 1480 px
// and the chain ran past the window up to some 1620.

import React from "react";
import { AlertTriangle, ChevronsDown, History } from "lucide-react";
import { cn } from "@/lib/utils";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { ChainUnit } from "@/amplifire/chain";
import { shortValue, type SchemaBlock } from "@/amplifire/schema";
import { FRAME_CYCLES } from "@/amplifire/diag";
import { ACCOUNT_WORDS, accountBlocks, accountFigures, loadBar, Recent, runLines, type Bar, type BlockRun } from "@/amplifire/account";
import { placeText } from "@/amplifire/room";
import { RoomPill, RoomSilenceNote } from "./roomView";
import { barShare, handOver, inputClipped, inputOf } from "@/amplifire/input";
import { alarmText, BRAKE_TEXT, earlierText, fadeOf, limitsParam, nowText, offRaw, onRaw, type Happened } from "@/amplifire/limits";
import { Switch } from "@/components/ui/switch";
import { getChain, getSession, useAlarms, useDiag, useLimitsOff, useMeterEffect, useParam, useParams, useView, useEditable } from "./store";
import { blockChanged } from "./changes";
import { useBlockRun, useBlockRuns } from "./running";
import { arrange, placingParams } from "@/amplifire/chain";
import { InputTab } from "./inputView";
import { chooseEnum } from "./controls";
import { LoopPill } from "./loopView";
import { panState, panText, pansOf } from "@/amplifire/pan";
import { blockColour, useStandaloneEditor } from "./presentation";
import { hardwareFor } from "./hardware";

/** Where a level sits on a meter's bar (-60 dB to full scale). */
const meterShare = barShare;

/** Two thin bars drawn by hand on each meter update (no re-render). The input's pair: the level
 * the pedal works with (its headroom channel) and the quiet channel, which reaches its top in
 * ordinary playing; on that one the hand-over (src/amplifire/input.ts) is marked, from the
 * settings, and what lies above it is shaded as not in use, never as an alarm. The red light is
 * real clipping only. */
function MeterPair({ which, labels }: { which: "in" | "out"; labels: [string, string] }) {
  const s = getSession();
  const bars = [React.useRef<HTMLDivElement>(null), React.useRef<HTMLDivElement>(null)];
  const clip = React.useRef<HTMLDivElement>(null);
  const hold = React.useRef([0, 0]);
  const input = React.useMemo(() => (which === "in" ? inputOf(s.schema) : null), [s, which]);
  // the hand-over moves with its settings (a re-render then, not on every meter update)
  const hv = useParams(input ? [input.blend.index, input.width.index] : []);
  const ratio = useParam(input?.ratio?.index);
  const ho = input ? handOver(input, hv) : null;
  useMeterEffect((m) => {
    if (!m) return;
    const v = which === "in" ? [m.inLo, m.inHi] : [m.outL, m.outR];
    v.forEach((x, i) => {
      // fast up, slower down: peaks are what came since the last read
      hold.current[i] = Math.max(meterShare(x), hold.current[i] * 0.8);
      const el = bars[i].current;
      if (el) el.style.transform = `scaleY(${hold.current[i]})`;
    });
    const clipped = which === "in" ? inputClipped(!!input, m.clipBits, m.inLo) : (m.clipBits & 8) !== 0;
    if (clip.current) clip.current.dataset.on = clipped ? "1" : "";
  });
  const pct = (x: number) => `${(meterShare(x) * 100).toFixed(1)}%`;
  const db6 = (x: number) => (6 * Math.log2(x)).toFixed(1);
  const hotDb = input?.ratio ? Math.round(20 * Math.log10(ratio * input.ratio.step)) : 20;
  const titles: [string, string] =
    which === "in"
      ? [
          "In: the level the pedal works with (its headroom channel). The red light: it clips.",
          `Quiet: the quiet channel, ${hotDb} dB hotter, used while you play softly. It reaches its top in ordinary playing: the pedal has handed over to the headroom channel before it does` +
            (ho ? ` (from ${db6(ho.from)} to ${db6(ho.to)} dB on this channel, the marked stretch); above that it is not in use (shaded).` : "."),
        ]
      : ["Output, left", "Output, right"];
  return (
    <div className="flex items-end gap-0.5" aria-hidden>
      {bars.map((ref, i) => {
        const quiet = which === "in" && i === 1;
        return (
          <div key={i} className="flex flex-col items-center gap-0.5" title={titles[i]}>
            <div className="relative h-12 w-1.5 overflow-hidden rounded-sm bg-slate-800">
              <div
                ref={ref}
                className={cn(
                  "absolute inset-0 origin-bottom bg-gradient-to-t transition-transform duration-75",
                  quiet ? "from-sky-600 via-sky-500 to-sky-300" : "from-emerald-500 via-emerald-400 to-amber-300"
                )}
                style={{ transform: "scaleY(0)" }}
              />
              {quiet && ho && (
                <>
                  {/* above the hand-over a grey cap: not in use (the signal greyed there, never an
                      alarm colour); the hand-over's stretch between two fine lines */}
                  <div className="absolute inset-x-0 top-0 bg-slate-500/80" style={{ bottom: pct(ho.to) }} />
                  <div className="absolute inset-x-0 bg-slate-100/25" style={{ bottom: pct(ho.from), top: `calc(100% - ${pct(ho.to)})` }} />
                  <div className="absolute inset-x-0 h-px bg-slate-50" style={{ bottom: pct(ho.to) }} />
                  <div className="absolute inset-x-0 h-px bg-slate-50/60" style={{ bottom: pct(ho.from) }} />
                </>
              )}
            </div>
            <span className="text-[9px] leading-none text-slate-500">{labels[i]}</span>
          </div>
        );
      })}
      <div
        ref={clip}
        title={which === "in" ? "Clipped: the input reached its full scale" : "Clipped"}
        className="mb-3 ml-0.5 size-1.5 rounded-full bg-slate-700 data-[on='1']:bg-red-500 data-[on='1']:shadow-[0_0_6px_1px_rgba(239,68,68,0.8)]"
      />
    </div>
  );
}

function UnitLed({ unit, on, held = false, label }: { unit: ChainUnit; on: boolean; held?: boolean; label: string }) {
  const s = getSession();
  const editable = useEditable();
  const standalone = useStandaloneEditor();
  const state = !on ? "bypassed" : held ? "held" : "active";
  if (standalone) {
    const indicator = <><span className="af-unit-led" aria-hidden="true" /><span>{!on ? "Off" : held ? "Held" : "On"}</span></>;
    if (!unit.on) return <span className="af-unit-state" data-state={state}>{indicator}</span>;
    return (
      <button
        type="button"
        className="af-unit-state"
        data-state={state}
        disabled={!editable}
        aria-pressed={on}
        aria-label={`${label} ${on ? held ? "on, held off by DSP load" : "on" : "off"}`}
        title={!on ? "Bypassed: click to switch on" : held ? "Enabled but held off by DSP load: click to bypass" : "Active: click to bypass"}
        onClick={(e) => {
          e.stopPropagation();
          s.setParam(unit.on!.index, on ? 0 : 1);
        }}
      >
        {indicator}
      </button>
    );
  }
  if (!unit.on) return null;
  return (
    <button
      type="button"
      disabled={!editable}
      aria-pressed={on}
      aria-label={`${label} ${on ? "on" : "off"}`}
      title={on ? "On: click to bypass" : "Bypassed: click to switch on"}
      onClick={(e) => {
        e.stopPropagation();
        s.setParam(unit.on!.index, on ? 0 : 1);
      }}
      className={cn(
        "size-2.5 shrink-0 rounded-full ring-offset-2 ring-offset-slate-900 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400",
        on ? "bg-emerald-400" : "bg-slate-600 hover:bg-slate-500"
      )}
    />
  );
}

/** The model, mode or engine chosen on the chain itself. As wide as its longest name, so
 * that the units keep their widths whatever is chosen. */
function UnitChooser({ unit }: { unit: ChainUnit }) {
  const raw = useParam(unit.chooser?.index);
  const editable = useEditable();
  const standalone = useStandaloneEditor();
  const p = unit.chooser!;
  if (standalone) return <span className="af-unit-detail" title={p.values[raw]}>{unit.place?.param === p ? shortValue(p, raw).split(" ")[0] : shortValue(p, raw)}</span>;
  return (
    <Select value={String(raw)} disabled={!editable} onValueChange={(v) => chooseEnum(p, Number(v))}>
      <SelectTrigger
        className="mt-auto h-6 w-full min-w-fit gap-1 border-slate-700/70 bg-slate-950/60 px-1 text-[11px] text-slate-200 hover:border-slate-500 min-[1680px]:px-1.5 [&>span]:line-clamp-none [&>svg]:hidden min-[1680px]:[&>svg]:block"
        aria-label={`${unit.block.name}: ${p.name}`}
      >
        <SelectValue>
          <span className="grid text-left">
            {p.values.map((_, i) => (
              <span key={i} aria-hidden={i !== raw} className={cn("col-start-1 row-start-1", i !== raw && "invisible")}>
                {/* a block's place: "Before" / "After" (the amp is beside it on the chain) */}
                {unit.place?.param === p ? shortValue(p, i).split(" ")[0] : shortValue(p, i)}
              </span>
            ))}
          </span>
        </SelectValue>
      </SelectTrigger>
      <SelectContent>
        {p.values.map((v, i) => (
          <SelectItem key={v + i} value={String(i)}>
            {v}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/** The name of what a slot block plays (a cabinet, an amp model, a Room IR response). */
function SlotName({ unit }: { unit: ChainUnit }) {
  const view = useView();
  const raw = useParam(unit.slot!.param.index);
  if (unit.slot!.bank === "room") {
    const x = view.rooms?.[raw];
    return (
      <div className={cn("af-unit-detail mt-auto text-[11px] leading-tight", x?.whole ? "text-slate-200" : view.rooms ? "text-amber-300" : "text-slate-500")} title={x ? placeText(x) : undefined}>
        {x ? placeText(x) : `place ${raw + 1}`}
      </div>
    );
  }
  const list = unit.slot!.bank === "cab" ? view.cabs : view.nams;
  const slot = list?.[raw];
  const missing = view.flags.has(unit.slot!.bank === "cab" ? "cab_missing" : "nam_missing");
  const name = slot?.state === "ok" ? slot.name.trim() : slot ? `slot ${raw + 1} ${slot.state}` : `slot ${raw + 1}`;
  return (
    <div
      className={cn("af-unit-detail mt-auto text-[11px] leading-tight", slot?.state === "ok" ? "text-slate-200" : list ? "text-amber-300" : "text-slate-500")}
      title={missing ? "The preset names a record by a name no slot holds (renamed, or not in the pedal): this slot plays until the preset is stored again" : name}
    >
      {name}
      {missing && " (missing)"}
    </div>
  );
}

/** Where a block acts when not at its place: the gate listens at the input and acts after the
 * amp; the Room IR listens behind the post-EQ and is added after the reverb. */
function ActsAfter({ unit }: { unit: ChainUnit }) {
  const after = unit.actsAfter!;
  const standalone = useStandaloneEditor();
  return (
    <span className={cn("af-unit-routing text-[10px] leading-tight text-slate-500", !unit.slot && "mt-auto")}>
      {standalone ? "after " : "acts after the "}{after.id === "nam" ? "amp" : (after.short || after.name).toLowerCase()}
    </span>
  );
}

/** On the Output block, a panned preset at a glance: a line from left to right, the guitar a dot,
 * the reverb a ring. Nothing while both are at the centre (or the schema has no pans). */
function PanMark() {
  const s = getSession();
  const pans = pansOf(s.schema);
  const values = useParams(pans ? [pans.guitar.index, pans.reverb.index] : []);
  const st = panState(s.schema, values);
  if (!st) return null;
  const x = (raw: number) => 4 + ((raw + 100) / 200) * 28;
  return (
    <svg
      width={36}
      height={10}
      className="mt-auto block"
      role="img"
      aria-label={`Guitar pan ${panText(st.guitar)}, Reverb pan ${panText(st.reverb)}`}
    >
      <title>{`Guitar pan ${panText(st.guitar)} · Reverb pan ${panText(st.reverb)}`}</title>
      <line x1={4} x2={32} y1={5} y2={5} className="stroke-slate-600" strokeWidth={1} />
      <line x1={18} x2={18} y1={2} y2={8} className="stroke-slate-500" strokeWidth={1} />
      <circle cx={x(st.reverb)} cy={5} r={2.75} className="fill-slate-900 stroke-cyan-300" strokeWidth={1.25} />
      <circle cx={x(st.guitar)} cy={5} r={2.25} className="fill-sky-400" />
    </svg>
  );
}

/** Over a block: what was asked and what runs ("Auto → 2x"), or "Kept off"; the tooltip says
 * that the load account did it. */
function RunPill({ run }: { run: BlockRun }) {
  if (!run.kept && !run.steps.length) return null;
  const first = run.steps[0];
  return (
    <span
      title={runLines(run, accountBlocks(getSession().schema)).join("\n")}
      className="absolute bottom-full left-1/2 mb-1 flex -translate-x-1/2 items-center gap-0.5 whitespace-nowrap rounded-full border border-amber-500/50 bg-slate-950 px-1.5 text-[10px] leading-[14px] text-amber-300"
    >
      <ChevronsDown className="size-3 shrink-0" strokeWidth={2.5} />
      {run.kept ? (
        run.kept === "put out" ? "Put out" : "Kept off"
      ) : (
        <>
          {first.askedText}
          <span aria-hidden className="text-amber-500/70">
            →
          </span>
          {first.runningText}
          {run.steps.length > 1 && ` +${run.steps.length - 1}`}
        </>
      )}
    </span>
  );
}

function Unit({
  unit,
  selected,
  inputSelected,
  onSelect,
  index,
  setRef,
}: {
  unit: ChainUnit;
  selected: boolean;
  /** The block in front of this one's input is open (chain.ts ChainInput). */
  inputSelected: boolean;
  onSelect: (id: string) => void;
  index: number;
  setRef: (el: HTMLDivElement | null) => void;
}) {
  const standalone = useStandaloneEditor();
  const on = useParam(unit.on?.index) !== 0 || !unit.on;
  const changed = useBlockChanged(unit.block);
  const run = useBlockRun(unit.block);
  const isAmp = unit.block.id === "nam";
  const engine = isAmp ? getSession().schema.param("nam.engine") : undefined;
  const selectedEngine = useParam(engine?.index);
  const circuit = selectedEngine ? engine?.values[selectedEngine] : undefined;
  const model = useParam(unit.chooser?.index);
  const panel = !circuit && unit.chooser && hardwareFor(unit.block, unit.chooser.values[model]);
  const identity = circuit ? `Amp · ${circuit}` : unit.block.name;
  const name = engine ? "Amp" : standalone
    ? ({ gate: "Gate", comp: "Comp", nam: "Amp", cab: "Cab", room: "Room", loop: "Loop", tri: "Tri", out: "Out" } as Record<string, string>)[unit.block.id] ?? unit.block.short ?? unit.block.name
    : unit.block.short || unit.block.name;
  // Reserve room for the chooser's longest label so changing models does not move the chain.
  // Spare width belongs to model/cabinet names; simple tiles keep their compact size.
  const headingWidth = Math.max(44, name.length * 6 + 18);
  const choiceWidth = unit.chooser
    ? Math.max(...unit.chooser.values.map((_, i) => {
      const label = shortValue(unit.chooser!, i);
      return (unit.place?.param === unit.chooser ? label.split(" ")[0] : label).length * 5.5 + 16;
    }))
    : 0;
  const tileWidth = Math.max(headingWidth, choiceWidth, unit.input ? 88 : unit.slot ? 84 : unit.actsAfter ? 56 : 0);
  const body = (
    <>
      <div className="af-unit-heading flex items-start gap-1">
        <span className={cn("flex-1 text-[11px] font-medium leading-tight min-[1680px]:text-[12px]", on ? "text-slate-100" : "text-slate-400")}>
          {/* a name breaks between its words only ("Pre-EQ" stays whole) */}
          {name.split(" ").map((word, i) => (
            <React.Fragment key={i}>
              {i > 0 && " "}
              <span className="whitespace-nowrap">{word}</span>
            </React.Fragment>
          ))}
        </span>
        {!standalone && <span className="flex h-[14px] items-center"><UnitLed unit={unit} on={on} label={identity} /></span>}
      </div>
      {circuit ? (
        <span className="af-unit-detail mt-auto whitespace-nowrap text-[11px] text-slate-200">{circuit}</span>
      ) : unit.chooser && !engine ? (
        <UnitChooser unit={unit} />
      ) : unit.slot ? (
        <>
          <SlotName unit={unit} />
          {/* the Room IR: what it plays, and where it is heard (it listens here) */}
          {unit.actsAfter && <ActsAfter unit={unit} />}
        </>
      ) : unit.actsAfter ? (
        <ActsAfter unit={unit} />
      ) : unit.block.id === "out" ? (
        <PanMark />
      ) : null}
      {standalone && <UnitLed unit={unit} on={on} held={!!run.kept} label={identity} />}
    </>
  );
  const pad = "px-1 pb-1.5 pt-1.5 min-[1680px]:px-1.5 min-[1680px]:pb-2";
  return (
    <div
      ref={setRef}
      role="tab"
      aria-selected={selected}
      aria-label={standalone ? `${identity}, ${!on ? "bypassed" : run.kept ? "held off" : "active"}` : identity}
      tabIndex={selected ? 0 : -1}
      data-unit={index}
      data-block={unit.block.id}
      data-on={on}
      data-state={!on ? "bypassed" : run.kept ? "held" : "active"}
      style={standalone ? {
        "--block-colour": panel ? `color-mix(in srgb, ${panel.paint} 65%, ${panel.accent})` : blockColour(unit.block.id),
        "--block-width": `${tileWidth}px`,
        "--block-min-width": `${unit.input ? tileWidth : engine ? 66 : headingWidth}px`,
        "--block-grow": unit.input || unit.slot ? 2 : 0,
      } as React.CSSProperties : undefined}
      title={unit.actsAfter ? `${identity}: acts after ${unit.actsAfter.name}` : identity}
      onClick={() => onSelect(unit.block.id)}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget) return;
        if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
          const next = (e.currentTarget.parentElement?.querySelector(
            `[data-unit="${index + (e.key === "ArrowRight" ? 1 : -1)}"]`
          ) as HTMLElement | null);
          next?.focus();
          next?.click();
          e.preventDefault();
        }
      }}
      className={cn(
        "af-chain-unit group relative z-10 flex min-w-min cursor-pointer rounded-sm border text-left outline-none transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-sky-400",
        unit.input ? "flex-row" : cn("flex-col gap-1.5", pad),
        isAmp ? "flex-[1.6_1_auto]" : "flex-[1_1_auto]",
        on ? "border-slate-700 bg-slate-800 hover:border-slate-500" : "border-dashed border-slate-700 bg-slate-900/40 hover:border-slate-500",
        on && run.kept && "border-dashed border-amber-500/60 bg-slate-900/60",
        (selected || inputSelected) && "ring-1 ring-sky-500",
        selected && "border-sky-500 bg-slate-800 hover:border-sky-500"
      )}
    >
      {on && <RunPill run={run} />}
      {on && unit.block.id === "loop" && !run.kept && !run.steps.length && <LoopPill />}
      {on && unit.slot?.bank === "room" && !run.kept && !run.steps.length && <RoomPill />}
      {changed && <span title="Changed" className="absolute -left-1 -top-1 size-2 rounded-full bg-amber-400 ring-2 ring-slate-950" />}
      {unit.input ? (
        <>
          {!standalone && <InputTab unit={unit} selected={inputSelected} onSelect={onSelect} />}
          <div className={cn("af-unit-body flex flex-1 flex-col gap-1.5", pad)}>{body}</div>
          {standalone && <InputTab unit={unit} selected={inputSelected} onSelect={onSelect} />}
        </>
      ) : (
        body
      )}
    </div>
  );
}

/** Whether a block (or one of its parts) differs from the stored preset. */
function useBlockChanged(block: SchemaBlock) {
  const s = getSession();
  const view = useView();
  const indices = React.useMemo(() => {
    const out: number[] = [];
    for (const b of [block, ...s.schema.partsOf(block)]) for (const p of s.schema.blockParams(b)) out.push(p.index);
    return out;
  }, [s, block]);
  const values = useParams(indices);
  return view.transport !== "simulated pedal" && blockChanged(s.schema, block, values, view.stored);
}

interface Spans {
  input: number;
  output: number;
  amp?: [number, number];
  pre?: [number, number];
  post?: [number, number];
  stereo?: number;
  width: number;
  /** The units' row: its middle, where the cable runs, and its lower edge. */
  cableY: number;
  bottom: number;
}

/** The looper (firmware 1.5) at the end of the chain where it sits, while it is on: no block of
 * the preset but a setting of the pedal, so beside the input's or the output's meters, not among the
 * blocks; a click opens its page. */
function LooperMark({ end, onLooper }: { end: "first" | "last"; onLooper?: () => void }) {
  const lp = getSession().looperParams;
  const on = useParam(lp?.on.index) !== 0;
  const pos = useParam(lp?.pos.index);
  if (!lp || !on || (lp.pos.values[pos] === "First") !== (end === "first")) return null;
  return (
    <button
      type="button"
      onClick={onLooper}
      title={`Looper, the same in every preset: ${end === "first" ? "first, at the chain's input" : "last, at the output"}. Open the looper.`}
      className="mt-0.5 rounded-full border border-[#f5c242]/45 px-1.5 text-[10px] leading-[16px] text-[#f5c242] hover:bg-[#f5c242]/10 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-sky-400"
    >
      Loop
    </button>
  );
}

export function ChainView({ selected, onSelect, onLooper }: { selected: string; onSelect: (id: string) => void; onLooper?: () => void }) {
  const standalone = useStandaloneEditor();
  const chain = getChain();
  const rail = React.useRef<HTMLDivElement>(null);
  const row = React.useRef<HTMLDivElement>(null);
  const els = React.useRef<(HTMLDivElement | null)[]>([]);
  const inputEl = React.useRef<HTMLDivElement>(null);
  const outputEl = React.useRef<HTMLDivElement>(null);
  const asideEl = React.useRef<HTMLDivElement>(null);
  const [spans, setSpans] = React.useState<Spans | null>(null);
  // the path's order with the settings that place blocks (the FX loop before or after the amp)
  const placing = React.useMemo(() => placingParams(chain).map((p) => p.index), [chain]);
  const placeValues = useParams(placing);
  const orderKey = placing.map((i) => placeValues[i]).join(",");
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const units = React.useMemo(() => arrange(chain, placeValues), [chain, orderKey]);
  const ampAt = units.findIndex((u) => u.block.id === "nam");
  const stereoAt = units.findIndex((u) => u.stereo);
  const preUnits = React.useMemo(() => (ampAt > 0 ? units.slice(0, ampAt) : []), [units, ampAt]);
  const postUnits = React.useMemo(() => (ampAt >= 0 ? units.slice(ampAt + 1) : units), [units, ampAt]);

  React.useLayoutEffect(() => {
    const measure = () => {
      const r = rail.current?.getBoundingClientRect();
      const unitsRow = row.current;
      if (!r || !unitsRow) return;
      const box = (el: Element | null | undefined) => {
        const b = el?.getBoundingClientRect();
        return b ? [b.left - r.left, b.right - r.left] : [0, 0];
      };
      const u = els.current.map((el) => box(el));
      const sp: Spans = {
        input: box(inputEl.current)[1],
        output: box(outputEl.current)[0],
        width: r.width,
        cableY: unitsRow.offsetTop + unitsRow.offsetHeight / 2,
        bottom: unitsRow.offsetTop + unitsRow.offsetHeight,
      };
      if (ampAt >= 0) {
        sp.amp = [u[ampAt][0], u[ampAt][1]];
        if (ampAt > 0) sp.pre = [u[0][0], u[ampAt - 1][1]];
        // the last bar ends where the blocks beside the path begin
        const end = asideEl.current ? Math.min(u[u.length - 1][1], box(asideEl.current)[0] - 12) : u[u.length - 1][1];
        if (ampAt < u.length - 1) sp.post = [u[ampAt + 1][0], end];
      }
      if (stereoAt >= 0) sp.stereo = u[stereoAt][0] - 6;
      setSpans(sp);
    };
    measure();
    const ro = new ResizeObserver(measure);
    if (rail.current) ro.observe(rail.current);
    for (const el of els.current) if (el) ro.observe(el);
    return () => ro.disconnect();
  }, [ampAt, stereoAt, orderKey]);

  const y = spans?.cableY ?? 0;
  return (
    <section aria-label="Signal path" className="af-chain relative overflow-x-auto border-y border-slate-800 bg-slate-950 px-2 pb-2 pt-6 min-[1440px]:px-3 min-[1680px]:px-4">
      <div className="af-chain-scroll">
      <div ref={rail} className="relative min-w-min">
        {/* the cable: one line while mono, two from where the path turns stereo */}
        {spans && (
          <svg className="pointer-events-none absolute left-0 top-0 h-full" width={spans.width} aria-hidden>
            <line x1={spans.input} x2={spans.stereo ?? spans.output} y1={y} y2={y} className="stroke-sky-400/70" strokeWidth={2} />
            {spans.stereo !== undefined && (
              <>
                <path
                  d={`M ${spans.stereo} ${y} C ${spans.stereo + 4} ${y}, ${spans.stereo + 4} ${y - 4}, ${spans.stereo + 10} ${y - 4} L ${spans.output} ${y - 4}`}
                  className="stroke-sky-400/70"
                  strokeWidth={2}
                  fill="none"
                />
                <path
                  d={`M ${spans.stereo} ${y} C ${spans.stereo + 4} ${y}, ${spans.stereo + 4} ${y + 4}, ${spans.stereo + 10} ${y + 4} L ${spans.output} ${y + 4}`}
                  className="stroke-cyan-300/60"
                  strokeWidth={2}
                  fill="none"
                />
              </>
            )}
          </svg>
        )}
        <div className="relative flex items-start gap-[3px] pb-2 min-[1440px]:gap-1 min-[1680px]:gap-1.5">
          <div ref={inputEl} className="z-10 flex shrink-0 flex-col items-center gap-1 pr-0.5 pt-1 min-[1440px]:pr-1">
            <MeterPair which="in" labels={["in", "quiet"]} />
            <span className="text-[11px] text-slate-400">Guitar</span>
            <LooperMark end="first" onLooper={onLooper} />
          </div>
          <div ref={row} role="tablist" aria-label="Blocks" className="flex flex-1 items-stretch gap-[3px] min-[1440px]:gap-1 min-[1680px]:gap-1.5">
            {units.map((u, i) => (
              <Unit
                key={u.block.id}
                unit={u}
                index={i}
                selected={selected === u.block.id}
                inputSelected={!!u.input && selected === u.input.block.id}
                onSelect={onSelect}
                setRef={(el) => (els.current[i] = el)}
              />
            ))}
          </div>
          <div ref={outputEl} className="z-10 flex shrink-0 flex-col items-center gap-1 pl-0.5 pt-1 min-[1440px]:pl-1">
            <MeterPair which="out" labels={["L", "R"]} />
            <span className="text-[11px] text-slate-400">Out</span>
            <LooperMark end="last" onLooper={onLooper} />
          </div>
        </div>
        <div className="relative flex h-7 items-start justify-end">
          {spans && <Budget spans={spans} pre={preUnits} post={postUnits} />}
          <div ref={asideEl} className="z-10 flex shrink-0 gap-1.5">
            {chain.aside.map((b) => (
              <button
                key={b.id}
                type="button"
                onClick={() => onSelect(b.id)}
                className={cn(
                  "h-6 whitespace-nowrap rounded-md border px-2 text-[11px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400",
                  selected === b.id ? "border-sky-500 bg-slate-800 text-slate-100" : "border-slate-700 text-slate-300 hover:border-slate-500 hover:bg-slate-900"
                )}
              >
                {b.name}
              </button>
            ))}
          </div>
        </div>
        {!standalone && <LimitsRow />}
      </div>
      </div>
      {standalone && <LimitsRow />}
      <RoomSilenceNote />
    </section>
  );
}

/** The load account's limits On or Off (a pedal setting), what Off means, and the warning
 * while the sound breaks. Not there for a pedal whose schema lacks the setting. */
function LimitsRow() {
  const s = getSession();
  const p = limitsParam(s.schema);
  // the switch shows the setting as set (at once on a click); the bars, the pedal's flag
  const raw = useParam(p?.index);
  const off = !!p && raw === offRaw(p);
  const alarms = useAlarms();
  const editable = useEditable();
  const view = useView();
  if (!p || view.phase !== "connected") return null;
  const warning = alarmText(alarms, off);
  return (
    <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-slate-800/70 pt-2">
      <label className="flex items-center gap-2 text-[12px] text-slate-200">
        <Switch
          checked={!off}
          disabled={!editable}
          onCheckedChange={(on) => s.setParam(p.index, on ? onRaw(p) : offRaw(p))}
          aria-label="Load limits"
          className="data-[state=checked]:bg-sky-500 data-[state=unchecked]:bg-amber-500"
        />
        Load limits
        <span className={off ? "font-medium text-amber-300" : "text-slate-400"}>{off ? "Off" : "On"}</span>
      </label>
      <span className={cn("text-[11px]", off ? "text-amber-300/90" : "text-slate-500")}>
        {off ? "Overloading the DSP can cause audio dropouts." : "Keeps the effects within the DSP budget."}
      </span>
      {view.settingsSave !== "saved" && view.settingsSave !== "failed" && <span className="text-[11px] text-slate-500">Saving on the pedal...</span>}
      {warning && (
        <span role="alert" className="ml-auto flex items-center gap-1.5 text-[12px] font-medium text-red-300">
          <AlertTriangle className="size-3.5 shrink-0" />
          {warning}
        </span>
      )}
    </div>
  );
}

const share = (x: number) => `${(x * 100).toFixed(2)}%`;
/** Beyond the account's limit: room the account does not give to the blocks. */
const STRIPES = "repeating-linear-gradient(135deg, rgba(148,163,184,0.22) 0 2px, transparent 2px 5px)";
const LEGEND =
  "Grey: booked. Light line: measured. Tick: worst. Blue: limit. Green: free. Stripes: beyond the limit.";

/** One bar under the blocks it is about. `marks`: what the account stepped down or kept off
 * there; `alarm`: why the sound may break there now. */
function LoadBarView({
  span,
  label,
  bar,
  stepped,
  alarm,
  earlier = [],
  notes = [],
}: {
  span: [number, number];
  label: string;
  bar: Bar;
  stepped: string[];
  /** Why the sound breaks now (red), and what happened in the last half minute and is over
   * (amber, a clock that fades out by itself). */
  alarm: string[];
  earlier?: [string, Happened][];
  notes?: string[];
}) {
  const booked = bar.booked !== null && bar.limit !== null;
  const title = [...bar.lines, ...stepped, ...alarm, ...earlier.map(([t]) => t), ...notes, ...(booked ? [LEGEND] : [])].join("\n");
  // the freshest of what happened earlier sets how visible its mark still is
  const fade = earlier.length ? Math.max(...earlier.map(([, h]) => fadeOf(h))) : 0;
  return (
    <div className="absolute top-0 flex flex-col gap-1" style={{ left: span[0], width: span[1] - span[0] }} title={title}>
      <div className="relative h-2">
        <div className="absolute inset-0 overflow-hidden rounded-full bg-slate-800">
          {booked && (
            <>
              <div className="absolute inset-y-0 right-0" style={{ left: share(bar.limit!), backgroundImage: STRIPES }} />
              <div className="absolute inset-y-0 bg-emerald-500/25" style={{ left: share(bar.booked!), width: share(Math.max(0, bar.limit! - bar.booked!)) }} />
              <div className="absolute inset-y-0 left-0 bg-slate-600" style={{ width: share(bar.booked!) }} />
            </>
          )}
          {bar.typical !== null && (
            <div
              className={cn("absolute left-0 rounded-r-full", booked ? "bottom-0 h-1" : "inset-y-0", bar.over ? "bg-amber-400" : "bg-slate-300")}
              style={{ width: share(bar.typical) }}
            />
          )}
          {bar.worst !== null && <div className={cn("absolute inset-y-0 w-px", bar.worstPast ? "bg-red-400" : "bg-slate-100/80")} style={{ left: share(bar.worst) }} />}
        </div>
        {booked && <div className="absolute -inset-y-0.5 w-0.5 rounded-full bg-sky-400" style={{ left: `calc(${share(bar.limit!)} - 1px)` }} />}
      </div>
      <span className="flex items-center gap-1 whitespace-nowrap text-[10px] tabular-nums text-slate-500">
        {label} {bar.used}
        {bar.room && (
          <>
            <span className="text-slate-700">·</span>
            <span className={bar.limitsOff ? "text-amber-300" : "text-emerald-400/80"}>{bar.room}</span>
          </>
        )}
        {stepped.length > 0 && <ChevronsDown className="size-3 text-amber-400" strokeWidth={2.5} />}
        {alarm.length > 0 && <AlertTriangle className="size-3 text-red-400" aria-label="now" />}
        {earlier.length > 0 && alarm.length === 0 && (
          <History className="size-3 text-amber-400/90 transition-opacity duration-1000" style={{ opacity: fade }} aria-label="earlier" />
        )}
      </span>
    </div>
  );
}

/** "Drive: oversampling asked Auto, running 2x"; "Delay: kept off". */
function steppedText(units: ChainUnit[], runs: Map<string, BlockRun>): string[] {
  const out: string[] = [];
  for (const u of units) {
    const run = runs.get(u.block.id);
    if (!run) continue;
    if (run.kept) out.push(`${u.block.name}: ${run.kept === "put out" ? "put out" : "kept off"} by the load account`);
    for (const s of run.steps) out.push(`${u.block.name}: ${s.param.name.toLowerCase()} asked ${s.askedText}, running ${s.runningText} (stepped down by the load account)`);
  }
  return out;
}

/** What the processing costs, under the blocks that cost it: the time a sample has before it
 * must reach the amp DSP, the amp's own DSP, and the whole frame for all the effects. Each
 * bar: measured (a typical frame and the worst), what the load account has booked and its
 * limit, so that the green between them is room a block can still be given. */
function Budget({ spans, pre, post }: { spans: Spans; pre: ChainUnit[]; post: ChainUnit[] }) {
  // where the pedal has ACCOUNT the bars need no PEEK: METERS, POLL and ACCOUNT carry it all
  const diag = useDiag(getSession().needsTable);
  const view = useView();
  const alarms = useAlarms();
  const off = useLimitsOff();
  const blocks = React.useMemo(() => [...pre, ...post].map((u) => u.block), [pre, post]);
  const runs = useBlockRuns(blocks);
  const recent = React.useRef<{ pre: Recent; frame: Recent; amp: Recent } | null>(null);
  recent.current ??= { pre: new Recent(3000), frame: new Recent(2000), amp: new Recent(3000) };
  const r = recent.current;
  const [meter, setMeter] = React.useState<{ costMax: number; dsp2: number; words: Record<string, number> } | null>(null);
  const last = React.useRef(0);
  useMeterEffect((m) => {
    if (!m) return;
    const now = performance.now();
    r.frame.push(now, m.cost);
    // the stretch before the amp, where the pedal has the word (else the table's, below)
    const preLast = m.words[ACCOUNT_WORDS.preLast];
    if (preLast !== undefined) r.pre.push(now, preLast);
    if (now - last.current < 500) return; // twice a second is plenty for numbers
    last.current = now;
    setMeter({ costMax: m.costMax, dsp2: m.dsp2Cycles, words: m.words });
  });
  React.useEffect(() => {
    const now = performance.now();
    if (diag?.load && getSession().getMeters()?.words[ACCOUNT_WORDS.preLast] === undefined) r.pre.push(now, diag.load.pre);
    if (diag?.dsp2?.cycles !== undefined) r.amp.push(now, diag.dsp2.cycles);
  }, [diag, r]);
  if (view.phase !== "connected") return null;
  const load = diag?.load ?? null;
  const dsp2 = diag?.dsp2 ?? null;
  const fig = accountFigures(meter?.words, load, getSession().getTableLimits());
  const preBar =
    fig.pre &&
    loadBar("Before the amp", {
      hard: fig.pre.hard,
      hardIs: "the time a sample has to reach the amp DSP (the link's deadline)",
      typical: r.pre.typical(),
      worst: fig.pre.worst,
      worstSpan: fig.preFrom === "words" ? "since it was last cleared" : "since the pedal started (or its Load page was cleared)",
      limit: fig.pre.limit,
      free: fig.pre.free,
      unit: fig.pre.unit,
      limitsOff: off === true,
    });
  const ampBar = loadBar("Amp", {
    hard: FRAME_CYCLES,
    hardIs: "a whole frame of the amp DSP",
    typical: dsp2?.cycles !== undefined ? r.amp.typical() : meter?.dsp2,
    worst: dsp2?.cyclesMost,
    worstSpan: "it has reported",
    account: false,
  });
  const frameBar = loadBar("All effects", {
    // the pedal's own frame (8,854 cycles at 425 MHz), not the 400 MHz figure: the share was 6 % too high
    hard: fig.frame.hard,
    hardIs: "a whole frame, one sample at 48 kHz",
    typical: r.frame.typical(),
    worst: load?.costMax ?? meter?.costMax,
    worstSpan: "since it was last cleared",
    limit: fig.frame.limit,
    free: fig.frame.free,
    unit: fig.frame.unit,
    limitsOff: off === true,
    note: "The measured frame includes the pedal's own work (controls, display).",
  });
  const late = [
    ...(alarms.late ? ["Samples reached the amp DSP late in the last seconds: the sound breaks."] : []),
    ...(alarms.guard ? [nowText("guard")] : []),
  ];
  // what happened in the last half minute and is over: it fades by itself
  const was = alarms.was;
  const said = (k: keyof typeof was): [string, Happened][] => (was[k] ? [[earlierText(k, was[k]!), was[k]!]] : []);
  const earlierPre: [string, Happened][] = [...said("late"), ...said("guard")];
  const earlierAll: [string, Happened][] = [...said("brake"), ...said("wait")];
  const earlierAmp: [string, Happened][] = [
    ...(was.ampLate ? [[earlierText("ampLate", was.ampLate), was.ampLate] as [string, Happened]] : []),
    ...(was.lost ? [[earlierText("lost", was.lost), was.lost] as [string, Happened]] : []),
  ];
  const ampAlarm = [
    ...(alarms.ampLate ? ["The amp DSP was late or dropped frames in the last seconds."] : []),
    ...(alarms.lost ? ["The amp DSP was lost: the amp plays clean until it is back."] : []),
  ];
  const offLine = off ? ["Load limits off: nothing is held back; past the limit the sound breaks."] : [];
  const brake = alarms.brake ? [BRAKE_TEXT] : [];
  // while the limits are off, the bars' whole area is marked
  const area = [spans.pre?.[0] ?? spans.amp?.[0], spans.post?.[1] ?? spans.amp?.[1]];
  return (
    <div className="absolute inset-0" aria-label="Processing load">
      {off && area[0] !== undefined && area[1] !== undefined && (
        <div
          className="pointer-events-none absolute -top-1 bottom-0 rounded-md border border-dashed border-amber-500/60 bg-amber-500/[0.07]"
          style={{ left: area[0] - 6, width: area[1] - area[0] + 12 }}
          title="The load limits are off"
        />
      )}
      {spans.pre && preBar && <LoadBarView span={spans.pre} label="Before the amp" bar={preBar} stepped={[...steppedText(pre, runs), ...brake]} alarm={late} earlier={earlierPre} notes={offLine} />}
      {spans.amp && (meter || dsp2) && <LoadBarView span={spans.amp} label="Amp" bar={ampBar} stepped={[]} alarm={ampAlarm} earlier={earlierAmp} />}
      {spans.post && <LoadBarView span={spans.post} label="All effects" bar={frameBar} stepped={[...steppedText(post, runs), ...brake]} alarm={[]} earlier={earlierAll} notes={offLine} />}
    </div>
  );
}
