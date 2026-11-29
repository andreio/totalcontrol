// Stepper: minus, a value, plus.

import { RGB, mix } from "../colour";
import { drawIcon } from "../icons";
import { Job, KindDef, captionStyle, drawBody, fillRect, fillRound, fillRoundPart, labelStyle, named, skinOf, strokeRound, textSizeOf } from "../paint";
import { Box, drawText } from "../text";
import { lift, toneColour } from "../theme";
import { PartBox } from "../types";
import { labelField, liveField, radiusField, textSizeField, toneField, variantField } from "./fields";

const VARIANTS: [string, string][] = [
  ["split", "One body"],
  ["buttons", "Two buttons"],
  ["outline", "Outline"],
];

type Plan = { variant: string; minus: Box; plus: Box; value: Box; caption: Box | null; textSize: number; ink: RGB; signs: RGB };

function plan(job: Job): Plan {
  const { body, t } = job;
  const v = job.look.variant;
  const variant = v === "buttons" || v === "outline" ? v : "split";
  const side = Math.max(12, Math.min(body.h + 6, Math.round(body.w * 0.3)));
  const minus: Box = { x: body.x, y: body.y, w: side, h: body.h };
  const plus: Box = { x: body.x + body.w - side, y: body.y, w: side, h: body.h };
  const gap = variant === "buttons" ? 4 : 0;
  // Clear of the well's border and its corners.
  const clear = gap + 4 + (variant === "buttons" ? Math.round(job.r * 0.3) : 0);
  // A fixed value has no sides: value and caption take the width of the body.
  const sides = job.look.fixed ? 8 : side + clear;
  let value: Box = { x: body.x + sides, y: body.y + 3, w: Math.max(0, body.w - 2 * sides), h: body.h - 6 };
  let caption: Box | null = null;
  if (job.look.caption && body.h >= 38) {
    const top = body.y + (body.h >= 48 ? 6 : 4);
    caption = { x: value.x, y: top, w: value.w, h: 10 };
    value = { ...value, y: top + 11, h: Math.max(0, body.y + body.h - 3 - (top + 11)) };
  }
  const textSize = job.look.textSize ? textSizeOf(job, body.h) : caption ? Math.max(12, Math.min(24, value.h - 2)) : textSizeOf(job, body.h + 6);
  const off = mix(t.surface, t.muted, 0.5);
  return {
    variant,
    minus,
    plus,
    value,
    caption,
    textSize,
    ink: job.disabled ? off : t.text,
    signs: job.disabled ? off : job.tone === "neutral" ? t.text : t.light ? mix(toneColour(t, job.tone), t.text, 0.25) : toneColour(t, job.tone),
  };
}

export const stepper: KindDef = {
  states: ["normal", "pressed", "disabled"],
  defaults: () => ({ label: "120", labelLive: true, variant: "split", tone: "neutral" }),
  fields: [
    labelField("The value. While it can change this is only what the editor shows."),
    { ...liveField, default: true },
    { key: "caption", label: "Caption", control: "text", default: "", hint: "What the value is, in small letters above it." },
    variantField(VARIANTS, "split"),
    toneField("neutral", "Colour of minus and plus"),
    {
      key: "fixed",
      label: "Fixed value",
      control: "switch",
      default: false,
      hint: "Only shows the value: no minus and plus, and touching the sides shows nothing. Let it tell the firmware nothing, too.",
    },
    textSizeField,
    radiusField,
  ],
  draw(ctx, job) {
    const { t, body } = job;
    const p = plan(job);
    const flags = { pressed: false, lit: false, disabled: job.disabled };
    // A fixed value has no sides to press: its pressed look is its normal one.
    const fixed = !!job.look.fixed;
    // Pressed with a value presses that side only (0 minus, 1 plus); without one, both.
    const pressed = (i: number) => !fixed && job.pressed && (job.value === undefined || Math.round(job.value) === i);
    const sides: [Box, string, number][] = [
      [p.minus, "minus", 0],
      [p.plus, "plus", 1],
    ];
    if (p.variant === "buttons" && !fixed) {
      fillRound(ctx, { x: p.minus.x + p.minus.w + 4, y: body.y, w: Math.max(0, body.w - 2 * (p.minus.w + 4)), h: body.h }, job.r, t.sunk);
      strokeRound(ctx, { x: p.minus.x + p.minus.w + 4, y: body.y, w: Math.max(0, body.w - 2 * (p.minus.w + 4)), h: body.h }, job.r, mix(t.sunk, t.muted, 0.22), 1);
      for (const [box, , i] of sides) drawBody(ctx, t, box, job.r, skinOf(t, "tonal", "neutral", { ...flags, pressed: pressed(i) }), t.spacing);
    } else {
      const skin = skinOf(t, p.variant === "outline" ? "outline" : "tonal", "neutral", flags);
      drawBody(ctx, t, body, job.r, p.variant === "outline" && !job.disabled ? { ...skin, border: mix(t.surface, t.muted, 0.62) } : skin, t.spacing);
      const rule = p.variant === "outline" ? (skin.border ?? t.hairline) : t.hairline;
      for (const [box, , i] of sides) {
        if (pressed(i)) {
          fillRoundPart(ctx, body, job.r, box, p.variant === "outline" ? mix(t.surface, t.text, 0.16) : lift(t, t.raised, 0.18));
          if (p.variant === "outline") strokeRound(ctx, body, job.r, mix(t.surface, t.muted, 0.62), 2);
        }
      }
      const inset = p.variant === "outline" ? 2 : Math.round(body.h * 0.2);
      const thick = p.variant === "outline" ? 2 : 1;
      if (!fixed) fillRect(ctx, p.minus.x + p.minus.w - (thick === 2 ? 1 : 0), body.y + inset, thick, body.h - 2 * inset, job.disabled ? mix(t.surface, t.muted, 0.3) : p.variant === "outline" ? mix(t.surface, t.muted, 0.62) : rule);
      if (!fixed) fillRect(ctx, p.plus.x - (thick === 2 ? 1 : 0), body.y + inset, thick, body.h - 2 * inset, job.disabled ? mix(t.surface, t.muted, 0.3) : p.variant === "outline" ? mix(t.surface, t.muted, 0.62) : rule);
    }
    for (const [box, name, i] of fixed ? [] : sides) {
      const size = Math.max(12, Math.min(24, box.h - 8, box.w - 6));
      drawIcon(ctx, name, Math.round(box.x + (box.w - size) / 2), Math.round(box.y + (box.h - size) / 2) + (pressed(i) ? 1 : 0), size, p.signs, { weight: t.weight });
    }
    if (p.caption && job.look.caption) drawText(ctx, job.look.caption, p.caption, captionStyle(job, 10, job.disabled ? p.ink : t.muted, "center"));
    if (!job.look.labelLive && job.look.label) drawText(ctx, job.look.label, p.value, { ...labelStyle(job, p.textSize, p.ink), tracking: 0 });
  },
  labels(_ctx, job) {
    const p = plan(job);
    return [named("label", p.value, p.ink, "center", p.textSize)];
  },
  parts(_ctx, job) {
    const p = plan(job);
    return [
      { part: "minus", ...p.minus },
      { part: "plus", ...p.plus },
    ] as PartBox[];
  },
};
