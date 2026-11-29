// What the attributes of Nextion components mean: a plain name, the group
// they belong to, the control that edits them, a line of help, and when they
// have an effect at all.
//
// Sources: the official Nextion instruction set (component types, colour
// constants, the covx formats), and the attribute dictionary of Max
// Zuidberg's Nextion2Text (https://github.com/MMMZZZZ/Nextion2Text, MPL-2.0),
// used as reference data for names, value labels and which attribute depends
// on which. No code is taken from it. Where the two disagree or neither is
// sure, the attribute is left as a plain number and says so.

import type { Attribute, DisplayComponent } from "../api";
import { isIntelligent, TYPE } from "./componentTypes";

export type AttributeGroup =
  | "layout"
  | "content"
  | "value"
  | "fill"
  | "border"
  | "appearance"
  | "motion"
  | "effects"
  | "timing"
  | "touch"
  | "data"
  | "navigation"
  | "advanced";

export type AttributeTab = "design" | "behaviour";

export type ControlKind =
  | "number"
  | "toggle"
  | "choice"
  | "colour"
  | "picture"
  | "font"
  | "text"
  | "multiline"
  /** A page of the project, by id. */
  | "page";

export type Choice = { value: number; label: string; help?: string };

/** Reads an integer attribute of the component being described. */
export type Values = (name: string) => number | undefined;

export type AttributeSpec = {
  /** Nextion's own attribute name. */
  name: string;
  label: string;
  group: AttributeGroup;
  tab: AttributeTab;
  control: ControlKind;
  help: string;
  /** Named values of a choice. */
  choices?: Choice[];
  /** Values of a number that mean something else, e.g. 255 "auto". */
  specials?: Choice[];
  unit?: string;
  /** A narrower range than the storage allows, where the meaning has one. */
  min?: number;
  max?: number;
  /** Draw a level bar under the number (small bounded ranges). */
  bar?: boolean;
  /** The other-state twin shown beside it: `bco2` is the pressed `bco`. */
  pressedOf?: string;
  /** False when the value has no effect in the component's current state. */
  applies?: (get: Values) => boolean;
  /** Why not, in a few words: "Fill is not a solid colour". */
  unless?: string;
  /** Kept out of the lists: shown in the header, or derived from others. */
  internal?: boolean;
  /** Cannot be changed here (fixed by the display, or derived). */
  readOnly?: boolean;
  /** False for attributes this schema has no description for. */
  known: boolean;
};

export const GROUPS: { id: AttributeGroup; label: string; tab: AttributeTab }[] = [
  { id: "layout", label: "Layout", tab: "design" },
  { id: "content", label: "Text", tab: "design" },
  { id: "value", label: "Value", tab: "design" },
  { id: "appearance", label: "Appearance", tab: "design" },
  { id: "fill", label: "Fill", tab: "design" },
  { id: "border", label: "Border", tab: "design" },
  { id: "motion", label: "Motion", tab: "design" },
  { id: "effects", label: "Effects", tab: "design" },
  { id: "timing", label: "Timing", tab: "behaviour" },
  { id: "touch", label: "Touch", tab: "behaviour" },
  { id: "data", label: "Data", tab: "behaviour" },
  { id: "navigation", label: "Swipe navigation", tab: "behaviour" },
  { id: "advanced", label: "Advanced", tab: "design" },
];

export const groupInfo = (id: AttributeGroup) => GROUPS.find((g) => g.id === id)!;

// ---- Building blocks ----------------------------------------------------------

type Rule = Omit<Partial<AttributeSpec>, "name" | "known"> & {
  names: string[];
  /** Only for these component types; all types when left out. */
  types?: number[];
  /** Only on Intelligent and Edge displays. */
  intelligent?: boolean;
};

const choices = (...labels: (string | [string, string])[]): Choice[] =>
  labels.map((entry, value) =>
    typeof entry === "string" ? { value, label: entry } : { value, label: entry[0], help: entry[1] }
  );

const BUTTONS = [TYPE.BUTTON, TYPE.DUAL_STATE_BUTTON];

const CROP_HELP = "Shows the part of a full-screen picture that lies under the component.";
const FILL_CHOICES: Choice[] = [
  { value: 0, label: "Crop picture", help: CROP_HELP },
  { value: 1, label: "Solid colour" },
  { value: 2, label: "Picture", help: "A picture drawn from the top left corner." },
];
const FILL_TRANSPARENT: Choice = {
  value: 3,
  label: "Transparent",
  help: "Nothing is drawn behind the content (Intelligent series).",
};

const fillIs = (...modes: number[]) => (get: Values) => {
  const fill = get("sta");
  return fill === undefined || modes.includes(fill);
};
const solid = { applies: fillIs(1), unless: "Used when the fill is a solid colour" };
const pictured = { applies: fillIs(2), unless: "Used when the fill is a picture" };
const cropped = { applies: fillIs(0), unless: "Used when the fill is a crop picture" };
const bordered = {
  applies: (get: Values) => fillIs(1)(get) && get("style") === 1,
  unless: "Used when the edge is a border",
};
const whenEffect = {
  applies: (get: Values) => (get("effect") ?? 0) !== 0,
  unless: "Used when an entrance effect is chosen",
};
const channels = (count: number) => ({
  applies: (get: Values) => (get("ch") ?? 4) >= count,
  unless: `Used with ${count} or more channels`,
});

// ---- The rules ------------------------------------------------------------------
// The first rule that matches the name, the component type and the display
// family wins, so rules for particular types come before the general one.

const RULES: Rule[] = [
  // Identity: shown in the inspector's header.
  { names: ["objname"], label: "Name", group: "advanced", control: "text", internal: true,
    help: "The name code uses for this component. 1 to 14 bytes, unique on its page." },
  { names: ["type"], label: "Type", group: "advanced", internal: true, readOnly: true,
    help: "The kind of component. Fixed when it is created." },
  { names: ["id"], label: "ID", group: "advanced", internal: true, readOnly: true,
    help: "Its position in the page's drawing order; the page itself is 0." },
  { names: ["endx"], label: "Right edge", group: "layout", internal: true, readOnly: true,
    help: "Derived: x + width − 1." },
  { names: ["endy"], label: "Bottom edge", group: "layout", internal: true, readOnly: true,
    help: "Derived: y + height − 1." },

  // ---- Layout
  { names: ["x"], label: "X", group: "layout", unit: "px", help: "Distance of the left edge from the left of the display." },
  { names: ["y"], label: "Y", group: "layout", unit: "px", help: "Distance of the top edge from the top of the display." },
  { names: ["w"], label: "Width", group: "layout", unit: "px", min: 1, help: "Width in pixels." },
  { names: ["h"], label: "Height", group: "layout", unit: "px", min: 1, help: "Height in pixels." },

  // ---- Text
  { names: ["txt"], types: [TYPE.VARIABLE], label: "Text", group: "value", control: "multiline",
    applies: (get) => get("sta") === 1, unless: "Used when the variable holds text",
    help: "The text the variable starts with." },
  { names: ["txt"], types: [TYPE.QR_CODE], label: "Content", group: "content", control: "multiline",
    help: "The text the QR code encodes, for example a web address." },
  { names: ["txt"], label: "Text", group: "content", control: "multiline",
    help: "The text shown. Code can change it at run time, up to the maximum length." },
  { names: ["txt_maxl"], types: [TYPE.VARIABLE], label: "Maximum length", group: "value", unit: "bytes",
    applies: (get) => get("sta") === 1, unless: "Used when the variable holds text",
    help: "Memory reserved for the text. Longer text assigned by code is cut off." },
  { names: ["txt_maxl"], label: "Maximum length", group: "content", unit: "bytes",
    help: "Memory reserved for the text. Longer text assigned by code is cut off." },
  { names: ["font"], label: "Font", group: "content", control: "font",
    help: "One of the project's fonts. Fonts are made with the editor's font generator." },
  { names: ["xcen"], label: "Align", group: "content", control: "choice", choices: choices("Left", "Centre", "Right"),
    help: "Where the text sits horizontally in its box." },
  { names: ["ycen"], label: "Vertical align", group: "content", control: "choice", choices: choices("Top", "Middle", "Bottom"),
    help: "Where the text sits vertically in its box." },
  { names: ["isbr"], label: "Wrap text", group: "content", control: "toggle",
    help: "Continue on a new line at the right edge and at line breaks. Off: one line only." },
  { names: ["spax"], label: "Letter spacing", group: "content", unit: "px", help: "Extra space between characters." },
  { names: ["spay"], label: "Line spacing", group: "content", unit: "px", help: "Extra space between lines." },
  { names: ["pw"], label: "Mask as password", group: "content", control: "toggle",
    help: "Show every character as an asterisk." },

  // ---- Value
  { names: ["sta"], types: [TYPE.VARIABLE], label: "Holds", group: "value", control: "choice",
    choices: choices(["Number", "A 32-bit signed whole number, read as name.val"], ["Text", "A text, read as name.txt"]),
    help: "Whether the variable is a number (.val) or a text (.txt)." },
  { names: ["val"], types: [TYPE.VARIABLE], label: "Number", group: "value",
    applies: (get) => get("sta") !== 1, unless: "Used when the variable holds a number",
    help: "The number the variable starts with." },
  { names: ["val"], types: [TYPE.XFLOAT], label: "Value", group: "value",
    help: "A whole number; the display puts the decimal point in. 1234 with 2 decimals shows 12.34." },
  { names: ["val"], types: [TYPE.DUAL_STATE_BUTTON], label: "On", group: "value", control: "toggle",
    help: "Whether the button starts in its on (pressed) state." },
  { names: ["val"], types: [TYPE.BUTTON], label: "State", group: "value", control: "choice", choices: choices("Released", "Pressed"),
    help: "The look the button has when the page loads. Normally released." },
  { names: ["val"], types: [TYPE.CHECKBOX], label: "Checked", group: "value", control: "toggle", help: "Whether the box starts checked." },
  { names: ["val"], types: [TYPE.RADIO], label: "Selected", group: "value", control: "toggle", help: "Whether it starts selected." },
  { names: ["val"], types: [TYPE.SWITCH], label: "On", group: "value", control: "toggle", help: "Whether the switch starts on." },
  { names: ["val"], types: [TYPE.SLIDER], label: "Position", group: "value",
    help: "Where the cursor starts, between the minimum and the maximum." },
  { names: ["val"], types: [TYPE.PROGRESS_BAR], label: "Progress", group: "value", unit: "%", min: 0, max: 100, bar: true,
    help: "How much of the bar is filled, 0 to 100." },
  { names: ["val"], types: [TYPE.GAUGE], label: "Angle", group: "value", unit: "°", min: 0, max: 360,
    help: "Where the needle points, 0 to 360 degrees. 0 points left; the angle grows clockwise." },
  { names: ["val"], label: "Value", group: "value", help: "The value shown. Code reads and writes it as name.val." },
  { names: ["minval"], label: "Minimum", group: "value", help: "The value at the start of the track." },
  { names: ["maxval"], label: "Maximum", group: "value", help: "The value at the end of the track." },
  { names: ["lenth"], types: [TYPE.NUMBER], label: "Digits", group: "value", specials: [{ value: 0, label: "Auto" }],
    help: "Show exactly this many digits, padding with zeros. 0 shows the number as it is." },
  // 0 decimal, 1 thousands separators, 2 hexadecimal: the formats of the
  // instruction set's covx, which the Number component shares. Nextion2Text
  // names 1 and 2 the other way round; its own example project masks the
  // format-2 numbers with 0xf0, which fits hexadecimal.
  { names: ["format"], types: [TYPE.NUMBER], label: "Format", group: "value", control: "choice",
    choices: choices("Decimal", ["Thousands separators", "1,234,567"], ["Hexadecimal", "Base 16, without a 0x prefix."]),
    help: "How the number is written." },
  { names: ["vvs0"], types: [TYPE.XFLOAT], label: "Whole digits", group: "value", specials: [{ value: 0, label: "Auto" }],
    help: "Digits shown before the decimal point, padded with zeros. 0 shows as many as needed." },
  { names: ["vvs1"], types: [TYPE.XFLOAT], label: "Decimals", group: "value", min: 0, max: 8,
    help: "Digits shown after the decimal point." },

  // ---- Colours of the content
  { names: ["pco"], types: BUTTONS, label: "Text colour", group: "content", control: "colour", help: "Colour of the text." },
  { names: ["pco2"], types: BUTTONS, label: "Text colour, pressed", group: "content", control: "colour", pressedOf: "pco",
    help: "Colour of the text while pressed (or on)." },
  { names: ["pco"], types: [TYPE.CHECKBOX, TYPE.RADIO], label: "Mark colour", group: "appearance", control: "colour",
    help: "Colour of the mark shown when it is checked." },
  { names: ["pco"], types: [TYPE.PROGRESS_BAR], label: "Bar colour", group: "fill", control: "colour",
    applies: fillIs(0), unless: "Used when the fill is a solid colour", help: "Colour of the filled part." },
  { names: ["pco"], types: [TYPE.SLIDER], label: "Cursor colour", group: "appearance", control: "colour",
    applies: (get) => get("psta") !== 1, unless: "Used when the cursor is not a picture", help: "Colour of the cursor." },
  { names: ["pco"], types: [TYPE.GAUGE], label: "Needle colour", group: "appearance", control: "colour", help: "Colour of the needle." },
  { names: ["pco"], types: [TYPE.QR_CODE], label: "Code colour", group: "appearance", control: "colour", help: "Colour of the dark squares." },
  { names: ["pco"], label: "Text colour", group: "content", control: "colour", help: "Colour of the text." },

  // ---- Fill
  { names: ["sta"], types: [TYPE.PAGE], label: "Background", group: "fill", control: "choice",
    choices: [
      { value: 0, label: "None", help: "Nothing is drawn: what was on the screen before stays (white in the editor)." },
      { value: 1, label: "Colour" },
      { value: 2, label: "Picture" },
    ],
    help: "What the page draws behind its components." },
  { names: ["sta"], types: [TYPE.PROGRESS_BAR], label: "Fill", group: "fill", control: "choice",
    choices: choices("Solid colours", ["Pictures", "One picture for the track and one for the filled part."]),
    help: "Whether the bar is drawn with two colours or two pictures." },
  { names: ["sta"], types: [TYPE.QR_CODE], label: "Centre logo", group: "appearance", control: "toggle",
    help: "Draw a picture over the centre of the code." },
  { names: ["sta"], types: [TYPE.SLIDER], label: "Track", group: "fill", control: "choice", choices: FILL_CHOICES,
    help: "What is drawn behind the cursor." },
  { names: ["sta"], types: [TYPE.GAUGE, TYPE.WAVEFORM], label: "Background", group: "fill", control: "choice", choices: FILL_CHOICES,
    help: "What is drawn behind the content." },
  { names: ["sta"], label: "Fill", group: "fill", control: "choice", choices: FILL_CHOICES,
    help: "What is drawn behind the content: a colour, a picture, or the matching part of a full-screen picture." },

  { names: ["bco"], types: [TYPE.PAGE], label: "Colour", group: "fill", control: "colour", ...solid, help: "The page's background colour." },
  { names: ["bco"], types: [TYPE.CHECKBOX, TYPE.RADIO], label: "Box colour", group: "appearance", control: "colour",
    help: "Colour of the box behind the mark." },
  { names: ["bco"], types: [TYPE.PROGRESS_BAR], label: "Track colour", group: "fill", control: "colour",
    applies: fillIs(0), unless: "Used when the fill is a solid colour", help: "Colour of the part not yet filled." },
  { names: ["bco"], types: [TYPE.SLIDER], label: "Track colour", group: "fill", control: "colour", ...solid, help: "Colour of the track." },
  { names: ["bco"], types: [TYPE.QR_CODE], label: "Background", group: "appearance", control: "colour", help: "Colour of the light squares." },
  { names: ["bco"], label: "Colour", group: "fill", control: "colour", ...solid, help: "The background colour." },
  { names: ["bco2"], types: BUTTONS, label: "Colour, pressed", group: "fill", control: "colour", pressedOf: "bco", ...solid,
    help: "The background colour while pressed (or on)." },
  { names: ["bco1"], types: [TYPE.SLIDER], label: "Passed colour", group: "fill", control: "colour", ...solid,
    help: "Colour of the part of the track the cursor has passed." },

  { names: ["pic"], types: [TYPE.PICTURE], label: "Picture", group: "appearance", control: "picture",
    help: "The picture shown, drawn from the top left corner at its own size." },
  { names: ["pic"], types: [TYPE.QR_CODE], label: "Logo picture", group: "appearance", control: "picture",
    applies: (get) => get("sta") === 1, unless: "Used when a logo is shown", help: "The picture drawn over the centre." },
  { names: ["pic"], types: [TYPE.SLIDER], label: "Track picture", group: "fill", control: "picture", ...pictured, help: "Picture of the track." },
  { names: ["pic"], label: "Picture", group: "fill", control: "picture", ...pictured,
    help: "The background picture, drawn from the top left corner at its own size." },
  { names: ["pic2"], types: BUTTONS, label: "Picture, pressed", group: "fill", control: "picture", pressedOf: "pic", ...pictured,
    help: "The background picture while pressed (or on)." },
  { names: ["pic2"], types: [TYPE.SLIDER], label: "Cursor picture", group: "appearance", control: "picture",
    applies: (get) => get("psta") === 1, unless: "Used when the cursor is a picture", help: "Picture of the cursor." },
  { names: ["pic1"], types: [TYPE.SLIDER], label: "Passed picture", group: "fill", control: "picture", ...pictured,
    help: "Picture of the part of the track the cursor has passed." },

  { names: ["picc"], types: [TYPE.CROP], label: "Picture", group: "appearance", control: "picture",
    help: "A full-screen picture; the crop shows the part of it that lies under the crop." },
  { names: ["picc"], label: "Crop picture", group: "fill", control: "picture", ...cropped,
    help: "A full-screen picture; the part of it under the component becomes the background." },
  { names: ["picc2"], types: BUTTONS, label: "Crop picture, pressed", group: "fill", control: "picture", pressedOf: "picc", ...cropped,
    help: "The full-screen picture used while pressed (or on)." },
  { names: ["picc1"], types: [TYPE.SLIDER], label: "Passed crop", group: "fill", control: "picture", ...cropped,
    help: "The full-screen picture used for the part of the track the cursor has passed." },

  { names: ["bpic"], types: [TYPE.PROGRESS_BAR], label: "Track picture", group: "fill", control: "picture",
    applies: fillIs(1), unless: "Used when the fill is pictures", help: "Picture of the part not yet filled." },
  { names: ["ppic"], types: [TYPE.PROGRESS_BAR], label: "Bar picture", group: "fill", control: "picture",
    applies: fillIs(1), unless: "Used when the fill is pictures", help: "Picture of the filled part." },

  // ---- Border
  { names: ["style"], label: "Edge", group: "border", control: "choice",
    choices: choices("Flat", "Border", ["3D down", "Looks pushed in."], ["3D up", "Looks raised."],
      ["3D auto", "Raised, and pushed in while pressed."]),
    ...solid, help: "How the edge of the box is drawn." },
  { names: ["borderc"], label: "Border colour", group: "border", control: "colour", ...bordered, help: "Colour of the border line." },
  { names: ["borderw"], label: "Border width", group: "border", unit: "px", ...bordered, help: "Thickness of the border line." },

  // ---- Type-specific appearance
  { names: ["dez"], types: [TYPE.PROGRESS_BAR], label: "Direction", group: "layout", control: "choice",
    choices: choices("Horizontal", "Vertical"), help: "Whether the bar fills sideways or upwards." },
  { names: ["mode"], types: [TYPE.SLIDER], label: "Direction", group: "layout", control: "choice",
    choices: choices("Horizontal", "Vertical"), help: "Whether the cursor moves sideways or up and down." },
  { names: ["psta"], types: [TYPE.SLIDER], intelligent: true, label: "Cursor", group: "appearance", control: "choice",
    choices: choices("Round", "Picture", "Square"), help: "The shape of the cursor, or a picture for it." },
  { names: ["psta"], types: [TYPE.SLIDER], label: "Cursor", group: "appearance", control: "choice",
    choices: choices("Solid colour", "Picture"), help: "Whether the cursor is a coloured block or a picture." },
  { names: ["wid"], types: [TYPE.SLIDER], label: "Cursor width", group: "appearance", unit: "px",
    specials: [{ value: 255, label: "Auto" }], help: "Width of the cursor. 255 lets the display choose." },
  { names: ["hig"], types: [TYPE.SLIDER], label: "Cursor height", group: "appearance", unit: "px",
    specials: [{ value: 255, label: "Auto" }], help: "Height of the cursor. 255 lets the display choose." },

  { names: ["wid"], types: [TYPE.GAUGE], label: "Needle thickness", group: "appearance", unit: "px", help: "Thickness of the needle." },
  { names: ["hig"], types: [TYPE.GAUGE], intelligent: true, label: "Centre circle", group: "appearance", unit: "px",
    help: "Diameter of the circle at the needle's pivot." },
  { names: ["vvs0"], types: [TYPE.GAUGE], intelligent: true, label: "Head width", group: "appearance", help: "Width of the needle at its tip." },
  { names: ["vvs1"], types: [TYPE.GAUGE], intelligent: true, label: "Centre width", group: "appearance", help: "Width of the needle at the pivot." },
  { names: ["vvs2"], types: [TYPE.GAUGE], intelligent: true, label: "Foot width", group: "appearance", help: "Width of the needle at its tail." },
  { names: ["up"], types: [TYPE.GAUGE], intelligent: true, label: "Head length", group: "appearance",
    specials: [{ value: 32767, label: "Auto" }], help: "Length of the needle from the pivot to the tip." },
  { names: ["down"], types: [TYPE.GAUGE], intelligent: true, label: "Foot length", group: "appearance",
    help: "Length of the needle's tail behind the pivot." },
  { names: ["left"], types: [TYPE.GAUGE], intelligent: true, label: "Head off-centre", group: "appearance",
    help: "How far from the pivot the needle's head begins." },
  { names: ["format"], types: [TYPE.GAUGE], intelligent: true, label: "Angle offset", group: "appearance", unit: "°",
    help: "Turns the direction that counts as angle 0." },

  { names: ["ch"], types: [TYPE.WAVEFORM], label: "Channels", group: "appearance", min: 1, max: 4,
    help: "How many lines the graph draws, 1 to 4." },
  { names: ["dir"], types: [TYPE.WAVEFORM], label: "Flow", group: "appearance", control: "choice",
    choices: choices("Left to right", "Right to left", "Right aligned"), help: "The direction new points move in." },
  { names: ["dis"], types: [TYPE.WAVEFORM], label: "Data scaling", group: "appearance", unit: "%",
    help: "Scales incoming values vertically; 100 draws one pixel per unit." },
  { names: ["gdc"], types: [TYPE.WAVEFORM], label: "Grid colour", group: "appearance", control: "colour", help: "Colour of the grid lines." },
  { names: ["gdw"], types: [TYPE.WAVEFORM], label: "Grid column width", group: "appearance", unit: "px",
    specials: [{ value: 0, label: "No lines" }], help: "Distance between vertical grid lines. 0 draws none." },
  { names: ["gdh"], types: [TYPE.WAVEFORM], label: "Grid row height", group: "appearance", unit: "px",
    specials: [{ value: 0, label: "No lines" }], help: "Distance between horizontal grid lines. 0 draws none." },
  { names: ["pco0"], types: [TYPE.WAVEFORM], label: "Channel 0 colour", group: "appearance", control: "colour", help: "Line colour of channel 0." },
  { names: ["pco1"], types: [TYPE.WAVEFORM], label: "Channel 1 colour", group: "appearance", control: "colour", ...channels(2), help: "Line colour of channel 1." },
  { names: ["pco2"], types: [TYPE.WAVEFORM], label: "Channel 2 colour", group: "appearance", control: "colour", ...channels(3), help: "Line colour of channel 2." },
  { names: ["pco3"], types: [TYPE.WAVEFORM], label: "Channel 3 colour", group: "appearance", control: "colour", ...channels(4), help: "Line colour of channel 3." },

  // Corner radius is Nextion2Text's reading of `dis` on Intelligent displays,
  // except on gauges, where it has no description.
  { names: ["dis"], types: [TYPE.GAUGE], group: "advanced", help: "No description yet. Shown as Nextion stores it." },
  { names: ["dis"], types: [TYPE.SCROLLING_TEXT], label: "Step", group: "motion", unit: "px",
    help: "How far the text moves at every step." },
  { names: ["dis"], intelligent: true, label: "Corner radius", group: "border", unit: "%",
    help: "Rounds the corners, as a percentage (named so by Nextion2Text; not confirmed on a display)." },

  // ---- Motion (scrolling text)
  { names: ["dir"], types: [TYPE.SCROLLING_TEXT], label: "Direction", group: "motion", control: "choice",
    choices: choices("Left to right", "Right to left", "Top to bottom", "Bottom to top"), help: "The direction the text moves in." },
  { names: ["tim"], types: [TYPE.SCROLLING_TEXT], label: "Step interval", group: "motion", unit: "ms",
    help: "Time between two steps. Shorter is faster." },
  { names: ["en"], types: [TYPE.SCROLLING_TEXT], label: "Scrolling", group: "motion", control: "toggle",
    help: "Whether the text moves when the page loads." },

  // ---- Effects (Intelligent)
  { names: ["aph"], label: "Opacity", group: "effects", min: 0, max: 127, bar: true,
    help: "0 is invisible, 127 fully opaque. An invisible component still takes touches." },
  { names: ["effect"], label: "Entrance", group: "effects", control: "choice",
    choices: choices(["None", "Appears with the page."], "Fly in from the top", "Fly in from the bottom", "Fly in from the left",
      "Fly in from the right", "Fly in from the top left", "Fly in from the top right", "Fly in from the bottom left",
      "Fly in from the bottom right", "Fade in", "Zoom from the middle"),
    help: "How the component appears when its page loads." },
  { names: ["first"], label: "Entrance order", group: "effects", ...whenEffect,
    help: "The priority of this entrance among the page's effects." },
  { names: ["time"], label: "Entrance time", group: "effects", unit: "ms", ...whenEffect, help: "How long the entrance takes." },

  // ---- Behaviour
  { names: ["tim"], types: [TYPE.TIMER], label: "Interval", group: "timing", tab: "behaviour", unit: "ms", min: 50,
    help: "Time between two runs of the timer's code. The shortest is 50 ms." },
  { names: ["en"], types: [TYPE.TIMER], label: "Running", group: "timing", tab: "behaviour", control: "toggle",
    help: "Whether the timer runs as soon as the page loads. Code starts and stops it with name.en." },
  { names: ["tim"], label: "Interval", group: "timing", tab: "behaviour", unit: "ms", help: "A time in milliseconds." },
  { names: ["en"], label: "Enabled", group: "timing", tab: "behaviour", control: "toggle", help: "Whether it is active when the page loads." },
  { names: ["loop"], label: "Repeat", group: "timing", tab: "behaviour", control: "toggle", help: "Start again when the end is reached." },

  { names: ["sendkey"], label: "Report touches", group: "touch", tab: "behaviour", control: "choice",
    choices: choices("No", "On release", "On press", "On press and release"),
    help: "Send this component's ID over serial when it is touched (the editor's “Send Component ID”)." },
  { names: ["drag"], label: "Draggable", group: "touch", tab: "behaviour", control: "toggle",
    help: "Let the user drag the component around the screen." },
  { names: ["disup"], label: "No release after drag", group: "touch", tab: "behaviour", control: "toggle",
    applies: (get) => get("drag") === 1, unless: "Used when the component is draggable",
    help: "Skip the release event when the touch ended a drag." },
  { names: ["key"], label: "Keyboard", group: "touch", tab: "behaviour", specials: [{ value: 255, label: "None" }],
    help: "The on-screen keyboard that opens when this is touched. 255 means none; other values are set by Nextion Editor." },

  { names: ["vscope"], label: "Scope", group: "data", tab: "behaviour", control: "choice",
    choices: choices(
      ["Local", "Exists only while its page is shown; reset every time the page loads."],
      ["Global", "Keeps its values and can be read from any page as page.name.attribute. Uses memory all the time."]),
    help: "Whether the component's values live only while its page is shown or all the time." },
  { names: ["lockobj"], label: "Locked in editor", group: "data", tab: "behaviour", control: "toggle",
    help: "Nextion Editor will not move or resize it. No effect on the display." },

  { names: ["up"], types: [TYPE.PAGE], label: "Swipe up", group: "navigation", tab: "behaviour", control: "page",
    specials: [{ value: 255, label: "Nothing" }], help: "The page a swipe up goes to." },
  { names: ["down"], types: [TYPE.PAGE], label: "Swipe down", group: "navigation", tab: "behaviour", control: "page",
    specials: [{ value: 255, label: "Nothing" }], help: "The page a swipe down goes to." },
  { names: ["left"], types: [TYPE.PAGE], label: "Swipe left", group: "navigation", tab: "behaviour", control: "page",
    specials: [{ value: 255, label: "Nothing" }], help: "The page a swipe left goes to." },
  { names: ["right"], types: [TYPE.PAGE], label: "Swipe right", group: "navigation", tab: "behaviour", control: "page",
    specials: [{ value: 255, label: "Nothing" }], help: "The page a swipe right goes to." },

  // ---- Known to exist, meaning not established: kept as numbers.
  { names: ["movex", "movey"], group: "advanced", help: "Written by Nextion Editor; meaning not established." },
  { names: ["groupid0", "groupid1"], group: "advanced", help: "Nextion Editor's grouping of components; leave as it is." },
];

// Which rule answers for a name, type and family is asked for every row of
// every render, so the answers are kept.
const cache = new Map<string, Rule | null>();

const findRule = (name: string, type: number, intelligent: boolean) => {
  const key = `${name}/${type}/${intelligent ? 1 : 0}`;
  let rule = cache.get(key);
  if (rule === undefined) {
    rule =
      RULES.find(
        (r) =>
          r.names.includes(name) &&
          (!r.types || r.types.includes(type)) &&
          (!r.intelligent || intelligent)
      ) ?? null;
    cache.set(key, rule);
  }
  return rule;
};

export type SchemaOptions = {
  /** Display family letter, from `seriesOf(project.model)`. */
  series?: string;
};

/** True when the display (or, failing that, the component) is Intelligent. */
const intelligentFor = (component: DisplayComponent, options?: SchemaOptions) =>
  options?.series
    ? isIntelligent(options.series)
    : component.attributes.some((a) => a.name === "aph" || a.name === "effect");

/**
 * The description of one attribute of a component. Attributes without a rule
 * come back under Advanced with their raw name and `known: false`.
 */
export function describeAttribute(
  component: DisplayComponent,
  attribute: Attribute | string,
  options?: SchemaOptions
): AttributeSpec {
  const name = typeof attribute === "string" ? attribute : attribute.name;
  const kind =
    typeof attribute === "string"
      ? component.attributes.find((a) => a.name === name)?.kind
      : attribute.kind;
  const intelligent = intelligentFor(component, options);
  const rule = findRule(name, component.type, intelligent);
  if (!rule) {
    return {
      name,
      label: name,
      group: "advanced",
      tab: "design",
      control: kind === "text" ? "text" : "number",
      help: "No description yet. Shown as Nextion stores it.",
      known: false,
    };
  }
  const { names, types, intelligent: only, ...spec } = rule;
  void names; void types; void only;
  let found: AttributeSpec = {
    name,
    label: spec.label ?? name,
    group: "advanced",
    tab: "design",
    control: kind === "text" ? "text" : "number",
    help: "",
    ...spec,
    known: spec.label !== undefined,
  };
  // A text attribute can only be edited as text, whatever the rule hoped for.
  if (kind === "text" && found.control !== "text" && found.control !== "multiline") {
    found = { ...found, control: "text" };
  }
  if (kind === "int" && (found.control === "text" || found.control === "multiline")) {
    found = { ...found, control: "number" };
  }
  if (component.type === TYPE.PAGE && ["x", "y", "w", "h"].includes(name)) {
    found = { ...found, readOnly: true, help: "A page always covers the whole display." };
  }
  // The fourth fill, transparent, exists on Intelligent displays only.
  if (name === "sta" && found.choices === FILL_CHOICES) {
    const value = component.attributes.find((a) => a.name === "sta")?.value;
    if (intelligent || value === 3) found = { ...found, choices: [...FILL_CHOICES, FILL_TRANSPARENT] };
  }
  return found;
}

const valuesOf = (component: DisplayComponent): Values => (name) => {
  const attribute = component.attributes.find((a) => a.name === name);
  return attribute?.kind === "int" ? attribute.value : undefined;
};

/** Whether the attribute has any effect in the component's current state. */
export const attributeApplies = (spec: AttributeSpec, component: DisplayComponent) =>
  !spec.applies || spec.applies(valuesOf(component));

export type DescribedAttribute = {
  spec: AttributeSpec;
  attribute: Attribute;
  applies: boolean;
};

export type DescribedGroup = {
  id: AttributeGroup;
  label: string;
  tab: AttributeTab;
  attributes: DescribedAttribute[];
};

// Within a group, the order people read in; anything else keeps file order.
const ORDER: Partial<Record<AttributeGroup, string[]>> = {
  layout: ["x", "y", "w", "h", "mode", "dez"],
  content: ["txt", "font", "pco", "pco2", "xcen", "ycen", "isbr", "spax", "spay", "pw", "txt_maxl"],
  // What a variable holds (sta) decides which of its other values count.
  value: ["sta", "val", "minval", "maxval", "vvs1", "vvs0", "lenth", "format", "txt", "txt_maxl"],
  appearance: [
    "psta", "sta", "pic", "picc", "pco", "bco", "wid", "hig", "pic2", "up", "down", "left", "vvs0", "vvs1", "vvs2",
    "format", "ch", "dir", "dis", "gdw", "gdh", "gdc", "pco0", "pco1", "pco2", "pco3",
  ],
  fill: ["sta", "bco", "bco2", "bco1", "pco", "pic", "pic2", "pic1", "picc", "picc2", "picc1", "bpic", "ppic"],
  border: ["style", "borderc", "borderw", "dis"],
  motion: ["en", "dir", "dis", "tim"],
  effects: ["aph", "effect", "time", "first"],
  timing: ["tim", "en", "loop"],
  touch: ["sendkey", "drag", "disup", "key"],
  data: ["vscope", "lockobj"],
  navigation: ["up", "down", "left", "right"],
};

const rank = ({ name, group }: AttributeSpec) => {
  const order = ORDER[group] ?? [];
  const index = order.indexOf(name);
  return index < 0 ? order.length : index;
};

/** The name a group has for one component type. */
const groupLabel = (id: AttributeGroup, type: number) => {
  if (id === "content" && type === TYPE.QR_CODE) return "Content";
  if (id === "fill" && type === TYPE.PAGE) return "Background";
  if (id === "appearance") {
    if (type === TYPE.PICTURE || type === TYPE.CROP) return "Picture";
    if (type === TYPE.WAVEFORM) return "Graph";
    if (type === TYPE.GAUGE) return "Needle";
    if (type === TYPE.SLIDER) return "Cursor";
  }
  return groupInfo(id).label;
};

/**
 * All attributes of a component, described and grouped, in display order.
 * Internal attributes (name, id, type, derived edges) are left out.
 */
export function describeComponent(
  component: DisplayComponent,
  options?: SchemaOptions
): DescribedGroup[] {
  const groups = new Map<AttributeGroup, DescribedAttribute[]>();
  for (const attribute of component.attributes) {
    const spec = describeAttribute(component, attribute, options);
    if (spec.internal) continue;
    const list = groups.get(spec.group) ?? [];
    list.push({ spec, attribute, applies: attributeApplies(spec, component) });
    groups.set(spec.group, list);
  }
  // A number's value is its content, so it comes before how the text looks.
  const valueFirst = component.type === TYPE.NUMBER || component.type === TYPE.XFLOAT;
  const ordered = valueFirst
    ? [...GROUPS].sort((a, b) => Number(b.id === "layout") - Number(a.id === "layout") || Number(b.id === "value") - Number(a.id === "value"))
    : GROUPS;
  return ordered.filter((g) => groups.has(g.id)).map((g) => ({
    id: g.id,
    label: groupLabel(g.id, component.type),
    tab: g.tab,
    attributes: groups
      .get(g.id)!
      .map((entry, index) => ({ entry, index }))
      .sort((a, b) => rank(a.entry.spec) - rank(b.entry.spec) || a.index - b.index)
      .map(({ entry }) => entry),
  }));
}

/** How many (attribute, type) descriptions the schema holds; for the curious. */
export const describedAttributeCount = () =>
  RULES.filter((r) => r.label !== undefined).reduce(
    (count, rule) => count + rule.names.length * (rule.types?.length ?? 1),
    0
  );

// ---- Events ---------------------------------------------------------------------

export type EventInfo = {
  section: string;
  /** Plain name: "When pressed". */
  label: string;
  /** Nextion Editor's name: "Touch Press Event". */
  nextionName: string;
  help: string;
  /** The `sendkey` bit that reports this event over serial, if any. */
  sendKeyBit?: number;
};

const EVENTS: EventInfo[] = [
  { section: "codesload", label: "Before the page shows", nextionName: "Preinitialize Event",
    help: "Runs when the page is opened, before anything is drawn. Set starting values here." },
  { section: "codesloadend", label: "After the page shows", nextionName: "Postinitialize Event",
    help: "Runs once the page and its components are drawn." },
  { section: "codesunload", label: "When leaving the page", nextionName: "Page Exit Event",
    help: "Runs just before another page replaces this one." },
  { section: "codesdown", label: "When pressed", nextionName: "Touch Press Event",
    help: "Runs the moment a finger touches the component.", sendKeyBit: 2 },
  { section: "codesup", label: "When released", nextionName: "Touch Release Event",
    help: "Runs when the finger lifts.", sendKeyBit: 1 },
  { section: "codesslide", label: "While sliding", nextionName: "Touch Move",
    help: "Runs while the finger moves over the component." },
  { section: "codestimer", label: "Every interval", nextionName: "Timer Event",
    help: "Runs each time the interval has passed, while the timer is running." },
  { section: "codesplayend", label: "When playback ends", nextionName: "Play Complete Event",
    help: "Runs when the media has played to its end." },
];

export const eventInfo = (section: string, label?: string): EventInfo =>
  EVENTS.find((e) => e.section === section) ?? {
    section,
    label: label ? label.charAt(0).toUpperCase() + label.slice(1) : section,
    nextionName: section,
    help: "",
  };
