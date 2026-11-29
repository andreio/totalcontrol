export enum MsgType {
  "none",
  "pc",
  "cc",
  "tccc",
  "tcpc",
}
export enum MsgAction {
  "none",
  "press",
  "release",
  "longPress",
  "longPressRelease",
  "tap",
  // Fires when an On/Off preset is pressed again and turns off.
  "secondPress",
}

// What pressing a preset again does ("Press again"). Sent to the pedal as bit 0
// of the options byte that follows the 8 messages.
export enum PresetMode {
  "scene",
  "onOff",
}

export enum LoopToggle {
  "unchanged",
  "set",
  "unset",
  "toggle",
}

export enum LoopState {
  "off",
  "on",
}

export enum EDITOR_PANE {
  CONTROL = "CONTROL_PANE",
  RACK = "RACK_PANE",
  FIRMWARE = "FIRMWARE",
  DISPLAY = "DISPLAY",
}

export const MsgTypeToText = {
  [MsgType.none]: "None",
  [MsgType.pc]: "Program Change",
  [MsgType.cc]: "Control Change",
  [MsgType.tccc]: "TC Change",
  [MsgType.tcpc]: "TC Program Change",
};

export const MsgActionToText = {
  [MsgAction.none]: "None",
  [MsgAction.press]: "Press",
  [MsgAction.release]: "Release",
  [MsgAction.longPress]: "Long Press",
  [MsgAction.longPressRelease]: "Long Press Release",
  [MsgAction.tap]: "Tap Tempo",
  [MsgAction.secondPress]: "2nd Press",
};

export const PresetModeToText = {
  [PresetMode.scene]: "Scene",
  [PresetMode.onOff]: "On/Off",
};

export const PresetModeToHint = {
  [PresetMode.scene]:
    "Press again to resend it and reset the loops to its saved scene.",
  [PresetMode.onOff]:
    "Like a stompbox: press again to put back the loops it changed and send its 2nd Press messages.",
};

export const PRESET_OPTION_ON_OFF = 0x01;

export const LoopToggleToText = {
  [LoopToggle.unchanged]: "Unchanged",
  [LoopToggle.set]: "On",
  [LoopToggle.unset]: "Off",
};

export interface IMidiContext {
  output?: MIDIOutput;
  input?: MIDIInput;
  error?: string;
}

export interface IMidiCommsContext {
  requestControllerPreset(presetIndex: number): void;
  sendControllerPreset(): void;
  requestRackPreset(presetIndex: number): void;
  sendRackPreset(): void;
  requestRackLoopNames(): void;
  sendRackLoopNames(): void;
  requestControllerPresetIds(): void;
  requestRackPresetIds(): void;
  ping(): void;
  init(): boolean;
  requestFactoryReset(): void;
  updateDisplayFirmware(file: File): void;
}

export type PresetId = {
  index: number;
  presetName: string;
  bankName: string;
};

export enum CONTROLLER_FIRMWARE_UPDATE_ACK_CODE {
  STEP_UPDATE_FIRMWARE_REQUEST_RECEIVED = 0,
  STEP_WAITING_FOR_DISPLAY = 1,
  STEP_UPDATING_FIRMWARE = 2,
  STEP_UPDATED_SUCCESFULLY = 3,
  STEP_FIRMWARE_READY = 4,
}

export interface IStateContext {
  setControllerState(state: IControllerState): void;
  getControllerState(): IControllerState;
  setControllerCurrent(index: number): void;
  setControllerPresetName(name: string): void;
  setControllerTogglePresetName(name: string): void;
  setControllerPresetMode(mode: PresetMode): void;
  setControllerBankName(name: string): void;
  setControllerMessage(
    index: number,
    messageState: IControllerMessageState
  ): void;
  setRackState(state: IRackState): void;
  getRackState(): IRackState;
  setRackCurrent(index: number): void;
  setRackPresetName(name: string): void;
  setRackBankName(name: string): void;
  setRackPresetLoops(loops: LoopToggle[]): void;
  setRackLoopNames(names: string[]): void;
  getRackLoopNames(): string[];
  getAllControllerPresetIds(): PresetId[];
  getAllRackPresetIds(): PresetId[];
  setAllControllerPresetIds(presetIds: PresetId[]): void;
  setAllRackPresetIds(presetIds: PresetId[]): void;
  setDisplayFirmwareUpdateState(
    state: CONTROLLER_FIRMWARE_UPDATE_ACK_CODE
  ): void;
  getDisplayFirmwareUpdateState(): CONTROLLER_FIRMWARE_UPDATE_ACK_CODE;
}
export interface IControllerState {
  index: number;
  messages: IControllerMessageState[];
  name: string;
  toggleName: string;
  bankName: string;
  mode: PresetMode;
}

export type IControllerMessageState = {
  action: MsgAction;
  type: MsgType;
  ccNumber: number;
  ccValue: number;
  pcNumber: number;
  omni: boolean;
  midiChannel: number;
  loops: LoopToggle[];
  rackPreset: number;
};

export interface IRackState {
  index: number;
  bankName: string;
  name: string;
  loops: LoopToggle[];
}

export const SYSEX_START = 0xf0;
export const SYSEX_STOP = 0xf7;

export enum SYSEX_REQUESTS {
  REQUEST_CONTROLLER_PRESET_STATE,
  SEND_CONTROLLER_PRESET_STATE,
  REQUEST_RACK_PRESET_STATE,
  SEND_RACK_PRESET_STATE,
  REQUEST_RACK_LOOP_NAMES,
  SEND_RACK_LOOP_NAMES,
  REQUEST_CONTROLLER_PRESET_IDS,
  REQUEST_RACK_PRESET_IDS,
  PING,
  RESET,
  SEND_DISPLAY_FIRMWARE,
}
export enum SYSEX_RESPONSES {
  RECEIVE_CONTROLLER_PRESET_STATE,
  RECEIVE_RACK_PRESET_STATE,
  RECEIVE_CONTROLLER_PRESET_IDS,
  RECEIVE_RACK_PRESET_IDS,
  RECEIVE_RACK_LOOP_NAMES,
  PONG,
  RECEIVE_CONTROLLER_FIRMWARE_UPDATE_ACK,
}

export const CONTROLLER_FIRMWARE_UPDATE_ACK_MSG = {
  0: "Update firmware request received",
  1: "Waiting for display",
  2: "Updating firmware...",
  3: "Updated succesfully!",
  4: "Firmware Ready!",
};

export const EMPTY_MESSAGE_STATE = {
  type: MsgType.none,
  action: MsgAction.none,
  ccNumber: 0,
  ccValue: 0,
  pcNumber: 0,
  midiChannel: 0,
  omni: false,
  rackPreset: 0,
  rackBank: 0,
  loops: Array.from({ length: 9 }).map(() => LoopToggle.unchanged),
};

export const EMPTY_CONTROLLER_STATE: IControllerState = {
  messages: Array.from({ length: 8 }).map((_, index) => ({
    ...EMPTY_MESSAGE_STATE,
    index,
  })),
  name: "",
  index: 0,
  toggleName: "",
  bankName: "",
  mode: PresetMode.scene,
};

export const EMPTY_RACK_STATE: IRackState = {
  index: 0,
  loops: Array.from({ length: 9 }).map(() => LoopToggle.unset),
  name: "",
  bankName: "",
};

export const DEFAULT_LOOP_NAMES = [
  "L1",
  "L2",
  "L3",
  "L4",
  "L5",
  "L6",
  "L7",
  "S1",
  "S2",
];

export const RACK_LOOPS = 7;
export const RACK_CHANNELS = 2;
export const PRESETS_TO_BANK = 8;

// The rack link: the pedal and the rack talk on MIDI channel 15 with CC 8
// (ping), 23 and 24 (loop states). Message channels are stored 0-15 and shown
// 1-16, so channel 15 is stored as 14.
export const RACK_LINK_CHANNEL = 14;
export const RACK_LINK_CCS = [8, 23, 24];
export const MIDI_CHANNEL_LABEL_OFFSET = 1;

export const EMPTY_PRESET_IDS: PresetId[] = Array.from({
  length: 16,
})
  .map((_, bankIndex) =>
    Array.from({ length: 8 }).map(
      (_, presetIndex) =>
        ({
          index: bankIndex * PRESETS_TO_BANK + presetIndex,
          bankName: `Bank ${bankIndex}`,
          presetName: `Preset ${presetIndex}`,
        } as PresetId)
    )
  )
  .flat(1);

export const BUTTON_LABELS = ["A", "B", "C", "D", "E", "F", "G", "H"];

export type IDeferred<T> = {
  promise: Promise<T>;
  resolve: (t: T) => void;
  reject: () => void;
};
