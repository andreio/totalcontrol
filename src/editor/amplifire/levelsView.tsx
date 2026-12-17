// "Match levels" (src/amplifire/levelRun.ts, levels.ts): which presets, which are leads and how far
// above the rest, then each preset in turn while he plays (the input against the first preset's,
// what is still needed), the questions when something is off, the result with each preset's
// level before and after, applying it and undoing the last applied match.

import React from "react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { CLAIM } from "@/amplifire/levels";
import { switchLayout } from "@/amplifire/settings";
import { LevelRun, RUN_DEFAULTS, lastApplied, spoilersNow, undoLast, type RunStep } from "@/amplifire/levelRun";
import { getSession, useView } from "./store";


/** What he chose last (kept while the page is open: a run again starts from it). */
interface Choice {
  chosen: Set<number>;
  leads: Set<number>;
  offset: string;
  reference: number | null;
}
const lastChoice = new WeakMap<object, Choice>();

const signed = (x: number) => `${x > 0 ? "+" : ""}${x.toFixed(1)}`;

const IDLE: RunStep = { kind: "idle" };
const noSubscribe = () => () => {};
const idle = () => IDLE;

function useStep(run: LevelRun | null): RunStep {
  return React.useSyncExternalStore(run?.subscribe ?? noSubscribe, run?.getStep ?? idle);
}

export function MatchLevelsButton() {
  const view = useView();
  const [open, setOpen] = React.useState(false);
  return (
    <>
      <Button size="sm" variant="secondary" disabled={view.phase !== "connected" || !getSession().schema.param("out.level")} onClick={() => setOpen(true)}>
        Match levels
      </Button>
      <MatchLevelsDialog open={open} onClose={() => setOpen(false)} />
    </>
  );
}

function MatchLevelsDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [run, setRun] = React.useState<LevelRun | null>(null);
  const step = useStep(run);
  const busy = ["loading", "listening", "ask", "restoring", "applying"].includes(step.kind);
  React.useEffect(() => {
    if (!open) setRun(null);
  }, [open]);
  // the pane left while a match runs: it stops (what was on screen put back)
  React.useEffect(() => () => run?.stop(), [run]);
  return (
    <Dialog open={open} onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="max-w-2xl" hideClose={busy} onEscapeKeyDown={(e) => busy && e.preventDefault()} onPointerDownOutside={(e) => busy && e.preventDefault()}>
        <DialogTitle className="text-[15px] font-semibold">Match levels</DialogTitle>
        {!run ? (
          <Choose onStart={setRun} />
        ) : step.kind === "done" || step.kind === "applying" || step.kind === "applied" ? (
          <Result run={run} step={step} onAgain={() => setRun(null)} onClose={onClose} />
        ) : step.kind === "stopped" ? (
          <>
            <DialogDescription className="text-slate-300">{step.why}</DialogDescription>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setRun(null)}>
                Start again
              </Button>
              <Button onClick={onClose}>Close</Button>
            </div>
          </>
        ) : (
          <Measuring run={run} step={step} />
        )}
      </DialogContent>
    </Dialog>
  );
}

// ------------------------------------------------------------------ which presets

function Choose({ onStart }: { onStart: (run: LevelRun) => void }) {
  const s = getSession();
  const view = useView();
  const list = view.presets ?? [];
  const stored = list.map((x, k) => (x.state === "ok" ? k : -1)).filter((k) => k >= 0);
  // the pedal's banks: ten presets each on a 12, four on a 6, three on a 3 (settings.ts), named as its screen names them
  const BANK = switchLayout(view.versions?.model, view.hello?.firmware).bank;
  const bankOf = (k: number) => Math.floor(k / BANK);
  const banks = [...new Set(stored.map(bankOf))];
  const was = lastChoice.get(s);
  const [chosen, setChosen] = React.useState<Set<number>>(() => {
    if (was) return was.chosen;
    const b = bankOf(view.preset);
    return new Set(stored.filter((k) => bankOf(k) === b).length ? stored.filter((k) => bankOf(k) === b) : stored);
  });
  const [leads, setLeads] = React.useState<Set<number>>(was?.leads ?? new Set());
  const [offset, setOffset] = React.useState(was?.offset ?? String(RUN_DEFAULTS.offset));
  const [reference, setReference] = React.useState<number | null>(was?.reference ?? null);
  React.useEffect(() => void lastChoice.set(s, { chosen, leads, offset, reference }), [s, chosen, leads, offset, reference]);
  const [undoing, setUndoing] = React.useState<string | null>(null);
  const last = lastApplied(s);
  const toggle = (set: Set<number>, k: number, on: boolean) => {
    const next = new Set(set);
    if (on) next.add(k);
    else next.delete(k);
    return next;
  };
  const picked = stored.filter((k) => chosen.has(k));
  const off = Number(offset);
  const okOffset = offset.trim() !== "" && Number.isFinite(off) && off >= 0 && off <= 12;
  const spoilers = spoilersNow(s);
  const name = (k: number) => list[k]?.name.trim() || "(no name)";
  const start = () => {
    const run = new LevelRun(s, {
      presets: picked,
      leads: picked.filter((k) => leads.has(k)),
      offset: off,
      reference: reference !== null && chosen.has(reference) ? reference : null,
    });
    onStart(run);
    void run.start();
  };
  const undo = async () => {
    setUndoing("Putting back the old levels...");
    const r = await undoLast(s, (done, total) => setUndoing(`Putting back the old levels: ${done} of ${total}`));
    setUndoing(null);
    if (r) s.notify(r.notes.length ? "error" : "info", [`The old levels of ${r.undone.length} preset${r.undone.length === 1 ? "" : "s"} are stored again.`, ...r.notes].join(" "));
  };
  return (
    <>
      <DialogDescription className="text-slate-400">
        Play a few seconds on each preset, as you normally play: chords and single notes. The editor measures how loud each comes out and works out its level.
        Nothing is stored until you apply it.
      </DialogDescription>
      <div className="flex flex-wrap items-center gap-2 text-[12px] text-slate-300">
        <span className="text-slate-400">Presets</span>
        <Select value="" onValueChange={(v) => setChosen(new Set(stored.filter((k) => bankOf(k) === Number(v))))}>
          <SelectTrigger className="h-7 w-28 bg-slate-950 text-[12px]">
            <SelectValue placeholder="A bank" />
          </SelectTrigger>
          <SelectContent>
            {banks.map((b) => (
              <SelectItem key={b} value={String(b)}>
                Bank {String(b).padStart(2, "0")} ({b * BANK + 1} to {Math.min(list.length, b * BANK + BANK)})
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button size="sm" variant="secondary" onClick={() => setChosen(new Set(stored))}>
          All stored
        </Button>
        <Button size="sm" variant="secondary" onClick={() => setChosen(new Set())}>
          None
        </Button>
        <span className="ml-auto tabular-nums text-slate-400">{picked.length} chosen</span>
      </div>
      <ul className="flex max-h-[300px] flex-col gap-0.5 overflow-y-auto rounded-md border border-slate-800 p-1 pr-2">
        {stored.map((k) => (
          <li key={k} className={cn("flex h-7 items-center gap-2 rounded-md pl-2 pr-1 text-[13px]", chosen.has(k) ? "text-slate-100" : "text-slate-500")}>
            <label className="flex min-w-0 flex-1 items-center gap-2">
              <input type="checkbox" className="accent-sky-500" checked={chosen.has(k)} onChange={(e) => setChosen(toggle(chosen, k, e.target.checked))} />
              <span className="w-7 shrink-0 text-right tabular-nums text-slate-500">{k + 1}</span>
              <span className="truncate">{name(k)}</span>
            </label>
            <label className={cn("flex items-center gap-1.5 text-[12px]", chosen.has(k) ? "text-slate-300" : "invisible")}>
              <input type="checkbox" className="accent-sky-500" checked={leads.has(k)} onChange={(e) => setLeads(toggle(leads, k, e.target.checked))} />
              Lead
            </label>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap items-end gap-4 text-[12px] text-slate-400">
        <label className="flex flex-col gap-1">
          Leads above the rest (dB)
          <Input className="h-8 w-20 bg-slate-950" inputMode="decimal" value={offset} onChange={(e) => setOffset(e.target.value)} />
        </label>
        <label className="flex flex-col gap-1">
          Match to
          <Select value={reference === null ? "median" : String(reference)} onValueChange={(v) => setReference(v === "median" ? null : Number(v))}>
            <SelectTrigger className="h-8 w-64 bg-slate-950 text-[12px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="median">The middle of those that are not leads</SelectItem>
              {picked.map((k) => (
                <SelectItem key={k} value={String(k)}>
                  Preset {k + 1} {name(k)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </label>
      </div>
      {(spoilers.length > 0 || view.currentEmpty || view.flags.has("edited")) && (
        <div className="flex flex-col gap-1 rounded-md border border-amber-500/40 bg-amber-950/20 px-3 py-2 text-[12px] text-amber-200">
          {spoilers.map((x) => (
            <span key={x}>{x}: nothing comes out to measure.</span>
          ))}
          {view.currentEmpty ? (
            <span>
              Slot {view.preset + 1} is empty: what is on screen is not stored. The pedal does not load an empty slot, so after the match it is put back on
              another preset, not stored there.
            </span>
          ) : (
            view.flags.has("edited") && <span>Preset {view.preset + 1} has changes that are not stored: they are put back after the match.</span>
          )}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2 border-t border-slate-800 pt-3">
        {last && (
          <Button variant="secondary" disabled={!!undoing || view.phase !== "connected"} onClick={undo}>
            Undo the last match ({last.rows.length} preset{last.rows.length === 1 ? "" : "s"})
          </Button>
        )}
        {undoing && <span className="text-[12px] text-slate-400">{undoing}</span>}
        <Button className="ml-auto" disabled={!picked.length || !okOffset || !!undoing || view.phase !== "connected"} onClick={start}>
          Start ({picked.length} preset{picked.length === 1 ? "" : "s"})
        </Button>
      </div>
    </>
  );
}

// ------------------------------------------------------------------ while he plays

/** The input's level now against the first preset's: the band he should stay in. */
function InputZone({ now, ref0, tolerance }: { now: number | null; ref0: number | null; tolerance: number }) {
  const LO = -48;
  const at = (db: number) => `${Math.min(100, Math.max(0, ((db - LO) / -LO) * 100))}%`;
  const inZone = now !== null && ref0 !== null && Math.abs(now - ref0) <= tolerance;
  return (
    <div className="flex flex-col gap-1">
      <div className="relative h-3 overflow-hidden rounded-full bg-slate-800">
        {ref0 !== null && (
          <div className="absolute inset-y-0 border-x border-sky-400/70 bg-sky-500/20" style={{ left: at(ref0 - tolerance), right: `calc(100% - ${at(ref0 + tolerance)})` }} />
        )}
        {now !== null && (
          <div
            className={cn("absolute inset-y-0 left-0 rounded-full transition-[width] duration-75", ref0 === null || inZone ? "bg-sky-500/80" : "bg-amber-400/80")}
            style={{ width: at(now) }}
          />
        )}
      </div>
      <div className="flex justify-between text-[11px] tabular-nums text-slate-500">
        <span>{LO} dB</span>
        <span>input</span>
        <span>0 dB</span>
      </div>
    </div>
  );
}

function Measuring({ run, step }: { run: LevelRun; step: RunStep }) {
  const view = useView();
  const i = "i" in step ? step.i : run.opts.presets.length - 1;
  const k = run.opts.presets[i];
  const name = view.presets?.[k]?.name.trim() || "(no name)";
  const take = step.kind === "listening" || step.kind === "ask" ? step.take : null;
  const ref0 = run.reference;
  const sound = take ? Math.min(take.sound, run.opts.needSound) : 0;
  const playedOff = take?.input !== null && take?.input !== undefined && ref0 !== null ? take.input - ref0 : null;
  return (
    <>
      <DialogDescription className="text-slate-400">
        Preset {i + 1} of {run.opts.presets.length}
        {step.kind === "restoring" ? "" : `: ${k + 1} ${name}${run.opts.leads.includes(k) ? " (lead)" : ""}`}
      </DialogDescription>
      {step.kind === "restoring" ? (
        <p className="text-slate-300">Putting back what was on screen before the match...</p>
      ) : step.kind === "ask" ? (
        <div className="flex flex-col gap-3">
          <p className="rounded-md border border-amber-500/40 bg-amber-950/20 px-3 py-2 text-amber-200">{step.text}</p>
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="secondary" onClick={() => run.reply("stop")}>
              Stop
            </Button>
            <Button variant="secondary" onClick={() => run.reply("skip")}>
              Skip this preset
            </Button>
            {(step.why === "input" || step.why === "clipped") && (
              <Button variant="secondary" onClick={() => run.reply("take")}>
                Take it as it is
              </Button>
            )}
            <Button onClick={() => run.reply("again")}>{step.why === "none" ? "Wait on" : "Play it again"}</Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          <p className="text-[14px] text-slate-100">
            {step.kind === "loading"
              ? "Loading..."
              : step.kind === "listening" && step.settling
                ? "Loaded: listening in a moment..."
                : "Play: chords and single notes, as you normally play."}
          </p>
          <InputZone now={take?.inputNow ?? null} ref0={ref0} tolerance={run.opts.inputTolerance} />
          <p className="text-[12px] text-slate-400">
            {ref0 === null
              ? "The first preset sets how hard to play: play the rest the same."
              : playedOff === null
                ? "Stay in the band: as hard as on the first preset."
                : Math.abs(playedOff) <= run.opts.inputTolerance
                  ? "As hard as on the first preset."
                  : `${Math.abs(playedOff).toFixed(1)} dB ${playedOff > 0 ? "harder" : "softer"} than on the first preset.`}
          </p>
          <div className="flex flex-col gap-1">
            <div className="flex justify-between text-[12px] tabular-nums text-slate-400">
              <span>Sound heard</span>
              <span>
                {sound.toFixed(1)} of {run.opts.needSound} s
              </span>
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-slate-800">
              <div className="h-full rounded-full bg-sky-500 transition-[width] duration-100" style={{ width: `${(sound / run.opts.needSound) * 100}%` }} />
            </div>
          </div>
          {(take?.clipped || (step.kind === "listening" && step.restarted) || run.notes.length > 0) && (
            <div className="flex flex-col gap-1 rounded-md border border-amber-500/40 bg-amber-950/20 px-3 py-2 text-[12px] text-amber-200">
              {take?.clipped && <span>The output reaches full scale: this preset reads too quiet.</span>}
              {step.kind === "listening" && step.restarted && <span>{step.restarted}</span>}
              {run.notes.map((x) => (
                <span key={x}>{x}</span>
              ))}
            </div>
          )}
          <div className="flex justify-end gap-2 border-t border-slate-800 pt-3">
            <Button variant="secondary" onClick={() => run.stop()}>
              Stop
            </Button>
            <Button variant="secondary" disabled={step.kind !== "listening"} onClick={() => run.skip()}>
              Skip this preset
            </Button>
          </div>
        </div>
      )}
    </>
  );
}

// ------------------------------------------------------------------ the result

function Result({ run, step, onAgain, onClose }: { run: LevelRun; step: RunStep; onAgain: () => void; onClose: () => void }) {
  const s = getSession();
  const lvl = s.schema.param("out.level")!;
  const db = (raw: number) => `${(raw * lvl.step).toFixed(1)} dB`;
  if (step.kind === "applying") {
    const share = step.total ? step.done / step.total : 0;
    return (
      <div className="flex flex-col gap-1">
        <div className="flex justify-between text-[12px] tabular-nums text-slate-300">
          <span>Storing the levels</span>
          <span>
            {step.done} of {step.total}
          </span>
        </div>
        <div className="h-1.5 overflow-hidden rounded-full bg-slate-800">
          <div className="h-full rounded-full bg-sky-500 transition-[width] duration-100" style={{ width: `${share * 100}%` }} />
        </div>
      </div>
    );
  }
  if (step.kind === "applied") {
    return (
      <>
        <DialogDescription className="text-slate-300">
          {step.rows.length
            ? `The levels of ${step.rows.length} preset${step.rows.length === 1 ? " are" : "s are"} stored. What was on screen before is back. Undo the last match puts back the old levels.`
            : "No level needed to change: nothing was stored."}
        </DialogDescription>
        {step.notes.length > 0 && (
          <div className="flex flex-col gap-1 rounded-md border border-amber-500/40 bg-amber-950/20 px-3 py-2 text-[12px] text-amber-200">
            {step.notes.map((x) => (
              <span key={x}>{x}</span>
            ))}
          </div>
        )}
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onAgain}>
            Another match
          </Button>
          <Button onClick={onClose}>Close</Button>
        </div>
      </>
    );
  }
  if (step.kind !== "done") return null;
  const d = step;
  const changing = d.plan.filter((r) => r.after !== r.before).length;
  const targetText =
    run.opts.reference !== null && d.plan.some((r) => r.preset === run.opts.reference)
      ? `Matched to preset ${run.opts.reference + 1}`
      : "Matched to the middle of those that are not leads";
  return (
    <>
      <DialogDescription className="text-slate-400">
        {targetText}
        {d.plan.some((r) => r.lead) ? `; leads ${run.opts.offset} dB above` : ""}. Measured: how much louder (+) or quieter (-) each came out than it
        should. {CLAIM}
      </DialogDescription>
      {d.plan.length === 0 ? (
        <p className="text-slate-300">No preset was measured.</p>
      ) : (
        <div className="max-h-[340px] overflow-y-auto rounded-md border border-slate-800">
          <table className="w-full text-[12px]">
            <thead className="sticky top-0 bg-slate-900 text-left text-slate-400">
              <tr>
                <th className="px-2 py-1.5 font-normal">Preset</th>
                <th className="px-2 py-1.5 text-right font-normal">Measured</th>
                <th className="px-2 py-1.5 text-right font-normal">Level now</th>
                <th className="px-2 py-1.5 text-right font-normal">After</th>
                <th className="px-2 py-1.5 font-normal" />
              </tr>
            </thead>
            <tbody>
              {d.plan.map((r) => {
                const res = d.results.find((x) => x.preset === r.preset);
                const off = r.measured - (d.target + (r.lead ? run.opts.offset : 0));
                const notes = [
                  ...(r.short ? [`${Math.abs(r.short).toFixed(1)} dB short: the level's range ends at ${db(r.short > 0 ? lvl.max : lvl.min)}`] : []),
                  ...(res?.notes ?? []),
                ];
                return (
                  <tr key={r.preset} className="border-t border-slate-800 align-top">
                    <td className="px-2 py-1.5">
                      <span className="tabular-nums text-slate-500">{r.preset + 1}</span> <span className="text-slate-100">{r.name || "(no name)"}</span>
                      {r.lead && <span className="ml-1.5 text-slate-400">lead</span>}
                    </td>
                    <td className="px-2 py-1.5 text-right tabular-nums text-slate-300">{signed(off)} dB</td>
                    <td className="px-2 py-1.5 text-right tabular-nums text-slate-300">{db(r.before)}</td>
                    <td className={cn("px-2 py-1.5 text-right tabular-nums", r.after !== r.before ? "text-slate-100" : "text-slate-500")}>{db(r.after)}</td>
                    <td className={cn("px-2 py-1.5", notes.length ? "text-amber-200" : "")}>{notes.join(" ")}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {d.notes.filter((x) => x !== CLAIM).length > 0 && (
        <div className="flex flex-col gap-1 rounded-md border border-amber-500/40 bg-amber-950/20 px-3 py-2 text-[12px] text-amber-200">
          {d.notes
            .filter((x) => x !== CLAIM)
            .map((x) => (
              <span key={x}>{x}</span>
            ))}
        </div>
      )}
      <div className="flex flex-wrap justify-end gap-2 border-t border-slate-800 pt-3">
        <Button variant="secondary" onClick={onClose}>
          Close: store nothing
        </Button>
        <Button disabled={!changing || s.getView().phase !== "connected"} onClick={() => void run.apply()}>
          Apply: store {changing} level{changing === 1 ? "" : "s"}
        </Button>
      </div>
    </>
  );
}
