// Field: a text or number the user types on a keyboard page. The value is a
// live text; the art is the well it sits in.

import { RGB, mix } from "../colour";
import { drawIcon } from "../icons";
import { Job, KindDef, captionStyle, fillRect, fillRound, halo, iconOf, labelStyle, named, strokeRound, textSizeOf, tintOn } from "../paint";
import { Box, drawText, measure } from "../text";
import { toneColour } from "../theme";
import { Ctx2D } from "../types";
import { alignField, iconField, labelField, liveField, radiusField, textSizeField, toneField, variantField } from "./fields";

const VARIANTS: [string, string][] = [
  ["well", "Well"],
  ["outline", "Outline"],
  ["underline", "Underline"],
];

type Plan = {
  variant: string;
  value: Box;
  caption: Box | null;
  icon: { x: number; y: number; size: number } | null;
  textSize: number;
  ink: RGB;
  colour: RGB;
  align: "left" | "center" | "right";
};

function plan(ctx: Ctx2D, job: Job): Plan {
  const { t, body } = job;
  const v = job.look.variant;
  const variant = v === "outline" || v === "underline" ? v : "well";
  const pad = variant === "underline" ? 2 : body.h >= 30 ? 9 : 5;
  let left = body.x + pad;
  let right = body.x + body.w - pad;
  let icon: Plan["icon"] = null;
  if (iconOf(job)) {
    const size = Math.max(12, Math.min(20, body.h - 10));
    icon = { x: right - size, y: Math.round(body.y + (body.h - size) / 2), size };
    right -= size + 6;
  }
  let caption: Box | null = null;
  let value: Box = { x: left, y: body.y + 2, w: Math.max(0, right - left), h: body.h - 4 };
  let align = job.look.align ?? "left";
  const text = job.look.caption ?? "";
  if (text && body.h >= 40) {
    const top = body.y + (body.h >= 50 ? 7 : 5);
    caption = { x: left, y: top, w: value.w, h: 10 };
    value = { x: left, y: top + 11, w: value.w, h: Math.max(0, body.y + body.h - 4 - (top + 11)) };
  } else if (text) {
    const width = Math.min(Math.round(value.w * 0.45), measure(ctx, text, captionStyle(job, 10, t.muted)));
    caption = { x: left, y: body.y + 2, w: width, h: body.h - 4 };
    left += width + 8;
    value = { ...value, x: left, w: Math.max(0, right - left) };
    align = job.look.align ?? "right";
  }
  const textSize = job.look.textSize ? textSizeOf(job, body.h) : caption && body.h >= 40 ? Math.max(12, Math.min(24, value.h - 2)) : textSizeOf(job, body.h);
  return {
    variant,
    value,
    caption,
    icon,
    textSize,
    ink: job.disabled ? mix(t.surface, t.muted, 0.5) : t.text,
    colour: job.tone === "neutral" ? t.text : toneColour(t, job.tone),
    align,
  };
}

export const field: KindDef = {
  states: ["normal", "pressed", "disabled"],
  defaults: () => ({ label: "Preset name", labelLive: true, caption: "Name", icon: "edit", variant: "well", tone: "accent" }),
  fields: [
    labelField("The value. While it can change this is only what the editor shows."),
    { ...liveField, default: true },
    { key: "caption", label: "Caption", control: "text", default: "", hint: "What the field holds." },
    iconField,
    variantField(VARIANTS, "well"),
    toneField("accent", "Colour while it is being edited"),
    alignField("left"),
    textSizeField,
    radiusField,
  ],
  draw(ctx, job) {
    const { t, body } = job;
    const p = plan(ctx, job);
    const active = job.pressed && !job.disabled;
    const rim = job.disabled ? mix(t.surface, t.muted, 0.25) : mix(t.sunk, t.muted, t.light ? 0.4 : 0.36);
    if (p.variant === "well") {
      if (active && t.glow) halo(ctx, body, job.r, p.colour, t.spacing, 0.4);
      fillRound(ctx, body, job.r, job.disabled ? mix(t.surface, t.sunk, 0.5) : active ? tintOn(t, t.sunk, p.colour, 0.1) : t.sunk);
      strokeRound(ctx, body, job.r, active ? p.colour : rim, active ? 2 : 1);
    } else if (p.variant === "outline") {
      if (active && t.glow) halo(ctx, body, job.r, p.colour, t.spacing, 0.4);
      if (active) fillRound(ctx, body, job.r, tintOn(t, t.surface, p.colour, 0.12));
      strokeRound(ctx, body, job.r, active ? p.colour : job.disabled ? rim : mix(t.surface, t.muted, 0.62), 2);
    } else {
      fillRect(ctx, body.x, body.y + body.h - 2, body.w, 2, active ? p.colour : job.disabled ? rim : mix(t.surface, t.muted, 0.62));
    }
    const name = iconOf(job);
    if (p.icon && name) drawIcon(ctx, name, p.icon.x, p.icon.y, p.icon.size, job.disabled ? p.ink : active ? p.colour : t.muted, { weight: t.weight });
    if (p.caption && job.look.caption) drawText(ctx, job.look.caption, p.caption, captionStyle(job, 10, job.disabled ? p.ink : active && job.tone !== "neutral" && !t.light ? p.colour : t.muted, "left"));
    if (job.look.label && !job.look.labelLive) drawText(ctx, job.look.label, p.value, labelStyle(job, p.textSize, p.ink, p.align));
  },
  labels(ctx, job) {
    const p = plan(ctx, job);
    return [named("label", p.value, p.ink, p.align, p.textSize)];
  },
};
