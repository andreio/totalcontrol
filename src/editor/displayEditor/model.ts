import { DisplayComponent } from "./api";

import { TYPE, typeInfo } from "./inspector/componentTypes";

// Component type codes, their plain names, and what every attribute means.
export * from "./inspector/componentTypes";
export * from "./inspector/schema";

/** Colours and picture ids use all-ones for "none". */
export const NONE = 65535;

export const intAttr = (component: DisplayComponent, name: string) => {
  const attribute = component.attributes.find((a) => a.name === name);
  return attribute?.kind === "int" ? attribute.value : undefined;
};

export const textAttr = (component: DisplayComponent, name: string) => {
  const attribute = component.attributes.find((a) => a.name === name);
  return attribute?.kind === "text" ? attribute.value : undefined;
};

export const hasAttr = (component: DisplayComponent, name: string) =>
  component.attributes.some((a) => a.name === name);

export const componentName = (component: DisplayComponent) =>
  textAttr(component, "objname") ?? "";

/** Timers and variables have no place on the screen. */
export const isVisual = (component: DisplayComponent) =>
  hasAttr(component, "x") && hasAttr(component, "w");

/** The plain name of a component's type: "Toggle button", "Crop". */
export const typeLabel = (component: DisplayComponent) =>
  typeInfo(component.type, component.typeName).label;

export type Rect = { x: number; y: number; w: number; h: number };

export const rectOf = (component: DisplayComponent): Rect => ({
  x: intAttr(component, "x") ?? 0,
  y: intAttr(component, "y") ?? 0,
  w: intAttr(component, "w") ?? 0,
  h: intAttr(component, "h") ?? 0,
});

/** A copy of the component with some attribute values replaced. */
export const withValues = (
  component: DisplayComponent,
  values: Record<string, number | string>
): DisplayComponent => ({
  ...component,
  attributes: component.attributes.map((a) =>
    a.name in values ? ({ ...a, value: values[a.name] } as typeof a) : a
  ),
});

export const withEventCode = (
  component: DisplayComponent,
  section: string,
  code: string
): DisplayComponent => ({
  ...component,
  events: component.events.map((e) =>
    e.section === section ? { ...e, code } : e
  ),
});

// ---- RGB565 ----------------------------------------------------------------

/** The named colours of the Nextion instruction set. */
export const NEXTION_COLOURS: { name: string; value: number }[] = [
  { name: "BLACK", value: 0 },
  { name: "WHITE", value: 65535 },
  { name: "GRAY", value: 33840 },
  { name: "RED", value: 63488 },
  { name: "BROWN", value: 48192 },
  { name: "YELLOW", value: 65504 },
  { name: "GREEN", value: 2016 },
  { name: "BLUE", value: 31 },
];

/** The colour the display really shows for a 565 value, as #rrggbb. */
export const rgb565ToHex = (value: number) => {
  const r = Math.round((((value >> 11) & 31) * 255) / 31);
  const g = Math.round((((value >> 5) & 63) * 255) / 63);
  const b = Math.round(((value & 31) * 255) / 31);
  return "#" + [r, g, b].map((c) => c.toString(16).padStart(2, "0")).join("");
};

export const hexToRgb565 = (hex: string) => {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return (
    (Math.round((r * 31) / 255) << 11) |
    (Math.round((g * 63) / 255) << 5) |
    Math.round((b * 31) / 255)
  );
};

// ---- What the attributes mean ------------------------------------------------
// The full description is the schema in ./inspector/schema.ts. What follows
// is the first, smaller version, kept for the code that still uses it.

export const isColourAttr = (name: string) =>
  /^(bco|pco|borderc)\d*$/.test(name);

export const isPictureAttr = (name: string) => /^(pic|picc)\d*$/.test(name);

export const ATTRIBUTE_LABELS: Record<string, string> = {
  x: "X",
  y: "Y",
  w: "Width",
  h: "Height",
  txt: "Text",
  txt_maxl: "Max length",
  font: "Font",
  xcen: "Horizontal align",
  ycen: "Vertical align",
  sta: "Fill",
  style: "Style",
  bco: "Background",
  bco2: "Background (pressed)",
  pco: "Text colour",
  pco2: "Text colour (pressed)",
  borderc: "Border colour",
  borderw: "Border width",
  pic: "Picture",
  pic2: "Picture (pressed)",
  picc: "Crop picture",
  picc2: "Crop picture (pressed)",
  aph: "Opacity (0–127)",
  val: "Value",
  tim: "Interval (ms)",
  en: "Enabled",
  vscope: "Scope",
  sendkey: "Send component ID",
  isbr: "Word wrap",
  pw: "Input type",
  key: "Keyboard",
  spax: "Character spacing",
  spay: "Line spacing",
  drag: "Draggable",
  lockobj: "Locked",
  effect: "Load effect",
  first: "Effect priority",
  time: "Effect time (ms)",
  movex: "Move X",
  movey: "Move Y",
};

const FILL = { 0: "crop picture", 1: "solid colour", 2: "picture", 3: "transparent" };

/** Named values for an attribute, where it is a choice rather than a number. */
export const choicesFor = (
  component: DisplayComponent,
  name: string
): Record<number, string> | undefined => {
  switch (name) {
    case "sta":
      if (component.type === TYPE.PAGE)
        return { 0: "no background", 1: "solid colour", 2: "picture" };
      if (component.type === TYPE.VARIABLE) return { 0: "number", 1: "string" };
      return FILL;
    case "style":
      return { 0: "flat", 1: "border", 2: "3D down", 3: "3D up", 4: "3D auto" };
    case "xcen":
      return { 0: "left", 1: "centre", 2: "right" };
    case "ycen":
      return { 0: "top", 1: "centre", 2: "bottom" };
    case "vscope":
      return { 0: "local", 1: "global" };
    case "sendkey":
      return {
        0: "off",
        1: "on release",
        2: "on press",
        3: "on press and release",
      };
    case "isbr":
    case "en":
    case "drag":
    case "lockobj":
      return { 0: "no", 1: "yes" };
    case "pw":
      return { 0: "characters", 1: "password" };
    default:
      return undefined;
  }
};
