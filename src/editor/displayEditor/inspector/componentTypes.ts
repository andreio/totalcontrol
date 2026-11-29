// The component types of Nextion displays: their codes, plain names and what
// kind of thing they are. Codes and prefixes are from the "Component Types"
// table of the Nextion instruction set.

export const TYPE = {
  PAGE: 121,
  TEXT: 116,
  SCROLLING_TEXT: 55,
  NUMBER: 54,
  XFLOAT: 59,
  BUTTON: 98,
  DUAL_STATE_BUTTON: 53,
  PICTURE: 112,
  CROP: 113,
  HOTSPOT: 109,
  TIMER: 51,
  VARIABLE: 52,
  CHECKBOX: 56,
  RADIO: 57,
  WAVEFORM: 0,
  SLIDER: 1,
  GMOV: 2,
  VIDEO: 3,
  AUDIO: 4,
  TOUCH_CAP: 5,
  QR_CODE: 58,
  EXTERNAL_PICTURE: 60,
  COMBO_BOX: 61,
  SL_TEXT: 62,
  FILE_STREAM: 63,
  FILE_BROWSER: 65,
  DATA_RECORD: 66,
  SWITCH: 67,
  TEXT_SELECT: 68,
  PROGRESS_BAR: 106,
  GAUGE: 122,
} as const;

export type ComponentTypeInfo = {
  type: number;
  /** Plain name, as shown to people. */
  label: string;
  /** Lower-case form for sentences: "3 texts". */
  noun: string;
  /** Default name prefix in Nextion Editor (t0, b0, …). */
  prefix: string;
  /** One line on what the component is for. */
  summary: string;
  /** False for components with no place on the screen. */
  visual: boolean;
  /** True when only the Intelligent (P) and Edge series have it. */
  intelligentOnly: boolean;
};

const info = (
  type: number,
  label: string,
  prefix: string,
  summary: string,
  extra: Partial<ComponentTypeInfo> = {}
): ComponentTypeInfo => ({
  type,
  label,
  noun: label.toLowerCase(),
  prefix,
  summary,
  visual: true,
  intelligentOnly: false,
  ...extra,
});

const P = { intelligentOnly: true };

export const COMPONENT_TYPES: ComponentTypeInfo[] = [
  info(TYPE.PAGE, "Page", "page", "One screen of the project and its background."),
  info(TYPE.TEXT, "Text", "t", "A line or block of text."),
  info(TYPE.SCROLLING_TEXT, "Scrolling text", "g", "Text that moves across its box."),
  info(TYPE.NUMBER, "Number", "n", "A whole number."),
  info(TYPE.XFLOAT, "Decimal number", "x", "A number shown with a decimal point (Xfloat)."),
  info(TYPE.BUTTON, "Button", "b", "A button with a normal and a pressed look."),
  info(TYPE.DUAL_STATE_BUTTON, "Toggle button", "bt", "A button that stays on or off (dual-state button)."),
  info(TYPE.PICTURE, "Picture", "p", "A picture from the project."),
  info(TYPE.CROP, "Crop", "q", "Shows the part of a full-screen picture that lies under it."),
  info(TYPE.HOTSPOT, "Hotspot", "m", "An invisible touch area."),
  info(TYPE.TIMER, "Timer", "tm", "Runs code at a fixed interval.", { visual: false }),
  info(TYPE.VARIABLE, "Variable", "va", "Holds a number or a text for code.", { visual: false }),
  info(TYPE.CHECKBOX, "Checkbox", "c", "A box that is checked or not.", { noun: "checkbox" }),
  info(TYPE.RADIO, "Radio button", "r", "A round mark that is selected or not."),
  info(TYPE.PROGRESS_BAR, "Progress bar", "j", "A bar filled from 0 to 100 percent."),
  info(TYPE.SLIDER, "Slider", "h", "A track with a cursor the user drags."),
  info(TYPE.GAUGE, "Gauge", "z", "A needle that points at an angle."),
  info(TYPE.WAVEFORM, "Waveform", "s", "A scrolling graph of up to four channels."),
  info(TYPE.QR_CODE, "QR code", "qr", "A QR code made from a text."),
  info(TYPE.SWITCH, "Switch", "sw", "An on/off switch.", P),
  info(TYPE.COMBO_BOX, "Combo box", "cb", "A drop-down list of options.", P),
  info(TYPE.TEXT_SELECT, "Text select", "select", "A wheel of options to scroll through.", P),
  info(TYPE.SL_TEXT, "Long text", "slt", "A scrollable block of text (SLText).", P),
  info(TYPE.EXTERNAL_PICTURE, "External picture", "exp", "A picture loaded from a file at run time.", P),
  info(TYPE.GMOV, "Animation", "gm", "An animation resource (Gmov).", P),
  info(TYPE.VIDEO, "Video", "v", "A video resource.", P),
  info(TYPE.AUDIO, "Audio", "wav", "Plays a sound resource.", { ...P, visual: false }),
  info(TYPE.FILE_BROWSER, "File browser", "fbrowser", "Lists the files of a folder.", P),
  info(TYPE.DATA_RECORD, "Data record", "data", "A table of stored records.", P),
  info(TYPE.FILE_STREAM, "File stream", "fs", "Reads and writes a file from code.", { ...P, visual: false }),
  info(TYPE.TOUCH_CAP, "Touch capture", "tc", "Tells code which component was touched.", { visual: false }),
];

const BY_TYPE = new Map(COMPONENT_TYPES.map((t) => [t.type, t]));

/** What is known about a type; unknown codes get a neutral entry. */
export const typeInfo = (type: number, typeName?: string): ComponentTypeInfo =>
  BY_TYPE.get(type) ??
  info(type, typeName ? capitalise(typeName) : `Type ${type}`, "", "A component this editor has no description for.");

const capitalise = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/**
 * The display family, read from the model name ("NX4827P043_011" is "P").
 * T Basic, K Enhanced, F Discovery, P Intelligent, E Edge.
 */
export const seriesOf = (model: string | undefined): string | undefined =>
  /^[A-Za-z]+\d{4}([A-Za-z])/.exec(model ?? "")?.[1]?.toUpperCase();

/** Intelligent and Edge displays have opacity, effects, dragging and more. */
export const isIntelligent = (series: string | undefined) =>
  series === "P" || series === "E";
