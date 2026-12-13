// The values are the bytes the pedal stores: keep the order.
export enum MsgType {
  "none",
  "pc",
  "cc",
  // Loops: one state per rack loop.
  "tccc",
  // Rack preset.
  "tcpc",
  "note",
  "realtime",
  "delay",
  "bank",
  "preset",
  "pcScroll",
  "ccScroll",
  "tae",
  "mode",
  // The NAMplifire on the controller's USB host port: see NamOp.
  "nam",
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
  // Fires on a second press within about 300 ms, instead of Press.
  "doubleTap",
  // Fires when another preset becomes the active preset.
  "onLeave",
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
  VIEWS = "VIEWS_PANE",
  FIRMWARE = "FIRMWARE",
  DISPLAY = "DISPLAY",
}

export const MsgTypeToText: Record<MsgType, string> = {
  [MsgType.none]: "None",
  [MsgType.pc]: "Program Change",
  [MsgType.cc]: "Control Change",
  [MsgType.tccc]: "Loops",
  [MsgType.tcpc]: "Rack Preset",
  [MsgType.note]: "Note",
  [MsgType.realtime]: "Start / Stop",
  [MsgType.delay]: "Delay",
  [MsgType.bank]: "Bank",
  [MsgType.preset]: "Preset",
  [MsgType.pcScroll]: "PC Scroll",
  [MsgType.ccScroll]: "CC Scroll",
  [MsgType.tae]: "BOSS TAE",
  [MsgType.mode]: "View",
  [MsgType.nam]: "NAMplifire",
};

// The type select, in this order.
export const MSG_TYPE_GROUPS: { label: string; types: MsgType[] }[] = [
  {
    label: "MIDI",
    types: [
      MsgType.cc,
      MsgType.pc,
      MsgType.note,
      MsgType.pcScroll,
      MsgType.ccScroll,
      MsgType.realtime,
      MsgType.tae,
    ],
  },
  { label: "Rack", types: [MsgType.tccc, MsgType.tcpc] },
  {
    label: "Pedal",
    types: [MsgType.delay, MsgType.bank, MsgType.preset, MsgType.mode],
  },
  { label: "USB host", types: [MsgType.nam] },
];

export const MsgActionToText: Record<MsgAction, string> = {
  [MsgAction.none]: "None",
  [MsgAction.press]: "Press",
  [MsgAction.release]: "Release",
  [MsgAction.longPress]: "Long Press",
  [MsgAction.longPressRelease]: "Long Press Release",
  [MsgAction.tap]: "Tap Tempo",
  [MsgAction.secondPress]: "2nd Press",
  [MsgAction.doubleTap]: "Double Tap",
  [MsgAction.onLeave]: "On Leave",
};

export const MsgActionToHint: Partial<Record<MsgAction, string>> = {
  [MsgAction.doubleTap]:
    "Fires on a quick second press, instead of Press. A preset with a Double Tap message waits about 300 ms before its other actions fire.",
  [MsgAction.onLeave]:
    "Fires when another preset becomes the active preset. A bank change alone doesn't count.",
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

// What a preset's quick link or a slot of a view points at. The values are
// the bytes the pedal stores.
export enum TargetType {
  "none",
  "loop",
  "rackPreset",
  // One fixed controller preset, whichever bank the pedal shows.
  "preset",
  // Preset 1-8 of the bank the pedal shows: it follows bank changes.
  "bankPreset",
  // A function of the pedal on a switch of its own: see VIEW_FUNCTIONS.
  "function",
  // The NAMplifire, only in a view. A block that has an "on" parameter, by
  // its place in the NAMplifire's schema: a press toggles it.
  "namBlock",
  // A NAMplifire preset, 0-127: a press loads it.
  "namPreset",
  // A function of the NAMplifire: see NAM_FUNCTIONS.
  "namFunction",
}

export const TargetTypeToText: Record<TargetType, string> = {
  [TargetType.none]: "None",
  [TargetType.loop]: "Loop",
  [TargetType.rackPreset]: "Rack preset",
  [TargetType.preset]: "Preset",
  [TargetType.bankPreset]: "Bank preset",
  [TargetType.function]: "Function",
  [TargetType.namBlock]: "NAM block",
  [TargetType.namPreset]: "NAM preset",
  [TargetType.namFunction]: "NAM function",
};

// The target of a Function slot: the position in the list is the value the
// pedal stores.
export const VIEW_FUNCTIONS = [
  "Bank down",
  "Bank up",
  "Next view",
  "Tap tempo",
  "Save",
];

// The target of a NAM function slot: the position in the list is the value
// the pedal stores. The preset before or after the NAMplifire's, wrapping
// 0-127.
export const NAM_FUNCTIONS = ["Preset -", "Preset +"];

// Momentary: bit 6 of the type byte of a link or of a slot. The press toggles
// the target and the release toggles it back. Only a loop, a rack preset and a
// NAM block can have it.
export const TARGET_MOMENTARY = 0x40;
export const MOMENTARY_TYPES = [
  TargetType.loop,
  TargetType.rackPreset,
  TargetType.namBlock,
];
export const MOMENTARY_HINT =
  "Momentary: the press toggles it, the release toggles it back.";

// A quick link is None, a loop or a rack preset: the position in the list is
// the type's value.
export const LINK_TYPE_OPTIONS = ["None", "Loop", "Rack preset"];
// The type select of a slot of a view, in this order.
export const VIEW_SLOT_TYPES = [
  TargetType.none,
  TargetType.loop,
  TargetType.rackPreset,
  TargetType.preset,
  TargetType.bankPreset,
  TargetType.function,
  TargetType.namBlock,
  TargetType.namPreset,
  TargetType.namFunction,
];

export const LinkTypeToHint: Partial<Record<TargetType, string>> = {
  [TargetType.none]:
    "Link the button to a loop or a rack preset: a press toggles it, and the pedal shows its name and icon on the button.",
  [TargetType.loop]:
    "A press toggles the loop. The pedal shows the loop's name on the button, lit while the loop is on.",
  [TargetType.rackPreset]:
    "A press toggles the rack preset. The pedal shows its name on the button, lit while it is on.",
};

// Four views of 8 slots, one slot per footswitch: the three user views and
// the NAMplifire view. A firmware from before the NAMplifire view doesn't
// answer for the fourth: it stays unread.
export const VIEWS = 4;
export const VIEW_SLOTS = 8;
export const NAM_VIEW = 3;
export const VIEW_NAMES = ["View 1", "View 2", "View 3", "NAMplifire"];

export type IViewSlot = {
  type: TargetType;
  // Kept apart from the type here; one byte with it on the pedal.
  momentary: boolean;
  // Loop 0-8, rack preset 0-127, controller preset 0-127, bank preset 0-7,
  // function 0-4, NAM block (its place in the schema), NAM preset 0-127, NAM
  // function 0-1.
  target: number;
};

export const LoopToggleToText: Record<LoopToggle, string> = {
  [LoopToggle.unchanged]: "Keep",
  [LoopToggle.set]: "On",
  [LoopToggle.unset]: "Off",
  [LoopToggle.toggle]: "Toggle",
};

// The states a loop control offers. A stored state that is not offered (a
// Toggle written by something else) is still shown.
export const LOOP_MESSAGE_STATES = [
  LoopToggle.unchanged,
  LoopToggle.set,
  LoopToggle.unset,
];
export const RACK_PRESET_LOOP_STATES = [LoopToggle.set, LoopToggle.unset];

// The option byte of a message (omni): the position in each list is the value
// the pedal stores.
export const RACK_OPTIONS = ["Apply", "Toggle"];
// Except Rack: Toggle is stored as 2. Older editors kept the option byte when
// the type changed, so a Rack message may hold a 1 left over from an
// all-channels PC: 0 and 1 both mean Apply.
export const RACK_OPTION_TOGGLE = 2;
export const NOTE_OPTIONS = ["Note On", "Note Off"];
export const NOTE_OPTION_OFF = 1;
export const REALTIME_OPTIONS = ["Start", "Stop", "Continue"];
export const BANK_OPTIONS = ["Up", "Down", "Jump"];
export const BANK_OPTION_JUMP = 2;
export const PRESET_OPTIONS = ["Engage", "Toggle"];
export const SCROLL_OPTIONS = ["Up", "Down"];
export const TAE_STATES = ["Off", "On", "Toggle"];
export const TAE_STATE_TOGGLE = 2;
export const FOOTSWITCH_MODES = [
  "Presets",
  "Loops",
  "Rack",
  "View 1",
  "View 2",
  "View 3",
  "NAMplifire",
];
// The modes from this one on are the views; the last one is the NAMplifire
// view.
export const FOOTSWITCH_MODE_VIEW_1 = 3;
export const FOOTSWITCH_MODE_NAM = 6;

// BOSS WAZA Tube Amp Expander: the function is the message's ccNumber.
export const TAE_FUNCTIONS = [
  "RIG",
  "FX LOOP",
  "AMP CTL",
  "COMP",
  "DELAY",
  "REVERB",
  "SPEAKER OUT EQ",
  "LINE OUT EQ",
];
export const TAE_FUNCTION_RIG = 0;
export const TAE_FUNCTION_DELAY = 4;
export const TAE_RIGS = 10;

// A Delay message keeps its time in ccValue, in steps of 10 ms.
export const DELAY_STEP_MS = 10;

// What a NAMplifire message does: its option byte (omni). The values are the
// bytes the pedal stores: keep the order. The parameter (a block's "on" for
// the block operations) and the values are kept in the loops bytes: see
// src/lib/nam.ts.
export enum NamOp {
  "load",
  "presetDown",
  "presetUp",
  "blockOff",
  "blockOn",
  "blockToggle",
  "paramSet",
  // To B when it is A, else to A.
  "paramToggle",
  // By B: a value is held at its ends, an enumeration wraps.
  "paramStep",
}

export const NamOpToText: Record<NamOp, string> = {
  [NamOp.load]: "Load preset",
  [NamOp.presetDown]: "Preset down",
  [NamOp.presetUp]: "Preset up",
  [NamOp.blockOff]: "Block off",
  [NamOp.blockOn]: "Block on",
  [NamOp.blockToggle]: "Block toggle",
  [NamOp.paramSet]: "Set value",
  [NamOp.paramToggle]: "Toggle A/B",
  [NamOp.paramStep]: "Step",
};

export const NAM_BLOCK_OPS = [NamOp.blockOff, NamOp.blockOn, NamOp.blockToggle];
export const NAM_PARAM_OPS = [
  NamOp.paramSet,
  NamOp.paramToggle,
  NamOp.paramStep,
];
export const NAM_PRESETS = 128;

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
  // Reload: the shown preset again, and then the names of all of them.
  reloadControllerPreset(): void;
  reloadRackPreset(): void;
  requestRackLoopNames(): void;
  sendRackLoopNames(): void;
  requestControllerPresetIds(): void;
  requestRackPresetIds(): void;
  // Asks for all the views. A firmware from before the NAMplifire view
  // answers for the first three only.
  requestViews(): void;
  sendView(view: number, slots: IViewSlot[]): void;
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

// A write to the pedal: sent, answered, or not answered in time.
export type SaveStatus = "idle" | "saving" | "saved" | "noAnswer";

export interface IStateContext {
  // Nothing that was read from the pedal is true any more (a factory reset):
  // back to how the editor starts, without edits and without views.
  forgetPedal(): void;
  // What the pedal sent: it replaces the shown preset and its edits.
  setControllerState(state: IControllerState): void;
  getControllerState(): IControllerState;
  setControllerCurrent(index: number): void;
  setControllerPresetName(name: string): void;
  setControllerTogglePresetName(name: string): void;
  setControllerPresetMode(mode: PresetMode): void;
  setControllerLink(
    linkType: TargetType,
    linkTarget: number,
    linkMomentary: boolean
  ): void;
  // The shown preset has edits the pedal doesn't have.
  isControllerDirty(): boolean;
  getControllerSaveStatus(): SaveStatus;
  setControllerSaveStatus(status: SaveStatus): void;
  // The pedal has this state now.
  confirmControllerSaved(state: IControllerState): void;
  // The copies that Copy keeps for Paste, in the editor only.
  getMessageCopy(): IControllerMessageState | undefined;
  setMessageCopy(message: IControllerMessageState): void;
  getPresetCopy(): IPresetCopy | undefined;
  setPresetCopy(preset: IPresetCopy): void;
  pasteControllerPreset(preset: IPresetCopy): void;
  setControllerBankName(name: string): void;
  setControllerMessage(
    index: number,
    messageState: IControllerMessageState
  ): void;
  // What the pedal sent: it replaces the shown preset and its edits.
  setRackState(state: IRackState): void;
  getRackState(): IRackState;
  isRackDirty(): boolean;
  getRackSaveStatus(): SaveStatus;
  setRackSaveStatus(status: SaveStatus): void;
  confirmRackSaved(state: IRackState): void;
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
  // A view is undefined until the pedal has sent it.
  getViews(): (IViewSlot[] | undefined)[];
  setView(view: number, slots: IViewSlot[]): void;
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
  // The quick link: None, a loop or a rack preset. Sent to the pedal as two
  // bytes after the options byte.
  linkType: TargetType;
  linkTarget: number;
  // Kept apart from the type here; one byte with it on the pedal.
  linkMomentary: boolean;
}

// What Copy takes of a preset: all of it but its place and its bank's name.
export type IPresetCopy = Omit<IControllerState, "index" | "bankName">;

export type IControllerMessageState = {
  action: MsgAction;
  type: MsgType;
  ccNumber: number;
  ccValue: number;
  pcNumber: number;
  // The option byte. PC: 1 = all channels. The other types: see the lists
  // above (RACK_OPTIONS and the ones after it).
  omni: number;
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
  REQUEST_VIEW_STATE,
  SEND_VIEW_STATE,
}
export enum SYSEX_RESPONSES {
  RECEIVE_CONTROLLER_PRESET_STATE,
  RECEIVE_RACK_PRESET_STATE,
  RECEIVE_CONTROLLER_PRESET_IDS,
  RECEIVE_RACK_PRESET_IDS,
  RECEIVE_RACK_LOOP_NAMES,
  PONG,
  RECEIVE_CONTROLLER_FIRMWARE_UPDATE_ACK,
  RECEIVE_VIEW_STATE,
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
  omni: 0,
  rackPreset: 0,
  rackBank: 0,
  loops: Array.from({ length: 9 }).map(() => LoopToggle.unchanged),
};

// What a message holds when its type is chosen; every other field is 0. The
// pedal's own message page uses the same values.
export const MSG_TYPE_DEFAULTS: Partial<
  Record<MsgType, Partial<IControllerMessageState>>
> = {
  [MsgType.note]: { ccValue: 100 },
  [MsgType.delay]: { ccValue: 25 },
  [MsgType.pcScroll]: { pcNumber: 0, rackPreset: 127 },
  [MsgType.ccScroll]: { pcNumber: 0, rackPreset: 127, ccValue: 1 },
  [MsgType.tae]: {
    ccNumber: TAE_FUNCTION_DELAY,
    omni: TAE_STATE_TOGGLE,
    ccValue: 1,
  },
  // Load preset 1, as the pedal starts a NAM message: every other byte 0.
  [MsgType.nam]: { omni: NamOp.load },
};

// The types that send on the message's own MIDI channel.
export const MSG_TYPES_WITH_CHANNEL = [
  MsgType.pc,
  MsgType.cc,
  MsgType.note,
  MsgType.pcScroll,
  MsgType.ccScroll,
];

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
  linkType: TargetType.none,
  linkTarget: 0,
  linkMomentary: false,
};

export const UNREAD_VIEWS: (IViewSlot[] | undefined)[] = Array.from({
  length: VIEWS,
}).map(() => undefined);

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
export const BANKS = 16;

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
