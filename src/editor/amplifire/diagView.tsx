// What the pedal is doing inside: levels and clipping, the processing load before and after
// the amp model against its limits, the amp DSP's own load and late frames, the quality the
// blocks run at, the warnings, the link, the store on the flash. From the meters and, for
// the main program, its diagnostics table (src/amplifire/diag.ts, after tools/afdiag.py).

import React from "react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { FRAME_CYCLES, WARNINGS } from "@/amplifire/diag";
import { accountBlocks, keptBits, keptOff } from "@/amplifire/account";
import { formatValue, paramLabel } from "@/amplifire/schema";
import { getMarks, getSession, useDiag, useEditable, useMeters, useValues, useView } from "./store";
import { diagSettings } from "@/amplifire/limits";
import { storeChip, storeChipParts } from "@/amplifire/hardware";
import { QUALITY_HELP, runningText } from "./running";

const fmt = (n: number) => n.toLocaleString("en-US");
const dbfs = (x: number) => (x > 0 ? `${(20 * Math.log10(x)).toFixed(1)} dBFS` : "silence");

function Card({ title, children, className }: { title: string; children: React.ReactNode; className?: string }) {
  return (
    <section className={cn("flex flex-col gap-3 rounded-xl border border-slate-800 bg-slate-900 p-4", className)}>
      <h3 className="text-[14px] font-semibold text-slate-100">{title}</h3>
      {children}
    </section>
  );
}

function Gauge({ label, used, limit, worst, note }: { label: string; used: number; limit: number; worst?: number; note?: string }) {
  const share = Math.min(1, used / limit);
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-baseline justify-between text-[12px]">
        <span className="text-slate-300">{label}</span>
        <span className="tabular-nums text-slate-400">
          {fmt(used)} of {fmt(limit)} cycles{worst !== undefined ? `, worst ${fmt(worst)}` : ""}
        </span>
      </div>
      <div className="relative h-2.5 overflow-hidden rounded-full bg-slate-800">
        <div className={cn("absolute inset-y-0 left-0 rounded-full", share > 0.9 ? "bg-amber-400" : "bg-sky-500")} style={{ width: `${share * 100}%` }} />
        {worst !== undefined && <div className="absolute inset-y-0 w-0.5 bg-slate-100" style={{ left: `${Math.min(1, worst / limit) * 100}%` }} />}
      </div>
      {note && <span className="text-[11px] text-slate-500">{note}</span>}
    </div>
  );
}

function Levels() {
  const m = useMeters();
  const rows: [string, number][] = m
    ? [
        ["Input, headroom path", m.inLo],
        ["Input, low-noise path", m.inHi],
        ["Output left", m.outL],
        ["Output right", m.outR],
      ]
    : [];
  return (
    <Card title="Levels">
      {!m && <p className="text-[12px] text-slate-500">No meters yet.</p>}
      {rows.map(([label, v]) => {
        const share = v > 0 ? Math.max(0, Math.min(1, (20 * Math.log10(v) + 60) / 60)) : 0;
        return (
          <div key={label} className="grid grid-cols-[150px_1fr_80px] items-center gap-3 text-[12px]">
            <span className="text-slate-400">{label}</span>
            <div className="h-2 overflow-hidden rounded-full bg-slate-800">
              <div className="h-full rounded-full bg-gradient-to-r from-emerald-500 via-emerald-400 to-amber-300 transition-[width] duration-75" style={{ width: `${share * 100}%` }} />
            </div>
            <span className="text-right tabular-nums text-slate-300">{dbfs(v)}</span>
          </div>
        );
      })}
      {m && (
        <p className={cn("text-[12px]", m.clip.length ? "text-red-300" : "text-slate-500")}>
          {m.clip.length ? `Clipped since the last look: ${m.clip.join("; ")}.` : "Nothing clipped since the last look."}
        </p>
      )}
    </Card>
  );
}

/** Every quality setting: what is set and what its block runs now. */
function Quality() {
  const s = getSession();
  const marks = getMarks();
  const values = useValues();
  const diag = useDiag();
  const words = useMeters()?.words ?? {};
  const quality = marks.quality(s.schema.blocks);
  const load = diag?.load;
  return (
    <Card title="Quality">
      <p className="text-[12px] leading-snug text-slate-500">{QUALITY_HELP}</p>
      <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1.5 text-[12px]">
        {quality.map((p) => {
          const r = marks.running(p, words);
          return (
            <React.Fragment key={p.key}>
              <dt className="text-slate-400">{paramLabel(s.schema, p)}</dt>
              <dd className={cn("text-right", r?.short ? "text-amber-300" : "text-slate-200")}>
                {formatValue(p, values[p.index])}
                {r && `, ${runningText(p, r)}`}
              </dd>
            </React.Fragment>
          );
        })}
        {/* a firmware from before the blocks reported their levels says this much of the drive */}
        {load?.driveOs !== undefined && !quality.some((p) => marks.running(p, words)) && (
          <>
            <dt className="text-slate-400">The drive's oversampling, running</dt>
            <dd className="text-right text-slate-200">
              {load.driveOs}x, {load.driveOver ? "its model does not fit even without" : `up to ${load.driveMaxOs}x would fit`}
            </dd>
          </>
        )}
        {[...(() => {
          const bits = keptBits(words, load, accountBlocks(s.schema).length);
          return keptOff(bits.held, bits.out, accountBlocks(s.schema));
        })()].map(([id, why]) => (
          <React.Fragment key={id}>
            <dt className="text-amber-300">{s.schema.block(id)?.name ?? id}</dt>
            <dd className="text-right text-amber-300">{why === "put out" ? "put out by the load account" : "kept off by the load account: no room"}</dd>
          </React.Fragment>
        ))}
      </dl>
    </Card>
  );
}

function Load() {
  const diag = useDiag();
  const m = useMeters();
  const editable = useEditable();
  const load = diag?.load;
  const dsp2 = diag?.dsp2;
  return (
    <Card title="Processing load" className="col-span-2">
      {load ? (
        <div className="grid grid-cols-2 gap-x-8 gap-y-4">
          <Gauge
            label="DSP 1 before the amp model"
            used={load.pre}
            worst={load.preWorst}
            limit={load.limPre}
            note={load.freePre !== undefined ? `${fmt(load.freePre)} instructions free by the account (of ${fmt(load.roomPre ?? 0)})` : undefined}
          />
          <Gauge
            label="DSP 1, the whole frame"
            used={load.cost}
            worst={load.costMax}
            limit={load.limFrame}
            note={`after the model ${fmt(load.post)} cycles (worst ${fmt(load.postWorst)})${load.freePost !== undefined ? `; ${fmt(load.freePost)} instructions free after it (of ${fmt(load.roomPost ?? 0)})` : ""}`}
          />
          {dsp2?.cycles !== undefined && (
            <Gauge
              label="DSP 2, the amp model"
              used={dsp2.cycles}
              worst={dsp2.cyclesMost}
              limit={FRAME_CYCLES}
              note={`${dsp2.program ?? ""}${dsp2.channels ? `, ${dsp2.channels}-channel kernel` : ""}; results late ${dsp2.resultsLate ?? 0}, frames dropped ${dsp2.framesDropped ?? 0}`}
            />
          )}
          {diagSettings(getSession().schema)?.load !== undefined && diagSettings(getSession().schema)!.load >= 0 && (
            <div className="col-span-2 flex items-center gap-3">
              <Button size="sm" variant="secondary" disabled={!editable} onClick={() => void getSession().clearWorst()}>
                Clear the worst figures
              </Button>
              <span className="text-[11px] leading-snug text-slate-500">
                As the action of the pedal's Load page: the worst figures start again from now. The pedal's display may show its Load page for a moment.
              </span>
            </div>
          )}
          {dsp2 && (
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 self-start text-[12px]">
              <dt className="text-slate-500">The link to DSP 2</dt>
              <dd className="text-slate-200">{dsp2.link}</dd>
              <dt className="text-slate-500">The amp plays</dt>
              <dd className="text-slate-200">{dsp2.amp}</dd>
              <dt className="text-slate-500">DSP 2 came up</dt>
              <dd className="text-slate-200">
                {dsp2.ups} {dsp2.ups === 1 ? "time" : "times"}; words late from DSP 1: {fmt(dsp2.late)}
              </dd>
            </dl>
          )}
        </div>
      ) : m ? (
        <div className="grid grid-cols-2 gap-x-8 gap-y-4">
          <Gauge label="DSP 1, the whole frame" used={m.cost} worst={m.costMax} limit={getSession().getTableLimits()?.limFrame ?? FRAME_CYCLES} />
          {m.mainProgram && <Gauge label="DSP 2, the amp model (most in a frame)" used={m.dsp2Cycles} limit={FRAME_CYCLES} />}
          <p className="col-span-2 text-[12px] text-slate-500">
            {diag?.table === false
              ? "This firmware has no diagnostics table (it is not the main program): the split before and after the model is not known."
              : "Reading the diagnostics table..."}
          </p>
        </div>
      ) : null}
    </Card>
  );
}

function Warnings() {
  const s = getSession();
  const m = useMeters();
  const editable = useEditable();
  const since = s.getSinceConnect();
  // the pedal's list: all fifteen where the table's word was read (word 11 carries twelve)
  const kept = s.getPedalWarnings()?.latched;
  const listed = m ? WARNINGS.filter((_, i) => ((((m.warningBits & 0xfff) | ((kept ?? 0) & ~0xfff)) >>> i) & 1) === 1) : [];
  const canClear = !!diagSettings(s.schema);
  const counts: [string, string | null][] = [
    ["Samples that reached the amp DSP late", since.late === null ? null : fmt(since.late)],
    ["The amp DSP's results late and frames dropped", since.ampLate === null ? null : fmt(since.ampLate)],
    ["Times the amp DSP was lost and came back", since.lost === null ? null : fmt(since.lost)],
    ["Meter reads with an output clipped", fmt(since.clips)],
  ];
  return (
    <Card title="Warnings">
      {m?.mainProgram ? (
        <>
          <p className="text-[12px] leading-snug text-slate-500">As the pedal keeps them: a condition while it holds, an event for 10 s after the last one.</p>
          {listed.length ? (
            <ul className="flex flex-col gap-1 text-[12px] text-amber-300">
              {listed.map((w) => (
                <li key={w}>{w}</li>
              ))}
            </ul>
          ) : (
            <p className="text-[12px] text-slate-400">None.</p>
          )}
          {canClear && (
            <div className="flex flex-col gap-1">
              <Button size="sm" variant="secondary" className="self-start" disabled={!editable || !listed.length} onClick={() => void s.clearWarnings()}>
                Clear the pedal's warnings
              </Button>
              <span className="text-[11px] leading-snug text-slate-500">
                Like holding left and right on the pedal: it forgets these warnings and closes a diagnostics page. The counts below go on.
              </span>
            </div>
          )}
          <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 border-t border-slate-800 pt-2 text-[12px]">
            <dt className="col-span-2 text-slate-400">Since the editor connected</dt>
            {counts.map(([label, v]) => (
              <React.Fragment key={label}>
                <dt className="text-slate-500">{label}</dt>
                <dd className="text-right tabular-nums text-slate-200">{v ?? "not known"}</dd>
              </React.Fragment>
            ))}
          </dl>
        </>
      ) : (
        <p className="text-[12px] text-slate-500">This firmware reports none.</p>
      )}
    </Card>
  );
}

function Link() {
  const s = getSession();
  const m = useMeters();
  const stats = s.linkStats;
  return (
    <Card title="The link">
      <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 text-[12px]">
        <dt className="text-slate-500">Requests sent</dt>
        <dd className="text-right tabular-nums text-slate-200">{fmt(stats?.requests ?? 0)}</dd>
        <dt className="text-slate-500">Sent again (no reply in time)</dt>
        <dd className="text-right tabular-nums text-slate-200">{fmt(stats?.repeats ?? 0)}</dd>
        <dt className="text-slate-500">Reports skipped (damaged, late, the PIC's)</dt>
        <dd className="text-right tabular-nums text-slate-200">{fmt(stats?.skipped ?? 0)}</dd>
        <dt className="text-slate-500">Frames the pedal dropped</dt>
        <dd className="text-right tabular-nums text-slate-200">{fmt(m?.rxBad ?? 0)}</dd>
      </dl>
    </Card>
  );
}

const FLASH_SAYS: Record<string, string> = {
  none: "No flash chip this firmware knows answered: what is stored lives in RAM and is gone at power-off.",
  foreign: "The chip holds no store of this firmware (the stock contents, or new): nothing is written to it. Formatting makes it this firmware's store.",
  newer: "The chip holds a store of a newer firmware: it is neither read nor written.",
  ok: "In use.",
  failed: "Writing failed too often and has stopped: what is stored now is gone at power-off.",
};

/** The store's chip as it answered at start-up; the ID selects with one click, to be sent in when
 * the firmware does not know the chip. */
export function StoreChipLine({ id, className }: { id: readonly number[]; className?: string }) {
  const [before, text, after] = storeChipParts(id);
  return (
    <p className={cn("text-[12px] leading-snug", storeChip(id).known ? "text-slate-400" : "text-amber-300", className)}>
      {before}
      <span className="select-all font-mono">{text}</span>
      {after}
    </p>
  );
}

function Store() {
  const s = getSession();
  const view = useView();
  const f = view.flash;
  React.useEffect(() => {
    void s.refreshFlash();
    const t = setInterval(() => void s.refreshFlash(), 2000);
    return () => clearInterval(t);
  }, [s]);
  return (
    <Card title="The store">
      {f ? (
        <>
          <p className={cn("text-[12px] leading-snug", f.state === "ok" ? "text-slate-300" : "text-amber-300")}>
            Flash: {f.state}. {FLASH_SAYS[f.state] ?? ""}
            {f.why ? ` The last failure: ${f.why}.` : ""}
          </p>
          <StoreChipLine id={f.id} />
          <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 text-[12px]">
            <dt className="text-slate-500">Records waiting to be written</dt>
            <dd className="text-right tabular-nums text-slate-200">
              {f.pending}
              {f.busy ? " (writing)" : ""}
            </dd>
            <dt className="text-slate-500">Since start: sectors erased, records written, failures</dt>
            <dd className="text-right tabular-nums text-slate-200">
              {f.erased}, {f.written}, {f.failures}
            </dd>
            <dt className="text-slate-500">Records written since formatting</dt>
            <dd className="text-right tabular-nums text-slate-200">{fmt(f.sequence)}</dd>
          </dl>
          {(f.state === "foreign" || f.state === "newer") && (
            <Button
              size="sm"
              variant="destructive"
              className="self-start"
              onClick={() =>
                confirm(
                  `Format the flash chip as this firmware's store? Everything it holds now (${
                    f.state === "foreign" ? "the stock firmware's amps, cabinets and presets" : "a newer firmware's store"
                  }) is given up. What the pedal holds in RAM is then written to it.`
                ) && void s.formatFlash(f.state === "newer")
              }
            >
              Format the flash
            </Button>
          )}
        </>
      ) : (
        <p className="text-[12px] text-slate-500">Reading...</p>
      )}
    </Card>
  );
}

export function DiagView() {
  return (
    <div className="grid grid-cols-2 gap-4">
      <Load />
      <Levels />
      <Quality />
      <Warnings />
      <Link />
      <Store />
    </div>
  );
}
