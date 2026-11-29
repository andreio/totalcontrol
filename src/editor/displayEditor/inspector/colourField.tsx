// Colours. The display stores 16-bit RGB565, so every colour is shown as
// the display will show it: the picker snaps to the nearest of the 65,536.

import React from "react";
import { Pipette } from "lucide-react";
import { cn } from "@/lib/utils";
import { hexToRgb565, NEXTION_COLOURS, rgb565ToHex } from "../model";
import { useRemembered } from "./hooks";
import { fieldClass, headingClass, Hint, Popover, PopoverContent, PopoverTrigger } from "./ui";

type Hsv = { h: number; s: number; v: number };

const hexToHsv = (hex: string): Hsv => {
  const r = parseInt(hex.slice(1, 3), 16) / 255;
  const g = parseInt(hex.slice(3, 5), 16) / 255;
  const b = parseInt(hex.slice(5, 7), 16) / 255;
  const max = Math.max(r, g, b);
  const delta = max - Math.min(r, g, b);
  let h = 0;
  if (delta > 0) {
    if (max === r) h = ((g - b) / delta) % 6;
    else if (max === g) h = (b - r) / delta + 2;
    else h = (r - g) / delta + 4;
    h = (h * 60 + 360) % 360;
  }
  return { h, s: max === 0 ? 0 : delta / max, v: max };
};

const hsvToHex = ({ h, s, v }: Hsv) => {
  const channel = (n: number) => {
    const k = (n + h / 60) % 6;
    return Math.round((v - v * s * Math.max(0, Math.min(k, 4 - k, 1))) * 255);
  };
  return "#" + [channel(5), channel(3), channel(1)].map((c) => c.toString(16).padStart(2, "0")).join("");
};

/** Reads "#abc", "abcdef", "#AABBCC"; nothing else. */
const parseHex = (text: string) => {
  const digits = text.trim().replace(/^#/, "");
  if (/^[0-9a-f]{3}$/i.test(digits)) return "#" + [...digits].map((d) => d + d).join("").toLowerCase();
  return /^[0-9a-f]{6}$/i.test(digits) ? "#" + digits.toLowerCase() : undefined;
};

/** Reads a 565 value: decimal, 0x hex, or one of Nextion's colour names. */
const parse565 = (text: string) => {
  const trimmed = text.trim();
  const named = NEXTION_COLOURS.find((c) => c.name === trimmed.toUpperCase());
  if (named) return named.value;
  if (!/^\d+$/.test(trimmed) && !/^0x[0-9a-f]+$/i.test(trimmed)) return undefined;
  const value = Number(trimmed);
  return value >= 0 && value <= 65535 ? value : undefined;
};

const colourName = (value: number) => NEXTION_COLOURS.find((c) => c.value === value)?.name;

// A hatch for "these components have different colours".
const MIXED_STYLE: React.CSSProperties = {
  backgroundImage: "repeating-linear-gradient(135deg, #475569 0 4px, #1e293b 4px 8px)",
};

export const Swatch = ({
  value,
  mixed,
  className,
}: {
  value: number;
  mixed?: boolean;
  className?: string;
}) => (
  <span
    className={cn("block shrink-0 rounded-[4px] ring-1 ring-inset ring-white/20", className)}
    style={mixed ? MIXED_STYLE : { backgroundColor: rgb565ToHex(value) }}
  />
);

/** A text box that commits what parses and shows the true value otherwise. */
const CodeInput = ({
  label,
  shown,
  parse,
  onCommit,
  onEnd,
}: {
  label: string;
  shown: string;
  parse: (text: string) => number | undefined;
  onCommit: (value: number) => void;
  onEnd: () => void;
}) => {
  const [text, setText] = React.useState<string | null>(null);
  const invalid = text !== null && parse(text) === undefined;
  return (
    <label className="flex min-w-0 flex-1 flex-col gap-1 text-[11px] text-slate-500">
      {label}
      <input
        className={cn(fieldClass, "font-mono text-xs uppercase", invalid && "border-red-400 focus:border-red-400 focus-visible:border-red-400")}
        spellCheck={false}
        value={text ?? shown}
        onChange={({ target }) => {
          setText(target.value);
          const parsed = parse(target.value);
          if (parsed !== undefined) onCommit(parsed);
        }}
        onKeyDown={(event) => event.key === "Enter" && event.currentTarget.blur()}
        onBlur={() => {
          setText(null);
          onEnd();
        }}
      />
    </label>
  );
};

const Palette = ({
  title,
  colours,
  current,
  onPick,
}: {
  title: string;
  colours: { value: number; name?: string }[];
  current: number;
  onPick: (value: number) => void;
}) =>
  colours.length === 0 ? null : (
    <div className="flex flex-col gap-1.5">
      <span className={headingClass}>{title}</span>
      <div className="grid grid-cols-8 gap-1.5">
        {colours.map(({ value, name }) => (
          <Hint
            key={value}
            side="top"
            content={
              <span className="font-mono">
                {name && <span className="text-slate-100">{name} </span>}
                {rgb565ToHex(value).toUpperCase()} · {value}
              </span>
            }
          >
            <button
              type="button"
              aria-label={name ?? rgb565ToHex(value)}
              className={cn(
                "h-[22px] rounded-[4px] outline-none ring-1 ring-inset ring-white/20 focus-visible:ring-2 focus-visible:ring-sky-400",
                value === current && "outline outline-2 outline-offset-1 outline-sky-500"
              )}
              style={{ backgroundColor: rgb565ToHex(value) }}
              onClick={() => onPick(value)}
            />
          </Hint>
        ))}
      </div>
    </div>
  );

type EyeDropperWindow = Window & {
  EyeDropper?: new () => { open: () => Promise<{ sRGBHex: string }> };
};

const ColourPicker = ({
  value,
  projectColours,
  onChange,
  onEnd,
}: {
  value: number;
  projectColours: number[];
  onChange: (value: number) => void;
  onEnd: () => void;
}) => {
  // Hue and saturation are kept apart from the value, which loses them at
  // black, white and grey.
  const [hsv, setHsv] = React.useState(() => hexToHsv(rgb565ToHex(value)));
  const emitted = React.useRef(value);
  const [recent] = useRemembered<number[]>("recentColours", []);
  React.useEffect(() => {
    // The colour changed from outside (undo, a palette click): follow it.
    if (value !== emitted.current) {
      emitted.current = value;
      const next = hexToHsv(rgb565ToHex(value));
      setHsv((previous) => ({ h: next.s === 0 ? previous.h : next.h, s: next.v === 0 ? previous.s : next.s, v: next.v }));
    }
  }, [value]);

  const pick = (next: Hsv) => {
    setHsv(next);
    const quantised = hexToRgb565(hsvToHex(next));
    if (quantised !== emitted.current) {
      emitted.current = quantised;
      onChange(quantised);
    }
  };
  const set = (next: number) => {
    if (next !== value) onChange(next);
    onEnd();
  };
  // Typing a code is one edit from the first key to leaving the box.
  const type = (next: number) => {
    if (next !== value) onChange(next);
  };

  const track = (
    event: React.PointerEvent<HTMLDivElement>,
    apply: (x: number, y: number) => void
  ) => {
    const bounds = event.currentTarget.getBoundingClientRect();
    apply(
      Math.max(0, Math.min(1, (event.clientX - bounds.left) / bounds.width)),
      Math.max(0, Math.min(1, (event.clientY - bounds.top) / bounds.height))
    );
  };
  const dragHandlers = (apply: (x: number, y: number) => void) => ({
    onPointerDown: (event: React.PointerEvent<HTMLDivElement>) => {
      event.currentTarget.setPointerCapture(event.pointerId);
      track(event, apply);
    },
    onPointerMove: (event: React.PointerEvent<HTMLDivElement>) => {
      if (event.currentTarget.hasPointerCapture(event.pointerId)) track(event, apply);
    },
    onPointerUp: onEnd,
    onPointerCancel: onEnd,
  });

  const hex = rgb565ToHex(value);
  const name = colourName(value);
  const EyeDropper = (window as EyeDropperWindow).EyeDropper;
  const keyStep = (event: React.KeyboardEvent, apply: (dx: number, dy: number) => void) => {
    const steps: Record<string, [number, number]> = {
      ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1],
    };
    const step = steps[event.key];
    if (!step) return;
    event.preventDefault();
    apply(step[0] * (event.shiftKey ? 0.1 : 0.02), step[1] * (event.shiftKey ? 0.1 : 0.02));
  };

  return (
    <div className="flex w-[248px] flex-col gap-3 p-3">
      <div className="flex items-center gap-2.5">
        <Swatch value={value} className="h-9 w-9 rounded-md" />
        <div className="flex min-w-0 flex-1 flex-col">
          <span className="font-mono text-[13px] uppercase text-slate-100">{hex}</span>
          <span className="truncate text-[11px] text-slate-500">
            {name ? `${name} · ` : ""}as the display shows it
          </span>
        </div>
        {EyeDropper && (
          <Hint side="top" content="Pick a colour from the screen">
            <button
              type="button"
              aria-label="Pick a colour from the screen"
              className="flex h-7 w-7 items-center justify-center rounded-md text-slate-400 outline-none hover:bg-slate-800 hover:text-slate-100 focus-visible:ring-1 focus-visible:ring-sky-500"
              onClick={() => {
                new EyeDropper()
                  .open()
                  .then(({ sRGBHex }) => set(hexToRgb565(sRGBHex)))
                  .catch(() => undefined);
              }}
            >
              <Pipette className="h-4 w-4" />
            </button>
          </Hint>
        )}
      </div>

      <div
        role="slider"
        tabIndex={0}
        aria-label="Saturation and brightness"
        aria-valuetext={`${Math.round(hsv.s * 100)}% saturation, ${Math.round(hsv.v * 100)}% brightness`}
        className="relative h-[132px] cursor-crosshair rounded-md outline-none ring-1 ring-inset ring-white/10 focus-visible:ring-2 focus-visible:ring-sky-500"
        style={{
          touchAction: "none",
          backgroundImage: `linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, hsl(${hsv.h} 100% 50%))`,
        }}
        {...dragHandlers((x, y) => pick({ ...hsv, s: x, v: 1 - y }))}
        onKeyDown={(event) =>
          keyStep(event, (dx, dy) =>
            pick({ ...hsv, s: Math.max(0, Math.min(1, hsv.s + dx)), v: Math.max(0, Math.min(1, hsv.v - dy)) })
          )
        }
        onKeyUp={onEnd}
      >
        <span
          className="pointer-events-none absolute h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-[0_0_0_1px_rgba(0,0,0,0.6)]"
          style={{ left: `${hsv.s * 100}%`, top: `${(1 - hsv.v) * 100}%`, backgroundColor: hex }}
        />
      </div>

      <div
        role="slider"
        tabIndex={0}
        aria-label="Hue"
        aria-valuemin={0}
        aria-valuemax={360}
        aria-valuenow={Math.round(hsv.h)}
        className="relative h-3 cursor-ew-resize rounded-full outline-none ring-1 ring-inset ring-white/10 focus-visible:ring-2 focus-visible:ring-sky-500"
        style={{
          touchAction: "none",
          backgroundImage: "linear-gradient(to right, #f00, #ff0, #0f0, #0ff, #00f, #f0f, #f00)",
        }}
        {...dragHandlers((x) => pick({ ...hsv, h: Math.min(359.9, x * 360) }))}
        onKeyDown={(event) =>
          keyStep(event, (dx) => pick({ ...hsv, h: Math.max(0, Math.min(359.9, hsv.h + dx * 360)) }))
        }
        onKeyUp={onEnd}
      >
        <span
          className="pointer-events-none absolute top-1/2 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-[0_0_0_1px_rgba(0,0,0,0.6)]"
          style={{ left: `${(hsv.h / 360) * 100}%`, backgroundColor: `hsl(${hsv.h} 100% 50%)` }}
        />
      </div>

      <div className="flex gap-2">
        <CodeInput
          label="Hex"
          shown={hex}
          parse={(text) => {
            const parsed = parseHex(text);
            return parsed === undefined ? undefined : hexToRgb565(parsed);
          }}
          onCommit={type}
          onEnd={onEnd}
        />
        <CodeInput label="565 value" shown={String(value)} parse={parse565} onCommit={type} onEnd={onEnd} />
      </div>

      <Palette
        title="In this project"
        colours={projectColours.map((c) => ({ value: c, name: colourName(c) }))}
        current={value}
        onPick={set}
      />
      <Palette title="Nextion names" colours={NEXTION_COLOURS} current={value} onPick={set} />
      <Palette
        title="Recent"
        colours={recent.map((c) => ({ value: c, name: colourName(c) }))}
        current={value}
        onPick={set}
      />
    </div>
  );
};

type ColourFieldProps = {
  value: number;
  mixed?: boolean;
  disabled?: boolean;
  /** Swatch and hex only, for two side by side. */
  compact?: boolean;
  ariaLabel?: string;
  /** Colours already used in the project, most used first. */
  projectColours: number[];
  onChange: (value: number) => void;
  onEnd: () => void;
};

export const ColourField = ({
  value,
  mixed,
  disabled,
  compact,
  ariaLabel,
  projectColours,
  onChange,
  onEnd,
}: ColourFieldProps) => {
  const [open, setOpen] = React.useState(false);
  const [, setRecent] = useRemembered<number[]>("recentColours", []);
  const opened = React.useRef(value);
  const latest = React.useRef(value);
  latest.current = value;
  const hex = rgb565ToHex(value).toUpperCase();
  const name = colourName(value);
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) {
          opened.current = value;
        } else {
          onEnd();
          // What was chosen joins the recent colours once the picker closes.
          const chosen = latest.current;
          if (chosen !== opened.current) {
            setRecent((previous) => [chosen, ...previous.filter((c) => c !== chosen)].slice(0, 8));
          }
        }
      }}
    >
      <PopoverTrigger asChild>
        <button
          type="button"
          disabled={disabled}
          aria-label={ariaLabel}
          className={cn(fieldClass, "flex items-center gap-2 px-1.5 text-left", open && "border-sky-500")}
        >
          <Swatch value={value} mixed={mixed} className="h-4 w-4" />
          <span className="min-w-0 flex-1 truncate font-mono text-xs">{mixed ? "Mixed" : hex}</span>
          {!compact && !mixed && (
            <span className="shrink-0 font-mono text-[11px] text-slate-500">{name ?? value}</span>
          )}
        </button>
      </PopoverTrigger>
      <PopoverContent>
        <ColourPicker value={value} projectColours={projectColours} onChange={onChange} onEnd={onEnd} />
      </PopoverContent>
    </Popover>
  );
};
