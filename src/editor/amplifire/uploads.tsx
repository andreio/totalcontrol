// Putting a cabinet, an amp model or a Room IR response into the pedal. A WAV file is prepared
// here as amplifire-nam's tools/irprep.py prepares it (the same steps, defaults and report:
// src/amplifire/irprep.ts), and each step can be seen; an .afcb file goes in as it is. A
// .nam file is turned into the pedal's words as tools/nam_model.py does
// (src/amplifire/namModel.ts), after saying what it is. A room's WAV or AIFF file is prepared as
// tools/mkrevir.py --room does (src/amplifire/roomprep.ts), a .rir file goes in as it is. Then the
// record goes to a slot, in pieces, with its progress and the time it will take. A model is not
// put over a room response's side, nor a response over a model, unless the owner says so.

import React from "react";
import { Upload } from "lucide-react";
import { cn } from "@/lib/utils";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  cleanName,
  prepare,
  prepareStereo,
  readAfcb,
  readWav,
  type Cab,
  type LoudnessRule,
  type PrepareResult,
  type WavData,
} from "@/amplifire/irprep";
import { analyseNam, modelWords, type NamAnalysis, type NamFileModel } from "@/amplifire/namModel";
import { FS, MM_PER_SAMPLE, delayKind, type NamTimingResult } from "@/amplifire/namLatency";
import { LIMIT_DB, markShift, type NamWorkerReply, type NamWorkerRequest, type RefitResult } from "@/amplifire/namRefit";
import NamLatencyWorker from "@/amplifire/namLatency.worker?worker";
import { responseDb } from "@/amplifire/response";
import { PIECE_MS, type Job } from "@/amplifire/session";
import type { Slot } from "@/amplifire/client";
import {
  ROOM_FS,
  SIDE_NAMES,
  SIDE_WORDS,
  modelPutConflict,
  placeText,
  roomPutConflicts,
  sideTaps,
  sideText,
  type RoomPlace,
} from "@/amplifire/room";
import { fromAudio, level, readAudio, responseSides, roomRead, type RoomInfo } from "@/amplifire/roomprep";
import { decodeSummary, fadeStart, prepLines, summaryFits, summaryWords, withSummary, type RoomSummary } from "@/amplifire/roomSummary";
import { getSession, useView } from "./store";
import { Decay, Response, Waveform } from "./irPlots";
import { rememberSummary, summaryText } from "./roomView";
import { useShortenNam } from "./prefs";

const fileStem = (name: string) => name.replace(/\.[^.]*$/, "");

/** About how long a record of `words` 32-bit words takes to send. */
function transferSeconds(words: number) {
  return ((Math.ceil((words + 18) / 14) + 1) * PIECE_MS) / 1000;
}

function firstEmpty(list: Slot[] | null, prefer?: number) {
  if (prefer !== undefined && list?.[prefer]?.state === "empty") return prefer;
  const k = list?.findIndex((x) => x.state === "empty") ?? -1;
  return k >= 0 ? k : prefer ?? 0;
}

function SlotSelect({ list, value, onChange, models }: { list: Slot[] | null; value: number; onChange: (k: number) => void; models?: boolean }) {
  const s = getSession();
  return (
    <Select value={String(value)} onValueChange={(v) => onChange(Number(v))}>
      <SelectTrigger className="h-8 w-60 bg-slate-950 text-[13px]" aria-label="Slot">
        <SelectValue />
      </SelectTrigger>
      <SelectContent className="max-h-80">
        {(list ?? []).map((x, k) => (
          <SelectItem key={k} value={String(k)}>
            {`${k + 1}  ${
              x.state === "ok"
                ? `${x.name.trim()} (replaced)`
                : x.state === "empty"
                  ? "empty"
                  : models && x.state === "room"
                    ? `${sideText(s.schema, list!, k)} (replaced)`
                    : `${x.state} (replaced)`
            }`}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/** Asks before a model goes over a room response's side; false: the owner said no. */
export function confirmModelOverRoom(nams: Slot[] | null, k: number): { go: boolean; overRoom: boolean } {
  const s = getSession();
  const hit = nams ? modelPutConflict(s.schema, nams, k) : null;
  if (!hit) return { go: true, overRoom: false };
  const go = confirm(
    `Model slot ${k + 1} holds the ${SIDE_NAMES[hit.side]} side of room IR ${hit.place + 1} "${hit.name}". ` +
      `A model there takes its place: that response is then not whole and the Room IR is silent with it. Put the model there?`
  );
  return { go, overRoom: go };
}

export function JobBar({ job }: { job: Job }) {
  const share = job.total ? job.done / job.total : 0;
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-baseline justify-between gap-3 text-[12px]">
        <span className="truncate text-slate-200">{job.label}</span>
        <span className="shrink-0 tabular-nums text-slate-400">
          {Math.round(share * 100)}%{job.leftMs !== null && job.leftMs > 400 ? `, about ${Math.ceil(job.leftMs / 1000)} s left` : ""}
        </span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-slate-800">
        <div className="h-full rounded-full bg-sky-500 transition-[width] duration-100" style={{ width: `${share * 100}%` }} />
      </div>
      {job.detail && <span className="truncate text-[11px] text-slate-500">{job.detail}</span>}
    </div>
  );
}

/** The work under way whose label starts as given (this dialog's upload). */
function useJob(prefix: string) {
  return useView().jobs.find((j) => j.label.startsWith(prefix));
}

const STAGE_TITLE: Record<string, string> = {
  input: "As in the file",
  resample: "Resampled",
  onset: "Onset trimmed",
  "min phase": "Minimum phase",
  truncate: "Truncated",
};

// ------------------------------------------------------------------ cabinets
export function CabUploadDialog({ file, prefer, onClose }: { file: File | null; prefer?: number; onClose: () => void }) {
  const s = getSession();
  const view = useView();
  const [wav, setWav] = React.useState<WavData | null>(null);
  const [afcb, setAfcb] = React.useState<Cab | null>(null);
  const [error, setError] = React.useState("");
  const [channel, setChannel] = React.useState(0);
  const [replaceRight, setReplaceRight] = React.useState(false);
  const stereoSupported = s.schema.block("cab")?.path === "stereo";
  const [opts, setOpts] = React.useState({ doResample: true, doTrim: true, minPhase: true, loudness: "pink-k" as LoudnessRule });
  const [name, setName] = React.useState("");
  const [slot, setSlot] = React.useState(0);
  const [stage, setStage] = React.useState("truncate");
  const [busy, setBusy] = React.useState(false);
  const [result, setResult] = React.useState<PrepareResult | null>(null);
  const job = useJob("Uploading cabinet");

  React.useEffect(() => {
    if (!file) return;
    setError("");
    setWav(null);
    setAfcb(null);
    setResult(null);
    setChannel(0);
    setReplaceRight(false);
    setName(cleanName(fileStem(file.name)));
    setSlot(firstEmpty(s.getView().cabs, prefer));
    void file.arrayBuffer().then((buf) => {
      try {
        if (/\.afcb$/i.test(file.name)) {
          const cab = readAfcb(buf);
          setAfcb(cab);
          setName(cab.name);
        } else {
          const w = readWav(buf, 0);
          setWav(w);
          setChannel(w.channels >= 2 && stereoSupported ? -1 : 0);
        }
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      }
    });
  }, [file, prefer, s, stereoSupported]);

  // prepared again whenever the file, the channel or an option changes
  React.useEffect(() => {
    if (!wav || !file) return;
    setResult(null);
    let live = true;
    const timer = setTimeout(async () => {
      try {
        const buf = await file.arrayBuffer();
        const data = channel > 0 ? readWav(buf, channel) : wav;
        const r = channel === -1
          ? prepareStereo(wav.samples, readWav(buf, 1).samples, wav.rate, name || fileStem(file.name), { ...opts, minPhase: false })
          : prepare(data.samples, data.rate, name || fileStem(file.name), opts);
        if (live) {
          setResult(r);
          setError("");
        }
      } catch (e) {
        if (live) { setResult(null); setError(e instanceof Error ? e.message : String(e)); }
      }
    }, 30);
    return () => {
      live = false;
      clearTimeout(timer);
    };
    // the name is applied when uploading, not a reason to prepare again
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wav, file, channel, opts]);

  const cab: Cab | null = afcb ?? result?.cab ?? null;
  const afcbPeak = React.useMemo(() => afcb ? Math.max(...afcb.taps.map(Math.abs), ...(afcb.right?.map(Math.abs) ?? [])) : undefined, [afcb]);
  const stages = result?.stages ?? [];
  const shown = stages.find((x) => x.step === stage) ?? stages[stages.length - 1];
  const input = stages[0];
  const fsOf = (step: string) => (step === "input" && wav ? wav.rate : 48000);
  const curves = React.useMemo(() => {
    const out: { db: Float64Array; className: string }[] = [];
    if (input && wav) out.push({ db: responseDb(input.h, 1, wav.rate), className: "stroke-slate-500" });
    if (cab) out.push({ db: responseDb(cab.taps, cab.gain), className: "stroke-sky-400" });
    if (cab?.right) out.push({ db: responseDb(cab.right, cab.gain), className: "stroke-amber-400" });
    return out;
  }, [input, wav, cab]);
  const upload = async () => {
    if (!cab) return;
    setBusy(true);
    try {
      const ok = await s.uploadCab(slot, { ...cab, name: cleanName(name) }, replaceRight);
      if (ok) onClose();
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  };
  const pairError = cab?.right && (!stereoSupported ? "Stereo cabinets require firmware 1.2 or later."
    : slot + 1 >= s.schema.sizes.cabs ? "Choose a slot with room for its right channel in the next slot." : "");
  const rightOccupied = !!cab?.right && view.cabs?.[slot + 1]?.state !== "empty";
  return (
    <Dialog open={!!file} onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="max-w-3xl">
        <DialogTitle className="text-[15px] font-semibold">Add a cabinet</DialogTitle>
        <DialogDescription className="text-slate-400">
          {file?.name}
          {wav ? `: ${wav.description}, ${wav.samples.length} samples (${((1000 * wav.samples.length) / wav.rate).toFixed(1)} ms)` : ""}
          {afcb ? ": prepared cabinet (.afcb)" : ""}
        </DialogDescription>
        {error && <p className="rounded-md border border-red-500/40 bg-red-950/40 px-3 py-2 text-[13px] text-red-300">{error}</p>}
        {wav && (
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-[12px] text-slate-300">
            {wav.channels > 1 && (
              <label className="flex items-center gap-2">
                Channels
                <Select value={String(channel)} onValueChange={(v) => setChannel(Number(v))}>
                  <SelectTrigger className="h-7 w-36 bg-slate-950 text-[12px]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {stereoSupported && <SelectItem value="-1">Stereo (1 + 2)</SelectItem>}
                    {Array.from({ length: wav.channels }, (_, i) => (
                      <SelectItem key={i} value={String(i)}>
                        {i + 1}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </label>
            )}
            {(
              [
                ["doResample", "Resample to 48 kHz"],
                ["doTrim", "Trim the onset"],
                ["minPhase", "Minimum phase"],
              ] as const
            ).map(([k, label]) => (
              <label key={k} className="flex items-center gap-2" title={channel === -1 && k === "minPhase" ? "Stereo IRs keep their original relative phase." : undefined}>
                <Switch disabled={channel === -1 && k === "minPhase"} checked={channel === -1 && k === "minPhase" ? false : opts[k]} onCheckedChange={(on) => setOpts({ ...opts, [k]: on })} className="data-[state=checked]:bg-sky-500" />
                {label}
              </label>
            ))}
            <label className="flex items-center gap-2">
              Loudness
              <Select value={opts.loudness} onValueChange={(v) => setOpts({ ...opts, loudness: v as LoudnessRule })}>
                <SelectTrigger className="h-7 w-32 bg-slate-950 text-[12px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="pink-k">Matched (pink-k)</SelectItem>
                  <SelectItem value="energy">Unit energy</SelectItem>
                  <SelectItem value="peak">Unit peak</SelectItem>
                  <SelectItem value="none">As it is</SelectItem>
                </SelectContent>
              </Select>
            </label>
          </div>
        )}
        {result && (
          <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-4">
            <ol className="flex flex-col gap-1">
              {result.report.map((r) => {
                const has = stages.some((x) => x.step === r.step);
                return (
                  <li key={r.step}>
                    <button
                      type="button"
                      disabled={!has}
                      onClick={() => setStage(r.step)}
                      className={cn(
                        "w-full rounded-md border px-2 py-1.5 text-left text-[12px] leading-snug",
                        stage === r.step ? "border-sky-500/70 bg-slate-800" : "border-transparent hover:bg-slate-800/60",
                        !has && "cursor-default hover:bg-transparent"
                      )}
                    >
                      <span className="block text-slate-100">{r.step}</span>
                      <span className="block text-slate-400">{r.text}</span>
                    </button>
                  </li>
                );
              })}
            </ol>
            <div className="flex flex-col gap-2">
              {shown && <Waveform h={shown.h} fs={fsOf(shown.step)} ms={30} height={130} label={STAGE_TITLE[shown.step] ?? shown.step} />}
              <Response curves={curves} height={130} />
              <div className="flex gap-4 text-[11px] text-slate-500">
                <span className="flex items-center gap-1.5"><span className="h-0.5 w-4 bg-slate-500" />{cab?.right ? "Source L" : "Source"}</span>
                <span className="flex items-center gap-1.5"><span className="h-0.5 w-4 bg-sky-400" />{cab?.right ? "Prepared L" : "Prepared"}</span>
                {cab?.right && <span className="flex items-center gap-1.5"><span className="h-0.5 w-4 bg-amber-400" />Prepared R</span>}
              </div>
            </div>
          </div>
        )}
        {afcb && <div className="flex flex-col gap-1">
          <Waveform h={afcb.taps} ms={21.4} height={afcb.right ? 80 : 120} label={afcb.right ? "Left impulse response" : afcb.name} scalePeak={afcbPeak} />
          {afcb.right && <Waveform h={afcb.right} ms={21.4} height={80} label="Right impulse response" scalePeak={afcbPeak} curveClassName="fill-amber-400/50 stroke-amber-400" />}
        </div>}
        {cab?.right && <p className="text-[12px] text-slate-300">Stereo: L → slot {slot + 1}, R → slot {slot + 2}. Select slot {slot + 1} in the preset. Timing and relative level are preserved.</p>}
        {pairError && <p className="text-[12px] text-red-300">{pairError}</p>}
        {rightOccupied && !pairError && <label className="flex items-center gap-2 text-[12px] text-amber-300">
          <Switch checked={replaceRight} onCheckedChange={setReplaceRight} />
          Replace right-channel slot {slot + 2} ({view.cabs?.[slot + 1]?.name.trim() || "occupied"}) too
        </label>}
        {cab && (
          <div className="flex flex-wrap items-end gap-4 border-t border-slate-800 pt-3">
            <label className="flex flex-col gap-1 text-[12px] text-slate-400">
              Name (12 characters)
              <Input className="h-8 w-48 bg-slate-950" value={name} maxLength={12} onChange={(e) => setName(e.target.value)} />
            </label>
            <label className="flex flex-col gap-1 text-[12px] text-slate-400">
              Slot
              <SlotSelect list={view.cabs} value={slot} onChange={k => { setSlot(k); setReplaceRight(false); }} />
            </label>
            <div className="ml-auto flex flex-col items-end gap-1">
              <span className="text-[11px] text-slate-500">about {(transferSeconds(1040) * (cab.right ? 2 : 1)).toFixed(1)} s over USB</span>
              <Button disabled={busy || !!error || !!pairError || (rightOccupied && !replaceRight) || !cleanName(name) || view.phase === "lost"} onClick={upload}>
                <Upload />
                Upload to {cab.right ? `slots ${slot + 1}–${slot + 2}` : `slot ${slot + 1}`}
              </Button>
            </div>
          </div>
        )}
        {job && <JobBar job={job} />}
      </DialogContent>
    </Dialog>
  );
}

// ------------------------------------------------------------------ amp models
/** A capture's figures in words: ms (two decimals, one from 10 ms), samples, air. */
const msText = (samples: number) => (samples / (FS / 1000)).toFixed(samples >= FS / 100 ? 1 : 2);
const grouped = (n: number) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
const samplesText = (n: number) => `${grouped(n)} ${n === 1 ? "sample" : "samples"}`;
function airText(samples: number) {
  const mm = samples * MM_PER_SAMPLE;
  return mm >= 1000 ? `${(mm / 1000).toFixed(1)} m` : `${Math.max(1, Math.round(mm / 10))} cm`;
}

function useNamTiming(model: NamFileModel | undefined) {
  const [done, setDone] = React.useState<{ model: NamFileModel; result: NamTimingResult } | null>(null);
  React.useEffect(() => {
    if (!model) {
      setDone(null);
      return;
    }
    let worker: Worker | undefined;
    const finish = (result: NamTimingResult) => {
      worker?.terminate();
      setDone({ model, result });
    };
    try {
      worker = new NamLatencyWorker();
      worker.onmessage = ({ data }: MessageEvent<NamWorkerReply>) => {
        if (data.kind === "measure") finish(data.result);
      };
      worker.onmessageerror = () => finish({ error: "The browser could not read the measurement." });
      worker.onerror = () => finish({ error: "The capture analyzer could not run in this browser." });
      const { channels, capture } = model;
      worker.postMessage({ kind: "measure", probe: { channels, weights: capture.weights } } satisfies NamWorkerRequest);
    } catch (e) {
      finish({ error: e instanceof Error ? e.message : String(e) });
    }
    return () => worker?.terminate();
  }, [model]);
  return done && done.model === model ? done.result : null;
}

type RefitState = { progress: number } | { result: RefitResult } | { error: string };

/** The model re-fitted to answer sooner (namRefit.ts), in a worker, while `on`: its progress,
 * then its result. Each model is fitted once; turning the switch off stops a fit under way. */
function useNamRefit(model: NamFileModel | undefined, on: boolean): RefitState | null {
  const [states, setStates] = React.useState<Map<NamFileModel, RefitState>>(() => new Map());
  const state = model ? states.get(model) : undefined;
  const finished = !!state && !("progress" in state);
  React.useEffect(() => {
    if (!model || !on || finished) return;
    let worker: Worker | undefined;
    const put = (st: RefitState) => setStates((m) => new Map(m).set(model, st));
    const fail = (error: string) => {
      worker?.terminate();
      put({ error });
    };
    try {
      worker = new NamLatencyWorker();
      worker.onmessage = ({ data }: MessageEvent<NamWorkerReply>) => {
        if (data.kind === "progress") put({ progress: data.done / data.total });
        else if (data.kind === "refit") {
          worker?.terminate();
          put("error" in data ? { error: data.error } : { result: data.result });
        }
      };
      worker.onmessageerror = () => fail("The browser could not read the fit.");
      worker.onerror = () => fail("The fit could not run in this browser.");
      put({ progress: 0 });
      worker.postMessage({ kind: "refit", probe: { channels: model.channels, weights: model.capture.weights } } satisfies NamWorkerRequest);
    } catch (e) {
      fail(e instanceof Error ? e.message : String(e));
    }
    return () => worker?.terminate();
  }, [model, on, finished]);
  return on && model ? (state ?? { progress: 0 }) : null;
}

const CaptureTiming = React.memo(function CaptureTiming({ result }: { result: NamTimingResult | null }) {
  if (!result) return <p role="status" className="text-xs text-slate-400">Measuring capture response…</p>;
  if ("error" in result) return (
    <p role="status" className="text-xs text-amber-300">Capture response unavailable: {result.error} You can still upload this model.</p>
  );
  const { delay, arrival, response } = result.timing;
  const kind = delayKind(delay);
  const span = Math.min(response.length, Math.max(96, arrival + 24));
  const markers = [
    ["Delay", delay, "border-sky-400"],
    ["Arrival", arrival, "border-dashed border-slate-400"],
  ] as const;
  return (
    <section aria-label="Capture response" className="flex flex-col gap-2 text-xs text-slate-400">
      <div className="flex flex-wrap items-center justify-between gap-1">
        <h3 className="font-semibold text-slate-100">Capture response</h3>
        <span>Model only · 48 kHz</span>
      </div>
      <dl role="status" className="grid grid-cols-2 gap-3 tabular-nums">
        {markers.map(([label, n, color]) => (
          <div key={label}>
            <dt className="flex items-center gap-1.5"><span className={cn("h-2.5 border-l-2", color)} />{label}</dt>
            <dd className="flex flex-wrap items-baseline gap-x-2">
              <strong className="text-sm font-medium text-slate-100 sm:text-base">{(n / 48).toFixed(3)} ms</strong>
              <span>{samplesText(n)}</span>
            </dd>
          </div>
        ))}
      </dl>
      <div className="relative overflow-hidden rounded">
        <Waveform h={response} ms={span / 48} height={68} />
        {markers.map(([label, n, color]) => (
          <span key={label} className={cn("absolute inset-y-0 border-l-2", color)} style={{ left: `${100 * n / span}%` }} />
        ))}
      </div>
      {kind === "late" ? (
        <div role="alert" className="rounded-md border border-amber-500/40 bg-amber-950/30 px-3 py-2 leading-relaxed text-amber-200">
          <strong className="block font-semibold text-amber-300">Late capture: its sound starts {msText(delay)} ms after the note.</strong>
          A microphone in front of a speaker gives well under 1 ms. This much means the recordings it was trained on were not
          lined up: everything played through it comes that late, as if you stood {airText(delay)} from your amp.
        </div>
      ) : (
        <p className="text-slate-300">
          {kind === "mic"
            ? `Its sound starts ${msText(delay)} ms after the note, as with a microphone ${airText(delay)} from the speaker: normal for a capture.`
            : `Its sound starts ${msText(delay)} ms after the note: more than a close microphone gives (${airText(delay)} of air). Everything played through it comes that much later.`}
        </p>
      )}
      <p>Delay: how long before the capture's sound starts. Arrival: when a picked note reaches half its strength.</p>
    </section>
  );
});

/** The switch for the head re-fit and what it gave. */
function ShortenDelay({ on, onChange, state, delay, disabled }: { on: boolean; onChange: (on: boolean) => void; state: RefitState | null; delay: number | null; disabled: boolean }) {
  const result = state && "result" in state ? state.result : null;
  return (
    <section aria-label="Shorten the delay" className="flex flex-col gap-1.5 text-xs text-slate-400">
      <label className="flex items-center gap-2 text-[12px] text-slate-200">
        <Switch checked={on} onCheckedChange={onChange} disabled={disabled} className="data-[state=checked]:bg-sky-500" />
        Shorten the delay
      </label>
      {!on && (
        <p>
          Fits the capture's last step again so that it answers a few samples sooner, with any change to its sound kept {-LIMIT_DB} dB
          down. Off, the capture goes to the pedal as it is.
        </p>
      )}
      {state && "progress" in state && (
        <div role="status" className="flex flex-col gap-1">
          <div className="flex items-baseline justify-between gap-3">
            <span className="text-slate-300">Fitting…</span>
            <span className="tabular-nums">{Math.round(state.progress * 100)}%</span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-slate-800">
            <div className="h-full rounded-full bg-sky-500 transition-[width] duration-100" style={{ width: `${state.progress * 100}%` }} />
          </div>
        </div>
      )}
      {result && result.shift > 0 && (
        <p role="status" className="text-slate-300">
          Shortened by {samplesText(result.shift)} ({msText(result.shift)} ms)
          {delay !== null ? `: its sound now starts ${msText(Math.max(0, delay - result.shift))} ms after the note` : ""}. The change to its
          sound is {Math.round(-result.errorDb[result.shift])} dB below it, on test notes the fit did not see (a capture is about 20 dB from
          the amp it copies).
        </p>
      )}
      {result && result.shift === 0 && (
        <p role="status" className="text-slate-300">
          This capture cannot be shortened: one sample sooner would leave a difference only {Math.round(-result.errorDb[1])} dB below its
          sound ({-LIMIT_DB} dB is the least allowed). It goes to the pedal as it is.
        </p>
      )}
      {state && "error" in state && (
        <p role="status" className="text-amber-300">It could not be shortened: {state.error} It goes to the pedal as it is.</p>
      )}
    </section>
  );
}

export function NamUploadDialog({ file, prefer, onClose }: { file: File | null; prefer?: number; onClose: () => void }) {
  const s = getSession();
  const view = useView();
  const [info, setInfo] = React.useState<NamAnalysis | null>(null);
  const [channels, setChannels] = React.useState(8);
  const [name, setName] = React.useState("");
  const [slot, setSlot] = React.useState(0);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");
  const job = useJob("Uploading amp model");

  React.useEffect(() => {
    setInfo(null);
    if (!file) return;
    let cancelled = false;
    setError("");
    setSlot(firstEmpty(s.getView().nams, prefer));
    void file.text().then((t) => {
      if (cancelled) return;
      const a = analyseNam(t, file.name);
      setInfo(a);
      if (a.models.length) {
        setChannels(a.models[0].channels);
        setName(a.models[0].name.slice(0, 12));
      }
    }).catch((e) => {
      if (!cancelled) setError(e instanceof Error ? e.message : String(e));
    });
    return () => { cancelled = true; };
  }, [file, prefer, s]);

  const model = info?.models.find((m) => m.channels === channels);
  const timing = useNamTiming(model);
  const [shorten, setShorten] = useShortenNam();
  const refit = useNamRefit(model, shorten);
  const fitting = !!refit && "progress" in refit;
  const upload = async () => {
    if (!file || !model || !timing || fitting) return;
    const over = confirmModelOverRoom(s.getView().nams, slot);
    if (!over.go) return;
    setBusy(true);
    try {
      // shortened: the re-fitted weights, marked as such in their words (namRefit.ts)
      const r = refit && "result" in refit && refit.result.shift > 0 ? refit.result : null;
      const words = r ? markShift(modelWords({ ...model.capture, weights: r.weights }), r.shift) : modelWords(model.capture);
      const ok = await s.uploadBig("nam", slot, name.slice(0, 12), words, { overRoom: over.overRoom });
      if (ok) onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open={!!file} onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="w-[36rem] max-w-full break-words">
        <div className="space-y-1 pr-6">
          <DialogTitle className="text-[15px] font-semibold">Add an amp model</DialogTitle>
          <DialogDescription className="text-slate-400">{file?.name}</DialogDescription>
        </div>
        {info && (
          <details open={info.problems.length > 0} className="text-xs leading-relaxed text-slate-300">
            <summary className="cursor-pointer">{info.usable ? "Model details" : "File issues"}</summary>
            {info.lines.map((l, i) => (
              <span key={i} className={cn("mt-2 block", i > 0 && "pl-3", /not usable|no |cannot|refused|made for/i.test(l) && i > 0 && "text-amber-300")}>
                {l.replace(/^\s+/, "")}
              </span>
            ))}
          </details>
        )}
        {info && !info.usable && (
          <p className="text-[13px] text-amber-300">
            The pedal runs only A2-Full and A2-Lite models (NAM's standard shape, 48 kHz): this file cannot be used.
          </p>
        )}
        {error && <p className="text-[13px] text-red-300">{error}</p>}
        {info?.usable && (
          <div className="flex flex-col gap-4">
            {info.models.length > 1 && (
              <div role="radiogroup" aria-label="Model size" className="grid grid-cols-2 gap-2">
                {info.models.map((m) => (
                  <button
                    key={m.channels}
                    type="button"
                    role="radio"
                    aria-checked={channels === m.channels}
                    disabled={busy}
                    onClick={() => setChannels(m.channels)}
                    className={cn(
                      "rounded-md border px-3 py-2 text-xs font-medium",
                      channels === m.channels ? "border-sky-500 bg-slate-800" : "border-slate-700 hover:bg-slate-800/60"
                    )}
                  >
                    {m.kind}
                  </button>
                ))}
              </div>
            )}
            <CaptureTiming result={timing} />
            <ShortenDelay
              on={shorten}
              onChange={setShorten}
              state={refit}
              delay={timing && "timing" in timing ? timing.timing.delay : null}
              disabled={busy}
            />
            <div className="flex flex-wrap items-end gap-4 border-t border-slate-800 pt-3">
              <label className="flex flex-col gap-1 text-[12px] text-slate-400">
                Name on the pedal (12 characters)
                <Input className="h-8 w-48 bg-slate-950" value={name} maxLength={12} onChange={(e) => setName(e.target.value)} />
              </label>
              <label className="flex flex-col gap-1 text-[12px] text-slate-400">
                Slot
                <SlotSelect list={view.nams} value={slot} onChange={setSlot} models />
              </label>
              <div className="ml-auto flex flex-col items-end gap-1">
                {model && (
                  <span className="text-[11px] text-slate-500">
                    {model.kind}: about {transferSeconds(model.words).toFixed(model.words > 4000 ? 0 : 1)} s over USB
                  </span>
                )}
                <Button disabled={busy || !model || !timing || fitting || !name.trim() || view.phase === "lost"} onClick={upload}>
                  <Upload />
                  Upload to slot {slot + 1}
                </Button>
              </div>
            </div>
          </div>
        )}
        {job && <JobBar job={job} />}
      </DialogContent>
    </Dialog>
  );
}

// ------------------------------------------------------------------ room responses

/** A response ready to upload: its taps (for the pictures), its two sides' words, its number. */
interface RoomPrepared {
  left: Float32Array;
  right: Float32Array;
  sides: [Uint32Array, Uint32Array];
  pair: number;
  /** What preparing the file did; null for a .rir file (prepared elsewhere). */
  info: RoomInfo | null;
  channels: number;
  /** Its summary's words (roomSummary.ts), a side each, and what they say. */
  words: [Uint32Array, Uint32Array];
  summary: RoomSummary;
  /** The summary is the .rir file's own (format 2), not made here. */
  fileSummary: boolean;
}

/** The place to offer: the one asked for if it is free, else the first free one. */
function firstFreePlace(places: RoomPlace[] | null, prefer?: number) {
  const free = (r: number) => !!places?.[r] && places[r].states.every((st) => st === "empty");
  if (prefer !== undefined && free(prefer)) return prefer;
  const k = places?.findIndex((x) => x.states.every((st) => st === "empty")) ?? -1;
  return k >= 0 ? k : prefer ?? 0;
}

export function RoomUploadDialog({ file, prefer, onClose }: { file: File | null; prefer?: number; onClose: () => void }) {
  const s = getSession();
  const view = useView();
  const [prep, setPrep] = React.useState<RoomPrepared | null>(null);
  const [error, setError] = React.useState("");
  const [name, setName] = React.useState("");
  const [place, setPlace] = React.useState(0);
  const [busy, setBusy] = React.useState(false);
  const job = useJob("Uploading room IR");

  React.useEffect(() => {
    if (!file) return;
    setPrep(null);
    setError("");
    setName(cleanName(fileStem(file.name)));
    setPlace(firstFreePlace(s.getView().rooms, prefer));
    let live = true;
    // (the resampling takes a moment: after the dialog has shown)
    const timer = setTimeout(async () => {
      try {
        const buf = await file.arrayBuffer();
        let p: RoomPrepared;
        if (/\.rir$/i.test(file.name)) {
          const r = roomRead(buf);
          const left = sideTaps(r.left);
          const right = sideTaps(r.right);
          // a format 2 file's summaries as they are (checked: magic and format, side, count);
          // a format 1 file's, or one that does not pass, made here as for a WAV
          const own = decodeSummary(...r.summaries);
          const words = own ? r.summaries : summaryWords(left, right, null);
          p = { left, right, sides: [r.left, r.right], pair: r.pair, info: null, channels: 2, words, summary: own ?? decodeSummary(...words)!, fileSummary: !!own };
          if (live && r.name.trim()) setName(cleanName(r.name));
        } else {
          const a = readAudio(buf);
          const f = fromAudio(a, file.name);
          const x = level(f.left, f.right, f.info);
          const words = summaryWords(x.left, x.right, x.info);
          p = { left: x.left, right: x.right, sides: responseSides(x), pair: x.pair, info: x.info, channels: a.channels, words, summary: decodeSummary(...words)!, fileSummary: false };
        }
        if (live) setPrep(p);
      } catch (e) {
        if (live) setError(e instanceof Error ? e.message : String(e));
      }
    }, 30);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [file, prefer, s]);

  const curves = React.useMemo(
    () =>
      prep
        ? [
            { db: responseDb(prep.left, 1, ROOM_FS), className: "stroke-sky-400" },
            { db: responseDb(prep.right, 1, ROOM_FS), className: "stroke-cyan-300/70" },
          ]
        : [],
    [prep]
  );
  const there = view.rooms?.[place];
  const conflicts = view.nams ? roomPutConflicts(s.schema, view.nams, place) : [];
  const upload = async () => {
    if (!prep) return;
    let replace = false;
    if (conflicts.length) {
      const what = conflicts.map((x) => `slot ${x.slot + 1} (${SIDE_NAMES[x.side]} side) ${x.state === "ok" ? `the amp model "${x.name}"` : `a record that is ${x.state}`}`);
      if (!confirm(`Place ${place + 1} uses model slots that hold ${what.join(" and ")}. The response takes their place: presets that use those models no longer find them. Put it there?`)) return;
      replace = true;
    }
    setBusy(true);
    // the summary behind the taps where the pedal takes it (not the Room's first image): any
    // browser then shows the response at once
    const sides = summaryFits(s.schema) ? prep.sides.map((w, i) => withSummary(w, prep.words[i])) : prep.sides;
    const ok = await s.uploadRoom(place, cleanName(name), sides[0], sides[1], replace);
    setBusy(false);
    if (ok) {
      rememberSummary(prep.pair, prep.summary);
      onClose();
    }
  };
  const fade = prep ? fadeStart(prep.summary) : undefined;
  return (
    <Dialog open={!!file} onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="max-w-3xl">
        <DialogTitle className="text-[15px] font-semibold">Add a room IR</DialogTitle>
        <DialogDescription className="text-slate-400">
          {file?.name}
          {prep?.info ? `: ${prep.info.format}, ${prep.info.seconds} s` : ""}
          {prep && !prep.info ? `: a prepared response (.rir), sent as it is${prep.fileSummary ? ", with its own summary" : ""}` : ""}
        </DialogDescription>
        {error && <p className="rounded-md border border-red-500/40 bg-red-950/40 px-3 py-2 text-[13px] text-red-300">{error}</p>}
        {!prep && !error && file && <p className="text-[13px] text-slate-400">Preparing the response...</p>}
        {prep && (
          <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-4">
            <div className="flex flex-col gap-2 text-[12px] leading-snug text-slate-300">
              <span className="text-slate-100">{summaryText(prep.summary)}.</span>
              {prepLines(prep.summary).map((l, i) => (
                <span key={i} className="text-slate-400">
                  {l}
                </span>
              ))}
            </div>
            <div className="flex flex-col gap-2">
              <Decay
                curves={[
                  { db: prep.summary.env[0], className: "stroke-sky-400" },
                  { db: prep.summary.env[1], className: "stroke-cyan-300/70" },
                ]}
                hop={prep.summary.hop}
                seconds={prep.summary.seconds}
                mark={fade}
                height={120}
                label="Level over time"
              />
              <Waveform h={prep.left} fs={ROOM_FS} height={70} label="Left" />
              <Waveform h={prep.right} fs={ROOM_FS} height={70} label="Right" />
              <Response curves={curves} height={110} />
              <div className="flex gap-4 text-[11px] text-slate-500">
                <span className="flex items-center gap-1.5"><span className="h-0.5 w-4 bg-sky-400" />Left</span>
                <span className="flex items-center gap-1.5"><span className="h-0.5 w-4 bg-cyan-300/70" />Right</span>
              </div>
            </div>
          </div>
        )}
        {prep && (
          <div className="flex flex-wrap items-end gap-4 border-t border-slate-800 pt-3">
            <label className="flex flex-col gap-1 text-[12px] text-slate-400">
              Name on the pedal (12 characters)
              <Input className="h-8 w-48 bg-slate-950" value={name} maxLength={12} onChange={(e) => setName(e.target.value)} />
            </label>
            <label className="flex flex-col gap-1 text-[12px] text-slate-400">
              Place
              <Select value={String(place)} onValueChange={(v) => setPlace(Number(v))}>
                <SelectTrigger className="h-8 w-60 bg-slate-950 text-[13px]" aria-label="Place">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="max-h-80">
                  {(view.rooms ?? []).map((x) => (
                    <SelectItem key={x.place} value={String(x.place)}>
                      {`${x.place + 1}  ${placeText(x)}${x.states.every((st) => st === "empty") ? "" : " (replaced)"}`}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </label>
            <div className="ml-auto flex flex-col items-end gap-1">
              <span className="text-[11px] text-slate-500">about {(2 * transferSeconds(SIDE_WORDS)).toFixed(0)} s over USB</span>
              <Button disabled={busy || !cleanName(name) || view.phase === "lost" || !there} onClick={upload}>
                <Upload />
                Upload to place {place + 1}
              </Button>
            </div>
          </div>
        )}
        {job && <JobBar job={job} />}
      </DialogContent>
    </Dialog>
  );
}
