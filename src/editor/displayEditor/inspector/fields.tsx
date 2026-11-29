// Fields for numbers and text. Each keeps what is being typed to itself and
// only hands on values that are valid, so the document never holds a
// half-typed number.

import React from "react";
import { cn } from "@/lib/utils";
import { clamp, Range, useScrub } from "./hooks";
import { fieldClass } from "./ui";

const parse = (text: string, range: Range) => {
  const trimmed = text.trim();
  if (!/^-?\d+$/.test(trimmed) && !/^0x[0-9a-f]+$/i.test(trimmed)) return undefined;
  const value = Number(trimmed);
  return Number.isInteger(value) && value >= range.min && value <= range.max ? value : undefined;
};

type NumberFieldProps = {
  value: number;
  mixed?: boolean;
  range: Range;
  disabled?: boolean;
  readOnly?: boolean;
  /** A letter or word inside the field, at the left; drag it to scrub. */
  prefix?: string;
  unit?: string;
  /** Shown instead of the unit when the value has a special meaning. */
  special?: string;
  ariaLabel?: string;
  className?: string;
  onChange: (value: number) => void;
  onEnd: () => void;
};

/** A number box: type, use the arrow keys (Shift: tens), or drag the prefix. */
export const NumberField = ({
  value,
  mixed,
  range,
  disabled,
  readOnly,
  prefix,
  unit,
  special,
  ariaLabel,
  className,
  onChange,
  onEnd,
}: NumberFieldProps) => {
  const [text, setText] = React.useState<string | null>(null);
  const invalid = text !== null && text.trim() !== "" && parse(text, range) === undefined;
  const scrub = useScrub({ value: mixed ? undefined : value, range, disabled: disabled || readOnly, onChange, onEnd });
  const shown = text ?? (mixed ? "" : String(value));
  const suffix = special ?? unit;
  return (
    <div
      className={cn(
        "flex h-7 min-w-0 items-center rounded-md border bg-slate-950 transition-colors focus-within:border-sky-500",
        invalid ? "border-red-400" : "border-slate-700 hover:border-slate-600",
        (disabled || readOnly) && "opacity-60 hover:border-slate-700",
        className
      )}
      title={invalid ? `A whole number from ${range.min} to ${range.max}` : undefined}
    >
      {prefix && (
        <span className="select-none pl-2 text-[11px] text-slate-500" {...scrub}>
          {prefix}
        </span>
      )}
      <input
        className="h-full w-full min-w-0 bg-transparent px-2 text-[13px] tabular-nums text-slate-100 outline-none placeholder:text-slate-500"
        inputMode="numeric"
        aria-label={ariaLabel}
        aria-invalid={invalid}
        disabled={disabled}
        readOnly={readOnly}
        placeholder={mixed ? "Mixed" : undefined}
        value={shown}
        onChange={({ target }) => {
          setText(target.value);
          const parsed = parse(target.value, range);
          if (parsed !== undefined && (mixed || parsed !== value)) onChange(parsed);
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter") event.currentTarget.blur();
          if (event.key === "Escape") {
            setText(null);
            event.currentTarget.blur();
          }
          if ((event.key === "ArrowUp" || event.key === "ArrowDown") && !readOnly && !mixed) {
            event.preventDefault();
            const step = (event.key === "ArrowUp" ? 1 : -1) * (event.shiftKey ? 10 : 1);
            const next = clamp((parse(shown, range) ?? value) + step, range);
            setText(null);
            if (next !== value) onChange(next);
          }
        }}
        onBlur={() => {
          setText(null);
          onEnd();
        }}
      />
      {suffix && (
        <span
          className={cn(
            "shrink-0 select-none pr-2 text-[11px]",
            special ? "text-sky-400" : "text-slate-500"
          )}
        >
          {suffix}
        </span>
      )}
    </div>
  );
};

type TextFieldProps = {
  value: string;
  mixed?: boolean;
  disabled?: boolean;
  multiline?: boolean;
  monospace?: boolean;
  ariaLabel?: string;
  placeholder?: string;
  className?: string;
  /** Returns a message when the text can't be accepted. */
  validate?: (text: string) => string | undefined;
  /** Called with the message, or undefined, whenever it changes. */
  onProblem?: (problem: string | undefined, text: string) => void;
  onChange: (value: string) => void;
  onEnd: () => void;
};

/**
 * A text box. Nextion stores line breaks as CR LF; the box shows and takes
 * plain line breaks and converts.
 */
export const TextField = ({
  value,
  mixed,
  disabled,
  multiline,
  monospace,
  ariaLabel,
  placeholder,
  className,
  validate,
  onProblem,
  onChange,
  onEnd,
}: TextFieldProps) => {
  const [text, setText] = React.useState<string | null>(null);
  const shown = text ?? value.replace(/\r\n/g, "\n");
  const problem = text !== null ? validate?.(text.replace(/\n/g, "\r\n")) : undefined;
  const shared = {
    "aria-label": ariaLabel,
    "aria-invalid": problem !== undefined,
    disabled,
    spellCheck: false,
    placeholder: mixed ? "Mixed" : placeholder,
    value: mixed && text === null ? "" : shown,
    onChange: ({ target }: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      const stored = target.value.replace(/\r\n|\n/g, "\r\n");
      const issue = validate?.(stored);
      setText(target.value);
      onProblem?.(issue, stored);
      if (issue === undefined && stored !== value) onChange(stored);
    },
    onBlur: () => {
      setText(null);
      onProblem?.(undefined, value);
      onEnd();
    },
  };
  const look = cn(
    fieldClass,
    monospace && "font-mono text-xs",
    problem !== undefined && "border-red-400 hover:border-red-400 focus:border-red-400 focus-visible:border-red-400",
    className
  );
  // Line breaks survive only in a textarea, so text that has one gets one.
  if (multiline || shown.includes("\n")) {
    const rows = Math.max(multiline ? 3 : 2, Math.min(6, shown.split("\n").length));
    return <textarea {...shared} rows={rows} className={cn(look, "h-auto resize-y py-1.5 leading-snug")} />;
  }
  return (
    <input
      {...shared}
      className={look}
      onKeyDown={(event) => {
        if (event.key === "Enter") event.currentTarget.blur();
      }}
    />
  );
};

type NameFieldProps = {
  value: string;
  disabled?: boolean;
  ariaLabel?: string;
  placeholder?: string;
  className?: string;
  /** Returns a message when the name can't be used. */
  validate: (text: string) => string | undefined;
  /** Called with the message, or undefined, whenever it changes. */
  onProblem?: (problem: string | undefined) => void;
  /** Called once, with a usable new name, when the user is done: Enter or leaving the field. */
  onCommit: (name: string) => void;
};

/**
 * A name that is changed in one go. Renaming rewrites the code that refers to
 * the name, so nothing happens while typing: Enter (or leaving the field)
 * renames, Esc leaves the name as it was.
 */
export const NameField = ({
  value,
  disabled,
  ariaLabel,
  placeholder,
  className,
  validate,
  onProblem,
  onCommit,
}: NameFieldProps) => {
  const [text, setText] = React.useState<string | null>(null);
  const cancelled = React.useRef(false);
  const problem = text !== null && text !== value ? validate(text) : undefined;
  return (
    <input
      aria-label={ariaLabel}
      aria-invalid={problem !== undefined}
      data-name-field
      disabled={disabled}
      spellCheck={false}
      placeholder={placeholder}
      className={cn(
        fieldClass,
        "font-mono text-xs",
        problem !== undefined && "border-red-400 hover:border-red-400 focus:border-red-400 focus-visible:border-red-400",
        disabled && "opacity-60",
        className
      )}
      value={text ?? value}
      onChange={({ target }) => {
        setText(target.value);
        onProblem?.(target.value === value ? undefined : validate(target.value));
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter") event.currentTarget.blur();
        if (event.key === "Escape") {
          cancelled.current = true;
          event.currentTarget.blur();
        }
      }}
      onBlur={() => {
        if (!cancelled.current && text !== null && text !== value && problem === undefined) onCommit(text);
        cancelled.current = false;
        setText(null);
        onProblem?.(undefined);
      }}
    />
  );
};
