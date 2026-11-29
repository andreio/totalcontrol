// The controls for a block's look and for the theme, drawn from the
// descriptions the art code hands out (`lookFields(kind)`, `THEME_FIELDS`).

import React from "react";
import * as SelectPrimitive from "@radix-ui/react-select";
import { Check, ChevronsUpDown, RotateCcw } from "lucide-react";
import { cn } from "@/lib/utils";
import { NumberField, TextField } from "../../inspector/fields";
import { fieldClass, Hint, Popover, PopoverContent, PopoverTrigger, Toggle } from "../../inspector/ui";
import { drawIcon, ICON_NAMES } from "../art";
import type { LookField } from "../art/types";

type Value = string | number | boolean | string[] | undefined;

// ---- the single controls ----------------------------------------------------------------

/** A drop-down of named values, which may be texts or numbers. */
export const Choice = ({
  value,
  choices,
  ariaLabel,
  disabled,
  onChange,
}: {
  value: string | number | undefined;
  choices: { value: string | number; label: string; help?: string }[];
  ariaLabel?: string;
  disabled?: boolean;
  onChange: (value: string | number) => void;
}) => (
  <SelectPrimitive.Root
    value={value === undefined ? "" : String(value)}
    disabled={disabled}
    onValueChange={(next) => {
      const picked = choices.find((choice) => String(choice.value) === next);
      if (picked) onChange(picked.value);
    }}
  >
    <SelectPrimitive.Trigger
      aria-label={ariaLabel}
      className={cn(fieldClass, "flex items-center justify-between gap-1 text-left data-[placeholder]:text-slate-500")}
    >
      <span className="truncate">
        <SelectPrimitive.Value placeholder="Choose" />
      </span>
      <SelectPrimitive.Icon>
        <ChevronsUpDown className="h-3.5 w-3.5 shrink-0 text-slate-500" />
      </SelectPrimitive.Icon>
    </SelectPrimitive.Trigger>
    <SelectPrimitive.Portal>
      <SelectPrimitive.Content
        position="popper"
        sideOffset={4}
        collisionPadding={8}
        className="z-50 max-h-[min(var(--radix-select-content-available-height),360px)] min-w-[var(--radix-select-trigger-width)] max-w-[300px] overflow-hidden rounded-lg border border-slate-700 bg-slate-900 text-[13px] text-slate-100 shadow-xl shadow-black/50"
      >
        <SelectPrimitive.Viewport className="p-1">
          {choices.map((choice) => (
            <SelectPrimitive.Item
              key={String(choice.value)}
              value={String(choice.value)}
              data-choice={String(choice.value)}
              className="relative flex cursor-default select-none flex-col rounded-md py-1.5 pl-7 pr-2 outline-none data-[highlighted]:bg-slate-800"
            >
              <span className="absolute left-2 top-2">
                <SelectPrimitive.ItemIndicator>
                  <Check className="h-3.5 w-3.5 text-sky-400" />
                </SelectPrimitive.ItemIndicator>
              </span>
              <SelectPrimitive.ItemText>{choice.label}</SelectPrimitive.ItemText>
              {choice.help && <span className="text-xs leading-snug text-slate-400">{choice.help}</span>}
            </SelectPrimitive.Item>
          ))}
        </SelectPrimitive.Viewport>
      </SelectPrimitive.Content>
    </SelectPrimitive.Portal>
  </SelectPrimitive.Root>
);

/** A few choices side by side; texts or numbers. */
export const Pills = <T extends string | number>({
  value,
  choices,
  ariaLabel,
  onChange,
}: {
  value: T | undefined;
  choices: { value: T; label: string; help?: string }[];
  ariaLabel?: string;
  onChange: (value: T) => void;
}) => (
  <div role="radiogroup" aria-label={ariaLabel} className="flex h-7 min-w-0 rounded-md border border-slate-700 bg-slate-950 p-0.5">
    {choices.map((choice) => {
      const active = choice.value === value;
      const button = (
        <button
          key={String(choice.value)}
          type="button"
          role="radio"
          aria-checked={active}
          data-choice={String(choice.value)}
          className={cn(
            "flex min-w-0 flex-1 items-center justify-center rounded px-1.5 text-xs outline-none transition-colors focus-visible:ring-1 focus-visible:ring-sky-500",
            active ? "bg-slate-700 text-slate-50" : "text-slate-400 hover:text-slate-200"
          )}
          onClick={() => onChange(choice.value)}
        >
          <span className="truncate">{choice.label}</span>
        </button>
      );
      return choice.help ? (
        <Hint key={String(choice.value)} side="top" content={choice.help}>
          {button}
        </Hint>
      ) : (
        button
      );
    })}
  </div>
);

const HEX = /^#[0-9a-f]{6}$/i;

/** A colour as "#rrggbb": a swatch that opens the system's picker, and the number to type. */
export const HexColour = ({
  value,
  ariaLabel,
  onChange,
  onEnd,
}: {
  value: string;
  ariaLabel?: string;
  onChange: (value: string) => void;
  onEnd: () => void;
}) => {
  const [text, setText] = React.useState<string | null>(null);
  const shown = text ?? value;
  const invalid = text !== null && !HEX.test(text.trim());
  return (
    <div
      className={cn(
        "flex h-7 min-w-0 items-center gap-1.5 rounded-md border bg-slate-950 pl-1 pr-2 focus-within:border-sky-500",
        invalid ? "border-red-400" : "border-slate-700 hover:border-slate-600"
      )}
    >
      <label className="relative size-5 shrink-0 cursor-pointer overflow-hidden rounded ring-1 ring-white/15" style={{ background: HEX.test(value) ? value : "#000" }}>
        <input
          type="color"
          aria-label={ariaLabel ? `${ariaLabel}: pick` : undefined}
          className="absolute inset-0 size-full cursor-pointer opacity-0"
          value={HEX.test(value) ? value : "#000000"}
          onChange={({ target }) => onChange(target.value)}
          onBlur={onEnd}
        />
      </label>
      <input
        aria-label={ariaLabel}
        aria-invalid={invalid}
        spellCheck={false}
        className="h-full w-full min-w-0 bg-transparent font-mono text-xs uppercase text-slate-100 outline-none"
        value={shown}
        onChange={({ target }) => {
          setText(target.value);
          const typed = target.value.trim();
          if (HEX.test(typed) && typed.toLowerCase() !== value.toLowerCase()) onChange(typed.toLowerCase());
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === "Escape") event.currentTarget.blur();
        }}
        onBlur={() => {
          setText(null);
          onEnd();
        }}
      />
    </div>
  );
};

const IconGlyph = ({ name, size = 18, className }: { name: string; size?: number; className?: string }) => {
  const ref = React.useRef<HTMLCanvasElement>(null);
  const scale = typeof window === "undefined" ? 1 : Math.min(2, Math.ceil(window.devicePixelRatio || 1));
  React.useEffect(() => {
    const context = ref.current?.getContext("2d");
    if (!context) return;
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.clearRect(0, 0, size * scale, size * scale);
    context.scale(scale, scale);
    drawIcon(context, name, 0, 0, size, [226, 232, 240]);
  }, [name, size, scale]);
  return <canvas ref={ref} width={size * scale} height={size * scale} className={className} style={{ width: size, height: size }} />;
};

/** One of the built-in icons, or none. */
export const IconChoice = ({
  value,
  ariaLabel,
  onChange,
}: {
  value: string;
  ariaLabel?: string;
  onChange: (value: string) => void;
}) => {
  const [open, setOpen] = React.useState(false);
  const [query, setQuery] = React.useState("");
  const known = ICON_NAMES.includes(value);
  const shown = ICON_NAMES.filter((name) => name.includes(query.trim().toLowerCase()));
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        // Every opening starts with all icons: what was searched for last time is done with.
        if (next) setQuery("");
        setOpen(next);
      }}
    >
      <PopoverTrigger asChild>
        <button type="button" aria-label={ariaLabel} data-icon-choice className={cn(fieldClass, "flex items-center gap-2 text-left")}>
          {known ? <IconGlyph name={value} size={16} /> : <span className="size-4 rounded-sm border border-dashed border-slate-600" />}
          <span className={cn("min-w-0 flex-1 truncate", !known && "text-slate-400")}>{value === "" ? "None" : value}</span>
          <ChevronsUpDown className="h-3.5 w-3.5 shrink-0 text-slate-500" />
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-[296px] p-2">
        <input
          className={cn(fieldClass, "mb-2")}
          placeholder="Find an icon"
          aria-label="Find an icon"
          spellCheck={false}
          value={query}
          onChange={({ target }) => setQuery(target.value)}
        />
        <div className="grid max-h-[232px] grid-cols-8 gap-0.5 overflow-y-auto">
          {query.trim() === "" && (
            <Hint side="top" content="No icon">
              <button
                type="button"
                aria-label="No icon"
                data-icon=""
                className={cn("flex size-8 items-center justify-center rounded-md outline-none hover:bg-slate-800 focus-visible:ring-1 focus-visible:ring-sky-500", value === "" && "bg-sky-500/20")}
                onClick={() => {
                  onChange("");
                  setOpen(false);
                }}
              >
                <span className="size-4 rounded-sm border border-dashed border-slate-500" />
              </button>
            </Hint>
          )}
          {shown.map((name) => (
            <Hint key={name} side="top" content={name}>
              <button
                type="button"
                aria-label={name}
                data-icon={name}
                className={cn("flex size-8 items-center justify-center rounded-md outline-none hover:bg-slate-800 focus-visible:ring-1 focus-visible:ring-sky-500", value === name && "bg-sky-500/20 ring-1 ring-sky-500/60")}
                onClick={() => {
                  onChange(name);
                  setOpen(false);
                }}
              >
                <IconGlyph name={name} size={20} />
              </button>
            </Hint>
          ))}
        </div>
        {shown.length === 0 && <p className="px-1 py-3 text-center text-xs text-slate-400">No icon is called that.</p>}
      </PopoverContent>
    </Popover>
  );
};

// ---- rows ----------------------------------------------------------------------------------

/** A property row: its name at the left (hover explains it), the control at the right. */
export const Row = ({
  label,
  hint,
  name,
  children,
  footnote,
  onReset,
}: {
  label: string;
  hint?: React.ReactNode;
  /** For tests and for finding it. */
  name?: string;
  children: React.ReactNode;
  footnote?: React.ReactNode;
  /** Shown when the value is the user's own: puts the default back. */
  onReset?: () => void;
}) => {
  const text = <span className="truncate text-xs text-slate-400">{label}</span>;
  return (
    <div data-field={name} className="group/row grid grid-cols-[104px_minmax(0,1fr)] items-start gap-x-2">
      <span className="flex min-h-7 min-w-0 items-center gap-1">
        {hint ? (
          <Hint
            content={
              <>
                <span className="text-slate-100">{label}</span>
                <br />
                {hint}
              </>
            }
          >
            {text}
          </Hint>
        ) : (
          text
        )}
        {onReset && (
          <Hint side="top" content="Back to what the theme or the kind gives">
            <button
              type="button"
              aria-label={`Reset ${label}`}
              data-reset={name}
              className="shrink-0 rounded p-0.5 text-slate-600 opacity-0 outline-none hover:text-slate-200 focus-visible:opacity-100 focus-visible:ring-1 focus-visible:ring-sky-500 group-hover/row:opacity-100"
              onClick={onReset}
            >
              <RotateCcw className="size-3" />
            </button>
          </Hint>
        )}
      </span>
      <div className="flex min-h-7 min-w-0 flex-col justify-center gap-1">
        {children}
        {footnote && <span className="text-[11px] leading-snug text-slate-500">{footnote}</span>}
      </div>
    </div>
  );
};

type FieldsProps = {
  fields: LookField[];
  /** What is set. A key that is absent takes `defaults`, then the field's own default. */
  values: Record<string, unknown>;
  defaults?: Record<string, unknown>;
  /**
   * A value changed; `undefined` takes the user's own value away. `done` is
   * true when the change is complete (a choice, a switch) and false while it
   * goes on (typing, dragging), in which case `onEnd` follows.
   */
  onChange: (key: string, value: Value, done: boolean) => void;
  onEnd: () => void;
  /** Leave these out. */
  skip?: ReadonlySet<string>;
  /** Extra rows right after the one for a key. */
  after?: Record<string, React.ReactNode>;
};

/** One row per field, each with the control its description asks for. */
export const LookFields = ({ fields, values, defaults = {}, onChange, onEnd, skip, after }: FieldsProps) => (
  <>
    {fields.map((field) => {
      if (skip?.has(field.key)) return null;
      if (field.variants) {
        const style = values.variant ?? defaults.variant ?? fields.find((f) => f.key === "variant")?.default;
        if (!field.variants.includes(String(style))) return null;
      }
      const own = values[field.key];
      const fallback = defaults[field.key] ?? field.default;
      const value = own ?? fallback;
      const isOwn = own !== undefined && JSON.stringify(own) !== JSON.stringify(fallback);
      const reset = isOwn && fallback !== undefined ? () => onChange(field.key, undefined, true) : undefined;
      let control: React.ReactNode;
      switch (field.control) {
        case "switch":
          control = <Toggle checked={value === true} ariaLabel={field.label} onChange={(checked) => onChange(field.key, checked, true)} />;
          break;
        case "choice": {
          const choices = field.choices ?? [];
          const short = choices.length <= 4 && choices.reduce((sum, c) => sum + c.label.length, 0) <= (choices.length > 3 ? 22 : 26);
          control = short ? (
            <Pills value={value as string | number | undefined} choices={choices} ariaLabel={field.label} onChange={(next) => onChange(field.key, next, true)} />
          ) : (
            <Choice value={value as string | number | undefined} choices={choices} ariaLabel={field.label} onChange={(next) => onChange(field.key, next, true)} />
          );
          break;
        }
        case "number":
          control =
            typeof value === "number" ? (
              <NumberField
                value={value}
                range={{ min: field.min ?? 0, max: field.max ?? 999 }}
                unit="px"
                ariaLabel={field.label}
                onChange={(next) => onChange(field.key, next, false)}
                onEnd={onEnd}
              />
            ) : (
              <button
                type="button"
                className={cn(fieldClass, "text-left text-slate-400")}
                onClick={() => onChange(field.key, field.min ?? 0, true)}
              >
                From the theme
              </button>
            );
          break;
        case "colour":
          control = (
            <HexColour value={typeof value === "string" ? value : "#000000"} ariaLabel={field.label} onChange={(next) => onChange(field.key, next, false)} onEnd={onEnd} />
          );
          break;
        case "icon":
          control = <IconChoice value={typeof value === "string" ? value : ""} ariaLabel={field.label} onChange={(next) => onChange(field.key, next, true)} />;
          break;
        case "texts":
          control = (
            <TextField
              value={(Array.isArray(value) ? value : []).join("\r\n")}
              multiline
              ariaLabel={field.label}
              placeholder="One per line"
              onChange={(text) =>
                onChange(
                  field.key,
                  text.split(/\r?\n/).filter((line, index, all) => line.trim() !== "" || index < all.length - 1),
                  false
                )
              }
              onEnd={onEnd}
            />
          );
          break;
        default:
          control = (
            <TextField
              value={typeof value === "string" ? value : ""}
              ariaLabel={field.label}
              onChange={(text) => onChange(field.key, text, false)}
              onEnd={onEnd}
            />
          );
      }
      return (
        <React.Fragment key={field.key}>
          <Row label={field.label} hint={field.hint} name={field.key} onReset={reset} footnote={field.control === "texts" ? "One per line." : undefined}>
            {control}
          </Row>
          {after?.[field.key]}
        </React.Fragment>
      );
    })}
  </>
);
