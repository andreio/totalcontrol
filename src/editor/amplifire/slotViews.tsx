// The two blocks whose sound is a record stored in the pedal: the cabinet (an impulse
// response in a cabinet slot, drawn as its waveform and frequency response, with the
// cabinet's EQ over it) and the amp (a NAM model in a model slot: what kind of model, the
// level it was captured at, the panel's knobs as the pedal has them and its tone curve). The
// slot picker also serves the Room IR's places (roomView.tsx).

import React from "react";
import { cn } from "@/lib/utils";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cabFromRecordBody, joinCabRecords, type Cab, FLAG_LEFT, FLAG_RIGHT, FLAG_MINPHASE, FLAG_STOCK } from "@/amplifire/irprep";
import { responseDb } from "@/amplifire/response";
import { AMP_TONE, ampToneSections, logFreqs, sectionsDb, type Band } from "@/amplifire/eq";
import type { ChainUnit } from "@/amplifire/chain";
import { isCircuitKey } from "@/amplifire/circuit";
import type { SchemaParam } from "@/amplifire/schema";
import { decodeHead, modelKind, shortenedText, type NamHead } from "@/amplifire/models";
import { placeText } from "@/amplifire/room";
import { getMarks, getSession, useMeters, useParam, useParams, useView, useEditable } from "./store";
import { Knob } from "./controls";
import { EqCurve } from "./eqView";
import { Waveform } from "./irPlots";
import { FreqGrid } from "./plot";
import { dbToY, freqToX, pathOf, useWidth } from "./geometry";
import { useStandaloneEditor } from "./presentation";

/** The pedal's input level setting, which a model's capture level is set against. */
const INPUT_LEVEL = "nam_set.in_dbu";

/** Which slot a block plays: a list of the bank's slots with their names (the Room IR: its
 * places, by the response in each). */
export function SlotPicker({ unit, label: accessibleLabel }: { unit: ChainUnit; label?: string }) {
  const s = getSession();
  const view = useView();
  const editable = useEditable();
  const slot = unit.slot!;
  const raw = useParam(slot.param.index);
  const list =
    slot.bank === "room"
      ? view.rooms?.map((x) => ({ state: x.whole ? "ok" : x.states.every((st) => st === "empty") ? "empty" : "not whole", name: placeText(x) }))
      : slot.bank === "cab"
        ? view.cabs
        : view.nams;
  const count = slot.param.max - slot.param.min + 1;
  const label = (k: number) => {
    const x = list?.[k];
    return `${k + 1}  ${x ? (x.state === "ok" || slot.bank === "room" ? x.name.trim() : x.state === "empty" ? "(empty)" : `(${x.state})`) : ""}`;
  };
  return (
    <Select value={String(raw)} disabled={!editable} onValueChange={(v) => s.setParam(slot.param.index, Number(v))}>
      <SelectTrigger className="h-8 w-56 bg-slate-900 text-[13px]" aria-label={accessibleLabel ?? slot.param.name}>
        <SelectValue>{label(raw)}</SelectValue>
      </SelectTrigger>
      <SelectContent className="max-h-80">
        {Array.from({ length: count }, (_, k) => k + slot.param.min).map((k) => (
          <SelectItem key={k} value={String(k)} className={cn(list?.[k]?.state !== "ok" && "text-slate-500")}>
            {label(k)}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

const db = (x: number) => (x > 0 ? 20 * Math.log10(x) : -Infinity);
const signed = (x: number, d = 1) => (x >= 0 ? "+" : "") + x.toFixed(d);

export function CabView({ unit, bands }: { unit: ChainUnit; bands: Band[] }) {
  const s = getSession();
  const view = useView();
  const raw = useParam(unit.slot!.param.index);
  const entry = view.cabs?.[raw];
  const next = view.cabs?.[raw + 1];
  const [loaded, setLoaded] = React.useState<{ raw: number; entry: typeof entry; next: typeof next; cab: Cab | null; warning?: string } | null>(null);
  React.useEffect(() => {
    if (entry?.state !== "ok") return;
    let live = true;
    const read = async () => {
      const body = await s.readCab(raw, entry.name);
      if (!live) return;
      if (!body) {
        setLoaded({ raw, entry, next, cab: null, warning: "Could not read the cabinet." });
        return;
      }
      let cab = cabFromRecordBody(body);
      let warning: string | undefined;
      if (s.schema.block("cab")?.path === "stereo") {
        if ((cab.flags & (FLAG_LEFT | FLAG_RIGHT)) === FLAG_LEFT) {
          const right = next?.state === "ok" ? await s.readCab(raw + 1, next.name) : null;
          try {
            if (!right) throw new Error("Missing right channel.");
            cab = joinCabRecords(body, right);
          } catch {
            warning = "Incomplete stereo pair. The pedal plays the left channel in mono; upload both channels again.";
          }
        } else if (cab.flags & FLAG_RIGHT) {
          warning = raw > 0 ? `Right channel selected alone (mono). Select slot ${raw} for the stereo pair.` : "Unpaired right channel (mono). Upload both channels again.";
        }
      }
      if (live) setLoaded({ raw, entry, next, cab, warning });
    };
    void read().catch(() => {
      if (live) setLoaded({ raw, entry, next, cab: null, warning: "Could not read the cabinet." });
    });
    return () => {
      live = false;
    };
  }, [s, raw, entry, next]);
  const current = loaded?.raw === raw && loaded.entry === entry && loaded.next === next ? loaded : null;
  const shown = current?.cab;
  const resp = React.useMemo(() => (shown ? responseDb(shown.taps, shown.gain) : null), [shown]);
  const rightResp = React.useMemo(() => (shown?.right ? responseDb(shown.right, shown.gain) : null), [shown]);
  const peak = React.useMemo(() => shown ? Math.max(...shown.taps.map(Math.abs), ...(shown.right?.map(Math.abs) ?? [])) : undefined, [shown]);
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3 text-[12px] text-slate-400">
        <SlotPicker unit={unit} />
        {shown ? (
          <span className="tabular-nums">
            {shown.right ? `Stereo · slots ${raw + 1}–${raw + 2} · ` : "Mono · "}
            {shown.taps.length.toLocaleString("en-US")} taps{shown.right ? "/channel" : ""}, {shown.flags & FLAG_MINPHASE ? "minimum phase" : "original phase"}
            {shown.flags & FLAG_STOCK ? ", stock cabinet" : ""}, {signed(db(shown.gain))} dB
          </span>
        ) : entry?.state === "ok" ? (
          !current && <span>Reading cabinet…</span>
        ) : (
          <span className="text-amber-300">{entry?.state === "empty" ? "Empty slot" : "Cabinet unavailable"} — cabinet bypassed.</span>
        )}
      </div>
      {current?.warning && <p role="status" className="text-[12px] text-amber-300">{current.warning}</p>}
      <div className="grid gap-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <div className="flex flex-col gap-1">
          {shown ? <>
            <Waveform h={shown.taps} ms={21.4} height={shown.right ? 93 : 190} label={shown.right ? "Left impulse response" : "Impulse response"} scalePeak={peak} />
            {shown.right && <Waveform h={shown.right} ms={21.4} height={93} label="Right impulse response" scalePeak={peak} curveClassName="fill-amber-400/50 stroke-amber-400" />}
          </> : <div className="h-[190px] rounded-md bg-slate-950" />}
        </div>
        <div className="flex flex-col gap-1">
          <EqCurve bands={bands} under={resp} underRight={rightResp} range={24} />
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-slate-400">
            <span className="flex items-center gap-1.5"><span className="h-0.5 w-4 bg-slate-500" />Cabinet</span>
            <span className="flex items-center gap-1.5"><span className="h-0.5 w-4 bg-sky-400" />EQ</span>
            <span className="flex items-center gap-1.5"><span className="h-0.5 w-4 bg-slate-100" />{shown?.right ? "L + EQ" : "Cabinet + EQ"}</span>
            {shown?.right && <span className="flex items-center gap-1.5"><span className="h-0.5 w-4 bg-amber-400" />R + EQ</span>}
          </div>
        </div>
      </div>
    </div>
  );
}

/** The panel's knobs: the references the schema marks with a knob's name, and what each
 * points at now. */
function usePanelKnobs() {
  const s = getSession();
  const marks = getMarks();
  const refs = React.useMemo(() => s.schema.params.filter((p) => p.type === "ref" && marks.param(p).knob), [s, marks]);
  const values = useParams(refs.map((p) => p.index));
  return refs.map((p) => ({ ref: p, name: marks.param(p).knob, target: s.schema.unref(values[p.index]) }));
}

const TONE_FREQS = logFreqs(160);
const TONE_RANGE = 24;

/** What the amp's tone knobs do to the model's sound: the pedal's own curve. */
function ToneCurve({ height = 96 }: { height?: number }) {
  const s = getSession();
  const params = React.useMemo(() => AMP_TONE.map((b) => s.schema.param(b.param)), [s]);
  const values = useParams(params.flatMap((p) => (p ? [p.index] : [])));
  const [ref, w] = useWidth<HTMLDivElement>();
  if (params.some((p) => !p)) return null;
  const curve = sectionsDb(
    ampToneSections(params.map((p) => values[p!.index])),
    TONE_FREQS
  );
  const xs = Float64Array.from(TONE_FREQS, (f) => freqToX(f, w));
  const ys = Float64Array.from(curve, (d) => dbToY(d, height, TONE_RANGE));
  return (
    <div ref={ref} className="w-full" style={{ height }}>
      {w > 0 && (
        <svg width={w} height={height} className="block" aria-label="Tone curve">
          <rect width={w} height={height} rx={6} className="fill-slate-950" />
          <FreqGrid w={w} h={height} range={TONE_RANGE} step={12} />
          <path d={`${pathOf(xs, ys)} L${w} ${height / 2} L0 ${height / 2} Z`} className="fill-sky-400/10" />
          <path d={pathOf(xs, ys)} className="stroke-sky-400" strokeWidth={2} fill="none" />
        </svg>
      )}
    </div>
  );
}

export function AmpView({ unit, rest }: { unit: ChainUnit; rest: SchemaParam[] }) {
  const standalone = useStandaloneEditor();
  const s = getSession();
  const view = useView();
  const raw = useParam(unit.slot!.param.index);
  const entry = view.nams?.[raw];
  const [head, setHead] = React.useState<{ key: string; head: NamHead | null } | null>(null);
  const key = entry?.state === "ok" ? `${raw}:${entry.name}` : "";
  React.useEffect(() => {
    if (!key) return;
    let live = true;
    void s.readNamHead(raw).then((w) => {
      if (live) setHead({ key, head: w ? decodeHead(w) : null });
    });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  const h = head && head.key === key ? head.head : null;
  const inParam = s.schema.param(INPUT_LEVEL);
  const inRaw = useParam(inParam?.index);
  const pedalIn = inParam ? inRaw * inParam.step : null;
  const knobs = usePanelKnobs();
  const meters = useMeters();
  const overdriven = !!meters && (meters.clipBits & 2) !== 0;
  const onKnobs = new Set(knobs.map((k) => k.target?.index));
  const others = rest.filter((p) => !onKnobs.has(p.index));
  const capture = h && (
    <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-[12px] tabular-nums">
      <dt className="text-slate-500">Captured at</dt>
      <dd className="text-slate-200">{h.inputLevel !== null ? `${signed(h.inputLevel, 1)} dBu for full scale` : "not in the file: the pedal's own level is assumed"}</dd>
      <dt className="text-slate-500">Pedal input</dt>
      <dd className="text-slate-200">
        {pedalIn !== null ? `${signed(pedalIn, 2)} dBu for full scale` : "?"}
        {h.inputLevel !== null && <span className="text-slate-400">{`, so the model gets ${signed(db(h.gainIn), 1)} dB`}</span>}
      </dd>
      <dt className="text-slate-500">Loudness</dt>
      <dd className="text-slate-200">{h.loudness !== null ? `${h.loudness.toFixed(1)} dB, levelled by ${signed(db(h.gainOut), 1)} dB` : "not in the file"}</dd>
      {h.shift > 0 && (
        <>
          <dt className="text-slate-500">Delay</dt>
          <dd className="text-slate-200">{shortenedText(h.shift)}</dd>
        </>
      )}
    </dl>
  );
  return (
    <div className="af-amp-view flex flex-col gap-4">
      <div className="af-model-row flex flex-wrap items-start gap-x-8 gap-y-3">
        <div className="af-model-picker flex flex-col gap-2">
          <SlotPicker unit={unit} />
          <div className="flex h-5 items-center text-[12px]">
            {h ? (
              <span className="flex items-center gap-1.5">
                <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[11px] font-medium text-slate-200">{modelKind(h.channels)}</span>
                {h.shift > 0 && (
                  <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[11px] font-medium text-slate-300" title={shortenedText(h.shift)}>
                    Shortened
                  </span>
                )}
              </span>
            ) : key ? (
              <span className="text-slate-500">Reading the model...</span>
            ) : (
              <span className="text-amber-300">No model in this slot: the guitar passes clean.</span>
            )}
          </div>
        </div>
        {h && (standalone ? <details className="nam-capture-details"><summary>Capture details</summary>{capture}</details> : capture)}
        <div
          className={cn(
            "af-capture-status ml-auto flex items-center gap-2 self-start rounded-md border px-2 py-1 text-[12px]",
            overdriven ? "border-red-500/60 text-red-300" : "border-slate-800 text-slate-500"
          )}
        >
          <span className={cn("size-2 rounded-full", overdriven ? "bg-red-500" : "bg-slate-700")} />
          {overdriven ? "Driven above its capture level" : "Within its capture level"}
        </div>
      </div>
      <div className="af-tone-curve">{standalone && <span className="nam-curve-label">Tone response</span>}<ToneCurve height={standalone ? 80 : 96} /></div>
      <div className="af-amp-panel flex flex-wrap items-end justify-between gap-4 border-y border-slate-800 py-4">
        {knobs.map((k) =>
          k.target && !isCircuitKey(k.target.key) ? (
            <Knob key={k.ref.key} param={k.target} size="lg" label={k.name} />
          ) : (
            <div key={k.ref.key} className="flex flex-col items-center gap-1 opacity-40"
              title={k.target ? `${k.name} controls ${k.target.name} on a built-in amp` : `${k.name} is not assigned (Setup, Knobs)`}>
              <div className="size-[76px] rounded-full border border-dashed border-slate-700" />
              <span className="text-[12px] text-slate-500">{k.name}</span>
            </div>
          )
        )}
      </div>
      {others.length > 0 && (
        <div className="flex flex-wrap gap-4">
          {others.map((p) => (
            <Knob key={p.key} param={p} size="md" />
          ))}
        </div>
      )}
    </div>
  );
}
