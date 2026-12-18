// The looper (firmware 1.5; src/amplifire/looper.ts, amplifire-nam docs/notes/looper.md): one loop
// with one undo layer, a setting of the pedal (the same in every preset: it plays on across preset
// changes, and is lost at power-off). Its page: the loop as a ring with the playback going round,
// its length and its state named and coloured as the pedal's LOOP light is; the one-button control
// as a big button that does what the LOOP footswitch does (pressed, held), with its
// next action on it, and Stop, Undo / Redo and Clear, each enabled only where it acts; the settings
// in the chain's terms and with the time each gives, asking before one that clears the loop; and the
// footswitches of the Looper mode on the pedal in use, lit as the pedal lights them.
//
// While the page shows, the session asks for the looper's state ten times a second while it is on
// (once a second while it is off); between readings the ring moves by itself (LooperDisplay).

import React from "react";
import { Redo2, Square, Trash2, Undo2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import {
  LooperDisplay,
  NO_LOOPER,
  clearsLoop,
  clockText,
  geometryOf,
  loopLamp,
  loopSeconds,
  oneButton,
  secondsText,
  stateText,
  transportOf,
  undoLamp,
  type Lamp,
  type LooperParams,
  type LooperReading,
} from "@/amplifire/looper";
import type { SchemaParam } from "@/amplifire/schema";
import { switchLayout, switchLists } from "@/amplifire/settings";
import { getChain, getSession, useEditable, useParam, useParams, useReducedMotion, useValues, useView } from "./store";
import { ParamRow } from "./controls";

/** The looper's last reading and when it came, re-rendering with each; null before the first.
 * `slow`: once a second is enough (whether there is a loop), not the live pace. */
export function useLooperReading(slow = false): { reading: LooperReading; at: number } | null {
  const s = getSession();
  const subscribe = React.useCallback((fn: () => void) => s.subscribeLooper(fn, slow), [s, slow]);
  return React.useSyncExternalStore(subscribe, s.getLooper);
}

/** The pedal's lights: red, yellow, both, a slow yellow blink, dark. */
const RED = "#f0483a";
const YELLOW = "#f5c242";

function LampDot({ lamp, size = 12, title }: { lamp: Lamp; size?: number; title?: string }) {
  const reduced = useReducedMotion();
  const lit = lamp !== "dark";
  const colour = lamp === "red" ? RED : lamp === "dark" ? "#3a3733" : YELLOW;
  return (
    <span
      title={title}
      aria-hidden
      className={cn("inline-block shrink-0 rounded-full", lamp === "blink" && !reduced && "animate-pulse")}
      style={{
        width: size,
        height: size,
        background: lamp === "both" ? `linear-gradient(90deg, ${RED} 50%, ${YELLOW} 50%)` : colour,
        boxShadow: lit ? `0 0 ${size * 0.7}px 1px ${lamp === "red" ? RED : YELLOW}88, inset 0 1px 1px #fff8` : "inset 0 1px 2px #000a",
      }}
    />
  );
}

/** "7.4 s", "1:12": a time on the clock, its unit below a minute. */
const timeText = (x: number) => (x < 60 ? `${clockText(x)} s` : clockText(x));

/** The state's colour in text, as the LOOP light shows it. */
const STATE_TONE: Record<Lamp, string> = { red: "text-[#ff7a6e]", both: "text-[#ffb067]", yellow: "text-[#f5c242]", blink: "text-[#d8b45a]", dark: "text-slate-400" };

// ------------------------------------------------------------------ the loop

/** The loop as a ring: recording, the memory filling in red; playing, the playback going round the
 * loop in yellow (red over yellow while overdubbing); stopped, the loop waiting at its start. The
 * length in the middle, and where the playback is. */
function LoopRing({ reading, at, cap, on }: { reading: LooperReading; at: number | null; cap: number; on: boolean }) {
  const display = React.useRef<LooperDisplay | null>(null);
  display.current ??= new LooperDisplay();
  const d = display.current;
  d.cap = cap;
  const arc = React.useRef<SVGCircleElement>(null);
  const head = React.useRef<SVGGElement>(null);
  const length = React.useRef<HTMLSpanElement>(null);
  const where = React.useRef<HTMLSpanElement>(null);
  const reduced = useReducedMotion();
  React.useEffect(() => {
    if (at !== null) d.reply(reading, at);
  }, [d, reading, at]);
  React.useEffect(() => {
    let id = 0;
    const frame = () => {
      d.advance(performance.now());
      const r = d.reading;
      const share =
        r.state === "recording" ? Math.min(1, d.length / cap) : (r.state === "playing" || r.state === "overdubbing") && d.length > 0 ? d.position / d.length : 0;
      arc.current?.setAttribute("stroke-dasharray", `${share} 1`);
      head.current?.setAttribute("transform", `rotate(${share * 360} 120 120)`);
      if (length.current) length.current.textContent = r.state === "empty" ? "–" : clockText(d.length);
      if (where.current)
        where.current.textContent =
          r.state === "recording" ? `of ${secondsText(cap)}` : r.state === "playing" || r.state === "overdubbing" ? `at ${timeText(d.position)}` : r.state === "stopped" ? "at the start" : "";
      id = reduced ? 0 : requestAnimationFrame(frame);
    };
    frame();
    const slow = reduced ? setInterval(frame, 250) : null;
    return () => {
      cancelAnimationFrame(id);
      if (slow) clearInterval(slow);
    };
  }, [d, cap, reduced]);
  const r = reading;
  const lamp = loopLamp(r);
  const hasLoop = r.state !== "empty" && r.state !== "recording";
  const moving = r.state === "playing" || r.state === "overdubbing" || r.state === "recording";
  const arcColour = r.state === "recording" || r.state === "overdubbing" || (r.state === "playing" && r.held) ? RED : YELLOW;
  return (
    <div className="relative shrink-0" style={{ width: 240, height: 240, opacity: on ? 1 : 0.45 }} aria-label={`Loop: ${stateText(r)}${r.state === "empty" ? "" : `, ${timeText(r.length)}`}`} role="img">
      <svg width={240} height={240} className="block" aria-hidden>
        <circle cx={120} cy={120} r={100} fill="none" stroke="#2b2e2c" strokeWidth={16} strokeDasharray={r.state === "empty" ? "3 9" : undefined} />
        {hasLoop && <circle cx={120} cy={120} r={100} fill="none" stroke={YELLOW} strokeOpacity={r.state === "stopped" ? 0.22 : 0.34} strokeWidth={16} />}
        <circle
          ref={arc}
          cx={120}
          cy={120}
          r={100}
          fill="none"
          pathLength={1}
          stroke={arcColour}
          strokeWidth={16}
          strokeDasharray="0 1"
          transform="rotate(-90 120 120)"
          style={{ display: moving ? undefined : "none", filter: `drop-shadow(0 0 6px ${arcColour}66)` }}
        />
        <g ref={head} style={{ display: moving || r.state === "stopped" ? undefined : "none" }}>
          <circle cx={120} cy={20} r={9} fill="#fff8e6" stroke="#151917" strokeWidth={2} />
        </g>
      </svg>
      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-1">
        <span className="flex items-baseline gap-1">
          <span ref={length} className="text-[46px] font-semibold leading-none tabular-nums text-slate-50">
            –
          </span>
          {r.state !== "empty" && r.length < 60 && <span className="text-[16px] text-slate-400">s</span>}
        </span>
        <span className={cn("flex items-center gap-1.5 text-[14px] font-medium", STATE_TONE[lamp])}>
          <LampDot lamp={lamp} size={9} />
          {stateText(r)}
        </span>
        <span ref={where} className="h-4 text-[12px] tabular-nums text-slate-500" />
        {r.full && <span className="text-[11px] font-medium text-[#ff7a6e]">Memory full</span>}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ the controls

/** The big button: the LOOP footswitch, pressed and let go as the mouse or the keys do it (a hold
 * of 1.0 s takes the press back on the pedal; firmware 1.5.1: every press does the next step). */
function LoopButton({ reading, enabled }: { reading: LooperReading; enabled: boolean }) {
  const s = getSession();
  const down = React.useRef(false);
  const press = () => {
    if (down.current || !enabled) return;
    down.current = true;
    s.looperCommand("Press");
  };
  const release = () => {
    if (!down.current) return;
    down.current = false;
    s.looperCommand("Release");
  };
  // disabled while held (switched off, the connection gone): let go
  React.useEffect(() => {
    if (!enabled) release();
  });
  const one = oneButton(reading);
  const more = one.hold ? `Hold: ${one.hold}` : "";
  const look =
    one.press === "Record"
      ? "border-[#ff8a7a]/40 bg-[#b3261e] text-white hover:bg-[#c42d24]"
      : one.press === "Overdub"
        ? "border-[#ffc36b]/40 bg-[linear-gradient(100deg,#b3261e_0%,#b3261e_45%,#c98a1d_100%)] text-white hover:brightness-110"
        : "border-[#fff1b8]/40 bg-[#e0a92a] text-[#231a05] hover:bg-[#ecb535]";
  return (
    <button
      type="button"
      disabled={!enabled}
      aria-label={`${one.press}${more ? ` (${more})` : ""}`}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        press();
      }}
      onPointerUp={release}
      onPointerCancel={release}
      onLostPointerCapture={release}
      onKeyDown={(e) => {
        if (e.key !== " " && e.key !== "Enter") return;
        e.preventDefault();
        if (!e.repeat) press();
      }}
      onKeyUp={(e) => {
        if (e.key !== " " && e.key !== "Enter") return;
        e.preventDefault();
        release();
      }}
      onBlur={release}
      className={cn(
        "flex h-[104px] w-full touch-none select-none flex-col items-center justify-center gap-1 rounded-xl border-2 shadow-[inset_0_1px_#fff4,0_4px_0_#0008] transition-[filter,transform,background-color] active:translate-y-[2px] active:shadow-[inset_0_1px_#fff4,0_2px_0_#0008] disabled:cursor-not-allowed disabled:opacity-40",
        look
      )}
    >
      <span className="text-[26px] font-semibold leading-none tracking-tight">{one.press}</span>
      <span className="h-4 text-[12px] opacity-80">{more}</span>
    </button>
  );
}

function Transport({ reading, enabled }: { reading: LooperReading; enabled: boolean }) {
  const s = getSession();
  const t = transportOf(reading);
  const [asking, setAsking] = React.useState(false);
  const clear = () => (t.clearAsks ? setAsking(true) : s.looperCommand("Clear"));
  return (
    <div className="flex w-[260px] max-w-full flex-col gap-3">
      <LoopButton reading={reading} enabled={enabled} />
      <div className="grid grid-cols-3 gap-2">
        <Button variant="secondary" disabled={!enabled || !t.stop} onClick={() => s.looperCommand("Stop")} className="h-11 flex-col gap-0.5 text-[11px]">
          <Square className="size-4" />
          Stop
        </Button>
        <Button
          variant="secondary"
          disabled={!enabled || !t.undo}
          onClick={() => s.looperCommand("Undo/Redo")}
          className="relative h-11 flex-col gap-0.5 text-[11px]"
          title={t.undo === "Redo" ? "Bring the last overdub back" : "Take the last overdub back"}
        >
          {t.undo === "Redo" ? <Redo2 className="size-4" /> : <Undo2 className="size-4" />}
          {t.undo ?? "Undo"}
          <span className="absolute right-1.5 top-1.5">
            <LampDot lamp={undoLamp(reading)} size={7} />
          </span>
        </Button>
        <Button variant="secondary" disabled={!enabled || !t.clear} onClick={clear} className="h-11 flex-col gap-0.5 text-[11px]">
          <Trash2 className="size-4" />
          Clear
        </Button>
      </div>
      <Ask
        open={asking}
        title="Clear the loop?"
        text={`The ${secondsText(reading.length)} loop ${reading.state === "recording" ? "being recorded " : ""}is lost.`}
        yes="Clear"
        onYes={() => s.looperCommand("Clear")}
        onClose={() => setAsking(false)}
      />
    </div>
  );
}

/** A question with two answers. */
function Ask({ open, title, text, yes, onYes, onClose }: { open: boolean; title: string; text: string; yes: string; onYes: () => void; onClose: () => void }) {
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogTitle className="text-[15px] font-semibold">{title}</DialogTitle>
        <DialogDescription className="text-slate-400">{text}</DialogDescription>
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            Keep it
          </Button>
          <Button
            autoFocus
            onClick={() => {
              onYes();
              onClose();
            }}
          >
            {yes}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

// ------------------------------------------------------------------ the settings

/** Two choices side by side, each with a second line (the time it gives, what it means). */
function Pair({
  label,
  param,
  values,
  lines,
  set,
  disabled,
  checked,
}: {
  label: string;
  param: SchemaParam;
  values: ArrayLike<number>;
  lines: string[];
  set: (raw: number) => void;
  disabled?: boolean;
  /** The value in force where it is not the one set (mono at First). */
  checked?: number;
}) {
  const editable = useEditable();
  const raw = checked ?? values[param.index];
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-[12px] text-slate-400">{label}</span>
      <div role="radiogroup" aria-label={label} className="grid grid-cols-2 gap-1.5">
        {param.values.map((name, i) => (
          <button
            key={name}
            type="button"
            role="radio"
            aria-checked={raw === i}
            disabled={!editable || disabled}
            onClick={() => set(i)}
            className={cn(
              "flex flex-col items-start gap-0.5 rounded-md border px-2.5 py-1.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-sky-500 disabled:cursor-not-allowed",
              raw === i ? "border-sky-500 bg-slate-800" : "border-slate-700 hover:border-slate-500",
              disabled && raw !== i && "opacity-40"
            )}
          >
            <span className={cn("text-[13px] font-medium", raw === i ? "text-slate-50" : "text-slate-300")}>{name}</span>
            <span className="text-[11px] leading-snug text-slate-500">{lines[i]}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

/** The chain's names round the looper's place: "Guitar › Drop › LOOP › Noise gate", "Reverb › Out › LOOP". */
function placePath(first: boolean): string[] {
  const units = getChain().units;
  const name = (i: number) => units[i]?.block.short || units[i]?.block.name || "";
  if (first) {
    // behind the Drop where the chain has it (it runs right behind the input), in front of the rest
    const k = units[0]?.block.id === "drop" ? 1 : 0;
    return ["Guitar", ...(k ? [name(0)] : []), "LOOP", name(k)].filter(Boolean);
  }
  const n = units.length;
  return [name(n - 2), name(n - 1), "LOOP"].filter(Boolean);
}

/** The looper's settings (on its page and in Setup): its place in the chain's terms, the rate and the
 * channels with the time each gives, the level and the switch delay. A change that clears the loop
 * (place, rate or channels while there is one) asks first. */
export function LooperSettings() {
  const s = getSession();
  const lp = s.looperParams;
  const editable = useEditable();
  // (whether there is a loop: the page beside it reads it live)
  const got = useLooperReading(true);
  const values = useParams(lp ? [lp.on.index, lp.pos.index, lp.rate.index, lp.mono.index] : []);
  const [ask, setAsk] = React.useState<{ index: number; raw: number; text: string } | null>(null);
  if (!lp) return null;
  const g = geometryOf(lp, values);
  const r = got?.reading ?? NO_LOOPER;
  const loop = r.engine && r.state !== "empty";
  const set = (p: SchemaParam, raw: number) => {
    if (values[p.index] === raw) return;
    if (loop && clearsLoop(lp, values, p.index, raw))
      setAsk({ index: p.index, raw, text: `${p.name} ${p.values[raw]} clears the ${secondsText(r.length)} loop: a loop is kept at one place, rate and channel count.` });
    else s.setParam(p.index, raw);
  };
  const first = placePath(true);
  const last = placePath(false);
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1.5">
        <span className="text-[12px] text-slate-400">{lp.pos.name}</span>
        <div role="radiogroup" aria-label={lp.pos.name} className="flex flex-col gap-1.5">
          {lp.pos.values.map((name, i) => {
            const isFirst = name === "First";
            const on = values[lp.pos.index] === i;
            return (
              <button
                key={name}
                type="button"
                role="radio"
                aria-checked={on}
                disabled={!editable}
                onClick={() => set(lp.pos, i)}
                className={cn(
                  "flex flex-col gap-1 rounded-md border px-2.5 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-sky-500",
                  on ? "border-sky-500 bg-slate-800" : "border-slate-700 hover:border-slate-500"
                )}
              >
                <span className="flex items-baseline gap-2">
                  <span className={cn("text-[13px] font-medium", on ? "text-slate-50" : "text-slate-300")}>{name}</span>
                  <span className="text-[11px] text-slate-500">{isFirst ? "mono" : "stereo or mono"}</span>
                </span>
                <span className="flex flex-wrap items-center gap-1 text-[11px]">
                  {(isFirst ? first : last).map((x, k) => (
                    <React.Fragment key={k}>
                      {k > 0 && <span className="text-slate-600">›</span>}
                      <span className={x === "LOOP" ? "rounded bg-[#f5c242]/15 px-1 font-semibold text-[#f5c242]" : "text-slate-400"}>{x}</span>
                    </React.Fragment>
                  ))}
                  {!isFirst && <span className="text-slate-600">› level</span>}
                </span>
                <span className="text-[11px] leading-snug text-slate-500">
                  {isFirst ? "The loop plays through the preset in use: it sounds as each preset does." : "The loop keeps the sound it was recorded with, whatever the preset."}
                </span>
              </button>
            );
          })}
        </div>
      </div>
      <Pair
        label={lp.rate.name}
        param={lp.rate}
        values={values}
        set={(raw) => set(lp.rate, raw)}
        lines={lp.rate.values.map((v) => `${secondsText(loopSeconds({ fullRate: v === "Full", mono: g.mono }))}${v === "Full" ? ", the whole band" : ", to 10 kHz"}`)}
      />
      <Pair
        label={lp.mono.name}
        param={lp.mono}
        values={values}
        set={(raw) => set(lp.mono, raw)}
        disabled={g.first}
        checked={g.first ? lp.mono.values.indexOf("Mono") : undefined}
        lines={lp.mono.values.map((v) => (g.first && v === "Stereo" ? "not at First" : secondsText(loopSeconds({ fullRate: g.fullRate, mono: v === "Mono" }))))}
      />
      {lp.level && <ParamRow param={lp.level} />}
      {lp.comp && (
        <div className="flex flex-col gap-1">
          <ParamRow param={lp.comp} />
          <span className="text-[11px] leading-snug text-slate-500">A footswitch's recording and overdub ends are moved back by this much (MIDI and the editor's: none).</span>
        </div>
      )}
      <Ask
        open={!!ask}
        title="Clear the loop?"
        text={ask?.text ?? ""}
        yes="Change and clear"
        onYes={() => ask && s.setParam(ask.index, ask.raw)}
        onClose={() => setAsk(null)}
      />
    </div>
  );
}

// ------------------------------------------------------------------ the footswitches

const ROLE: Record<string, string> = { loop: "LOOP", stop: "STOP", undo: "UNDO", clear: "CLEAR" };

/** A Stomp list entry as a footswitch's label: what it toggles, Tap, Tuner, a looper function. */
function stompLabel(fn: SchemaParam | undefined, par: SchemaParam | undefined, values: ArrayLike<number>): string {
  const s = getSession();
  if (!fn) return "";
  const does = fn.values[values[fn.index]] ?? "";
  if (/toggle/i.test(does)) {
    const target = par ? s.schema.unref(values[par.index]) : undefined;
    const b = target && s.schema.block(target.block);
    return b ? b.short || b.name : "–";
  }
  if (does === "None") return "–";
  return does === "Tap tempo" ? "Tap" : does;
}

/** The pedal's footswitches in the Looper mode, as they sit, lit as the pedal lights them; the mode
 * in force, and the MIDI controllers set to the looper. */
function LooperFootswitches({ reading }: { reading: LooperReading }) {
  const s = getSession();
  const view = useView();
  const editable = useEditable();
  const values = useValues();
  const layout = switchLayout(view.versions?.model, view.hello?.firmware);
  const mode = s.schema.param("panel.fs_mode");
  const raw = useParam(mode?.index);
  const looperRaw = mode ? mode.values.indexOf("Looper") : -1;
  const inMode = looperRaw >= 0 && raw === looperRaw;
  const lists = switchLists(s.schema);
  const stompEntry = (label: string) => {
    const k = layout.stomp ? layout.stomp.indexOf(label) : label === "0" ? 9 : Number(label) - 1;
    return lists.stomp[k];
  };
  const midi: string[] = [];
  for (let i = 0; s.schema.param(`panel.cc_fn${i}`); i++) {
    const fn = s.schema.param(`panel.cc_fn${i}`)!;
    const num = s.schema.param(`panel.cc_num${i}`);
    const does = fn.values[values[fn.index]] ?? "";
    if (num && values[num.index] >= 0 && /^loop/i.test(does)) midi.push(`CC ${values[num.index]} ${does}`);
  }
  return (
    <section aria-label="Footswitches in Looper mode" className="flex flex-col gap-3 rounded-xl border border-slate-800 bg-slate-900 p-4 lg:col-span-2">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <h3 className="text-[14px] font-semibold text-slate-100">Footswitches in Looper mode</h3>
        {mode && (
          <span className="text-[12px] text-slate-400">
            {inMode ? "The pedal is in Looper mode." : `The pedal is in ${mode.values[raw] ?? "another"} mode.`}
          </span>
        )}
        {mode && looperRaw >= 0 && !inMode && (
          <Button size="sm" variant="secondary" disabled={!editable} onClick={() => s.setParam(mode.index, looperRaw)}>
            Use Looper mode
          </Button>
        )}
        <span className="ml-auto text-[11px] text-slate-500">{layout.hold}</span>
      </div>
      <div className={cn("flex w-fit max-w-full flex-col gap-2 overflow-x-auto rounded-lg border border-[#0c0c0b] bg-[#26292a] p-3 shadow-[inset_0_1px_#fff2,0_3px_0_#0008]", !inMode && "opacity-60")}>
        {layout.rows.map((row, k) => (
          <div key={k} className="flex gap-2">
            {row.map((label) => {
              const arrow = label === layout.arrows.up ? "up" : label === layout.arrows.down ? "down" : null;
              const role = layout.looper[label];
              const [fn, par] = !arrow && !role ? stompEntry(label) ?? [] : [];
              const lamp: Lamp = role === "loop" ? loopLamp(reading) : role === "undo" ? undoLamp(reading) : "dark";
              const text = arrow ? (arrow === "up" ? "▲" : "▼") : role ? (role === "undo" && reading.undone ? "REDO" : ROLE[role]) : stompLabel(fn, par, values);
              // STOP held 1 s and let go starts the loop from the top, overdubbing (firmware 1.5.1); the 3's STOP held clears
              const stopSub = Object.values(layout.looper).includes("clear") ? "hold: top+dub" : "hold: clear";
              const sub = arrow ? (arrow === "up" ? "hold: mode" : "hold: tuner") : role === "clear" ? "hold" : role === "stop" ? stopSub : role === "undo" ? "undo/redo" : role === "loop" ? "rec/play/dub" : "";
              return (
                <div
                  key={label}
                  className={cn(
                    "flex w-[96px] shrink-0 flex-col items-center gap-1 rounded-md border px-1.5 pb-1.5 pt-2",
                    role ? "border-[#f5c242]/45 bg-[#2f3230]" : "border-[#151716] bg-[#222524]"
                  )}
                >
                  <LampDot lamp={lamp} size={9} />
                  <span className={cn("max-w-full truncate text-[12px] font-semibold", role ? "text-slate-50" : arrow ? "text-slate-300" : "text-slate-400")}>{text}</span>
                  <span className="h-3 whitespace-nowrap text-[9px] uppercase leading-3 text-slate-500">{sub}</span>
                  <span
                    aria-hidden
                    className="mt-0.5 size-7 rounded-full border border-[#484748] shadow-[0_2px_0_#0009,inset_1px_1px_#fff8]"
                    style={{ background: "radial-gradient(circle, transparent 47%, #fff 49%, #686965 51%, #1a1b1a 56%, transparent 59%), conic-gradient(from 22deg, #777873, #faf8ee 10%, #989992 19%, #454744 29%, #e4e6e3 43%, #fff 48%, #898d90 62%, #dddcd7 82%, #777873)" }}
                  />
                  <span className="text-[10px] tabular-nums text-slate-500">{arrow && !/^\d$/.test(label) ? "" : label}</span>
                </div>
              );
            })}
          </div>
        ))}
      </div>
      <span className="text-[12px] text-slate-500">{layout.notes.looper}</span>
      {midi.length > 0 && <span className="text-[12px] text-slate-400">MIDI: {midi.join(" · ")}</span>}
      <span className="text-[12px] text-slate-500">
        On the Standard build the Room pauses while a loop records or plays, and comes back when you stop it. The Fast build keeps it playing (see the Firmware tab).
      </span>
    </section>
  );
}

// ------------------------------------------------------------------ the page

function Notice({ tone, children }: { tone: "red" | "amber"; children: React.ReactNode }) {
  return (
    <p
      className={cn(
        "rounded-md border px-3 py-2 text-[12px]",
        tone === "red" ? "border-red-500/40 bg-red-950/30 text-red-200" : "border-amber-500/40 bg-amber-950/20 text-amber-200"
      )}
    >
      {children}
    </p>
  );
}

export function LooperView() {
  const s = getSession();
  const lp = s.looperParams as LooperParams;
  const editable = useEditable();
  const view = useView();
  const values = useParams([lp.on.index, lp.pos.index, lp.rate.index, lp.mono.index]);
  const got = useLooperReading();
  const on = values[lp.on.index] !== 0;
  const g = geometryOf(lp, values);
  const cap = loopSeconds(g);
  const r = got?.reading ?? NO_LOOPER;
  const missing = got !== null && !r.engine;
  const enabled = editable && on && r.engine && !(r.bad && r.state === "empty");
  const lamp = loopLamp(r);
  const setOn = (v: boolean) => s.setParam(lp.on.index, v ? 1 : 0);
  return (
    <div className="af-looper grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
      <section aria-label="Looper" className="flex min-w-0 flex-col gap-5 rounded-xl border border-slate-800 bg-slate-900 p-4">
        <header className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <h2 className="text-[17px] font-semibold text-slate-100">Looper</h2>
          <label className="flex items-center gap-2 text-[12px] text-slate-300">
            <Switch checked={on} disabled={!editable} onCheckedChange={setOn} aria-label="Looper on" className="data-[state=checked]:bg-sky-500" />
            {on ? "On" : "Off"}
          </label>
          {got && r.engine && (
            <span className={cn("flex items-center gap-1.5 text-[12px]", STATE_TONE[lamp])}>
              <LampDot lamp={lamp} size={8} />
              {stateText(r)}
            </span>
          )}
          <span className="ml-auto text-[12px] tabular-nums text-slate-400">
            {g.first ? "First" : "Last"} · {g.mono ? "mono" : "stereo"} · {g.fullRate ? "full rate" : "half rate"} · up to {secondsText(cap)}
          </span>
        </header>

        {!s.looperReported && <Notice tone="amber">This pedal's firmware does not report the looper's state.</Notice>}
        {missing &&
          (view.flags.has("dsp2_away") ? (
            <Notice tone="amber">The amp DSP is not running: there is no looper without it.</Notice>
          ) : (
            <Notice tone="amber">The amp DSP's firmware has no looper. Install firmware 1.5.0 again (Firmware tab): it writes both DSPs.</Notice>
          ))}
        {r.bad && <Notice tone="red">The looper's memory, on the amp DSP, failed its check at start-up: it does not record.</Notice>}
        {r.wait && <Notice tone="amber">Overdub refused for a moment: the looper is still freeing its undo layer.</Notice>}

        <div className="flex flex-wrap items-center justify-center gap-x-12 gap-y-6 py-2">
          <LoopRing reading={r} at={got?.at ?? null} cap={cap} on={on} />
          {on ? (
            <Transport reading={r} enabled={enabled} />
          ) : (
            <div className="flex w-[260px] flex-col items-center gap-3 text-center">
              <span className="text-[28px] font-semibold text-slate-600">Looper off</span>
              <Button disabled={!editable} onClick={() => setOn(true)}>
                Switch the looper on
              </Button>
            </div>
          )}
        </div>
      </section>

      <section aria-label="Looper settings" className="flex flex-col gap-3 rounded-xl border border-slate-800 bg-slate-900 p-4">
        <div className="flex items-baseline gap-3">
          <h3 className="text-[14px] font-semibold text-slate-100">Settings</h3>
          <span className="text-[12px] text-slate-500">the same in every preset</span>
        </div>
        <LooperSettings />
        <span className="border-t border-slate-800 pt-2 text-[11px] leading-snug text-slate-500">
          The loop plays on when you change presets. It is not kept at power-off.
        </span>
      </section>

      <LooperFootswitches reading={r} />
    </div>
  );
}
