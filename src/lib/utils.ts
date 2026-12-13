import {
  BUTTON_LABELS,
  DEFAULT_LOOP_NAMES,
  EMPTY_MESSAGE_STATE,
  type IControllerMessageState,
  type IControllerState,
  type IPresetCopy,
  type IRackState,
  type IStateContext,
  type IViewSlot,
  MOMENTARY_TYPES,
  MSG_TYPE_DEFAULTS,
  MSG_TYPES_WITH_CHANNEL,
  MsgAction,
  MsgType,
  PRESET_OPTION_ON_OFF,
  type PresetId,
  PresetMode,
  PRESETS_TO_BANK,
  RACK_LINK_CCS,
  RACK_LINK_CHANNEL,
  SYSEX_REQUESTS,
  SYSEX_RESPONSES,
  SYSEX_START,
  SYSEX_STOP,
  CONTROLLER_FIRMWARE_UPDATE_ACK_CODE,
  TARGET_MOMENTARY,
  TargetType,
  TargetTypeToText,
  NAM_FUNCTIONS,
  VIEW_FUNCTIONS,
  VIEW_SLOTS,
  VIEWS,
} from "../consts.ts";
import type { Schema } from "../amplifire/schema.ts";
import { namBlockName, namPresetText } from "./nam.ts";
import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

// A name is 8 characters and an ending zero on the controller: a longer one
// would push everything after it out of place. The pedal's font is ASCII, and
// a byte above 127 would make the browser refuse the whole message: any other
// character is sent as "?".
export const strToCodes = (str: string) => {
  const codes = Array.from(str)
    .slice(0, 8)
    .map((char) => {
      const code = char.charCodeAt(0);
      return char.length === 1 && code >= 0x20 && code <= 0x7e
        ? code
        : "?".charCodeAt(0);
    });
  return [...codes, ...Array.from({ length: 9 - codes.length }, () => 0)];
};

export const codesToStr = (data: number[]) =>
  String.fromCharCode(...data.splice(0, 9)).replace(/\0/g, "");

export function sysex(data: number[]) {
  return [SYSEX_START, 23, ...data, SYSEX_STOP];
}

// How long the payload of an answer has to be. A longer one is fine: a newer
// firmware may send more. A view is checked where it is read (parseViewData).
const NAME_BYTES = 9;
const PRESET_ID_BYTES = 1 + 2 * NAME_BYTES;
const RESPONSE_PAYLOAD_BYTES: Partial<Record<SYSEX_RESPONSES, number>> = {
  // Index, bank name, name, toggle name and 8 messages of 17 bytes. The
  // options byte and the link follow, from a firmware that has them.
  [SYSEX_RESPONSES.RECEIVE_CONTROLLER_PRESET_STATE]:
    1 + 3 * NAME_BYTES + 8 * 17,
  // Index, bank name, name and 9 loops.
  [SYSEX_RESPONSES.RECEIVE_RACK_PRESET_STATE]: 1 + 2 * NAME_BYTES + 9,
  [SYSEX_RESPONSES.RECEIVE_CONTROLLER_PRESET_IDS]: 128 * PRESET_ID_BYTES,
  [SYSEX_RESPONSES.RECEIVE_RACK_PRESET_IDS]: 128 * PRESET_ID_BYTES,
  [SYSEX_RESPONSES.RECEIVE_RACK_LOOP_NAMES]: 9 * NAME_BYTES,
};

// An answer of the pedal is F0, the device (23), the answer's type, the
// payload, F7. Anything else on the port is not one, and is undefined here:
// a Control Change or a note the pedal passes on (number 23 would read as the
// device), the clock, a message of another device, an answer cut short.
export const parseResponse = (
  data: number[]
): { type: SYSEX_RESPONSES; response: number[] } | undefined => {
  const [start, deviceId, type, ...response] = data;
  console.log(data.slice(0));

  response.pop();
  if (
    start !== SYSEX_START ||
    deviceId !== 23 ||
    response.length < (RESPONSE_PAYLOAD_BYTES[type as SYSEX_RESPONSES] ?? 0)
  ) {
    return undefined;
  }
  return {
    type,
    response,
  };
};

// The type byte of a link or of a slot: the type, and Momentary in bit 6 for
// a loop, a rack preset or a NAM block. A type from a newer firmware keeps the bit as it
// came.
const joinTargetType = (type: TargetType, momentary: boolean) =>
  type |
  (momentary &&
  (MOMENTARY_TYPES.includes(type) || !(type in TargetTypeToText))
    ? TARGET_MOMENTARY
    : 0);

const splitTargetType = (byte: number) => ({
  type: byte & ~TARGET_MOMENTARY,
  momentary: !!(byte & TARGET_MOMENTARY),
});

/**
 * send
 */

export const makeControllerPresetData = ({
  index,
  bankName,
  messages,
  name,
  toggleName,
  mode,
  linkType,
  linkTarget,
  linkMomentary,
}: IControllerState) =>
  sysex([
    SYSEX_REQUESTS.SEND_CONTROLLER_PRESET_STATE,
    index,
    ...strToCodes(bankName),
    ...strToCodes(name),
    ...strToCodes(toggleName),
    ...messages
      .map(
        ({
          type,
          action,
          ccNumber,
          pcNumber,
          ccValue,
          midiChannel,
          omni,
          loops,
          rackPreset,
        }) => [
          type,
          action,
          ccNumber,
          pcNumber,
          ccValue,
          midiChannel,
          +omni,
          rackPreset,
          ...loops,
        ]
      )
      .flat(1),
    // Options, after the 164 bytes above: bit 0 = On/Off. Firmware from before
    // "Press again" ignores it.
    mode === PresetMode.onOff ? PRESET_OPTION_ON_OFF : 0,
    // The quick link, after the options byte. Firmware from before links
    // ignores both bytes.
    joinTargetType(linkType, linkMomentary),
    linkTarget,
  ]);

export const makeRackPresetData = ({
  index,
  bankName,
  loops,
  name,
}: IRackState) =>
  sysex([
    SYSEX_REQUESTS.SEND_RACK_PRESET_STATE,
    index,
    ...strToCodes(bankName),
    ...strToCodes(name),
    ...loops,
  ]);

export const makeRackLoopNamesData = (loopNames: string[]) =>
  sysex([
    SYSEX_REQUESTS.SEND_RACK_LOOP_NAMES,
    ...loopNames.map(strToCodes).flat(1),
  ]);

// The view, then type and target of each of its 8 slots.
export const makeViewData = (view: number, slots: IViewSlot[]) =>
  sysex([
    SYSEX_REQUESTS.SEND_VIEW_STATE,
    view,
    ...slots
      .map(({ type, target, momentary }) => [
        joinTargetType(type, momentary),
        target,
      ])
      .flat(1),
  ]);

export const makeInitializeDisplayFirmwareData = (filesize: number) =>
  sysex([SYSEX_REQUESTS.SEND_DISPLAY_FIRMWARE, ...toBytesInt32(filesize)]);

export const makeDisplayFirmwareUploadData = (data: Uint8Array) =>
  sysex([SYSEX_REQUESTS.SEND_DISPLAY_FIRMWARE, ...data]);

/**
 * receive
 */

// Firmware from before "Press again" sends no options byte: Scene.
const parsePresetMode = (options: number | undefined) =>
  (options ?? 0) & PRESET_OPTION_ON_OFF ? PresetMode.onOff : PresetMode.scene;

// Firmware from before links sends neither byte: no link.
const parseLink = (typeByte: number | undefined, target: number | undefined) => {
  const { type, momentary } = splitTargetType(typeByte ?? TargetType.none);
  return { linkType: type, linkTarget: target ?? 0, linkMomentary: momentary };
};

// Fields are read off the front of data: keep them in payload order.
export const parseControllerPresetData = (
  data: number[]
): IControllerState => ({
  index: data.shift() || 0,
  bankName: codesToStr(data),
  name: codesToStr(data),
  toggleName: codesToStr(data),
  messages: Array.from({ length: 8 }).map(() => {
    const [
      type,
      action,
      ccNumber,
      pcNumber,
      ccValue,
      midiChannel,
      omni,
      rackPreset,
      loop0,
      loop1,
      loop2,
      loop3,
      loop4,
      loop5,
      loop6,
      loop7,
      loop8,
    ] = data.splice(0, 17);
    return {
      type,
      action,
      ccNumber,
      pcNumber,
      ccValue,
      midiChannel,
      // The option byte: 0 or 1 for a PC, up to 2 for the newer types.
      omni,
      rackPreset,
      loops: [loop0, loop1, loop2, loop3, loop4, loop5, loop6, loop7, loop8],
    };
  }),
  mode: parsePresetMode(data.shift()),
  ...parseLink(data.shift(), data.shift()),
});

export const parseRackPresetData = (data: number[]): IRackState => ({
  index: data.shift() || 0,
  bankName: codesToStr(data),
  name: codesToStr(data),
  loops: data,
});

export const parseRackLoopNamesData = (data: number[]) =>
  Array.from({ length: 9 }).map(() => codesToStr(data));

export const parsePresetIdsData = (data: number[]): PresetId[] =>
  Array.from({ length: 128 }).map(() => ({
    index: data.shift() || 0,
    presetName: codesToStr(data),
    bankName: codesToStr(data),
  }));

// The view, then type and target of each of its 8 slots. Anything shorter, or
// for a view the editor doesn't have, is dropped.
export const parseViewData = (
  data: number[]
): { view: number; slots: IViewSlot[] } | undefined => {
  const [view, ...bytes] = data;
  if (!(view < VIEWS) || bytes.length < VIEW_SLOTS * 2) {
    return undefined;
  }
  return {
    view,
    slots: Array.from({ length: VIEW_SLOTS }).map((_, index) => ({
      ...splitTargetType(bytes[index * 2]),
      target: bytes[index * 2 + 1],
    })),
  };
};

export const parseDisplayFirmwareUpdateState = (
  data: number[]
): CONTROLLER_FIRMWARE_UPDATE_ACK_CODE => data[0];

/**
 * helpers
 */

// The pedal shows L1..L7, S1, S2 for a loop without a name.
export const loopName = (loopNames: string[], index: number) =>
  loopNames[index] || DEFAULT_LOOP_NAMES[index];

// A loop in a list: its place, and its name when it has one ("L3.DRIVE").
export const loopLabel = (loopNames: string[], index: number) => {
  const place = DEFAULT_LOOP_NAMES[index];
  const name = loopNames[index];
  return name && name !== place ? `${place}.${name}` : place;
};

// The name the pedal shows on a button for what it is linked to, or on a
// tile of a view for its slot. A NAM block is named from the NAMplifire's
// schema, when there is one.
export const targetName = (
  type: TargetType,
  target: number,
  state: Pick<
    IStateContext,
    "getRackLoopNames" | "getAllRackPresetIds" | "getAllControllerPresetIds"
  >,
  schema?: Schema
) => {
  switch (type) {
    case TargetType.loop:
      return target < DEFAULT_LOOP_NAMES.length
        ? loopName(state.getRackLoopNames(), target)
        : "";
    case TargetType.rackPreset:
      return state.getAllRackPresetIds()[target]?.presetName ?? "";
    case TargetType.preset:
      return state.getAllControllerPresetIds()[target]?.presetName ?? "";
    // The pedal shows the name of that preset in the bank it is on.
    case TargetType.bankPreset:
      return `Preset ${target + 1}`;
    case TargetType.function:
      return VIEW_FUNCTIONS[target] ?? `Function ${target}`;
    case TargetType.namBlock:
      return namBlockName(schema, target);
    // The pedal shows the NAMplifire's name of it, when it knows it.
    case TargetType.namPreset:
      return `NAM preset ${target + 1}`;
    case TargetType.namFunction:
      return NAM_FUNCTIONS[target] ?? `Function ${target}`;
    default:
      return "";
  }
};

// Where a target is, as the pedal writes it: "L3", "012", "B04 A".
export const targetPlace = (type: TargetType, target: number) => {
  switch (type) {
    case TargetType.loop:
      return DEFAULT_LOOP_NAMES[target] ?? "";
    case TargetType.rackPreset:
      return target.toString().padStart(3, "0");
    case TargetType.preset:
      return `B${Math.floor(target / PRESETS_TO_BANK)
        .toString()
        .padStart(2, "0")} ${BUTTON_LABELS[target % PRESETS_TO_BANK]}`;
    case TargetType.bankPreset:
      return "any bank";
    case TargetType.namPreset:
      return namPresetText(target);
    default:
      return "";
  }
};

// The types that send their ccNumber on the message's channel: a CC, a CC
// Scroll, and a Note (its note number).
const RACK_LINK_CLASH_TYPES = [MsgType.cc, MsgType.ccScroll, MsgType.note];

// A CC (or the CC a Tap message sends, or a note) that the rack link would
// also read: channel 15 with number 8, 23 or 24. A PC never clashes, and
// neither does a TAE message: its channel is a setting of the pedal.
export const clashesWithRackLink = ({
  type,
  action,
  midiChannel,
  ccNumber,
}: IControllerMessageState) =>
  (action === MsgAction.tap || RACK_LINK_CLASH_TYPES.includes(type)) &&
  midiChannel === RACK_LINK_CHANNEL &&
  RACK_LINK_CCS.includes(ccNumber);

// What Clear leaves in a slot.
export const emptyMessage = (): IControllerMessageState => ({
  ...EMPTY_MESSAGE_STATE,
  loops: [...EMPTY_MESSAGE_STATE.loops],
});

// What Copy takes of a preset: see IPresetCopy.
export const presetCopyOf = ({
  name,
  toggleName,
  mode,
  messages,
  linkType,
  linkTarget,
  linkMomentary,
}: IControllerState): IPresetCopy => ({
  name,
  toggleName,
  mode,
  messages,
  linkType,
  linkTarget,
  linkMomentary,
});

// The types that change what the pedal shows or waits, and no sound.
const UTILITY_TYPES = [
  MsgType.bank,
  MsgType.mode,
  MsgType.preset,
  MsgType.delay,
];

// A message that only moves the pedal about. A Tap message is one, whatever
// type it has: it only taps the tempo.
const isUtilityMessage = ({ type, action }: IControllerMessageState) =>
  action === MsgAction.tap || UTILITY_TYPES.includes(type);

// A Scene that has messages, all of them View, Bank, Preset, Delay or Tap
// messages: the pedal fires it without clearing the loops, and it doesn't
// become the active preset. A slot without a type is no message, and a
// preset without any message is not one of these: it is a scene, with all
// loops off. This is isUtilityPreset in the firmware's presets.cpp. On/Off
// and linked presets never become the active preset anyway.
export const isUtilityPreset = ({
  mode,
  linkType,
  messages,
}: IControllerState) =>
  mode === PresetMode.scene &&
  linkType === TargetType.none &&
  messages.every(
    (message) => message.type === MsgType.none || isUtilityMessage(message)
  ) &&
  messages.some(isUtilityMessage);

// Two SysEx messages with the same bytes.
export const sameData = (a: number[], b: number[]) =>
  a.length === b.length && a.every((byte, index) => byte === b[index]);

// The message a slot holds right after its type is chosen: the type's
// defaults, the action it had (Press when it had none), and its channel when
// the new type has one. The option byte means something else for every type,
// so nothing else stays.
export const messageOfType = (
  type: MsgType,
  from: IControllerMessageState
): IControllerMessageState => ({
  ...EMPTY_MESSAGE_STATE,
  loops: [...EMPTY_MESSAGE_STATE.loops],
  type,
  action:
    from.action === MsgAction.none && type !== MsgType.none
      ? MsgAction.press
      : from.action,
  midiChannel: MSG_TYPES_WITH_CHANNEL.includes(type) ? from.midiChannel : 0,
  ...MSG_TYPE_DEFAULTS[type],
});

/**
 * requests
 */
export const pingRequest = () => sysex([SYSEX_REQUESTS.PING]);
export const makeControllerPresetRequestData = (presetIndex: number) =>
  sysex([SYSEX_REQUESTS.REQUEST_CONTROLLER_PRESET_STATE, presetIndex]);
export const makeControllerPresetIdsRequestData = () =>
  sysex([SYSEX_REQUESTS.REQUEST_CONTROLLER_PRESET_IDS]);
export const makeRackPresetRequestData = (presetIndex: number) =>
  sysex([SYSEX_REQUESTS.REQUEST_RACK_PRESET_STATE, presetIndex]);
export const makeRackPresetIdsRequestData = () =>
  sysex([SYSEX_REQUESTS.REQUEST_RACK_PRESET_IDS]);
export const makeRackLoopNamesRequestData = () =>
  sysex([SYSEX_REQUESTS.REQUEST_RACK_LOOP_NAMES]);
export const makeFactoryResetRequestData = () => sysex([SYSEX_REQUESTS.RESET]);
export const makeViewRequestData = (view: number) =>
  sysex([SYSEX_REQUESTS.REQUEST_VIEW_STATE, view]);

export const waitChain = (time: number) => {
  let promise = Promise.resolve();
  const wait = (fn: () => void) => {
    promise = promise.then(
      () =>
        new Promise<void>((resolve) =>
          setTimeout(() => {
            fn();
            resolve();
          }, time)
        )
    );
    return wait;
  };
  return wait;
};

export const makeDeferred = <T>() => {
  let resolve: (t: T) => void = () => {};
  let reject: () => void = () => {};
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return {
    promise,
    resolve,
    reject,
  };
};

export const toBytesInt32 = (num: number) => {
  const arr = new ArrayBuffer(4);
  const view = new DataView(arr);
  view.setUint32(0, num, false);
  return new Uint8Array(arr);
};

export const toBytesInt16 = (num: number) => {
  const arr = new ArrayBuffer(2);
  const view = new DataView(arr);
  view.setUint16(0, num, false);
  return new Uint8Array(arr);
};
