// Tile: a body around a text the firmware fills (a preset name, a readout).
// The label area is one flat colour and, except in the "fill" style, the label
// keeps its colour in every state, so the live text needs no code of its own:
// the frame, strip or badge shows the state.

import { RGB, darken, mix } from "../colour";
import { drawIcon } from "../icons";
import { Job, KindDef, Skin, captionStyle, drawBody, fillRound, halo, iconOf, labelStyle, named, skinOf, textSizeOf, tint, tintOn } from "../paint";
import { Box, drawText, measure } from "../text";
import { inkOnTone, toneColour } from "../theme";
import { Ctx2D } from "../types";
import { alignField, iconField, inkField, labelField, liveField, radiusField, textSizeField, toneField, variantField } from "./fields";

const VARIANTS: [string, string][] = [
  ["plate", "Plate"],
  ["strip", "Colour strip"],
  ["badge", "Number badge"],
  ["outline", "Outline"],
  ["fill", "Lights up whole"],
];

type TileVariant = "plate" | "strip" | "badge" | "outline" | "fill";

function variantOf(job: Job): TileVariant {
  const v = job.look.variant;
  return v === "strip" || v === "badge" || v === "outline" || v === "fill" ? v : "plate";
}

type Plan = {
  variant: TileVariant;
  skin: Skin;
  colour: RGB;
  ink: RGB;
  label: Box;
  align: "left" | "center" | "right";
  textSize: number;
  caption: Box | null;
  captionSize: number;
  strip: Box | null;
  badge: Box | null;
  icon: { x: number; y: number; size: number } | null;
};

/**
 * The body as drawn: on a joined side it reaches past the box, so its corners and edge lines
 * are cut off and its fill meets the neighbour's body at the box edge. Labels and marks are
 * placed by the body itself, so a joined tile's label stays where it was.
 */
function drawnBody(job: Job): Box {
  const join = job.look.join;
  if (join !== "left" && join !== "right" && join !== "both") return job.body;
  const reach = job.t.spacing + job.r + 2;
  const left = join === "left" || join === "both" ? reach : 0;
  const right = join === "right" || join === "both" ? reach : 0;
  return { ...job.body, x: job.body.x - left, w: job.body.w + left + right };
}

function plan(ctx: Ctx2D, job: Job): Plan {
  const { t, body } = job;
  const variant = variantOf(job);
  const tone = job.tone;
  const colour = tone === "neutral" ? t.text : toneColour(t, tone);
  const flags = { pressed: job.pressed, lit: false, disabled: job.disabled };
  const lit = job.lit && !job.disabled;

  let skin: Skin;
  if (variant === "fill") {
    skin = skinOf(t, "tonal", "neutral", { ...flags, lit });
    if (lit) skin = skinOf(t, "tonal", tone, { ...flags, lit: true });
  } else if (variant === "outline") {
    skin = skinOf(t, "outline", "neutral", flags);
    if (lit) skin = { ...skin, border: colour, fill: tintOn(t, t.surface, colour, job.pressed ? 0.3 : 0.12), glow: colour };
    else if (!job.pressed && !job.disabled) skin = { ...skin, border: mix(t.surface, t.muted, 0.62) };
  } else {
    skin = skinOf(t, "tonal", "neutral", flags);
    if (lit && variant === "plate") {
      skin = { ...skin, fill: tint(t, colour, job.pressed ? 0.3 : 0.07), border: colour, glow: colour };
    } else if (lit) {
      // Strip and badge carry the state themselves; the frame makes it carry across a stage.
      skin = { ...skin, fill: tint(t, colour, job.pressed ? 0.3 : 0.1), border: colour, glow: colour };
    }
  }

  const asked = job.look.ink ?? "text";
  let ink: RGB = asked === "muted" ? t.muted : asked === "tone" && tone !== "neutral" ? (t.light ? mix(colour, t.text, 0.3) : colour) : t.text;
  if (variant === "fill" && lit) ink = inkOnTone(t, skin.fill ?? colour);
  if (job.disabled) ink = skin.ink;

  const side = variant === "badge" ? (body.h >= 30 ? 7 : 4) : body.h >= 30 ? 8 : 5;
  let left = body.x + side;
  const right = body.x + body.w - side;
  let strip: Box | null = null;
  let badge: Box | null = null;
  let icon: Plan["icon"] = null;

  if (variant === "strip") {
    const pad = body.h >= 30 ? 6 : 4;
    strip = { x: body.x + pad, y: body.y + pad, w: 4, h: Math.max(4, body.h - 2 * pad) };
    left = strip.x + strip.w + (body.h >= 30 ? 8 : 5);
  } else if (variant === "badge") {
    const pad = body.h >= 30 ? 5 : 3;
    const size = Math.max(8, body.h - 2 * pad);
    badge = { x: body.x + pad, y: body.y + pad, w: Math.min(size, Math.round(body.w * 0.4)), h: size };
    left = badge.x + badge.w + (body.h >= 30 ? 7 : 5);
  }
  const iconName = iconOf(job);
  if (iconName) {
    const size = Math.max(12, Math.min(24, body.h - 12));
    icon = { x: left, y: Math.round(body.y + (body.h - size) / 2), size };
    left += size + 6;
  }

  const captionText = variant === "badge" ? "" : (job.look.caption ?? "");
  let caption: Box | null = null;
  const captionSize = body.h >= 44 ? 11 : 10;
  // Clear of the frame a chosen tile gets, corners included.
  let labelBox: Box = { x: left, y: body.y + 3, w: Math.max(0, right - left), h: Math.max(0, body.h - 6) };
  let align = job.look.align ?? (strip || badge || icon ? "left" : "center");
  if (captionText) {
    if (body.h >= 36) {
      // Caption above the label.
      const captionHeight = captionSize;
      const top = body.y + (body.h >= 48 ? 6 : 4);
      caption = { x: left, y: top, w: labelBox.w, h: captionHeight };
      const labelTop = top + captionHeight + 1;
      labelBox = { x: left, y: labelTop, w: labelBox.w, h: Math.max(0, body.y + body.h - 3 - labelTop) };
      align = job.look.align ?? "left";
    } else {
      // Caption to the left of the label.
      const width = Math.min(Math.round(labelBox.w * 0.45), measure(ctx, captionText, captionStyle(job, captionSize, t.muted)));
      caption = { x: left, y: body.y + 2, w: width, h: body.h - 4 };
      labelBox = { ...labelBox, x: left + width + 6, w: Math.max(0, right - (left + width + 6)) };
      align = job.look.align ?? "right";
    }
  }
  const textSize = caption && body.h >= 36 && !job.look.textSize ? Math.max(11, Math.min(24, labelBox.h - 2)) : textSizeOf(job, body.h);
  return { variant, skin, colour, ink, label: labelBox, align, textSize, caption, captionSize, strip, badge, icon };
}

export const tile: KindDef = {
  states: ["normal", "pressed", "on", "onPressed", "disabled"],
  defaults: () => ({ label: "Preset", labelLive: true, variant: "plate", tone: "accent" }),
  fields: [
    labelField("While the label can change this is only what the editor shows."),
    liveField,
    variantField(VARIANTS, "plate"),
    toneField("accent", "Colour when chosen"),
    inkField("text"),
    { key: "caption", label: "Caption", control: "text", default: "", hint: "A small fixed text: what the value is, or the tile's number in a badge." },
    iconField,
    alignField("center"),
    {
      key: "join",
      label: "Joined at",
      control: "choice",
      choices: [
        { value: "none", label: "No side" },
        { value: "left", label: "Left" },
        { value: "right", label: "Right" },
        { value: "both", label: "Both" },
      ],
      default: "none",
      hint: "The body runs on to the edge of the box on that side, square, to meet the block beside it: two tiles that touch read as one.",
    },
    textSizeField,
    radiusField,
  ],
  draw(ctx, job) {
    const { t } = job;
    const p = plan(ctx, job);
    const lit = job.lit && !job.disabled;
    drawBody(ctx, t, drawnBody(job), job.r, p.skin, t.spacing);
    if (p.strip) {
      const radius = 2;
      if (lit) {
        if (t.glow) halo(ctx, p.strip, radius, p.colour, 3, 0.34);
        fillRound(ctx, p.strip, radius, p.colour);
      } else {
        // Unlit, the strip is a deep shade of its colour (on a light theme, a pale one).
        const idle = job.tone === "neutral" ? mix(t.raised, t.muted, 0.5) : t.light ? mix(t.raised, p.colour, 0.3) : mix(t.raised, darken(p.colour, 0.55), 0.8);
        fillRound(ctx, p.strip, radius, job.disabled ? mix(t.surface, t.muted, 0.3) : idle);
      }
    }
    if (p.badge) {
      const radius = Math.max(0, Math.min(job.r - 2, p.badge.h / 2));
      const fill = lit ? p.colour : job.disabled ? mix(t.surface, t.raised, 0.3) : t.light ? mix(t.raised, t.text, 0.1) : darken(t.surface, 0.25);
      fillRound(ctx, p.badge, radius, fill);
      const number = job.look.caption ?? "";
      if (number) {
        const size = Math.max(10, Math.min(20, Math.round(p.badge.h * 0.55)));
        const colour = lit ? inkOnTone(t, fill) : job.disabled ? p.skin.quiet : mix(t.muted, t.text, 0.3);
        drawText(ctx, number, { x: p.badge.x + 1, y: p.badge.y, w: p.badge.w - 2, h: p.badge.h }, { ...labelStyle(job, size, colour), tracking: 0 });
      }
    }
    if (p.icon) {
      const name = iconOf(job);
      if (name) drawIcon(ctx, name, p.icon.x, p.icon.y, p.icon.size, job.disabled ? p.skin.quiet : lit && p.variant !== "fill" ? p.colour : p.ink, { weight: t.weight });
    }
    if (p.caption && job.look.caption) {
      const colour = p.variant === "fill" && lit ? p.ink : job.disabled ? p.skin.quiet : t.muted;
      drawText(ctx, job.look.caption, p.caption, captionStyle(job, p.captionSize, colour, "left"));
    }
    const label = job.look.labelLive ? "" : (job.look.label ?? "");
    if (label) drawText(ctx, label, p.label, labelStyle(job, p.textSize, p.ink, p.align));
  },
  labels(ctx, job) {
    const p = plan(ctx, job);
    return [named("label", p.label, p.ink, p.align, p.textSize)];
  },
};
