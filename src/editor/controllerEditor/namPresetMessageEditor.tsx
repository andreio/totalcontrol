import { Input } from "@/components/ui/input";
import { NumberSelect } from "@/components/ui/numberSelect";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { formatValue, parseValue, SchemaParam } from "@/amplifire/schema";
import { NAM_PRESETS, NamOp, NamOpToText } from "@/consts";
import { shipped } from "@/editor/amplifire/store";
import { useStateContext } from "@/hooks/useStateContext";
import {
  isNamBlockOp,
  isNamParamOp,
  namBlockLabel,
  namBlockOfOn,
  namBlocks,
  namMessageOfOp,
  namMessageOfParam,
  namMessageText,
  namParamBlocks,
  namParamId,
  namParams,
  namPresetText,
  namStepText,
  namValueA,
  namValueB,
  withNamParamId,
  withNamValueA,
  withNamValueB,
} from "@/lib/nam";
import React from "react";
import {
  Choice,
  Field,
  Hint,
  MessageEditorProps,
  MessageFields,
} from "./messageFields";

const OPS = Object.keys(NamOpToText).map(Number) as NamOp[];

const OP_HINTS: Record<NamOp, string> = {
  [NamOp.load]: "Loads the preset on the NAMplifire.",
  [NamOp.presetDown]:
    "Loads the preset before the NAMplifire's; before 001 comes 128.",
  [NamOp.presetUp]:
    "Loads the preset after the NAMplifire's; after 128 comes 001.",
  [NamOp.blockOff]: "Switches the block off.",
  [NamOp.blockOn]: "Switches the block on.",
  [NamOp.blockToggle]: "Switches the block on when it is off, else off.",
  [NamOp.paramSet]: "Sets the value.",
  [NamOp.paramToggle]:
    "Sets B when the value is A, else A: press after press it goes A, B, A.",
  [NamOp.paramStep]:
    "Changes the value by the step: a value stops at its ends, a list goes round.",
};

// The biggest step: the whole range, and what 16 bits hold.
const stepSpan = (param: SchemaParam) =>
  Math.min(0x7fff, Math.max(1, param.max - param.min));

// A raw value of a parameter: on/off, one of a list, or a number typed with
// or without its unit and held to the range.
const ValueField = ({
  label,
  param,
  raw,
  onChange,
}: {
  label: string;
  param: SchemaParam;
  raw: number;
  onChange: (raw: number) => void;
}) => {
  const [text, setText] = React.useState<string | null>(null);
  if (param.type === "switch") {
    return (
      <Field label={label}>
        <Choice
          label={`${label} ${param.name}`}
          options={["Off", "On"]}
          value={raw}
          onChange={onChange}
        />
      </Field>
    );
  }
  if (param.type === "enum") {
    return (
      <Field label={label}>
        <NumberSelect
          min={param.min}
          max={param.max}
          format={(value) => formatValue(param, value)}
          value={raw.toString()}
          onValueChange={(value) => onChange(+value)}
          className="w-48"
        />
      </Field>
    );
  }
  return (
    <Field label={label}>
      <Input
        aria-label={`${label} ${param.name}`}
        className="w-32 bg-slate-900"
        value={text ?? formatValue(param, raw)}
        onChange={(event) => setText(event.target.value)}
        onFocus={() => setText(formatValue(param, raw))}
        onBlur={() => {
          const value = text === null ? undefined : parseValue(param, text);
          if (value !== undefined) {
            onChange(value);
          }
          setText(null);
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            (event.target as HTMLInputElement).blur();
          }
        }}
      />
      <span className="text-xs text-slate-400">
        {formatValue(param, param.min)} to {formatValue(param, param.max)}
      </span>
    </Field>
  );
};

// The step: a number in the parameter's unit, or a count of places in a list.
const StepField = ({
  param,
  step,
  onChange,
}: {
  param: SchemaParam;
  step: number;
  onChange: (step: number) => void;
}) => {
  const [text, setText] = React.useState<string | null>(null);
  const span = stepSpan(param);
  if (param.type !== "value") {
    return (
      <Field label="Step:">
        <NumberSelect
          min={-span}
          max={span}
          format={(value) => namStepText(param, value)}
          value={step.toString()}
          onValueChange={(value) => onChange(+value)}
        />
      </Field>
    );
  }
  // A step is held to the range's width, either way.
  const stepParam = { ...param, min: -span, max: span };
  return (
    <Field label="Step:">
      <Input
        aria-label={`Step ${param.name}`}
        className="w-32 bg-slate-900"
        value={text ?? namStepText(param, step)}
        onChange={(event) => setText(event.target.value)}
        onFocus={() => setText(namStepText(param, step))}
        onBlur={() => {
          const value =
            text === null
              ? undefined
              : parseValue(stepParam, text.trim().replace(/^\+/, ""));
          if (value !== undefined) {
            onChange(value);
          }
          setText(null);
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            (event.target as HTMLInputElement).blur();
          }
        }}
      />
      <span className="text-xs text-slate-400">
        in steps of {formatValue(param, 1)}
      </span>
    </Field>
  );
};

// The NAMplifire on the controller's USB host port (src/lib/nam.ts): omni is
// the operation, pcNumber the preset to load, and the loops bytes hold the
// parameter (a block's "on" for the block operations) and the values. The
// blocks, the parameters and their values are those of the NAMplifire's
// schema.
export const NAMPresetMessageEditor = ({
  state,
  presetIndex,
}: MessageEditorProps) => {
  const { setControllerMessage: setMessage } = useStateContext();
  const schema = shipped();
  const op = state.omni;
  const id16 = namParamId(state);
  const param = schema.paramById(id16);
  const block = param ? schema.block(param.block) : undefined;
  const set = (message: typeof state) => setMessage(presetIndex, message);
  const known = isNamBlockOp(op)
    ? !!namBlockOfOn(schema, id16)
    : isNamParamOp(op)
    ? !!param
    : true;
  return (
    <>
      <MessageFields>
        <Field label="Operation:">
          <Select
            value={op.toString()}
            onValueChange={(value) => set(namMessageOfOp(schema, state, +value))}
          >
            <SelectTrigger className="bg-slate-900 w-48">
              <SelectValue placeholder="Select..." />
            </SelectTrigger>
            <SelectContent>
              {OPS.map((value) => (
                <SelectItem key={value} value={value.toString()}>
                  {NamOpToText[value]}
                </SelectItem>
              ))}
              {/* From a newer firmware: shown as it is, and kept. */}
              {!(op in NamOpToText) && (
                <SelectItem value={op.toString()}>Operation {op}</SelectItem>
              )}
            </SelectContent>
          </Select>
        </Field>
        {op === NamOp.load && (
          <Field label="Preset:">
            <NumberSelect
              min={0}
              max={NAM_PRESETS - 1}
              format={namPresetText}
              value={state.pcNumber.toString()}
              onValueChange={(value) => set({ ...state, pcNumber: +value })}
              className="w-24"
            />
          </Field>
        )}
        {isNamBlockOp(op) && (
          <Field label="Block:">
            <Select
              value={id16.toString()}
              onValueChange={(value) => set(withNamParamId(state, +value))}
            >
              <SelectTrigger className="bg-slate-900 w-48">
                <SelectValue placeholder="Select..." />
              </SelectTrigger>
              <SelectContent>
                {namBlocks(schema).map(({ block, on }) => (
                  <SelectItem key={block.id} value={on.id16.toString()}>
                    {namBlockLabel(schema, block)}
                  </SelectItem>
                ))}
                {!known && (
                  <SelectItem value={id16.toString()}>
                    Parameter {id16}
                  </SelectItem>
                )}
              </SelectContent>
            </Select>
          </Field>
        )}
        {isNamParamOp(op) && (
          <>
            <Field label="Block:">
              <Select
                value={block?.id ?? ""}
                onValueChange={(value) => {
                  const chosen = schema.block(value);
                  const first = chosen && namParams(schema, chosen)[0];
                  if (first) {
                    set(namMessageOfParam(state, first));
                  }
                }}
              >
                <SelectTrigger className="bg-slate-900 w-48">
                  <SelectValue placeholder={`Parameter ${id16}`} />
                </SelectTrigger>
                <SelectContent>
                  {namParamBlocks(schema).map((each) => (
                    <SelectItem key={each.id} value={each.id}>
                      {namBlockLabel(schema, each)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            {block && param && (
              <Field label="Parameter:">
                <Select
                  value={param.id16.toString()}
                  onValueChange={(value) => {
                    const chosen = schema.paramById(+value);
                    if (chosen) {
                      set(namMessageOfParam(state, chosen));
                    }
                  }}
                >
                  <SelectTrigger className="bg-slate-900 w-48">
                    <SelectValue placeholder="Select..." />
                  </SelectTrigger>
                  <SelectContent>
                    {namParams(schema, block).map((each) => (
                      <SelectItem key={each.key} value={each.id16.toString()}>
                        {each.name}
                      </SelectItem>
                    ))}
                    {/* A reference is no value to set: kept as it came. */}
                    {param.type === "ref" && (
                      <SelectItem value={param.id16.toString()}>
                        {param.name}
                      </SelectItem>
                    )}
                  </SelectContent>
                </Select>
              </Field>
            )}
          </>
        )}
      </MessageFields>
      {isNamParamOp(op) && param && param.type !== "ref" && (
        <div className="mt-3">
          <MessageFields>
            {op === NamOp.paramStep ? (
              <StepField
                key={param.key}
                param={param}
                step={namValueB(state)}
                onChange={(step) => set(withNamValueB(state, step))}
              />
            ) : (
              <ValueField
                key={param.key}
                label={op === NamOp.paramToggle ? "A:" : "Value:"}
                param={param}
                raw={namValueA(state)}
                onChange={(raw) => set(withNamValueA(state, raw))}
              />
            )}
            {op === NamOp.paramToggle && (
              <ValueField
                key={`${param.key}-b`}
                label="B:"
                param={param}
                raw={namValueB(state)}
                onChange={(raw) => set(withNamValueB(state, raw))}
              />
            )}
          </MessageFields>
        </div>
      )}
      <Hint>
        {namMessageText(schema, state)}.{" "}
        {OP_HINTS[op as NamOp] ?? "An operation of a newer firmware."}
      </Hint>
      {!known && (
        <Hint warn>
          Parameter {id16} is not in this editor&apos;s NAMplifire schema: the
          pedal skips it if its NAMplifire doesn&apos;t have it either.
        </Hint>
      )}
      <Hint>
        The NAMplifire is on the pedal&apos;s USB host port. Nothing is sent
        while it isn&apos;t connected, or when its firmware&apos;s parameters
        aren&apos;t the pedal&apos;s.
      </Hint>
    </>
  );
};
