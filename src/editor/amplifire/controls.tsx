// The controls a parameter is shown with, chosen by what the schema says it is: a knob or a
// fader for a value (spread over its travel by its taper), a switch, a choice for an enum,
// a parameter picker for a reference. Every control reads and writes its own parameter
// through the session: a change shows at once and goes to the pedal at the link's pace.
//
// Keys on a knob or fader: arrows move a hundredth of the travel (Shift: one step of the
// value), Page Up/Down a tenth, Home/End to the ends; Enter types a value; double-click
// gives the default. Dragging: up or right raises; Shift while dragging is fine adjustment.
// The wheel moves a focused control.

import React from "react";
import { cn } from "@/lib/utils";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectSeparator, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import {
  clampRaw,
  formatValue,
  fromPosition,
  paramLabel,
  parseValue,
  position,
  type SchemaParam,
} from "@/amplifire/schema";
import { isExpressionRef, isToggleRef, suggestedTargets, toggleTargets } from "@/amplifire/expression";
import { PAN_MOVES, panText, parsePan, snapPan } from "@/amplifire/pan";
import { auxChoices, auxLit, auxNote, isAuxLevel } from "@/amplifire/auxLevel";
import { SECOND_KEYS, SECOND_RULE, SHORTCUT_LABEL, SHORTCUT_TEXT, doublerShortcut } from "@/amplifire/doubler";
import { rotaryMixFollow } from "@/amplifire/rotary";
import { modPlaceFollow, modRateFollow } from "@/amplifire/mod";
import { PLACE_KEYS, offeredReason, placeNote, valueOffered } from "@/amplifire/place";
import { getSession, isCount, useEditable, useParam, useParams } from "./store";
import { ChevronsUpDown } from "lucide-react";
import { useStandaloneEditor } from "./presentation";

/** Raw value after a step of `amount` (a share of the travel) or of `steps` raw steps. */
function stepRaw(p: SchemaParam, raw: number, amount: number, steps = 0) {
  if (steps) return clampRaw(p, raw + steps);
  const next = fromPosition(p, position(p, raw) + amount);
  // at least one raw step, so that every key press moves
  if (next === raw && amount) return clampRaw(p, raw + Math.sign(amount));
  return next;
}

interface DragState {
  x: number;
  y: number;
  pos: number;
  raw: number;
}

/** What knobs and faders share: drag, keys, wheel, double-click, typing a value. `snap`: where
 * a drag rests (a pan on its centre when near it). */
function useValueControl(p: SchemaParam, axis: "vertical" | "horizontal", travelPx: number, snap: (raw: number) => number = (r) => r) {
  const s = getSession();
  const raw = useParam(p.index);
  const editable = useEditable();
  const drag = React.useRef<DragState | null>(null);
  const ref = React.useRef<HTMLDivElement | null>(null);
  const [typing, setTyping] = React.useState(false);

  const set = React.useCallback((r: number) => s.setParam(p.index, r), [s, p.index]);

  const onPointerDown = (e: React.PointerEvent) => {
    if (!editable || e.button !== 0) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    (e.currentTarget as HTMLElement).focus();
    drag.current = { x: e.clientX, y: e.clientY, pos: position(p, raw), raw };
    s.beginGesture(p.index);
    e.preventDefault();
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const along = axis === "vertical" ? d.y - e.clientY + (e.clientX - d.x) * 0.25 : e.clientX - d.x - (e.clientY - d.y) * 0.25;
    if (e.shiftKey) {
      // fine: a step of the value per few pixels, from where the drag stands now
      const steps = Math.trunc(along / 4);
      set(clampRaw(p, d.raw + steps));
      return;
    }
    set(snap(fromPosition(p, d.pos + along / travelPx)));
  };
  const end = (e: React.PointerEvent) => {
    if (!drag.current) return;
    drag.current = null;
    s.endGesture(p.index);
    (e.currentTarget as HTMLElement).releasePointerCapture?.(e.pointerId);
  };
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!editable) return;
    const k = e.key;
    let next: number | undefined;
    if (k === "ArrowUp" || k === "ArrowRight") next = e.shiftKey ? stepRaw(p, raw, 0, 1) : stepRaw(p, raw, 0.01);
    else if (k === "ArrowDown" || k === "ArrowLeft") next = e.shiftKey ? stepRaw(p, raw, 0, -1) : stepRaw(p, raw, -0.01);
    else if (k === "PageUp") next = stepRaw(p, raw, 0.1);
    else if (k === "PageDown") next = stepRaw(p, raw, -0.1);
    else if (k === "Home") next = p.min;
    else if (k === "End") next = p.max;
    else if (k === "Enter") {
      setTyping(true);
      e.preventDefault();
      return;
    }
    if (next !== undefined) {
      e.preventDefault();
      set(next);
    }
  };
  // the wheel, on a focused control only (so that the page still scrolls under the mouse)
  React.useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (document.activeElement !== el || !getSession().editable) return;
      e.preventDefault();
      const r = getSession().values[p.index];
      const dir = e.deltaY < 0 ? 1 : -1;
      s.setParam(p.index, e.shiftKey ? stepRaw(p, r, 0, dir) : stepRaw(p, r, dir * 0.01));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [p, s]);

  const a11y = {
    role: "slider",
    tabIndex: editable ? 0 : -1,
    "aria-label": p.name,
    "aria-valuemin": p.min,
    "aria-valuemax": p.max,
    "aria-valuenow": raw,
    "aria-valuetext": formatValue(p, raw),
    "aria-disabled": !editable,
  } as const;

  return {
    raw,
    editable,
    ref,
    typing,
    setTyping,
    set,
    handlers: {
      onPointerDown,
      onPointerMove,
      onPointerUp: end,
      onPointerCancel: end,
      onKeyDown,
      onDoubleClick: () => editable && set(p.default),
    },
    a11y,
  };
}

/** Typing a value in the parameter's unit (or as `format` and `parse` have it: a pan's "L 40"). */
function ValueEntry({
  p,
  raw,
  done,
  className,
  format = (r) => formatValue(p, r, { unit: false }),
  parse = (t) => parseValue(p, t),
}: {
  p: SchemaParam;
  raw: number;
  done: (raw?: number) => void;
  className?: string;
  format?: (raw: number) => string;
  parse?: (text: string) => number | undefined;
}) {
  const [text, setText] = React.useState(format(raw));
  const bad = parse(text) === undefined;
  return (
    <input
      autoFocus
      className={cn(
        "w-full min-w-0 rounded bg-slate-950 px-1 text-center text-[12px] tabular-nums text-slate-100 outline-none ring-1",
        bad ? "ring-red-500" : "ring-sky-500",
        className
      )}
      value={text}
      onChange={(e) => setText(e.target.value)}
      onFocus={(e) => e.target.select()}
      onBlur={() => done(parse(text))}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Enter") done(parse(text));
        if (e.key === "Escape") done(undefined);
      }}
      aria-label={`${p.name} value`}
    />
  );
}

const KNOB = { lg: 76, md: 58, sm: 44 };

/** A rotary control: 270 degrees of travel; a value around zero lights from zero. */
export function Knob({
  param: p,
  size = "md",
  label,
  accent,
}: {
  param: SchemaParam;
  size?: keyof typeof KNOB;
  label?: string;
  accent?: string;
}) {
  const c = useValueControl(p, "vertical", 220);
  const standalone = useStandaloneEditor();
  const capId = React.useId();
  const px = standalone ? ({ lg: 88, md: 64, sm: 44 })[size] : KNOB[size];
  const r = px / 2 - 5;
  const cx = px / 2;
  const pos = position(p, c.raw);
  const zero = p.min < 0 && p.max > 0 ? position(p, 0) : 0;
  const ang = (t: number) => (-135 + 270 * t) * (Math.PI / 180);
  const pt = (t: number, rr = r) => [cx + rr * Math.sin(ang(t)), cx - rr * Math.cos(ang(t))];
  const arc = (t0: number, t1: number) => {
    const [a0, a1] = t0 <= t1 ? [t0, t1] : [t1, t0];
    const [x0, y0] = pt(a0);
    const [x1, y1] = pt(a1);
    return `M ${x0} ${y0} A ${r} ${r} 0 ${(a1 - a0) * 270 > 180 ? 1 : 0} 1 ${x1} ${y1}`;
  };
  const [hx, hy] = pt(pos, r - 7);
  const [ix, iy] = pt(pos, r * 0.25);
  return (
    <div className="af-knob flex w-fit flex-col items-center gap-1" data-size={size} title={`${p.name}: ${formatValue(p, c.raw)}`}>
      <div
        ref={c.ref}
        {...c.a11y}
        {...c.handlers}
        className={cn(
          "relative rounded-full outline-none focus-visible:ring-2 focus-visible:ring-sky-500 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-900",
          c.editable ? "cursor-ns-resize" : "opacity-50"
        )}
        style={{ width: px, height: px, touchAction: "none" }}
      >
        <svg width={px} height={px} viewBox={`0 0 ${px} ${px}`} className="block" aria-hidden>
          {standalone && <defs><linearGradient id={capId} x1="0" y1="0" x2="0.7" y2="1">
            <stop offset="0" stopColor="#dfddd6" /><stop offset="0.48" stopColor="#b5b4ac" /><stop offset="1" stopColor="#82837e" />
          </linearGradient></defs>}
          <circle cx={cx} cy={cx} r={r - 3} className="fill-slate-800 stroke-slate-950" strokeWidth={2} />
          <path d={arc(0, 1)} className="stroke-slate-700" strokeWidth={3} fill="none" strokeLinecap="round" />
          {pos !== zero && (
            <path className="af-knob-arc" d={arc(zero, pos)} stroke={accent ?? (standalone ? "var(--block-colour, #d6b581)" : "#38bdf8")} strokeWidth={3} fill="none" strokeLinecap="round" />
          )}
          {standalone && <circle cx={cx} cy={cx} r={r - 10} fill={`url(#${capId})`} stroke="#dad8cf" strokeOpacity="0.25" />}
          <line x1={ix} y1={iy} x2={hx} y2={hy} className="af-knob-pointer stroke-slate-100" strokeWidth={2} strokeLinecap="round" />
        </svg>
      </div>
      <div className="flex h-[18px] w-full min-w-[56px] items-center justify-center px-0.5">
        {c.typing ? (
          <ValueEntry
            p={p}
            raw={c.raw}
            done={(v) => {
              c.setTyping(false);
              if (v !== undefined) c.set(v);
            }}
          />
        ) : (
          <button
            type="button"
            tabIndex={-1}
            disabled={!c.editable}
            onClick={() => c.setTyping(true)}
            className="whitespace-nowrap rounded text-center text-[12px] leading-none tabular-nums text-slate-100 hover:text-sky-300"
          >
            {formatValue(p, c.raw)}
          </button>
        )}
      </div>
      <div className={cn("af-knob-label max-w-[96px] text-center leading-tight text-slate-400", size === "lg" ? "text-[12px]" : "text-[11px]")}>
        {label ?? p.name}
      </div>
    </div>
  );
}

/** A horizontal control for the fine tuning rows: label, track, value. */
export function Fader({ param: p, label }: { param: SchemaParam; label?: string | null }) {
  const c = useValueControl(p, "horizontal", 260);
  const pos = position(p, c.raw);
  const zero = p.min < 0 && p.max > 0 ? position(p, 0) : 0;
  const [a, b] = pos >= zero ? [zero, pos] : [pos, zero];
  return (
    <div
      className={cn(
        "af-fader grid items-center gap-2",
        label === null ? "grid-cols-[minmax(80px,1fr)_60px]" : "grid-cols-[minmax(84px,1fr)_minmax(96px,2fr)_64px]"
      )}
      title={p.name}
    >
      {label !== null && <span className="truncate text-[12px] text-slate-400">{label ?? p.name}</span>}
      <div
        ref={c.ref}
        {...c.a11y}
        {...c.handlers}
        className={cn(
          "relative h-5 rounded outline-none focus-visible:ring-2 focus-visible:ring-sky-500",
          c.editable ? "cursor-ew-resize" : "opacity-50"
        )}
        style={{ touchAction: "none" }}
      >
        <div className="absolute inset-x-0 top-1/2 h-1 -translate-y-1/2 rounded-full bg-slate-700" />
        <div
          className="absolute top-1/2 h-1 -translate-y-1/2 rounded-full bg-sky-400"
          style={{ left: `${a * 100}%`, width: `${(b - a) * 100}%` }}
        />
        <div
          className="absolute top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full border border-slate-950 bg-slate-100"
          style={{ left: `${pos * 100}%` }}
        />
      </div>
      <div className="flex h-5 items-center justify-end">
        {c.typing ? (
          <ValueEntry
            p={p}
            raw={c.raw}
            done={(v) => {
              c.setTyping(false);
              if (v !== undefined) c.set(v);
            }}
          />
        ) : (
          <button
            type="button"
            tabIndex={-1}
            disabled={!c.editable}
            onClick={() => c.setTyping(true)}
            className="whitespace-nowrap rounded text-right text-[12px] leading-none tabular-nums text-slate-200 hover:text-sky-300"
          >
            {formatValue(p, c.raw)}
          </button>
        )}
      </div>
    </div>
  );
}

/** A pan: left, centre, right, the centre marked and a drag resting on it when near; the value
 * as the pedal says it ("L 100", "C", "R 40", typed the same way); Centre (or a double-click)
 * puts it back. Under its name, what it moves. */
export function PanSlider({ param: p, label }: { param: SchemaParam; label?: string }) {
  const c = useValueControl(p, "horizontal", 240, snapPan);
  const pos = position(p, c.raw);
  const mid = position(p, 0);
  const [a, b] = pos >= mid ? [mid, pos] : [pos, mid];
  return (
    <div className="af-pan-slider flex w-[320px] flex-col gap-1">
      <div className="flex items-end justify-between gap-3">
        <div className="flex min-w-0 flex-col">
          <span className="text-[12px] text-slate-300">{label ?? p.name}</span>
          {PAN_MOVES[p.key] && (
            <span className="truncate text-[11px] text-slate-500" title={PAN_MOVES[p.key]}>
              {PAN_MOVES[p.key]}
            </span>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <div className="flex h-6 w-12 items-center justify-end">
            {c.typing ? (
              <ValueEntry
                p={p}
                raw={c.raw}
                format={panText}
                parse={parsePan}
                done={(v) => {
                  c.setTyping(false);
                  if (v !== undefined) c.set(v);
                }}
              />
            ) : (
              <button
                type="button"
                tabIndex={-1}
                disabled={!c.editable}
                onClick={() => c.setTyping(true)}
                className="whitespace-nowrap rounded text-right text-[13px] leading-none tabular-nums text-slate-100 hover:text-sky-300"
              >
                {panText(c.raw)}
              </button>
            )}
          </div>
          <button
            type="button"
            disabled={!c.editable || c.raw === 0}
            onClick={() => c.set(0)}
            className="h-6 rounded-md border border-slate-700 px-2 text-[11px] text-slate-300 hover:border-slate-500 hover:text-slate-100 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-sky-500 disabled:pointer-events-none disabled:opacity-40"
          >
            Centre
          </button>
        </div>
      </div>
      <div
        ref={c.ref}
        {...c.a11y}
        aria-valuetext={panText(c.raw)}
        {...c.handlers}
        className={cn("relative h-6 rounded outline-none focus-visible:ring-2 focus-visible:ring-sky-500", c.editable ? "cursor-ew-resize" : "opacity-50")}
        style={{ touchAction: "none" }}
      >
        <div className="absolute inset-x-0 top-1/2 h-1 -translate-y-1/2 rounded-full bg-slate-700" />
        <div className="absolute top-1/2 h-3 w-px -translate-y-1/2 bg-slate-400" style={{ left: `${mid * 100}%` }} />
        <div className="absolute top-1/2 h-1 -translate-y-1/2 rounded-full bg-sky-400" style={{ left: `${a * 100}%`, width: `${(b - a) * 100}%` }} />
        <div
          className="absolute top-1/2 size-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border border-slate-950 bg-slate-100"
          style={{ left: `${pos * 100}%` }}
        />
      </div>
      <div className="flex justify-between text-[10px] leading-none text-slate-500">
        <span>L</span>
        <span>C</span>
        <span>R</span>
      </div>
    </div>
  );
}

/** A whole number with buttons on either side: slots, MIDI numbers, LED bits. */
export function NumberField({ param: p, label, compact }: { param: SchemaParam; label?: string; compact?: boolean }) {
  const s = getSession();
  const raw = useParam(p.index);
  const editable = useEditable();
  const [text, setText] = React.useState<string | null>(null);
  const field = (
    <div className="flex h-7 w-fit items-center rounded-md border border-slate-700 bg-slate-900">
      <button
        type="button"
        disabled={!editable || raw <= p.min}
        className="h-full w-6 text-slate-400 hover:text-slate-100 disabled:opacity-30"
        onClick={() => s.setParam(p.index, raw - 1)}
        aria-label={`${p.name} down`}
      >
        -
      </button>
      <input
        className="h-full w-12 bg-transparent text-center text-[12px] tabular-nums text-slate-100 outline-none focus-visible:ring-1 focus-visible:ring-sky-500"
        value={text ?? String(raw)}
        disabled={!editable}
        aria-label={p.name}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => {
          const v = text === null ? undefined : parseValue(p, text);
          if (v !== undefined) s.setParam(p.index, v);
          setText(null);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") (e.target as HTMLInputElement).blur();
          if (e.key === "ArrowUp") s.setParam(p.index, raw + 1);
          if (e.key === "ArrowDown") s.setParam(p.index, raw - 1);
        }}
      />
      <button
        type="button"
        disabled={!editable || raw >= p.max}
        className="h-full w-6 text-slate-400 hover:text-slate-100 disabled:opacity-30"
        onClick={() => s.setParam(p.index, raw + 1)}
        aria-label={`${p.name} up`}
      >
        +
      </button>
    </div>
  );
  if (compact) return field;
  return (
    <label className="flex items-center justify-between gap-3">
      <span className="truncate text-[12px] text-slate-400">{label ?? p.name}</span>
      {field}
    </label>
  );
}

export function Toggle({ param: p, label, compact }: { param: SchemaParam; label?: string; compact?: boolean }) {
  const s = getSession();
  const raw = useParam(p.index);
  const editable = useEditable();
  const sw = (
    <Switch
      checked={!!raw}
      disabled={!editable}
      onCheckedChange={(on) => s.setParam(p.index, on ? 1 : 0)}
      aria-label={label ?? p.name}
      className="data-[state=checked]:bg-sky-500"
    />
  );
  if (compact) return sw;
  return (
    <label className="flex items-center justify-between gap-3">
      <span className="truncate text-[12px] text-slate-400">{label ?? p.name}</span>
      {sw}
    </label>
  );
}

/** An enum's values as buttons side by side. */
/** `options`: the values offered, where a mode leaves some out (all by default); `checked`: the one
 * shown chosen, where another value plays as it; `why`: a value not to be chosen now, and why. */
export function Segmented({
  param: p,
  label,
  options,
  checked,
  why,
}: {
  param: SchemaParam;
  label?: string;
  options?: number[];
  checked?: number;
  why?: (i: number) => string | null;
}) {
  const raw = useParam(p.index);
  const editable = useEditable();
  const on = checked ?? raw;
  return (
    <div role="radiogroup" aria-label={label ?? p.name} className="af-segmented flex w-fit shrink-0 rounded-md border border-slate-700 bg-slate-900 p-0.5">
      {(options ?? p.values.map((_, i) => i)).map((i) => (
        <button
          key={p.values[i]}
          type="button"
          role="radio"
          aria-checked={on === i}
          disabled={!editable || (!!why?.(i) && on !== i)}
          title={why?.(i) ?? undefined}
          onClick={() => chooseEnum(p, i)}
          className={cn(
            "whitespace-nowrap rounded px-2 py-0.5 text-[12px] transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-sky-500",
            on === i ? "bg-sky-600 text-white" : "text-slate-300 hover:bg-slate-800 disabled:hover:bg-transparent",
            why?.(i) && "opacity-40"
          )}
        >
          {p.values[i]}
        </button>
      ))}
    </div>
  );
}

/** An enum's entries for a list. The delay's Doubler, on a schema with the Doubler block, is a
 * shortcut that converts (doubler.ts doublerShortcut): set apart at the end and said as such. */
export function EnumItems({ param: p }: { param: SchemaParam }) {
  const shortcut = doublerShortcut(getSession().schema, p);
  return (
    <>
      {p.values.map((v, i) =>
        i === shortcut ? (
          <React.Fragment key={v + i}>
            <SelectSeparator />
            <SelectItem value={String(i)} title={SHORTCUT_TEXT}>
              {SHORTCUT_LABEL}
            </SelectItem>
          </React.Fragment>
        ) : (
          <SelectItem key={v + i} value={String(i)}>
            {v}
          </SelectItem>
        )
      )}
    </>
  );
}

/** An enum chosen in the editor. A mode change brings the value its mode wants where the firmware has
 * one default for all (rotary.ts: the rotary's Mix; mod.ts: the Mod's Rate), each sent as an ordinary
 * set right after it. */
export function chooseEnum(p: SchemaParam, value: number) {
  const s = getSession();
  const follow = [...rotaryMixFollow(s.schema, p, value, s.values), ...modRateFollow(s.schema, p, value, s.values), ...modPlaceFollow(s.schema, p, value, s.values)];
  s.setParam(p.index, value);
  for (const f of follow) s.setParam(f.index, f.raw);
}

/** A choice: buttons side by side when the names are few and short, else a list
 * (`className` is the list's). */
export function Choice({
  param: p,
  label,
  compact,
  className,
}: {
  param: SchemaParam;
  label?: string;
  compact?: boolean;
  className?: string;
}) {
  const raw = useParam(p.index);
  const editable = useEditable();
  const short = p.values.length <= 4 && p.values.join("").length <= 26;
  const control = short ? (
    <Segmented param={p} label={label} />
  ) : (
    <Select value={String(raw)} disabled={!editable} onValueChange={(v) => chooseEnum(p, Number(v))}>
      <SelectTrigger className={cn("h-7 w-40 bg-slate-900 text-[12px]", className)} aria-label={label ?? p.name}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <EnumItems param={p} />
      </SelectContent>
    </Select>
  );
  if (compact) return control;
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="truncate text-[12px] text-slate-400">{label ?? p.name}</span>
      {control}
    </div>
  );
}

/** A reference to another parameter (what a knob, a footswitch or a pedal sets). */
export function RefPicker({ param: p, label, compact }: { param: SchemaParam; label?: string; compact?: boolean }) {
  const s = getSession();
  const raw = useParam(p.index);
  const editable = useEditable();
  const [open, setOpen] = React.useState(false);
  const schema = s.schema;
  const target = schema.unref(raw);
  const groups = React.useMemo(() => {
    const out: { name: string; params: SchemaParam[]; full?: boolean }[] = [];
    // an expression pedal's target: what is made for one comes first (the wah's position, the
    // guitar's volume knob), under its block's name
    if (isExpressionRef(p)) {
      const first = suggestedTargets(schema);
      if (first.length) out.push({ name: "For an expression pedal", params: first, full: true });
    }
    // a stomp switch: the blocks' on switches first
    if (isToggleRef(p)) out.push({ name: "Switch a block on and off", params: toggleTargets(schema), full: true });
    for (const b of schema.blocks) {
      const owner = schema.block(b.of);
      const name = owner && owner.id !== b.id ? `${owner.name}: ${b.name}` : b.name;
      const params = schema.blockParams(b).filter((x) => x.type !== "ref");
      if (params.length) out.push({ name, params });
    }
    return out;
  }, [schema, p]);
  const trigger = (
    <PopoverTrigger asChild>
      <button
        type="button"
        disabled={!editable}
        className="flex h-7 w-56 items-center justify-between gap-2 rounded-md border border-slate-700 bg-slate-900 px-2 text-left text-[12px] text-slate-100 hover:border-slate-500 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-sky-500"
        aria-label={label ?? p.name}
      >
        <span className={cn("truncate", !target && "text-slate-500")}>{target ? paramLabel(schema, target) : "None"}</span>
        <ChevronsUpDown className="size-3.5 shrink-0 text-slate-500" />
      </button>
    </PopoverTrigger>
  );
  const picker = (
    <Popover open={open} onOpenChange={setOpen}>
      {trigger}
      <PopoverContent className="w-80 p-0">
        <Command>
          <CommandInput placeholder="Find a parameter" />
          <CommandList className="max-h-72">
            <CommandEmpty>No parameter of that name.</CommandEmpty>
            <CommandGroup>
              <CommandItem
                value="none"
                onSelect={() => {
                  s.setParam(p.index, -1);
                  setOpen(false);
                }}
              >
                None
              </CommandItem>
            </CommandGroup>
            {groups.map((g) => (
              <CommandGroup key={g.name} heading={g.name}>
                {g.params.map((x) => (
                  <CommandItem
                    key={x.key}
                    value={`${g.name} ${x.name} ${x.key}`}
                    onSelect={() => {
                      s.setParam(p.index, schema.ref(x));
                      setOpen(false);
                    }}
                  >
                    {g.full ? paramLabel(schema, x) : x.name}
                  </CommandItem>
                ))}
              </CommandGroup>
            ))}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
  if (compact) return picker;
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="truncate text-[12px] text-slate-400">{label ?? p.name}</span>
      {picker}
    </div>
  );
}

/** The control a parameter's kind asks for, in a row (fine tuning, settings). */
/** The AUX input's level: its fader, and beside it Line (0 dB) and Mic (+30 dB), lit when the
 * level stands exactly there; above +12 dB, a line on what that gain is. */
function AuxLevel({ param: p, label }: { param: SchemaParam; label?: string }) {
  const s = getSession();
  const raw = useParam(p.index);
  const editable = useEditable();
  const lit = auxLit(p, raw);
  const note = auxNote(p, raw);
  return (
    <div className="af-aux-level flex flex-col gap-1">
      <div className="flex items-center gap-2">
        <div className="min-w-0 flex-1">
          <Fader param={p} label={label} />
        </div>
        <div role="radiogroup" aria-label={`${p.name}: Line or Mic`} className="flex w-fit shrink-0 rounded-md border border-slate-700 bg-slate-900 p-0.5">
          {auxChoices(p).map((c) => (
            <button
              key={c.label}
              type="button"
              role="radio"
              aria-checked={lit === c.label}
              disabled={!editable}
              title={`${c.label}: ${formatValue(p, c.raw)}`}
              onClick={() => s.setParam(p.index, c.raw)}
              className={cn(
                "whitespace-nowrap rounded px-2 py-0.5 text-[12px] transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-sky-500",
                lit === c.label ? "bg-sky-600 text-white" : "text-slate-300 hover:bg-slate-800 disabled:hover:bg-transparent"
              )}
            >
              {c.label}
            </button>
          ))}
        </div>
      </div>
      {note && <p className="text-[11px] leading-snug text-amber-300/90">{note}</p>}
    </div>
  );
}

/** A block's Position (firmware 1.3, place.ts): its places as buttons, one not offered in this mode
 * greyed with why (its `values_when`), and a line under them on what the place means. */
function PlaceRow({ param: p, label }: { param: SchemaParam; label?: string }) {
  const s = getSession();
  const by = Object.values(p.values_when ?? {}).map((w) => w.index);
  const values = useParams([p.index, ...by]);
  const note = placeNote(p, values);
  return (
    <div className="af-place-row flex flex-col gap-1">
      <div className="flex items-center justify-between gap-3">
        <span className="truncate text-[12px] text-slate-400">{label ?? p.name}</span>
        <Segmented param={p} label={label} why={(i) => (valueOffered(p, i, values) ? null : offeredReason(s.schema, p, i))} />
      </div>
      {note && <p className="max-w-[300px] text-[11px] leading-snug text-slate-500">{note}</p>}
    </div>
  );
}

export function ParamRow({ param: p, label }: { param: SchemaParam; label?: string }) {
  if (PLACE_KEYS.includes(p.key) && p.type === "enum") return <PlaceRow param={p} label={label} />;
  // (where the schema's range reaches a microphone's level: 1.1.0 on)
  if (isAuxLevel(p) && auxChoices(p).length) return <AuxLevel param={p} label={label} />;
  // the Doubler's Second offset: the firmware's rule for it, in one line under it
  if (SECOND_KEYS.includes(p.key) && p.type === "value")
    return (
      <div className="flex flex-col gap-1">
        <Fader param={p} label={label} />
        <p className="text-[11px] leading-snug text-slate-500">{SECOND_RULE}</p>
      </div>
    );
  switch (p.type) {
    case "switch":
      return <Toggle param={p} label={label} />;
    case "enum":
      return <Choice param={p} label={label} />;
    case "ref":
      return <RefPicker param={p} label={label} />;
    default:
      return isCount(p) ? <NumberField param={p} label={label} /> : <Fader param={p} label={label} />;
  }
}

/** The control in a table cell: no label of its own. */
export function ParamCell({ param: p }: { param: SchemaParam }) {
  switch (p.type) {
    case "switch":
      return <Toggle param={p} compact />;
    case "enum":
      return <Choice param={p} compact className="w-32" />;
    case "ref":
      return <RefPicker param={p} compact />;
    default:
      return isCount(p) ? <NumberField param={p} compact /> : <CellFader param={p} />;
  }
}

function CellFader({ param: p }: { param: SchemaParam }) {
  return (
    <div className="w-44">
      <Fader param={p} label={null} />
    </div>
  );
}
