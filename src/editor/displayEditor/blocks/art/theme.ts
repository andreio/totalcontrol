// The built-in themes, and a theme worked out into the colours the looks use.

import { RGB, darken, inkOn, lighten, luminance, mix, parseColour, snap } from "./colour";
import { stableText } from "./hash";
import { LookField, Theme, Tone } from "./types";

/**
 * Night stage: the default. Cold ink-blue ground, warm amber for what is
 * chosen, green for what is switched on. Condensed capitals, as on a pedal.
 */
export const THEME_STAGE: Theme = {
  name: "Night stage",
  surface: "#0c1222",
  raised: "#1d2840",
  text: "#f1f4fa",
  muted: "#8a96b0",
  accent: "#ffbe1a",
  positive: "#2fd67b",
  warning: "#ff8a1f",
  danger: "#ff4d5e",
  radius: 7,
  spacing: 2,
  typeface: "condensed",
  weight: 600,
  caps: true,
  depth: "raised",
  glow: true,
  backdrop: "dots",
};

/** Valve: the front panel of an amplifier. Warm black, cream lettering, a hot orange lamp, squarer corners. */
export const THEME_VALVE: Theme = {
  name: "Valve",
  surface: "#16120f",
  raised: "#2b241e",
  text: "#f6ead6",
  muted: "#a6978a",
  accent: "#ff6a2b",
  positive: "#b4dc3c",
  warning: "#ffc233",
  danger: "#ff3b3b",
  radius: 3,
  spacing: 2,
  typeface: "din",
  weight: 700,
  caps: true,
  depth: "raised",
  glow: true,
  backdrop: "plain",
};

/** Daylight: for a stage in the sun. Light ground, black lettering, flat bodies with hard edges, cobalt accent. */
export const THEME_DAYLIGHT: Theme = {
  name: "Daylight",
  surface: "#e6eaf0",
  raised: "#ffffff",
  text: "#0d131f",
  muted: "#5a6578",
  accent: "#1650e8",
  positive: "#0a9c55",
  warning: "#d06a00",
  danger: "#d9243a",
  radius: 10,
  spacing: 2,
  typeface: "grotesk",
  weight: 600,
  caps: false,
  depth: "flat",
  glow: false,
  backdrop: "plain",
};

export const THEMES: Theme[] = [THEME_STAGE, THEME_VALVE, THEME_DAYLIGHT];

export const DEFAULT_THEME: Theme = THEME_STAGE;

/** A theme with nothing missing, colours parsed and the derived ones worked out. */
export type Resolved = {
  name: string;
  surface: RGB;
  raised: RGB;
  text: RGB;
  muted: RGB;
  accent: RGB;
  positive: RGB;
  warning: RGB;
  danger: RGB;
  /** A light ground with dark text. */
  light: boolean;
  /** Thin separating lines on a raised body. */
  hairline: RGB;
  /** Wells: tracks, fields, an unlit lamp. */
  sunk: RGB;
  /** The shadow line under a raised body. */
  shadow: RGB;
  radius: number;
  spacing: number;
  typeface: string;
  weight: number;
  caps: boolean;
  depth: "flat" | "raised";
  glow: boolean;
  backdrop: "plain" | "dots" | "grid" | "fade";
};

const num = (v: unknown, fallback: number, min: number, max: number) =>
  typeof v === "number" && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback;

// Keyed by content, not by object: a theme is a JSON value and may be parsed afresh or changed in place.
const resolvedCache = new Map<string, Resolved>();

export function resolveTheme(theme: Theme | undefined | null): Resolved {
  const given = theme ?? DEFAULT_THEME;
  const key = stableText(given);
  const cached = resolvedCache.get(key);
  if (cached) return cached;
  const d = DEFAULT_THEME;
  const colour = (key: "surface" | "raised" | "text" | "muted" | "accent" | "positive" | "warning" | "danger") =>
    snap(parseColour(given[key], parseColour(d[key])));
  const surface = colour("surface");
  const raised = colour("raised");
  const text = colour("text");
  const light = luminance(surface) > 0.35;
  const resolved: Resolved = {
    name: given.name,
    surface,
    raised,
    text,
    muted: colour("muted"),
    accent: colour("accent"),
    positive: colour("positive"),
    warning: colour("warning"),
    danger: colour("danger"),
    light,
    hairline: mix(raised, text, light ? 0.16 : 0.14),
    sunk: light ? mix(surface, text, 0.1) : darken(surface, 0.38),
    shadow: light ? mix(surface, text, 0.22) : darken(surface, 0.62),
    radius: num(given.radius, d.radius ?? 7, 0, 40),
    spacing: Math.round(num(given.spacing, d.spacing ?? 2, 0, 8)),
    typeface: typeof given.typeface === "string" ? given.typeface : (d.typeface ?? "condensed"),
    weight: num(given.weight, d.weight ?? 600, 300, 900),
    caps: typeof given.caps === "boolean" ? given.caps : (d.caps ?? true),
    depth: given.depth === "flat" || given.depth === "raised" ? given.depth : (d.depth ?? "raised"),
    glow: typeof given.glow === "boolean" ? given.glow : (d.glow ?? true),
    backdrop:
      given.backdrop === "plain" || given.backdrop === "dots" || given.backdrop === "grid" || given.backdrop === "fade"
        ? given.backdrop
        : (d.backdrop ?? "plain"),
  };
  if (resolvedCache.size > 64) resolvedCache.clear();
  resolvedCache.set(key, resolved);
  return resolved;
}

/** The colour a tone stands for; neutral is the text colour. */
export function toneColour(t: Resolved, tone: Tone | undefined): RGB {
  switch (tone) {
    case "accent":
      return t.accent;
    case "positive":
      return t.positive;
    case "warning":
      return t.warning;
    case "danger":
      return t.danger;
    default:
      return t.text;
  }
}

/** Text on a body filled with a tone: the darkest or the lightest the theme has, whichever reads. */
export function inkOnTone(t: Resolved, ground: RGB): RGB {
  const dark = t.light ? t.text : darken(t.surface, 0.35);
  const bright = t.light ? t.raised : t.text;
  return inkOn(ground, dark, bright);
}

/** A step towards the viewer: lighter on a dark theme, darker on a light one. */
export function lift(t: Resolved, c: RGB, amount: number): RGB {
  return t.light ? darken(c, amount * 0.7) : lighten(c, amount);
}

export const TONE_CHOICES: { value: string; label: string }[] = [
  { value: "neutral", label: "Neutral" },
  { value: "accent", label: "Accent" },
  { value: "positive", label: "Positive" },
  { value: "warning", label: "Warning" },
  { value: "danger", label: "Danger" },
];

export const THEME_FIELDS: LookField[] = [
  { key: "name", label: "Name", control: "text", default: DEFAULT_THEME.name },
  { key: "surface", label: "Page", control: "colour", default: DEFAULT_THEME.surface, hint: "The ground behind the blocks." },
  { key: "raised", label: "Block body", control: "colour", default: DEFAULT_THEME.raised },
  { key: "text", label: "Text", control: "colour", default: DEFAULT_THEME.text },
  { key: "muted", label: "Quiet text", control: "colour", default: DEFAULT_THEME.muted, hint: "Captions, idle labels and unlit marks." },
  { key: "accent", label: "Accent", control: "colour", default: DEFAULT_THEME.accent, hint: "What is chosen or needs the eye." },
  { key: "positive", label: "Positive", control: "colour", default: DEFAULT_THEME.positive, hint: "Switched on, confirmed." },
  { key: "warning", label: "Warning", control: "colour", default: DEFAULT_THEME.warning },
  { key: "danger", label: "Danger", control: "colour", default: DEFAULT_THEME.danger },
  { key: "radius", label: "Corner radius", control: "number", default: DEFAULT_THEME.radius, min: 0, max: 24, step: 1 },
  {
    key: "spacing",
    label: "Margin",
    control: "number",
    default: DEFAULT_THEME.spacing,
    min: 0,
    max: 8,
    step: 1,
    hint: "What a block keeps free inside its box. Blocks that touch are twice this apart.",
  },
  {
    key: "typeface",
    label: "Typeface",
    control: "choice",
    default: DEFAULT_THEME.typeface,
    choices: [
      { value: "condensed", label: "Condensed (Avenir Next Condensed)" },
      { value: "din", label: "Engineering (DIN)" },
      { value: "grotesk", label: "Grotesk (Helvetica Neue)" },
      { value: "geometric", label: "Geometric (Avenir Next)" },
      { value: "system", label: "System" },
      { value: "rounded", label: "Rounded" },
      { value: "mono", label: "Monospaced" },
    ],
    hint: "For labels drawn into the art. Live labels use the project's own fonts.",
  },
  {
    key: "weight",
    label: "Weight",
    control: "choice",
    default: DEFAULT_THEME.weight,
    choices: [
      { value: 500, label: "Medium" },
      { value: 600, label: "Semibold" },
      { value: 700, label: "Bold" },
      { value: 800, label: "Heavy" },
    ],
  },
  { key: "caps", label: "Labels in capitals", control: "switch", default: DEFAULT_THEME.caps },
  {
    key: "depth",
    label: "Bodies",
    control: "choice",
    default: DEFAULT_THEME.depth,
    choices: [
      { value: "raised", label: "Raised (lit edge, shadow line)" },
      { value: "flat", label: "Flat" },
    ],
  },
  { key: "glow", label: "Lit states glow", control: "switch", default: DEFAULT_THEME.glow },
  {
    key: "backdrop",
    label: "Page pattern",
    control: "choice",
    default: DEFAULT_THEME.backdrop,
    choices: [
      { value: "plain", label: "Plain" },
      { value: "dots", label: "Dots" },
      { value: "grid", label: "Grid" },
      { value: "fade", label: "Fade" },
    ],
  },
];
