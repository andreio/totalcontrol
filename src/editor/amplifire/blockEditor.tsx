// The selected block, open for editing: its picture first (an EQ's curve, the delay's
// repeats, the tri chorus's voices, the cabinet's response, the amp's model and knobs, the Room
// IR's response), its main controls large, its model's or engine's own controls, and the fine
// tuning folded behind them. Everything is laid out from the schema and its marks (src/amplifire/chain.ts).

import React from "react";
import { ChevronRight, ChevronsDown, Undo2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Button } from "@/components/ui/button";
import { layoutParams, type ChainUnit } from "@/amplifire/chain";
import { resolveBands } from "@/amplifire/eq";
import { groupParams, type ParamGroup, type SchemaBlock, type SchemaParam } from "@/amplifire/schema";
import { getChain, getMarks, getSession, useParams, useView, useEditable } from "./store";
import { Choice, Knob, PanSlider, ParamCell, ParamRow, Segmented, Toggle } from "./controls";
import { PAN_HELP, isPan } from "@/amplifire/pan";
import { BandStrip, EqCurve } from "./eqView";
import { DelayView, DoublerView } from "./delayView";
import { TriView } from "./triView";
import { AmpView, CabView } from "./slotViews";
import { CIRCUITS, isCircuitKey } from "@/amplifire/circuit";
import { AmpEngines, CircuitView } from "./circuitView";
import { panelFor } from "./hardware";
import { HardwarePanel } from "./hardwareView";
import { blockChanged, revertValues } from "./changes";
import { QualityRows } from "./quality";
import { useBlockRun } from "./running";
import { ExpressionAssign, InputNote } from "./inputView";
import { PickingView } from "./pickingView";
import { LoopNote, useSendTaken } from "./loopView";
import { accountBlocks, runLines } from "@/amplifire/account";
import { RoomView } from "./roomView";
import { blockColour, useStandaloneEditor } from "./presentation";
import { ModView } from "./modView";
import { DropControls, DropView } from "./dropView";
import { ReverbView } from "./reverbView";
import { ROTARY_GROUPS, isRotary } from "@/amplifire/rotary";
import { CELL_NOTE, modGroups, shapeOptions, type ControlGroup } from "@/amplifire/mod";
import { placeDim } from "@/amplifire/place";
import { rackPrograms, type RackBlock } from "@/amplifire/rackPresets";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

function RackPresets({ block, values }: { block: RackBlock; values: ArrayLike<number> }) {
  const s = getSession();
  const editable = useEditable();
  const choices = React.useMemo(() => rackPrograms(s.schema, block), [s, block]);
  const active = choices.find(({ edits }) => edits.every(({ index, raw }) => values[index] === raw));
  if (!choices.length) return null;
  const title = { delay: "Delay", reverb: "Reverb", dbl: "MicroPitch" }[block];
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1 text-xs">
      <Select value={active?.name ?? ""} disabled={!editable} onValueChange={(name) => {
        const choice = choices.find((program) => program.name === name);
        if (!choice) throw new Error(`Unknown ${block} preset: ${name}`);
        for (const { index, raw } of choice.edits) s.setParam(index, raw);
      }}>
        <SelectTrigger className="h-8 w-48 max-w-full bg-slate-900 text-xs" aria-label={`${title} block preset`}>
          <SelectValue placeholder="Block presets" />
        </SelectTrigger>
        <SelectContent>
          {choices.map(({ name }) => <SelectItem key={name} value={name}>{name}</SelectItem>)}
        </SelectContent>
      </Select>
      <span className="min-w-0 flex-1 basis-56 text-slate-400" role="status">
        {active?.description ?? (block === "dbl" ? "Choose a MicroPitch sound to switch modes and turn the block on." : "Lexicon-style presets turn this block on. Save the rig to keep your edits.")}
      </span>
    </div>
  );
}

/** While the load account keeps the block off (it is switched on): says so, in its header. */
function KeptNote({ block, on }: { block: SchemaBlock; on: boolean }) {
  const run = useBlockRun(block);
  if (!on || !run.kept) return null;
  return (
    <span className="flex items-center gap-1 text-[12px] text-amber-300" title={runLines(run, accountBlocks(getSession().schema)).join("\n")}>
      <ChevronsDown className="size-3.5" strokeWidth={2.5} />
      {run.kept === "put out" ? "Disabled: DSP limit" : "Bypassed: DSP limit"}
    </span>
  );
}

/** The blocks that have a picture drawn for them, by id. */
const PICTURES: Record<string, React.ComponentType> = { drop: DropView, delay: DelayView, dbl: DoublerView, tri: TriView, mod: ModView, reverb: ReverbView };

/** Whether each block's fine tuning is open, kept while the pane lives. */
const fineOpen = new Map<string, boolean>();
/** Blocks whose fine tuning is open until closed: what the block is lies there (the guitar's
 * pickup, cable and Match). */
const FINE_OPEN_FIRST = ["gtr"];

/** `dim`: parameters that do nothing now, by key, with why (greyed, the reason on hover). */
export function ParamGroups({ groups, columns = 2, dim }: { groups: ParamGroup[]; columns?: number; dim?: Map<string, string> }) {
  const singles: React.ReactNode[] = [];
  const wide: React.ReactNode[] = [];
  const row = (p: SchemaParam, label?: string) =>
    dim?.has(p.key) ? (
      <div key={p.key} className="opacity-40" title={dim.get(p.key)}>
        <ParamRow param={p} label={label} />
      </div>
    ) : (
      <ParamRow key={p.key} param={p} label={label} />
    );
  groups.forEach((g, i) => {
    if (g.kind === "single") singles.push(row(g.param));
    else if (g.kind === "family")
      singles.push(
        <div key={`f${i}`} className="flex flex-col gap-1.5 border-t border-slate-800 pt-2">
          <span className="text-[11px] text-slate-500">{g.label}</span>
          {g.params.map((p, k) => row(p, g.labels[k]))}
        </div>
      );
    else wide.push(<ArrayTable key={`t${i}`} arrays={g.arrays} />);
  });
  return (
    <div className="flex flex-col gap-4">
      {singles.length > 0 && (
        <div className="af-param-groups grid gap-x-8 gap-y-2.5" style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
          {singles}
        </div>
      )}
      {wide.length > 0 && <div className="flex flex-wrap items-start gap-4">{wide}</div>}
    </div>
  );
}

/** Parameters made from one `count` entry, a row each, the runs of one length side by side. */
export function ArrayTable({ arrays }: { arrays: { label: string; params: SchemaParam[] }[] }) {
  const n = arrays[0].params.length;
  return (
    <div className="min-w-0 max-w-full overflow-x-auto rounded-md border border-slate-800">
      <table className="text-[12px]">
        <thead>
          <tr className="border-b border-slate-800 bg-slate-900/60 text-left text-slate-400">
            <th className="w-10 px-2 py-1.5 font-normal">#</th>
            {arrays.map((a) => (
              <th key={a.label} className="px-2 py-1.5 font-normal">
                {a.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {Array.from({ length: n }, (_, i) => (
            <tr key={i} className="border-b border-slate-900 last:border-0">
              <td className="px-2 py-1 tabular-nums text-slate-500">{i}</td>
              {arrays.map((a) => (
                <td key={a.label} className="px-2 py-1">
                  <ParamCell param={a.params[i]} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function FineTuning({ id, groups, dim }: { id: string; groups: ParamGroup[]; dim?: Map<string, string> }) {
  const [open, setOpen] = React.useState(fineOpen.get(id) ?? FINE_OPEN_FIRST.includes(id));
  const count = groups.reduce((n, g) => n + (g.kind === "single" ? 1 : g.kind === "family" ? g.params.length : g.arrays.length * g.arrays[0].params.length), 0);
  if (!count) return null;
  return (
    <Collapsible
      open={open}
      onOpenChange={(o) => {
        fineOpen.set(id, o);
        setOpen(o);
      }}
      className="border-t border-slate-800 pt-3"
    >
      <CollapsibleTrigger className="flex items-center gap-1.5 rounded text-[12px] text-slate-400 hover:text-slate-100 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-sky-500">
        <ChevronRight className={cn("size-4 transition-transform", open && "rotate-90")} />
        Fine tuning
        <span className="tabular-nums text-slate-600">{count}</span>
      </CollapsibleTrigger>
      <CollapsibleContent className="pt-3">
        <ParamGroups groups={groups} dim={dim} />
      </CollapsibleContent>
    </Collapsible>
  );
}

/** Main controls: values as large knobs, switches and choices beside them; parameters made
 * from one `count` entry (the two expression pedals) as a table. */
function MainControls({ main, choices }: { main: SchemaParam[]; choices: SchemaParam[] }) {
  const tables = groupParams([...main, ...choices].sort((a, b) => a.index - b.index)).filter((g) => g.kind === "table");
  const inTable = new Set(tables.flatMap((g) => (g.kind === "table" ? g.arrays.flatMap((a) => a.params) : [])));
  const knobs = main.filter((p) => !inTable.has(p) && !isPan(p));
  // the preset's pans (the Output block): beside its level, with what he asked for as the example
  const pans = main.filter(isPan);
  const rows = choices.filter((p) => !inTable.has(p));
  if (!knobs.length && !pans.length && !rows.length && !tables.length) return null;
  return (
    <div className="af-main-controls flex flex-wrap items-start gap-x-6 gap-y-4">
      {knobs.map((p) => (
        <Knob key={p.key} param={p} size="lg" />
      ))}
      {pans.length > 0 && (
        <div className="af-pans flex flex-col gap-3">
          {pans.map((p) => (
            <PanSlider key={p.key} param={p} />
          ))}
          <details className="max-w-[320px] text-[11px] leading-snug text-slate-400"><summary className="cursor-pointer">About output panning</summary><p className="mt-2">{PAN_HELP}</p></details>
        </div>
      )}
      {rows.length > 0 && (
        <div className="af-choice-bank flex min-w-[220px] flex-col gap-2.5 self-center">
          {rows.map((p) => (
            <ParamRow key={p.key} param={p} />
          ))}
        </div>
      )}
      {tables.map((g, i) => g.kind === "table" && <ArrayTable key={i} arrays={g.arrays} />)}
    </div>
  );
}

/** Controls in the groups a player looks for (the rotary speaker: rotary.ts; each Mod mode: mod.ts),
 * each group's choices and switches over its knobs, its note under them; what the groups do not name
 * after them. `options`: an enum's values where a mode offers fewer than the schema lists; `notes`: a
 * line said under a group while that parameter is shown. */
function GroupedControls({
  groups,
  params,
  options,
  notes,
}: {
  groups: ControlGroup[];
  params: SchemaParam[];
  options?: (p: SchemaParam) => { options: number[]; checked: number } | null;
  notes?: Record<string, string>;
}) {
  const byKey = new Map(params.map((p) => [p.key, p]));
  const shown = groups.map((g) => ({ ...g, params: g.keys.flatMap((k) => (byKey.has(k) ? [byKey.get(k)!] : [])) }));
  const named = new Set(groups.flatMap((g) => g.keys));
  const rest = params.filter((p) => !named.has(p.key));
  if (rest.length) shown.push({ label: "More", keys: [], params: rest });
  return (
    <div className="af-grouped-controls flex flex-wrap items-start gap-x-10 gap-y-5">
      {shown
        .filter((g) => g.params.length)
        .map((g) => {
          const lines = [...[g.note ?? []].flat(), ...g.params.map((p) => notes?.[p.key])].filter((x): x is string => !!x);
          return (
            <div key={g.label} className="af-control-group flex flex-col gap-2.5">
              <span className="text-[11px] text-slate-500">{g.label}</span>
              {g.params
                .filter((p) => p.type !== "value")
                .map((p) => {
                  const o = p.type === "enum" ? options?.(p) : null;
                  return o ? (
                    <div key={p.key} className="flex items-center justify-between gap-3">
                      <span className="truncate text-[12px] text-slate-400">{p.name}</span>
                      <Segmented param={p} options={o.options} checked={o.checked} />
                    </div>
                  ) : (
                    <ParamRow key={p.key} param={p} />
                  );
                })}
              <div className="flex flex-wrap items-start gap-x-6 gap-y-4">
                {g.params
                  .filter((p) => p.type === "value")
                  .map((p) => (
                    <Knob key={p.key} param={p} size="lg" />
                  ))}
              </div>
              {lines.map((t) => (
                <p key={t} className="max-w-[260px] text-[11px] leading-snug text-slate-500">
                  {t}
                </p>
              ))}
            </div>
          );
        })}
    </div>
  );
}

export function BlockEditor({ blockId }: { blockId: string }) {
  const standalone = useStandaloneEditor();
  const s = getSession();
  const schema = s.schema;
  const marks = getMarks();
  const view = useView();
  const editable = useEditable();
  const block = schema.block(blockId);
  const unit: ChainUnit | undefined = getChain().units.find((u) => u.block.id === blockId);
  // a block in front of another's input (the guitar): the unit it feeds
  const feeds: ChainUnit | undefined = getChain().units.find((u) => u.input?.block.id === blockId);
  const parts = React.useMemo(() => (block ? schema.partsOf(block) : []), [schema, block]);
  const own = React.useMemo(() => (block ? schema.blockParams(block) : []), [schema, block]);
  const bands = React.useMemo(() => (block ? resolveBands(schema, marks.block(block).bands) : []), [schema, marks, block]);
  const indices = React.useMemo(() => {
    const out = own.map((p) => p.index);
    for (const part of parts) for (const p of schema.blockParams(part)) out.push(p.index);
    return out;
  }, [own, parts, schema]);
  const values = useParams(indices);
  const sendDim = useSendTaken();
  if (!block) return null;

  const engine = block.id === "nam" ? schema.param("nam.engine") : undefined;
  const circuit = engine && CIRCUITS[values[engine.index]];
  // what has its own place: the switch and the mode in the header, the slot and the bands in the picture
  const skip = new Set<number>();
  if (engine) {
    // The capture's stock tone stack and the circuit panels are mutually exclusive,
    // including on schemas that don't carry individual `when` marks.
    for (const p of own) if (circuit || p === engine || isCircuitKey(p.key)) skip.add(p.index);
  }
  if (unit?.on) skip.add(unit.on.index);
  if (unit?.chooser) skip.add(unit.chooser.index);
  if (block.id === "delay") {
    const diffusion = schema.param("delay.diffusion");
    const mode = schema.param("delay.mode");
    if (diffusion && mode?.values[values[mode.index]] !== "Multi-tap") skip.add(diffusion.index);
  }
  if (unit?.slot) skip.add(unit.slot.param.index);
  for (const b of bands) for (const p of [b.freq, b.gain, b.q, b.slope]) if (p) skip.add(p.index);
  const picking = block.id === "exp" && !!schema.param("exp.pick_on");
  if (picking) for (const p of own) if (p.key.startsWith("exp.pick_")) skip.add(p.index);
  const layout = layoutParams(
    marks,
    own.filter((p) => marks.live(p, values)),
    skip
  );
  const shownParts = parts.filter((p) => p.scope === block.scope && (!p.when || values[p.when.index] === p.when.value));
  const active = shownParts.map((part) => ({
    part,
    ...layoutParams(marks, schema.blockParams(part).filter((p) => marks.live(p, values))),
  }));
  const hardware = panelFor(schema, block, values);
  const settingsParts = parts.filter((p) => p.scope !== block.scope);
  // the block's quality settings and those of the part in use, in one place on every page
  const quality = marks
    .quality([block, ...shownParts])
    .filter((p) => marks.live(p, values))
    .map((param) => ({ param, label: param.block === block.id ? param.name : `${schema.block(param.block)?.name} ${param.name.toLowerCase()}` }));
  const changed = blockChanged(schema, block, values, view.stored);
  const Picture = PICTURES[block.id];
  // the controls grouped as the effect's player looks for them: the tri chorus as the rotary speaker
  // (its other modes as they are), each of the Mod block's modes
  const pitch = block.id === "dbl" && unit?.chooser?.values[values[unit.chooser.index]] === "MicroPitch";
  const groups = pitch ? [
    { label: "A · Left", keys: ["dbl.pitch_a", "dbl.delay_a"] },
    { label: "B · Right", keys: ["dbl.pitch_b", "dbl.delay_b"] },
    { label: "Blend", keys: ["dbl.mix", "dbl.balance", "dbl.spread", "dbl.feedback"] },
    { label: "Modulation", keys: ["dbl.source", "dbl.depth", "dbl.rate"] },
    { label: "Tone", keys: ["dbl.locut", "dbl.hicut"] },
  ] : block.id === "tri" && isRotary(schema, values) ? ROTARY_GROUPS : block.id === "mod" ? modGroups(schema, values) : null;
  // settings that do nothing where the block sits now (the delay in front of the amp: place.ts)
  const dim = block.id === "delay" ? placeDim(schema, [...values]) : undefined;
  const isAmp = unit?.slot?.bank === "nam";
  const display = unit?.slot?.bank === "cab" ? <CabView unit={unit} bands={bands} />
    : unit?.slot?.bank === "room" ? <RoomView unit={unit} />
    : isAmp ? <AmpView unit={unit} rest={layout.main} />
    : bands.length ? <EqCurve bands={bands} />
    : Picture ? <Picture /> : null;
  const title = engine ? "Amp" : block.id === "gtr" ? "Guitar volume simulator" : block.name;
  const identity = engine ? `${title} · ${engine.values[values[engine.index]]}` : title;
  const revert = () => {
    if (!view.stored) return;
    for (const { index, raw } of revertValues(schema, block, values, view.stored)) s.setParam(index, raw);
  };

  return (
    <section aria-label={`${identity} editor`} data-block={block.id} className="af-block-editor flex min-w-0 flex-col gap-4 border border-slate-800 bg-slate-900 p-4" style={standalone ? { "--block-colour": blockColour(block.id) } as React.CSSProperties : undefined}>
      <header className="af-block-heading flex min-h-8 flex-wrap items-center gap-x-4 gap-y-2">
        <h2 className="text-[17px] font-semibold text-slate-100">{title}</h2>
        {unit?.on && <Toggle param={unit.on} compact />}
        {/* (the Drop's interval is its knob, in its panel) */}
        {engine ? <AmpEngines param={engine} /> : unit?.chooser && block.id !== "drop" && <Choice param={unit.chooser} compact className="w-48" />}
        <KeptNote block={block} on={!unit?.on || values[unit.on.index] !== 0} />
        {changed && view.transport !== "simulated pedal" && (
          <div className="ml-auto flex items-center gap-3">
            <span className="flex items-center gap-1.5 text-[12px] text-amber-300">
              <span className="size-1.5 rounded-full bg-amber-400" />
              Changed
            </span>
            <Button size="sm" variant="secondary" disabled={!editable} onClick={revert} title={`Back to preset ${view.preset + 1} as stored`}>
              <Undo2 />
              Revert block
            </Button>
          </div>
        )}
      </header>

      {(block.id === "delay" || block.id === "reverb" || block.id === "dbl") && <RackPresets block={block.id} values={values} />}
      {circuit ? (
        <CircuitView key={`${view.preset}:${circuit.prefix}`} circuit={circuit} power={unit?.on} />
      ) : (
        <HardwarePanel {...hardware} block={block} power={unit?.on} display={display}>
          {picking && <PickingView />}
          {bands.length > 0 && <BandStrip bands={bands} />}
          {block.id === "drop" ? (
            <DropControls />
          ) : groups ? (
            <GroupedControls
              groups={groups}
              params={[...layout.main, ...layout.choices].sort((a, b) => a.index - b.index)}
              options={(p) => shapeOptions(schema, p, values)}
              notes={{ "mod.cell": CELL_NOTE }}
            />
          ) : (
            <MainControls
              main={isAmp ? [] : [...active.flatMap((a) => a.main), ...layout.main]}
              choices={[...active.flatMap((a) => a.choices), ...layout.choices]}
            />
          )}
        </HardwarePanel>
      )}

      {feeds && <InputNote unit={feeds} />}
      {block.id === "loop" && <LoopNote />}
      {feeds && layout.main.filter((p) => p.type === "value").map((p) => <ExpressionAssign key={p.key} target={p} />)}
      {active.map(({ part, fine }) => (
        <FineTuning key={part.id} id={part.id} groups={fine} />
      ))}
      <FineTuning id={block.id} groups={layout.fine} dim={dim} />
      <QualityRows rows={quality} dim={dim} />
      {!circuit && settingsParts.map((part) => (
        <div key={part.id} className="flex flex-col gap-3 border-t border-slate-800 pt-3">
          <div className="flex items-baseline gap-2 text-[12px] text-slate-300">
            {part.name}
            <span className="text-slate-500">all presets</span>
          </div>
          <ParamGroups groups={groupParams(schema.blockParams(part))} dim={sendDim} />
        </div>
      ))}
    </section>
  );
}
