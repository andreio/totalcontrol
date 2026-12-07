import { NumberSelect } from "@/components/ui/numberSelect";
import { IControllerMessageState, MIDI_CHANNEL_LABEL_OFFSET } from "@/consts";
import { cn } from "@/lib/utils";
import React from "react";

// What every message editor gets. presetIndex is the message's slot (0-7) in
// the preset, as in the older editors.
export type MessageEditorProps = {
  state: IControllerMessageState;
  presetIndex: number;
};

// The row of fields of a message editor.
export const MessageFields = ({ children }: React.PropsWithChildren) => (
  <div className="flex flex-wrap items-center gap-x-6 gap-y-3">{children}</div>
);

export const Field = ({
  label,
  children,
}: React.PropsWithChildren<{ label: string }>) => (
  <div className="flex flex-row items-center gap-3">
    <span>{label}</span>
    {children}
  </div>
);

// A few choices side by side. The position of an option is the value stored.
export const Choice = ({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: string[];
  value: number;
  onChange: (value: number) => void;
}) => (
  <div className="flex gap-1" role="group" aria-label={label}>
    {options.map((option, index) => (
      <button
        key={option}
        type="button"
        aria-pressed={value === index}
        onClick={() => onChange(index)}
        className={cn(
          "h-9 rounded-md px-3 text-sm transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring",
          value === index ? "bg-sky-700" : "bg-slate-900 hover:bg-slate-700"
        )}
      >
        {option}
      </button>
    ))}
  </div>
);

export const ChannelField = ({
  value,
  onChange,
}: {
  value: number;
  onChange: (value: number) => void;
}) => (
  <Field label="MIDI Channel:">
    <NumberSelect
      min={0}
      max={15}
      labelOffset={MIDI_CHANNEL_LABEL_OFFSET}
      value={value.toString()}
      onValueChange={(val) => onChange(+val)}
    ></NumberSelect>
  </Field>
);

// One line under the fields. warn: something the pedal will not do as set.
export const Hint = ({
  warn,
  children,
}: React.PropsWithChildren<{ warn?: boolean }>) => (
  <p className={cn("mt-3 text-xs", warn ? "text-amber-300" : "text-slate-300")}>
    {children}
  </p>
);
