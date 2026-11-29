// The inspector fields that several kinds share.

import { TONE_CHOICES } from "../theme";
import { LookField } from "../types";

export const labelField = (hint?: string): LookField => ({ key: "label", label: "Label", control: "text", default: "", hint });

export const liveField: LookField = {
  key: "labelLive",
  label: "Label can change",
  control: "switch",
  default: false,
  hint: "Shown by a text component that the firmware or event code fills, in one of the project's fonts.",
};

export const iconField: LookField = { key: "icon", label: "Icon", control: "icon", default: "" };

export const variantField = (choices: [string, string][], fallback: string): LookField => ({
  key: "variant",
  label: "Style",
  control: "choice",
  choices: choices.map(([value, label]) => ({ value, label })),
  default: fallback,
});

export const toneField = (fallback: string, label = "Colour"): LookField => ({
  key: "tone",
  label,
  control: "choice",
  choices: TONE_CHOICES,
  default: fallback,
});

export const radiusField: LookField = {
  key: "radius",
  label: "Corner radius",
  control: "number",
  min: 0,
  max: 40,
  step: 1,
  hint: "Empty: the theme's.",
};

export const textSizeField: LookField = {
  key: "textSize",
  label: "Text size",
  control: "number",
  min: 0,
  max: 96,
  step: 1,
  default: 0,
  hint: "0: chosen from the block's size.",
};

export const iconSizeField: LookField = {
  key: "iconSize",
  label: "Icon size",
  control: "number",
  min: 0,
  max: 96,
  step: 2,
  default: 0,
  hint: "0: chosen from the block's size. 24 is the sharpest.",
};

export const alignField = (fallback: string): LookField => ({
  key: "align",
  label: "Align",
  control: "choice",
  choices: [
    { value: "left", label: "Left" },
    { value: "center", label: "Centre" },
    { value: "right", label: "Right" },
  ],
  default: fallback,
});

export const layoutField: LookField = {
  key: "layout",
  label: "Icon and label",
  control: "choice",
  choices: [
    { value: "auto", label: "By shape" },
    { value: "inline", label: "Side by side" },
    { value: "stack", label: "Icon above" },
  ],
  default: "auto",
};

export const inkField = (fallback: string): LookField => ({
  key: "ink",
  label: "Label colour",
  control: "choice",
  choices: [
    { value: "text", label: "Text" },
    { value: "muted", label: "Quiet" },
    { value: "tone", label: "The block's colour" },
  ],
  default: fallback,
});
