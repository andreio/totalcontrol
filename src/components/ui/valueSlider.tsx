import React from "react";
import { cn } from "@/lib/utils";

// A value set along a track: for amounts (a CC's value, a velocity, a time, a
// NAMplifire parameter's value), not for numbers that name something (a CC
// number, a MIDI channel, a program, a preset). It looks like the NAMplifire
// pane's faders.
//
// A press on the track puts the value there and a drag moves it; Shift while
// dragging moves one step every few pixels. Keys: arrows a hundredth of the
// travel and at least a step (Shift: one step), Page Up/Down a tenth,
// Home/End the ends, Enter types a value; the wheel moves a focused slider.
// The value beside the track can be clicked and typed as it reads ("350 ms",
// "-3 dB"): Enter sets it, Escape leaves it.
//
// toPos and fromPos map a value to its place on the track (0..1) and back,
// for a travel that isn't straight (a frequency's). origin: the value the lit
// part of the track starts from (a step's 0, in the middle); the lowest by
// default.
export const ValueSlider = ({
  value,
  min,
  max,
  onChange,
  label,
  format = (value) => value.toString(),
  parse,
  toPos,
  fromPos,
  origin,
  disabled,
  className,
}: {
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
  label: string;
  format?: (value: number) => string;
  parse?: (text: string) => number | undefined;
  toPos?: (value: number) => number;
  fromPos?: (pos: number) => number;
  origin?: number;
  disabled?: boolean;
  className?: string;
}) => {
  const clamp = (v: number) => Math.min(max, Math.max(min, Math.round(v)));
  const place = (v: number) => {
    const p = toPos ? toPos(v) : max === min ? 0 : (v - min) / (max - min);
    return Math.min(1, Math.max(0, p));
  };
  const valueAt = (p: number) => {
    const x = Math.min(1, Math.max(0, p));
    return clamp(fromPos ? fromPos(x) : min + x * (max - min));
  };
  const read = (text: string) => {
    if (parse) {
      const v = parse(text);
      return v === undefined ? undefined : clamp(v);
    }
    const n = Number(text.trim());
    return text.trim() && Number.isFinite(n) ? clamp(n) : undefined;
  };

  const shown = clamp(value);
  const set = (v: number) => {
    const next = clamp(v);
    if (next !== shown) onChange(next);
  };
  // A share of the travel, and at least one step, so that every key moves.
  const nudge = (amount: number) => {
    const next = valueAt(place(shown) + amount);
    return next === shown ? shown + Math.sign(amount) : next;
  };

  const rail = React.useRef<HTMLDivElement | null>(null);
  const knob = React.useRef<HTMLDivElement | null>(null);
  const drag = React.useRef<{ fine: boolean; x: number; from: number } | null>(
    null
  );
  const [typing, setTyping] = React.useState(false);

  const at = (clientX: number) => {
    const r = rail.current?.getBoundingClientRect();
    return r && r.width > 0 ? valueAt((clientX - r.left) / r.width) : shown;
  };

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled || e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    e.currentTarget.focus();
    drag.current = { fine: e.shiftKey, x: e.clientX, from: shown };
    if (!e.shiftKey) set(at(e.clientX));
    e.preventDefault();
  };
  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d) return;
    if (e.shiftKey) {
      // fine: a step every few pixels, from where it stands when Shift went down
      if (!d.fine) {
        drag.current = { fine: true, x: e.clientX, from: shown };
        return;
      }
      set(d.from + Math.trunc((e.clientX - d.x) / 4));
      return;
    }
    d.fine = false;
    set(at(e.clientX));
  };
  const end = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!drag.current) return;
    drag.current = null;
    e.currentTarget.releasePointerCapture?.(e.pointerId);
  };
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (disabled) return;
    let next: number | undefined;
    switch (e.key) {
      case "ArrowUp":
      case "ArrowRight":
        next = e.shiftKey ? shown + 1 : nudge(0.01);
        break;
      case "ArrowDown":
      case "ArrowLeft":
        next = e.shiftKey ? shown - 1 : nudge(-0.01);
        break;
      case "PageUp":
        next = nudge(0.1);
        break;
      case "PageDown":
        next = nudge(-0.1);
        break;
      case "Home":
        next = min;
        break;
      case "End":
        next = max;
        break;
      case "Enter":
        e.preventDefault();
        setTyping(true);
        return;
    }
    if (next !== undefined) {
      e.preventDefault();
      set(next);
    }
  };

  // The wheel moves a focused slider only, so that the page still scrolls
  // under the mouse. The listener is the page's own: React's are passive.
  const step = (dir: number) => set(nudge(dir * 0.01));
  const latest = React.useRef({ disabled, step });
  latest.current = { disabled, step };
  React.useEffect(() => {
    const el = knob.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (document.activeElement !== el || latest.current.disabled) return;
      e.preventDefault();
      latest.current.step(e.deltaY < 0 ? 1 : -1);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  const pos = place(shown);
  const zero = place(origin ?? min);
  const [a, b] = pos >= zero ? [zero, pos] : [pos, zero];
  const text = format(shown);
  return (
    <div
      className={cn("flex items-center gap-3", className ?? "w-72")}
      title={`${label}: ${format(min)} to ${format(max)}`}
    >
      <div
        ref={knob}
        role="slider"
        tabIndex={disabled ? -1 : 0}
        aria-label={label}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={shown}
        aria-valuetext={text}
        aria-disabled={disabled || undefined}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={end}
        onPointerCancel={end}
        onKeyDown={onKeyDown}
        className={cn(
          "relative h-9 min-w-24 flex-1 rounded-md outline-none focus-visible:ring-1 focus-visible:ring-sky-500",
          disabled ? "opacity-50" : "cursor-pointer"
        )}
        style={{ touchAction: "none" }}
      >
        {/* The rail: inset by half the thumb, so the thumb stays inside at
            the ends. */}
        <div ref={rail} className="absolute inset-x-2 top-1/2 -translate-y-1/2">
          <div className="h-1 rounded-full bg-slate-700" />
          {zero > 0 && zero < 1 && (
            <div
              className="absolute top-1/2 h-3 w-px -translate-y-1/2 bg-slate-400"
              style={{ left: `${zero * 100}%` }}
            />
          )}
          <div
            className="absolute top-0 h-1 rounded-full bg-sky-400"
            style={{ left: `${a * 100}%`, width: `${(b - a) * 100}%` }}
          />
          <div
            className="absolute top-1/2 size-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border border-slate-950 bg-slate-100"
            style={{ left: `${pos * 100}%` }}
          />
        </div>
      </div>
      <div className="flex w-20 shrink-0 items-center">
        {typing ? (
          <ValueEntry
            text={text}
            label={label}
            read={read}
            done={(v) => {
              setTyping(false);
              if (v !== undefined) set(v);
              knob.current?.focus();
            }}
          />
        ) : (
          <button
            type="button"
            tabIndex={-1}
            disabled={disabled}
            onClick={() => setTyping(true)}
            title="Click to type a value"
            className="whitespace-nowrap rounded text-left text-sm tabular-nums text-slate-100 hover:text-sky-300 disabled:hover:text-slate-100"
          >
            {text}
          </button>
        )}
      </div>
    </div>
  );
};

// Typing the value: red while it isn't one.
const ValueEntry = ({
  text: initial,
  label,
  read,
  done,
}: {
  text: string;
  label: string;
  read: (text: string) => number | undefined;
  done: (value?: number) => void;
}) => {
  const [text, setText] = React.useState(initial);
  // Enter or Escape ends it before the blur that follows.
  const ended = React.useRef(false);
  const finish = (value?: number) => {
    if (ended.current) return;
    ended.current = true;
    done(value);
  };
  const bad = read(text) === undefined;
  return (
    <input
      autoFocus
      aria-label={`${label} value`}
      className={cn(
        "h-7 w-full min-w-0 rounded bg-slate-950 px-1 text-left text-sm tabular-nums text-slate-100 outline-none ring-1",
        bad ? "ring-red-500" : "ring-sky-500"
      )}
      value={text}
      onChange={(e) => setText(e.target.value)}
      onFocus={(e) => e.target.select()}
      onBlur={() => finish(read(text))}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Enter") finish(read(text));
        if (e.key === "Escape") finish(undefined);
      }}
    />
  );
};
