// Firmware: installs NAM on AmpliFIRE 12/6/3, switches the main
// DSP between its two builds (the 3: Standard only), and puts Atomic's firmware back (src/amplifire/flash.ts,
// firmware.ts). What the pedal runs is told from the controller's reply and what the editor reads
// anyway; every file is fetched whole and checked against the manifest before anything is erased;
// the session lets go of the pedal while it is written; the pedal restarts at the end and is
// picked in the browser's list once more. The files are not listed or linked on the page (the
// owner, 2026-12-08): the installer fetches them and checks them, nothing else.

import React from "react";
import { AlertTriangle, Check, Cpu, ExternalLink } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { CONTACT_EMAIL, CONTACT_IS_PLACEHOLDER } from "@/amplifire/credits";
import { NAM_VERSION } from "@/amplifire/firmwareManifest";
import {
  AF3_BUILD_TEXT,
  BUILD_NAMES,
  BUILD_TEXT,
  FAST_WARNING,
  buildsFor,
  firmwareState,
  offers,
  planFor,
  stateText,
  type Action,
  type Build,
  type FirmwareState,
  type Offer,
} from "@/amplifire/firmware";
import { checkImage, checkModel, ImageRefused, KERNEL_SHA256, recoveryText, runFlash, type FlashOutcome, type FlashStep } from "@/amplifire/flash";
import { AMPLIFIRE_BOOTLOADER_PID, choosePedal, hidSupport, HidFlashPort, pedalBack, type HidDevice } from "@/amplifire/hid";
import { plainError } from "@/amplifire/errors";
import { connectDevice, pedalDevice, setFlashing } from "./connect";
import { getSession, useDiag, useMeters, useView } from "./store";
import { StoreChipLine } from "./diagView";
import { MODEL_NAMES, SUPPORTED_MODELS, firmwareModelProblem } from "@/amplifire/hardware";

function Card({ title, children, className }: { title: string; children: React.ReactNode; className?: string }) {
  return (
    <section className={cn("flex flex-col gap-3 rounded-xl border border-slate-800 bg-slate-900 p-4", className)}>
      <h3 className="text-[14px] font-semibold text-slate-100">{title}</h3>
      {children}
    </section>
  );
}


const DSP_NAME = { 1: "main DSP", 2: "amp DSP" } as const;

const fileUrl = (f: { name: string }) => `${import.meta.env.BASE_URL}firmware/${f.name}`;

/** What the editor knows of the pedal, as the Firmware section reads it. */
function usePedalState(bootloader: boolean): FirmwareState {
  const s = getSession();
  const view = useView();
  const live = view.phase === "connected" || view.phase === "mismatch";
  const diag = useDiag(live);
  const meters = useMeters();
  return firmwareState({
    bootloader,
    controller: view.versions ? { dsp: view.versions.dsp, model: view.versions.model } : null,
    silent: view.dspSilent,
    firmware: live ? view.hello?.firmware ?? null : null,
    ampProgram: live ? diag?.dsp2?.program ?? null : null,
    frameCycles: live ? s.getTableLimits()?.limFrame ?? diag?.load?.limFrame ?? null : null,
    frameLimit: live ? meters?.words?.frame_lim ?? null : null,
  });
}

// ------------------------------------------------------------------ the write

type Stage =
  | { kind: "confirm" }
  | { kind: "fetching" }
  | { kind: "writing"; dsp: 1 | 2; what: "erase" | "write"; share: number }
  | { kind: "restarting"; more: boolean }
  /** Waiting for him to pick the pedal again; `final`: the write is over (he may close). */
  | { kind: "pick"; why: string; final: boolean }
  | { kind: "failed"; text: string; outcome: Extract<FlashOutcome, { ok: false }> | null }
  | { kind: "done" };

const TITLES: Record<Action, string> = {
  install: `Install NAM firmware ${NAM_VERSION}`,
  update: `Update to NAM firmware ${NAM_VERSION}`,
  reinstall: `Reinstall NAM firmware ${NAM_VERSION}`,
  switch: "Switch the main DSP's build",
  atomic: "Back to Atomic's firmware",
};

/** The main DSP's builds the model is offered; one alone (the AmpliFIRE 3's Standard) is said, not chosen. */
function BuildChoice({ build, setBuild, builds }: { build: Build; setBuild: (b: Build) => void; builds: Build[] }) {
  if (builds.length === 1)
    return (
      <p className="text-[13px] leading-relaxed text-slate-300">
        {AF3_BUILD_TEXT}
      </p>
    );
  return (
    <div role="radiogroup" aria-label="Main DSP build" className="grid grid-cols-2 gap-2">
      {builds.map((b) => (
        <button
          key={b}
          type="button"
          role="radio"
          aria-checked={build === b}
          onClick={() => setBuild(b)}
          className={cn(
            "flex flex-col gap-1 rounded-md border px-3 py-2 text-left focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-sky-500",
            build === b ? "border-sky-500/70 bg-slate-800" : "border-slate-700 hover:bg-slate-800/60"
          )}
        >
          <span className="text-[13px] font-medium text-slate-100">{BUILD_NAMES[b]}</span>
          <span className="text-[12px] leading-snug text-slate-400">{BUILD_TEXT[b]}</span>
        </button>
      ))}
    </div>
  );
}

function WriteDialog({ offer, state, model, onClose, onDone }: { offer: Offer; state: FirmwareState; model: number | null; onClose: () => void; onDone: (a: Action) => void }) {
  const s = getSession();
  const view = useView();
  const running = ["current", "older", "newer"].includes(state.kind) && "build" in state ? state.build : null;
  const [build, setBuild] = React.useState<Build>(() => offer.action === "switch" && running ? (running === "fast" ? "standard" : "fast") : "standard");
  const [stage, setStage] = React.useState<Stage>({ kind: "confirm" });
  const [recoveryModel, setRecoveryModel] = React.useState<number | null>(null);
  const [stepwise, setStepwise] = React.useState(false);
  const picker = React.useRef<((d: HidDevice | undefined) => void) | null>(null);
  const action = offer.action;
  const selectedModel = model ?? recoveryModel;
  const modelProblem = firmwareModelProblem(selectedModel);
  const builds = buildsFor(selectedModel);
  // (the build chosen, or Standard where the model is not offered it: an AmpliFIRE 3 picked after Fast)
  const written: Build = builds.includes(build) ? build : "standard";
  const plan = planFor(action, written, state, selectedModel);
  const busy = stage.kind === "fetching" || stage.kind === "writing" || stage.kind === "restarting" || (stage.kind === "pick" && !stage.final);
  // leaving the page mid-write: the browser asks first
  React.useEffect(() => {
    if (!busy) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [busy]);

  const pickAgain = (why: string, final = false) =>
    new Promise<HidDevice | undefined>((resolve) => {
      picker.current = resolve;
      setStage({ kind: "pick", why, final });
    });
  /** Not picking (the pedal does not show up): the write stops there, and says what is next. */
  const stopPicking = () => {
    const r = picker.current;
    picker.current = null;
    r?.(undefined);
  };
  const pickClicked = async () => {
    let d: HidDevice | undefined;
    try {
      d = await choosePedal();
    } catch {
      d = undefined;
    }
    if (!d) return; // the list closed without a pick: he can click again
    const r = picker.current;
    picker.current = null;
    r?.(d);
  };

  /** Fetches and checks every file, then writes. `left`: going on after a failure. */
  const write = async (steps: FlashStep[] | null, device: HidDevice, oneSession: boolean) => {
    if (modelProblem) {
      setStage({ kind: "failed", text: `${modelProblem} Nothing was erased.`, outcome: null });
      return;
    }
    let todo = steps;
    if (!todo) {
      setStage({ kind: "fetching" });
      todo = [];
      for (const f of plan) {
        let bytes: Uint8Array;
        try {
          const res = await fetch(fileUrl(f), { cache: "no-store" });
          if (!res.ok) throw new Error(String(res.status));
          bytes = new Uint8Array(await res.arrayBuffer());
        } catch {
          setStage({ kind: "failed", text: `${f.name} could not be fetched from this page: nothing was erased. Check the connection to the internet and try again.`, outcome: null });
          return;
        }
        try {
          await checkImage(bytes, f, KERNEL_SHA256, selectedModel);
        } catch (e) {
          setStage({ kind: "failed", text: e instanceof ImageRefused ? e.message : String(e), outcome: null });
          return;
        }
        todo.push({ dsp: f.dsp, file: f, bytes });
      }
    }
    // nothing else on the link while it is written: the editor lets go of the pedal
    setFlashing(true);
    await s.disconnect();
    const total = todo.reduce((n, x) => n + x.bytes.length, 0);
    const before = (dsp: 1 | 2) => todo!.slice(0, todo!.findIndex((x) => x.dsp === dsp)).reduce((n, x) => n + x.bytes.length, 0);
    let out: FlashOutcome;
    try {
      out = await runFlash(new HidFlashPort(device, () => pickAgain("The pedal restarted between the two DSPs. Pick it in the browser's list once more to write the next one.")), todo, {
        oneSession,
        check: (w) => checkModel(w, selectedModel),
        progress: (p) => setStage({ kind: "writing", dsp: p.dsp, what: p.stage, share: (before(p.dsp) + p.done) / total }),
        restarting: (more) => setStage({ kind: "restarting", more }),
      });
    } catch (e) {
      out = { ok: false, error: plainError(e instanceof Error ? e.message : String(e)), failed: e instanceof Error ? e : new Error(String(e)), done: [], left: todo, closed: false, fallback: false };
    }
    if (!out.ok) {
      setFlashing(false);
      setStage({ kind: "failed", text: out.closed || out.done.length ? recoveryText(out) : out.error, outcome: out });
      return;
    }
    // the pedal restarts with what was written: found again, or picked again (nothing else opens
    // it meanwhile)
    setStage({ kind: "restarting", more: false });
    onDone(action);
    const back = (await pedalBack(15000)) ?? (await pickAgain("Written. The pedal restarted: pick it in the browser's list once more to connect.", true));
    setFlashing(false);
    if (back) await connectDevice(back);
    setStage({ kind: "done" });
  };

  const start = async () => {
    let d: HidDevice | undefined = pedalDevice() ?? undefined;
    if (!d) {
      // (picked from this click: the browser's list needs one)
      try {
        d = await choosePedal();
      } catch {
        d = undefined;
      }
      if (!d) return;
    }
    await write(null, d, !stepwise);
  };

  /** After a failure: the next click. */
  const goOn = async () => {
    if (stage.kind !== "failed" || !stage.outcome) return;
    const o = stage.outcome;
    let d: HidDevice | undefined;
    try {
      d = await choosePedal();
    } catch {
      d = undefined;
    }
    if (!d) return;
    // a session that failed at its second erase: the rest one DSP a session
    await write(o.left, d, o.fallback ? false : !stepwise);
  };

  const erased = plan.map((f) => `the ${DSP_NAME[f.dsp]}'s firmware`);
  const writing = stage.kind === "writing" ? stage : null;
  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="max-w-xl" hideClose={busy} onEscapeKeyDown={(e) => busy && e.preventDefault()} onPointerDownOutside={(e) => busy && e.preventDefault()}>
        <DialogTitle className="text-[15px] font-semibold">{TITLES[action]}</DialogTitle>
        {stage.kind === "confirm" && (
          <>
            {model === null && (
              <label className="flex flex-col gap-2 text-[12px] text-slate-300">
                No firmware answers, so the pedal cannot identify itself. Select the model printed on your pedal.
                <select
                  aria-label="Pedal model"
                  className="h-9 w-full rounded-md border border-slate-700 bg-slate-950 px-2 text-[13px] text-slate-200"
                  value={recoveryModel ?? ""}
                  onChange={(e) => setRecoveryModel(e.target.value === "" ? null : Number(e.target.value))}
                >
                  <option value="" disabled>Select your pedal model</option>
                  {SUPPORTED_MODELS.map((m) => <option key={m} value={m}>{MODEL_NAMES[m]}</option>)}
                </select>
              </label>
            )}
            {(action === "install" || action === "update" || action === "reinstall") && <BuildChoice build={written} setBuild={setBuild} builds={builds} />}
            {action === "switch" && (
              <p className="text-[13px] text-slate-300">
                From {running ? BUILD_NAMES[running] : "the build it runs"} to {BUILD_NAMES[written]}: both DSPs are written. {BUILD_TEXT[written]}
              </p>
            )}
            {action !== "atomic" && written === "fast" && (
              <p role="alert" className="rounded-md border border-red-500/50 bg-red-950/30 px-3 py-2 text-[12px] font-medium leading-snug text-red-200">
                {FAST_WARNING}
              </p>
            )}
            <div className="flex flex-col gap-1.5 rounded-md border border-amber-500/40 bg-amber-950/20 px-3 py-2 text-[12px] leading-snug text-amber-200">
              <span>
                Erased and written: {erased.join(" and ")} ({plan.map((f) => f.name).join(", ")}).
              </span>
              {action === "install" && (
                <span>
                  On its first start you format the pedal's memory for this firmware: that erases Atomic's amps, cabinets and presets from the pedal. Back up your own
                  presets with Atomic's editor first if you want them again.
                </span>
              )}
              {action === "atomic" && (
                <span>
                  Atomic's editor then puts the factory amps, cabinets and presets back, to factory state. Back up your presets here first (Back up) if you
                  want them again.
                </span>
              )}
              <span>
                It takes a minute or two. Keep the pedal plugged in and this page open. The pedal restarts at the end: you will pick it in the browser's list once more.
              </span>
            </div>
            {plan.length > 1 && (
              <label className="flex items-start gap-2 text-[12px] text-slate-400">
                <input type="checkbox" className="mt-0.5 accent-sky-500" checked={stepwise} onChange={(e) => setStepwise(e.target.checked)} />
                One DSP at a time (the pedal restarts between them, and you pick it once more in between)
              </label>
            )}
            {view.transport === "simulated pedal" && <p className="text-[12px] text-amber-300">This is the pretend pedal: nothing can be written to it. Connect a real one.</p>}
            <div className="flex justify-end gap-2 border-t border-slate-800 pt-3">
              <Button variant="secondary" onClick={onClose}>
                Cancel
              </Button>
              <Button variant="destructive" disabled={!!modelProblem || !hidSupport().ok || view.transport === "simulated pedal"} onClick={() => void start()}>
                Erase and write
              </Button>
            </div>
          </>
        )}
        {(stage.kind === "fetching" || writing || stage.kind === "restarting") && (
          <div className="flex flex-col gap-2">
            <div className="flex justify-between text-[13px] text-slate-200">
              <span>
                {stage.kind === "fetching"
                  ? "Fetching and checking the files..."
                  : writing
                    ? writing.what === "erase"
                      ? `Erasing the ${DSP_NAME[writing.dsp]} (up to half a minute)...`
                      : `Writing the ${DSP_NAME[writing.dsp]}...`
                    : stage.kind === "restarting" && stage.more
                      ? "The pedal restarts..."
                      : "Written. The pedal restarts..."}
              </span>
              {writing && <span className="tabular-nums text-slate-400">{Math.round(writing.share * 100)}%</span>}
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-slate-800">
              <div className="h-full rounded-full bg-sky-500 transition-[width] duration-100" style={{ width: `${(writing?.share ?? (stage.kind === "restarting" ? 1 : 0)) * 100}%` }} />
            </div>
            <p className="text-[12px] text-slate-500">Keep the pedal plugged in and this page open.</p>
          </div>
        )}
        {stage.kind === "pick" && (
          <div className="flex flex-col gap-3">
            <p className="text-[13px] text-slate-200">{stage.why}</p>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={stopPicking}>
                {stage.final ? "Later" : "It does not show up"}
              </Button>
              <Button onClick={() => void pickClicked()}>Pick the pedal</Button>
            </div>
          </div>
        )}
        {stage.kind === "failed" && (
          <div className="flex flex-col gap-3">
            <p className="flex gap-2 rounded-md border border-red-500/40 bg-red-950/40 px-3 py-2 text-[13px] text-red-200">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" />
              {stage.text}
            </p>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={onClose}>
                Close
              </Button>
              {stage.outcome && (stage.outcome.closed || stage.outcome.done.length > 0) ? (
                <Button onClick={() => void goOn()}>{stage.outcome.fallback ? "Pick the pedal and go on" : "Pick the pedal and write again"}</Button>
              ) : (
                <Button onClick={() => setStage({ kind: "confirm" })}>Try again</Button>
              )}
            </div>
          </div>
        )}
        {stage.kind === "done" && (
          <div className="flex flex-col gap-3">
            <p className="flex gap-2 text-[13px] text-slate-200">
              <Check className="mt-0.5 size-4 shrink-0 text-green-400" />
              {action === "atomic"
                ? "Atomic's firmware is written. Atomic's editor puts the factory amps, cabinets and presets back."
                : action === "switch"
                  ? `The main DSP runs ${BUILD_NAMES[written]} now.`
                  : `NAM firmware ${NAM_VERSION} (${BUILD_NAMES[written]}) is written.`}
            </p>
            <div className="flex justify-end">
              <Button onClick={onClose}>Close</Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

// ------------------------------------------------------------------ the first start

/** After an install: the pedal's memory still holds Atomic's content, which this firmware neither
 * reads nor writes: formatting it (the step Diagnostics has too), then a first amp and cabinet. */
function FirstStart({ onGo }: { onGo: (tab: string) => void }) {
  const s = getSession();
  const view = useView();
  React.useEffect(() => {
    if (view.phase === "connected") void s.refreshFlash();
  }, [s, view.phase]);
  const f = view.flash;
  const formatted = f?.state === "ok";
  return (
    <Card title="First start">
      <ol className="flex list-decimal flex-col gap-3 pl-5 text-[13px] leading-relaxed text-slate-300">
        <li>
          {view.phase === "connected" ? "Connected: the pedal runs the NAM firmware." : "Connect the pedal (above): it now runs the NAM firmware."}
        </li>
        <li className="flex flex-col gap-2">
          <span>
            Format the pedal's memory for this firmware. It still holds Atomic's content, which this firmware neither reads nor writes.{" "}
            <span className="text-amber-300">Formatting erases Atomic's amps, cabinets and presets from the pedal.</span>
          </span>
          {formatted ? (
            <span className="flex items-center gap-1.5 text-green-400">
              <Check className="size-4" />
              Formatted.
            </span>
          ) : (
            <Button
              size="sm"
              variant="destructive"
              className="self-start"
              disabled={view.phase !== "connected" || !f || (f.state !== "foreign" && f.state !== "newer")}
              onClick={() =>
                confirm("Format the pedal's memory? Atomic's amps, cabinets and presets on the pedal are erased. Back up your own presets with Atomic's editor first if you want them again.") &&
                void s.formatFlash(f?.state === "newer")
              }
            >
              Format the pedal's memory
            </Button>
          )}
          {f?.state === "none" && (
            <span className="flex flex-col gap-1">
              <span className="text-amber-300">This firmware cannot use the pedal's memory chip: what you store is lost at power-off.</span>
              <StoreChipLine id={f.id} className="text-[13px]" />
            </span>
          )}
        </li>
        <li className="flex flex-col gap-2">
          <span>Add a first amp capture (Amp models, Add) and a cabinet (Cabinets, Add a cabinet), then store a preset.</span>
          <Button size="sm" variant="secondary" className="self-start" disabled={!formatted} onClick={() => onGo("sound")}>
            To the amp models and cabinets
          </Button>
        </li>
      </ol>
    </Card>
  );
}

// ------------------------------------------------------------------ the section

export function FirmwareView({ onGo }: { onGo: (tab: string) => void }) {
  const view = useView();
  const [bootloader, setBootloader] = React.useState(false);
  const state = usePedalState(bootloader);
  // Keep the connection's facts for the whole dialog: disconnecting to flash must not reset
  // progress or lose the model selection. Closing and reopening starts a fresh dialog.
  const [writeRequest, setWriteRequest] = React.useState<{ offer: Offer; state: FirmwareState; model: number | null } | null>(null);
  const [installed, setInstalled] = React.useState(false);
  const hid = hidSupport();
  const model = view.versions?.model ?? null;
  const all = offers(state, model);
  const chooseOffer = (offer: Offer) => setWriteRequest({ offer, state, model });
  const main = all.filter((o) => !o.deliberate);
  const deliberate = all.filter((o) => o.deliberate);
  const connect = async () => {
    try {
      const d = await choosePedal(true);
      if (!d) return;
      if (d.productId === AMPLIFIRE_BOOTLOADER_PID) {
        setBootloader(true);
        return;
      }
      setBootloader(false);
      await connectDevice(d);
    } catch (e) {
      const text = plainError(e instanceof Error ? `${e.name}: ${e.message}` : String(e));
      if (text) getSession().notify("error", text);
    }
  };
  const offline = view.phase === "idle" || view.phase === "lost" || (view.phase === "refused" && !view.versions && !view.dspSilent);
  return (
    <div className="af-firmware grid grid-cols-[minmax(0,1fr)_360px] items-start gap-4">
      <div className="flex flex-col gap-4">
        <Card title="Your pedal">
          <p className={cn("flex gap-2 text-[13px] leading-relaxed", state.kind === "unsupported" || state.kind === "bootloader" ? "text-amber-200" : "text-slate-200")}>
            <Cpu className="mt-0.5 size-4 shrink-0 text-sky-400" />
            {offline && !bootloader ? "Connect the pedal to see what it runs." : stateText(state)}
          </p>
          {!hid.ok && <p className="rounded-md border border-amber-500/40 bg-amber-950/30 px-3 py-2 text-[13px] text-amber-200">{hid.why}</p>}
          {(offline || bootloader) && (
            <div className="flex items-center gap-3">
              <Button disabled={!hid.ok || view.phase === "connecting"} onClick={() => void connect()}>
                {bootloader ? "Connect again" : "Connect"}
              </Button>
              <span className="text-[12px] text-slate-500">Plug the pedal into this computer, switch it on, then pick it in the browser's list.</span>
            </div>
          )}
          {!offline && main.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {main.map((o) => (
                <Button key={o.action} variant={o.action === "atomic" ? "secondary" : "default"} onClick={() => chooseOffer(o)}>
                  {o.label}
                </Button>
              ))}
            </div>
          )}
          {/* Shown, not folded away (the owner, 2026-12-08: the page said "up to date" and he found nothing to
              press): each of these opens the dialog that names what is erased, which is the deliberate step. */}
          {!offline && deliberate.length > 0 && (
            <div className="flex flex-col gap-2 border-t border-slate-800 pt-3">
              <span className="text-[12px] text-slate-400">Other choices</span>
              <div className="flex flex-wrap gap-2">
                {deliberate.map((o) => (
                  <Button key={o.action} size="sm" variant="secondary" onClick={() => chooseOffer(o)}>
                    {o.label}
                  </Button>
                ))}
              </div>
            </div>
          )}
        </Card>
        {installed && <FirstStart onGo={onGo} />}
      </div>
      <div className="flex flex-col gap-4">
        <Card title="What this is">
          <p className="text-[13px] leading-relaxed text-slate-300">
            The NAM firmware is an unofficial firmware for the Atomic AmpliFIRE 12, 6 and 3: it plays Neural Amp Modeler captures and your own cabinets, with its own
            effects, and this page edits it. It is not Atomic's firmware and Atomic does not support it. It is a beta.
          </p>
        </Card>
        <Card title="What you need">
          <p className="text-[13px] leading-relaxed text-slate-300">
            Chrome or Edge on a computer, and a USB cable to the pedal. Close Atomic's editor first: one program at a time can use the pedal.
          </p>
        </Card>
        <Card title="What happens to your pedal">
          <p className="text-[13px] leading-relaxed text-slate-300">
            Writing replaces the firmware of the pedal's two DSPs, the main one and the amp one, in a minute or two. The pedal's controller is never written, so a write
            that fails or breaks off is repaired by running it again.
          </p>
          <p className="text-[13px] leading-relaxed text-slate-300">
            On the first start you format the pedal's memory for this firmware: that erases Atomic's amps, cabinets and presets from the pedal. Back up your own
            presets with Atomic's editor first if you want them again.
          </p>
        </Card>
        <Card title="Going back">
          <p className="text-[13px] leading-relaxed text-slate-300">
            Atomic's own editor (the AmpliFIRE editor from Atomic Amps) can put the original firmware and the factory content (amps, cabinets, presets) back, to
            factory state.
          </p>
          <p className="text-[13px] leading-relaxed text-slate-300">
            This page can also restore Atomic's firmware on AmpliFIRE 12, 6 and 3 (each model's own); the factory content then comes back with Atomic's editor.
          </p>
        </Card>
        <Card title="Questions">
          {/* PLACEHOLDER (credits.ts CONTACT_EMAIL): the owner sets the address */}
          <a href={`mailto:${CONTACT_EMAIL}`} className={CONTACT_IS_PLACEHOLDER ? "text-[13px] text-amber-300/90" : "inline-flex items-center gap-1 text-[13px] text-sky-300 hover:underline"}>
            {CONTACT_EMAIL}
            {!CONTACT_IS_PLACEHOLDER && <ExternalLink className="size-3" />}
          </a>
        </Card>
      </div>
      {writeRequest && <WriteDialog
        {...writeRequest}
        onClose={() => setWriteRequest(null)}
        onDone={(a) => {
          if (a === "install") setInstalled(true);
        }}
      />}
    </div>
  );
}
