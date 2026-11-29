import {
  DEFAULT_LOOP_NAMES,
  IControllerMessageState,
  IControllerState,
  IRackState,
  MsgAction,
  MsgType,
  PRESET_OPTION_ON_OFF,
  PresetId,
  PresetMode,
  RACK_LINK_CCS,
  RACK_LINK_CHANNEL,
  SYSEX_REQUESTS,
  SYSEX_RESPONSES,
  SYSEX_START,
  SYSEX_STOP,
  CONTROLLER_FIRMWARE_UPDATE_ACK_CODE,
} from "@/consts";
import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export const strToCodes = (str: string) =>
  // A name is 8 characters and an ending zero on the controller: a longer one
  // would push everything after it out of place.
  Array.from(str.slice(0, 8).padEnd(9, "\0")).map((x) => x.charCodeAt(0));

export const codesToStr = (data: number[]) =>
  String.fromCharCode(...data.splice(0, 9)).replace(/\0/g, "");

export function sysex(data: number[]) {
  return [SYSEX_START, 23, ...data, SYSEX_STOP];
}

export const parseResponse = (
  data: number[]
): { type: SYSEX_RESPONSES; response: number[]; deviceId: number } => {
  const [, deviceId, type, ...response] = data;
  console.log(data.slice(0));

  response.pop();
  return {
    type,
    response,
    deviceId,
  };
};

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
      omni: !!omni,
      rackPreset,
      loops: [loop0, loop1, loop2, loop3, loop4, loop5, loop6, loop7, loop8],
    };
  }),
  mode: parsePresetMode(data.shift()),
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

export const parseDisplayFirmwareUpdateState = (
  data: number[]
): CONTROLLER_FIRMWARE_UPDATE_ACK_CODE => data[0];

/**
 * helpers
 */

// The pedal shows L1..L7, S1, S2 for a loop without a name.
export const loopName = (loopNames: string[], index: number) =>
  loopNames[index] || DEFAULT_LOOP_NAMES[index];

// A CC (or the CC a Tap message sends) that the rack link would also read:
// channel 15 with CC 8, 23 or 24. A PC never clashes: the rack reads only CCs.
export const clashesWithRackLink = ({
  type,
  action,
  midiChannel,
  ccNumber,
}: IControllerMessageState) =>
  (type === MsgType.cc || action === MsgAction.tap) &&
  midiChannel === RACK_LINK_CHANNEL &&
  RACK_LINK_CCS.includes(ccNumber);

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
