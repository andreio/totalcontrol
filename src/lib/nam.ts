// A NAMplifire message of a controller preset (MsgType.nam), as the pedal
// keeps it (src/nam_actions.h in the firmware). Every byte stays below 0x80:
//   omni          the operation (NamOp)
//   pcNumber      Load preset: the preset, 0-127
//   loops[0..2]   the parameter, by its id16 (the same in every NAMplifire
//                 firmware): 7, 7 and 2 bits, low bits first
//   loops[3..5]   value A: the raw value (int16) as 16 bits, split the same
//   loops[6..8]   value B (Toggle A/B) or the signed step (Step), split the
//                 same
//   ccNumber, ccValue, midiChannel, rackPreset: 0
// The block operations name the block by its "on" parameter.
//
// Imported with relative paths and no JSX, so that node runs it in the tests.
import {
  type IControllerMessageState,
  LoopToggle,
  NAM_BLOCK_OPS,
  NAM_PARAM_OPS,
  NamOp,
  NamOpToText,
} from "../consts.ts";
import {
  formatValue,
  onSwitch,
  raw16,
  type Schema,
  type SchemaBlock,
  type SchemaParam,
} from "../amplifire/schema.ts";

const PARAM_AT = 0;
const VALUE_A_AT = 3;
const VALUE_B_AT = 6;

// 16 bits as three bytes below 0x80: bits 0-6, 7-13 and 14-15.
export const namPack = (value: number) => {
  const bits = value & 0xffff;
  return [bits & 0x7f, (bits >> 7) & 0x7f, (bits >> 14) & 0x03];
};

export const namUnpack = (bytes: number[], at = 0) =>
  ((bytes[at] ?? 0) & 0x7f) |
  (((bytes[at + 1] ?? 0) & 0x7f) << 7) |
  (((bytes[at + 2] ?? 0) & 0x03) << 14);

export const namParamId = (message: IControllerMessageState) =>
  namUnpack(message.loops, PARAM_AT);
export const namValueA = (message: IControllerMessageState) =>
  raw16(namUnpack(message.loops, VALUE_A_AT));
export const namValueB = (message: IControllerMessageState) =>
  raw16(namUnpack(message.loops, VALUE_B_AT));

// The message with a field of its loops bytes changed.
const withPacked = (
  message: IControllerMessageState,
  at: number,
  value: number
): IControllerMessageState => {
  const loops = message.loops.slice();
  loops.splice(at, 3, ...(namPack(value) as LoopToggle[]));
  return { ...message, loops };
};

export const withNamParamId = (
  message: IControllerMessageState,
  id16: number
) => withPacked(message, PARAM_AT, id16);
export const withNamValueA = (message: IControllerMessageState, raw: number) =>
  withPacked(message, VALUE_A_AT, raw);
export const withNamValueB = (message: IControllerMessageState, raw: number) =>
  withPacked(message, VALUE_B_AT, raw);

export const isNamBlockOp = (op: number) => NAM_BLOCK_OPS.includes(op);
export const isNamParamOp = (op: number) => NAM_PARAM_OPS.includes(op);

/**
 * the schema
 */

// A block with an "on" parameter: what a block operation and a NAM block
// slot can name. The firmware looks for it the same way (namOnParam).
export type NamBlock = { block: SchemaBlock; on: SchemaParam };

export const namBlocks = (schema: Schema): NamBlock[] =>
  schema.blocks.flatMap((block) => {
    const on = onSwitch(schema, block);
    return on && on.block === block.id ? [{ block, on }] : [];
  });

// The block whose "on" parameter has this id16.
export const namBlockOfOn = (schema: Schema, id16: number) =>
  namBlocks(schema).find(({ on }) => on.id16 === id16);

// A block's name; a part (a drive model, a reverb engine) with its owner's.
export const namBlockLabel = (schema: Schema, block: SchemaBlock) => {
  const owner = schema.block(block.of);
  return owner && owner.id !== block.id
    ? `${owner.name} ${block.name}`
    : block.name;
};

// The name of a NAM block slot's target: a block by its place in the schema.
export const namBlockName = (schema: Schema | undefined, target: number) => {
  const found =
    schema && namBlocks(schema).find(({ block }) => block.index === target);
  return schema && found
    ? namBlockLabel(schema, found.block)
    : `Block ${target}`;
};

// The parameters a parameter operation can set. A reference to another
// parameter is no value to set from a footswitch.
export const namParams = (schema: Schema, block: SchemaBlock) =>
  schema.blockParams(block).filter(
    (param) => param.block === block.id && param.type !== "ref"
  );

// The blocks that have such parameters, in the schema's order.
export const namParamBlocks = (schema: Schema) =>
  schema.blocks.filter((block) => namParams(schema, block).length > 0);

// The value B a toggle starts with: another value than A.
export const namOtherValue = (param: SchemaParam, raw: number) => {
  if (param.type === "value") {
    return raw === param.max ? param.min : param.max;
  }
  return raw >= param.max ? param.min : raw + 1;
};

export const NAM_DEFAULT_STEP = 1;

// The message set to a parameter: A its default, and B another value for a
// toggle, or a step of 1 for a step.
export const namMessageOfParam = (
  message: IControllerMessageState,
  param: SchemaParam
) => {
  const withParam = withNamValueA(
    withNamParamId(message, param.id16),
    param.default
  );
  return withNamValueB(
    withParam,
    message.omni === NamOp.paramToggle
      ? namOtherValue(param, param.default)
      : message.omni === NamOp.paramStep
      ? NAM_DEFAULT_STEP
      : 0
  );
};

// The message with another operation. What the new one can use stays: the
// block of a block operation, the parameter and A of a parameter
// operation (a block operation's "on" parameter too). What it can't is set as
// a new message of it starts: the first block, the first parameter.
export const namMessageOfOp = (
  schema: Schema,
  message: IControllerMessageState,
  op: NamOp
): IControllerMessageState => {
  // Only Load has a preset: the other operations keep the byte 0.
  const changed = {
    ...message,
    omni: op,
    pcNumber: op === NamOp.load ? message.pcNumber : 0,
  };
  const id16 = namParamId(message);
  const hadParam = isNamBlockOp(message.omni) || isNamParamOp(message.omni);
  if (isNamBlockOp(op)) {
    const block =
      (hadParam ? namBlockOfOn(schema, id16) : undefined) ??
      namBlocks(schema)[0];
    return withNamValueB(
      withNamValueA(withNamParamId(changed, block ? block.on.id16 : id16), 0),
      0
    );
  }
  if (isNamParamOp(op)) {
    const kept = hadParam ? schema.paramById(id16) : undefined;
    const param =
      kept && kept.type !== "ref"
        ? kept
        : namParamBlocks(schema).flatMap((block) =>
            namParams(schema, block)
          )[0];
    if (!param) {
      return changed;
    }
    if (param !== kept || !isNamParamOp(message.omni)) {
      return namMessageOfParam(changed, param);
    }
    const a = namValueA(message);
    const keepB = message.omni === op;
    const b =
      op === NamOp.paramToggle
        ? keepB
          ? namValueB(message)
          : namOtherValue(param, a)
        : op === NamOp.paramStep
        ? keepB
          ? namValueB(message)
          : NAM_DEFAULT_STEP
        : 0;
    return withNamValueB(changed, b);
  }
  // Load and the preset steps name no parameter.
  return withNamValueB(withNamValueA(withNamParamId(changed, 0), 0), 0);
};

// The preset as the NAMplifire's pages show it: 1-128, three digits.
export const namPresetText = (preset: number) =>
  (preset + 1).toString().padStart(3, "0");

// A step as a person reads it: "+1", "-0.5 dB", "+10 ms".
export const namStepText = (param: SchemaParam, step: number) => {
  const text =
    param.type === "value" ? formatValue(param, step) : step.toString();
  return step > 0 ? `+${text}` : text;
};

// The message in a few words: "Load preset 012", "Delay: toggle",
// "Delay: Time 350 ms / 500 ms", "Delay: Time +10 ms".
export const namMessageText = (
  schema: Schema,
  message: IControllerMessageState
) => {
  const op = message.omni;
  const id16 = namParamId(message);
  if (op === NamOp.load) {
    return `Load preset ${namPresetText(message.pcNumber)}`;
  }
  if (op === NamOp.presetDown || op === NamOp.presetUp) {
    return NamOpToText[op as NamOp];
  }
  if (isNamBlockOp(op)) {
    const block = namBlockOfOn(schema, id16);
    const name = block
      ? namBlockLabel(schema, block.block)
      : `Parameter ${id16}`;
    return `${name}: ${
      op === NamOp.blockOff ? "off" : op === NamOp.blockOn ? "on" : "toggle"
    }`;
  }
  if (isNamParamOp(op)) {
    const param = schema.paramById(id16);
    if (!param) {
      return `Parameter ${id16}: not in this NAMplifire's schema`;
    }
    const block = schema.block(param.block);
    const name = `${block ? namBlockLabel(schema, block) : param.block}: ${
      param.name
    }`;
    const a = formatValue(param, namValueA(message), { schema });
    if (op === NamOp.paramSet) {
      return `${name} ${a}`;
    }
    if (op === NamOp.paramToggle) {
      return `${name} ${a} / ${formatValue(param, namValueB(message), {
        schema,
      })}`;
    }
    return `${name} ${namStepText(param, namValueB(message))}`;
  }
  return `Operation ${op}`;
};
