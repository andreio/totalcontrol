// What a double click on the canvas edits: a text, and where it is shown.

import { DisplayComponent, Font } from "../api";
import { intAttr, Rect, rectOf, rgb565ToHex, textAttr } from "../model";

/** A text that can be typed on the canvas, and where it goes. */
export type TextTarget = {
  /** Where the text is shown, in page pixels. */
  rect: Rect;
  /** The text as stored: line breaks are CR LF. */
  value: string;
  /** The most bytes it can hold (`txt_maxl`); absent = no limit known. */
  max?: number;
  /** The component wraps its text, so it may hold several lines. */
  multiline: boolean;
  align: "left" | "center" | "right";
  /** Text height in page pixels. */
  size: number;
  /** "#rrggbb"; absent = light. */
  colour?: string;
  /** What is being typed, for screen readers and the hint: "Text of loop0". */
  label: string;
};

const ALIGN = ["left", "center", "right"] as const;

/** What a double click edits on a plain component: its `txt`, if it has one. */
export function componentText(component: DisplayComponent, fonts: Font[], name: string): TextTarget | null {
  const value = textAttr(component, "txt");
  if (value === undefined || intAttr(component, "x") === undefined) return null;
  const font = fonts.find((entry) => entry.id === intAttr(component, "font"));
  const colour = intAttr(component, "pco");
  return {
    rect: rectOf(component),
    value,
    max: intAttr(component, "txt_maxl"),
    multiline: intAttr(component, "isbr") === 1,
    align: ALIGN[intAttr(component, "xcen") ?? 1] ?? "center",
    size: font?.height ?? 16,
    colour: colour === undefined ? undefined : rgb565ToHex(colour),
    label: `Text of ${name}`,
  };
}
