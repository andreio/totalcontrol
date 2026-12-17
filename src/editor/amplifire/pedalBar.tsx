// The strip above everything: which pedal, how it is connected, the preset on it and
// whether what is on screen is stored, the warnings it raises, the work under way; and,
// when no pedal is there, what to plug in where.

import React from "react";
import { AlertTriangle, Cable, Check, History, Info, Pencil, PlugZap, Save, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { choosePedal, hidSupport } from "@/amplifire/hid";
import { connectDemo, connectDevice } from "./connect";
import { alarmText, earlierText, EVENT_BITS, fadeOf, nowText } from "@/amplifire/limits";
import { WARNINGS } from "@/amplifire/diag";
import { getChain, getSession, useAlarms, useLimitsOff, useMeters, useParam, useView, useEditable } from "./store";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { JobBar } from "./uploads";
import { useAdvanced } from "./prefs";
import { plainError } from "@/amplifire/errors";
import { hex32 } from "@/amplifire/schema";
import { useStandaloneEditor } from "./presentation";
import { AF3_COMING_SOON, modelName, storeChipText } from "@/amplifire/hardware";
import { NAM_VERSION } from "@/amplifire/firmwareManifest";

const FLAG_TEXT: Record<string, { text: string; level: "warn" | "info" }> = {
  store_ro: { text: "The pedal's memory is from a newer firmware: nothing can be stored.", level: "warn" },
  flash_off: { text: "The pedal's memory chip is not in use: what you store is lost at power-off.", level: "warn" },
  overflow: { text: "Some changes from the pedal were missed: everything was read again.", level: "info" },
  panel_test: { text: "Panel test on: the pedal ignores its controls.", level: "info" },
  learn: { text: "The pedal is asking on its display which control is which.", level: "info" },
  unsaved: { text: "Saving to the pedal's memory...", level: "info" },
  busy: { text: "The pedal is changing preset...", level: "info" },
};

/** flash_off with its reason, from the FLASH read at connect: a chip the firmware does not know
 * (its ID, to be sent in), or one still holding Atomic's content (to be formatted). */
function flashOffText(f: ReturnType<typeof useView>["flash"]): string {
  const base = FLAG_TEXT.flash_off.text;
  if (f?.state === "none") return `${base} ${storeChipText(f.id)}`;
  if (f?.state === "foreign") return `${base} It still holds Atomic's content: format it in Diagnostics, The store (About, Advanced shows Diagnostics).`;
  return base;
}

/** POLL's cab_missing / nam_missing as it is: the preset names a cabinet or a model by a name
 * no slot holds (it was renamed, or is not in the pedal), and plays the slot its number gives
 * until it is stored again (docs/protocol.md 7 and 8). */
function missingText(bank: "cab" | "nam", view: ReturnType<typeof useView>): string {
  const what = bank === "cab" ? "cabinet" : "amp model";
  const named = (bank === "cab" ? view.stored?.cab : view.stored?.nam)?.trim();
  const p = getChain().units.find((u) => u.slot?.bank === bank)?.slot?.param;
  const k = p ? getSession().values[p.index] : undefined;
  const there = k !== undefined ? (bank === "cab" ? view.cabs : view.nams)?.[k] : undefined;
  const plays = k === undefined ? `the slot's ${what} plays` : there?.state === "ok" ? `${what} slot ${k + 1} "${there.name.trim()}" plays` : `${what} slot ${k + 1} plays, which is ${there?.state ?? "not read yet"}`;
  return `This preset names ${named ? `the ${what} "${named}"` : `its ${what}`} by a name no slot holds (renamed, or not in the pedal): ${plays}. Storing the preset names what plays.`;
}

function Warnings() {
  const view = useView();
  const ampEngine = useParam(getSession().schema.param("nam.engine")?.index);
  const meters = useMeters();
  const off = useLimitsOff();
  // the table's counters as last read (the chain and Diagnostics read it): no reads of its own
  const alarms = useAlarms(false);
  if (view.transport === "simulated pedal") return null;
  const items: { text: string; level: "warn" | "info" | "earlier"; fade?: number }[] = [];
  // happening now; what happened in the last half minute and is over (it goes by itself)
  const breaking = alarmText(alarms, off);
  if (breaking) items.push({ text: breaking, level: "warn" });
  for (const k of ["guard", "brake", "wait"] as const) if (alarms[k]) items.push({ text: nowText(k), level: "warn" });
  for (const k of ["late", "ampLate", "lost", "clip", "guard", "brake", "wait"] as const) {
    const h = alarms.was[k];
    if (h) items.push({ text: earlierText(k, h), level: "earlier", fade: fadeOf(h) });
  }
  if (off) items.push({ text: "Load limits are off: too much switched on breaks the sound.", level: "info" });
  for (const f of view.flags) {
    if (f === "nam_missing" && ampEngine !== 0) continue;
    const bank = f === "cab_missing" ? "cab" : f === "nam_missing" ? "nam" : null;
    if (bank) items.push({ text: missingText(bank, view), level: "warn" });
    else if (f === "flash_off") items.push({ ...FLAG_TEXT[f], text: flashOffText(view.flash) });
    else if (FLAG_TEXT[f]) items.push(FLAG_TEXT[f]);
  }
  // the pedal's conditions: as they stand where the diagnostics table was read, else latched
  if (meters?.mainProgram) {
    const bits = getSession().getPedalWarnings()?.now ?? getSession().getDiag()?.load?.warnNow ?? meters.warningBits;
    WARNINGS.forEach((w, i) => {
      if (!EVENT_BITS.includes(i) && (bits >>> i) & 1) items.push({ text: w, level: "warn" });
    });
  }
  const warn = items.filter((i) => i.level !== "info").length;
  if (!items.length) return null;
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          className={cn(
            "flex h-8 items-center gap-1.5 rounded-md border px-2 text-[12px] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-sky-500",
            warn ? "border-amber-500/50 text-amber-300 hover:bg-amber-950/40" : "border-slate-700 text-slate-300 hover:bg-slate-800"
          )}
        >
          {warn ? <AlertTriangle className="size-4" /> : <Info className="size-4" />}
          {warn ? `${warn} warning${warn > 1 ? "s" : ""}` : "Note"}
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-96">
        <ul className="flex flex-col gap-2">
          {items.map((i, k) => (
            <li key={k} className="flex gap-2 text-[12px] leading-snug transition-opacity duration-1000" style={{ opacity: i.fade ?? 1 }}>
              {i.level === "warn" ? (
                <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-amber-400" />
              ) : i.level === "earlier" ? (
                <History className="mt-0.5 size-3.5 shrink-0 text-amber-400/80" />
              ) : (
                <Info className="mt-0.5 size-3.5 shrink-0 text-slate-400" />
              )}
              <span className={i.level === "earlier" ? "text-slate-300" : "text-slate-200"}>{i.text}</span>
            </li>
          ))}
        </ul>
      </PopoverContent>
    </Popover>
  );
}

function PresetName() {
  const s = getSession();
  const view = useView();
  const editable = useEditable();
  const [editing, setEditing] = React.useState<string | null>(null);
  // the pedal landed on an empty slot: nothing is stored there (the sound and the name in use
  // are the preset's before); Store names it
  if (view.currentEmpty) {
    return (
      <span className="px-1 text-[18px] font-semibold italic tracking-tight text-slate-400" title="Nothing is stored in this slot yet">
        (empty)
      </span>
    );
  }
  if (editing !== null) {
    return (
      <form
        className="flex items-center gap-1"
        onSubmit={(e) => {
          e.preventDefault();
          void s.renameCurrent(editing);
          setEditing(null);
        }}
      >
        <Input autoFocus aria-label="Preset name" className="h-8 w-40 bg-slate-950 text-[15px]" maxLength={12} value={editing} onChange={(e) => setEditing(e.target.value)} onKeyDown={(e) => e.key === "Escape" && setEditing(null)} />
        <Button size="icon" variant="ghost" type="submit" aria-label="Keep the name">
          <Check />
        </Button>
      </form>
    );
  }
  return (
    <button
      type="button"
      disabled={!editable}
      onClick={() => setEditing(view.presetName.trim())}
      className="group flex items-center gap-2 rounded-md px-1 text-left focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-sky-500"
      title="Rename"
    >
      <span className="text-[18px] font-semibold tracking-tight text-slate-50">{view.presetName.trim() || "Untitled"}</span>
      <Pencil className="size-3.5 text-slate-600 group-hover:text-slate-300" />
    </button>
  );
}

/** The preset's B (block fs: 0 none, 1-128 a preset as the pedal numbers them): pressing the
 * loaded preset's footswitch again loads it, in the Presets and Hybrid modes. */
function BPreset() {
  const s = getSession();
  const view = useView();
  const editable = useEditable();
  const p = getChain().presetSettings.length ? s.schema.param("fs.b") : undefined;
  const raw = useParam(p?.index);
  if (!p) return null;
  // an empty current slot has no B on the pedal: the value is stored with the preset
  const title = view.currentEmpty
    ? "Stored with the preset: once it is stored here, pressing its footswitch again loads its B (Presets and Hybrid modes)."
    : "Press this preset's footswitch again to load its B (Presets and Hybrid modes).";
  const name = (n: number) => {
    const x = view.presets?.[n - 1];
    return x?.state === "ok" ? x.name.trim() : x?.state === "empty" ? "(empty)" : "";
  };
  return (
    <label className="flex items-center gap-1.5 text-[12px] text-slate-400" title={title}>
      B preset
      <Select value={String(raw)} disabled={!editable} onValueChange={(v) => s.setParam(p.index, Number(v))}>
        <SelectTrigger className="h-7 w-36 bg-slate-950 text-[12px]" aria-label="B preset">
          <SelectValue>{raw ? `${raw} ${name(raw)}` : "None"}</SelectValue>
        </SelectTrigger>
        <SelectContent className="max-h-80">
          <SelectItem value="0">None</SelectItem>
          {Array.from({ length: p.max }, (_, k) => k + 1).map((n) => (
            <SelectItem key={n} value={String(n)} className={cn(view.presets?.[n - 1]?.state !== "ok" && "text-slate-500")}>
              {n} {name(n)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </label>
  );
}

function StoreButtons() {
  const standalone = useStandaloneEditor();
  const s = getSession();
  const view = useView();
  const editable = useEditable() && !view.presetBusy;
  const [to, setTo] = React.useState("");
  const [naming, setNaming] = React.useState<string | null>(null);
  const edited = view.flags.has("edited");
  const storing = view.preset;
  return (
    <div className="af-save-actions flex items-center gap-2">
      {view.emptyTarget !== null ? (
        <span className="text-[12px] text-amber-300">Current sound · {standalone ? "Save" : "Store"} here in the editor</span>
      ) : view.transport === "simulated pedal" ? null : edited ? (
        <span className="flex items-center gap-1.5 text-[12px] text-amber-300">
          <span className="size-1.5 rounded-full bg-amber-400" />
          {standalone ? "Unsaved changes" : "Not stored"}
        </span>
      ) : view.ready ? (
        <span className="flex items-center gap-1 text-[12px] text-green-400">
          <Check className="size-3.5" />
          {standalone ? "Saved" : "As stored"}
        </span>
      ) : null}
      {view.currentEmpty ? (
        // an empty slot: named as it is stored, as the pedal's SAVE proposes the name in use
        <Popover open={naming !== null} onOpenChange={(o) => setNaming(o ? view.presetName.trim() : null)}>
          <PopoverTrigger asChild>
            <Button size="sm" disabled={!editable} title={`Store what is on screen as preset ${storing + 1}`}>
              <Save />
              {standalone ? "Save" : "Store"}
            </Button>
          </PopoverTrigger>
          <PopoverContent align="end" className="w-64">
            <form
              className="flex flex-col gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (!naming?.trim()) return;
                void s.storePreset(storing, naming);
                setNaming(null);
              }}
            >
              <label className="text-[12px] text-slate-400" htmlFor="af-store-name">
                Name of preset {storing + 1} (12 characters)
              </label>
              <div className="flex gap-2">
                <Input id="af-store-name" autoFocus className="h-8 bg-slate-950" maxLength={12} value={naming ?? ""} onChange={(e) => setNaming(e.target.value)} />
                <Button size="sm" type="submit" disabled={!naming?.trim()}>
                  {standalone ? "Save" : "Store"}
                </Button>
              </div>
            </form>
          </PopoverContent>
        </Popover>
      ) : (
        <Button size="sm" disabled={!editable} onClick={() => void s.storePreset(storing)} title={`Store what is on screen as preset ${storing + 1}`}>
          <Save />
          {standalone ? "Save" : "Store"}
        </Button>
      )}
      <Popover>
        <PopoverTrigger asChild>
          <Button size="sm" variant="secondary" disabled={!editable}>
            {standalone ? "Save as…" : "Store as..."}
          </Button>
        </PopoverTrigger>
        <PopoverContent align="end" className="w-64">
          <form
            className="flex flex-col gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              const k = Number(to) - 1;
              if (!(k >= 0 && k < s.schema.sizes.presets)) return;
              const there = view.presets?.[k];
              if (there && there.state !== "empty" && !confirm(`Slot ${k + 1} holds "${there.name.trim()}". Replace it?`)) return;
              void s.storePreset(k);
            }}
          >
            <label className="text-[12px] text-slate-400" htmlFor="af-store-to">
              {standalone ? "Save" : "Store"} as preset number (1 to {s.schema.sizes.presets})
            </label>
            <div className="flex gap-2">
              <Input id="af-store-to" className="h-8 bg-slate-950" inputMode="numeric" value={to} onChange={(e) => setTo(e.target.value)} />
              <Button size="sm" type="submit">
                {standalone ? "Save" : "Store"}
              </Button>
            </div>
            {Number(to) >= 1 && view.presets?.[Number(to) - 1] && (
              <span className="text-[12px] text-slate-500">
                {view.presets[Number(to) - 1].state === "empty" ? "an empty slot" : `replaces "${view.presets[Number(to) - 1].name.trim()}"`}
              </span>
            )}
          </form>
        </PopoverContent>
      </Popover>
    </div>
  );
}

function Identity() {
  const view = useView();
  const s = getSession();
  const dot =
    view.phase === "connected" ? "bg-emerald-400" : view.phase === "mismatch" ? "bg-amber-400" : view.phase === "connecting" ? "bg-sky-400 animate-pulse" : view.phase === "idle" ? "bg-slate-600" : "bg-red-500";
  const fw = view.hello?.firmware.join(".");
  return (
    <div className="af-device flex items-center gap-3">
      <span className={cn("size-2.5 rounded-full", dot)} />
      <div className="flex flex-col leading-tight">
        <span className="text-[13px] font-medium text-slate-100">{modelName(view.versions?.model, !!view.hello)}</span>
        <span className="text-[11px] text-slate-500">
          {view.phase === "connected" || view.phase === "mismatch"
            ? view.transport === "simulated pedal" ? "Demo mode" : `${view.transport}, firmware ${fw}`
            : view.phase === "connecting"
              ? view.message
              : view.phase === "lost"
                ? "connection lost"
                : view.phase === "refused"
                  ? "not usable"
                  : "not connected"}
        </span>
      </div>
      {(view.phase === "connected" || view.phase === "mismatch") && (
        <Button size="sm" variant="ghost" className="h-7 px-2 text-[12px] text-slate-400" onClick={() => void s.disconnect()} title="Disconnect the pedal">
          Disconnect
        </Button>
      )}
    </div>
  );
}

/** Shared save and warning controls, placed beside the sound in the standalone layout. */
export function PresetBar() {
  const view = useView();
  const live = view.phase === "connected";
  if (!live && view.phase !== "mismatch" && !view.jobs.length) return null;
  return (
    <div className="af-preset-bar flex flex-wrap items-center gap-x-4 gap-y-2 py-1">
      {live && <>
        <div className="af-preset-identity flex items-center gap-3">
          <span className="af-preset-number text-[12px] tabular-nums text-slate-400" title="Preset number">{String(view.preset + 1).padStart(3, "0")}</span>
          <PresetName />
        </div>
        <div className="af-b-preset"><BPreset /></div>
        <StoreButtons key={view.preset} />
      </>}
      <div className="af-preset-status ml-auto flex items-center gap-3">
        {view.jobs.length > 0 && <div className="w-56"><JobBar job={view.jobs[0]} /></div>}
        <Warnings />
      </div>
    </div>
  );
}

export function PedalBar({ tab, setTab }: { tab: string; setTab: (t: string) => void }) {
  const view = useView();
  const s = getSession();
  const [advanced] = useAdvanced();
  const standalone = useStandaloneEditor();
  const demoVersion = view.transport === "simulated pedal" && view.hello?.firmware.join(".");
  const badge = demoVersion ? `Demo firmware ${demoVersion}` : `This editor offers NAM firmware ${NAM_VERSION}`;
  return (
    <div className={cn("flex flex-col gap-2", standalone && "nam-header-stack")}>
      <header className={cn("flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-b border-slate-800 pb-3", standalone && "nam-header")}>
        {standalone ? (
          <div className="nam-brand" aria-label={`NAMplifire editor, ${badge}`}>
            <span className="nam-wordmark"><span>NAM</span>plifire</span>
            <span className="nam-version" title={badge}>{demoVersion || NAM_VERSION}</span>
          </div>
        ) : <Identity />}
          <nav aria-label="AmpliFIRE views" className="af-navigation flex flex-wrap gap-1">
            {[
              ["sound", standalone ? "Editor" : "Sound"],
              // a pedal whose schema has the tuner
              ...(s.tunerParams ? [["tuner", "Tuner"]] : []),
              // a pedal whose schema has the looper (firmware 1.5)
              ...(s.looperParams ? [["looper", "Looper"]] : []),
              ["setup", "Setup"],
              // the developer's view, when asked for (About)
              ...(advanced ? [["diag", "Diagnostics"]] : []),
              ["firmware", "Firmware"],
              ["about", "About"],
            ].map(([v, label]) => (
              <button
                key={v}
                type="button"
                aria-current={tab === v}
                onClick={() => setTab(v)}
                className={cn(
                  "border-b-2 px-3 py-2 text-[12px] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-sky-500",
                  tab === v ? "border-sky-400 text-slate-50" : "border-transparent text-slate-400 hover:text-slate-100"
                )}
              >
                {label}
              </button>
            ))}
          </nav>
        {standalone && <Identity />}
      </header>
      {(!standalone || tab !== "sound" || view.phase !== "connected") && <PresetBar />}
      {view.notice && (
        <div
          role="status"
          className={cn(
            "flex items-start gap-2 rounded-lg border px-3 py-2 text-[13px]",
            view.notice.kind === "error" ? "border-red-500/40 bg-red-950/40 text-red-200" : "border-slate-700 bg-slate-900 text-slate-200"
          )}
        >
          {view.notice.kind === "error" ? <AlertTriangle className="mt-0.5 size-4 shrink-0" /> : <Check className="mt-0.5 size-4 shrink-0 text-green-400" />}
          <span className="flex-1">{view.notice.text}</span>
          <button type="button" aria-label="Dismiss" onClick={() => s.dismissNotice()} className="text-slate-400 hover:text-slate-100">
            <X className="size-4" />
          </button>
        </div>
      )}
      {view.phase === "mismatch" && (
        <div className="flex flex-col gap-1 rounded-lg border border-amber-500/40 bg-amber-950/30 px-3 py-2 text-[13px] text-amber-200">
          {view.message}
          <span
            className="text-[11px] text-amber-200/60"
            title="The schema's hash says which firmware build the pedal's parameters come from; the editor knows the newest and the one before."
          >
            Pedal firmware {view.hello?.firmware.join(".")}, schema {hex32(view.hello?.schemaHash ?? 0)}; this editor: {hex32(s.schema.hash)}
          </span>
        </div>
      )}
    </div>
  );
}

/** What the pane shows while no pedal is connected. `onFirmware`: to the Firmware section (a pedal
 * on Atomic's firmware, or one where no firmware answers). */
export function ConnectPanel({ onFirmware }: { onFirmware?: () => void }) {
  const standalone = useStandaloneEditor();
  const view = useView();
  const hid = hidSupport();
  const [busy, setBusy] = React.useState(false);
  const connect = async () => {
    setBusy(true);
    try {
      const d = await choosePedal();
      if (d) await connectDevice(d);
    } catch (e) {
      // closing the browser's list without a pick is no error
      const text = plainError(e instanceof Error ? `${e.name}: ${e.message}` : String(e));
      if (text) getSession().notify("error", text);
    } finally {
      setBusy(false);
    }
  };
  const trouble = view.phase === "lost" || view.phase === "refused";
  return (
    <section className="af-connect flex max-w-3xl flex-col gap-4 py-5">
      <div className="flex flex-col gap-3">
        <div className="flex items-center gap-2 text-[17px] font-semibold text-slate-100">
          <Cable className="size-5 text-sky-400" />
          {view.phase === "lost" ? "Connection lost" : view.phase === "refused" ? "Pedal unavailable" : "Connect your AmpliFIRE"}
        </div>
        {trouble && view.message && <p className="rounded-md border border-amber-500/40 bg-amber-950/30 px-3 py-2 text-[13px] text-amber-200">{view.message}</p>}
        {view.phase === "refused" && (view.dspSilent || (view.versions && view.versions.dsp[0] >= 3)) && onFirmware && (
          <Button className="self-start" onClick={onFirmware}>
            {view.dspSilent ? "Install firmware" : "Install NAM firmware"}
          </Button>
        )}
        {!hid.ok && (
          <p className="rounded-md border border-amber-500/40 bg-amber-950/30 px-3 py-2 text-[13px] text-amber-200">
            {hid.why} Demo mode is available below.
          </p>
        )}
        <p className="text-[13px] leading-relaxed text-slate-300">For AmpliFIRE 12 and 6. Power on the pedal, connect it by USB, then select it from the browser's device list.</p>
        <p className="text-[12px] text-slate-400">{AF3_COMING_SOON}</p>
        <div className="flex items-center gap-3">
          <Button disabled={!hid.ok || busy || view.phase === "connecting"} onClick={connect}>
            <PlugZap />
            {view.phase === "lost" ? "Connect again" : "Connect"}
          </Button>
          <Button variant="secondary" onClick={() => void connectDemo()} disabled={view.phase === "connecting"} title="Explore the editor with a simulated pedal">
            Open demo
          </Button>
        </div>
      </div>
      <details className="text-[12px] leading-relaxed text-slate-400">
        <summary className="w-fit cursor-pointer text-slate-300">Connection help</summary>
        <ul className="mt-2 flex list-disc flex-col gap-1 pl-4">
          <li>Use Chrome or Edge on a computer. Close other AmpliFIRE editors before connecting.</li>
          <li>NAM firmware is required. Install it from the Firmware tab if your pedal still runs Atomic firmware.</li>
          <li>Preset edits are heard immediately. Press {standalone ? "Save" : "Store"} to save them; pedal settings save automatically.</li>
        </ul>
      </details>
    </section>
  );
}
