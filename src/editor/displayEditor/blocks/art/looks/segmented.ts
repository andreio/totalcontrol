// Segmented control: one of a few choices, side by side.

import { RGB, darken, mix } from "../colour";
import { drawIcon, hasIcon } from "../icons";
import { Job, KindDef, drawBody, fillRect, fillRound, halo, labelStyle, skinOf, strokeRound, textSizeOf, tintOn } from "../paint";
import { Box, drawText, fitText } from "../text";
import { inkOnTone, toneColour } from "../theme";
import { Ctx2D, PartBox } from "../types";
import { radiusField, textSizeField, toneField, variantField } from "./fields";

const VARIANTS: [string, string][] = [
  ["filled", "Chosen one filled"],
  ["tonal", "Chosen one raised"],
  ["outline", "Outline"],
  ["underline", "Underline"],
];

type Plan = { variant: string; options: string[]; segments: Box[]; chosen: (i: number) => boolean; colour: RGB; textSize: number };

function plan(ctx: Ctx2D, job: Job): Plan {
  const { body, t } = job;
  const v = job.look.variant;
  const variant = v === "tonal" || v === "outline" || v === "underline" ? v : "filled";
  const options = (job.look.options?.length ? job.look.options : ["One", "Two", "Three"]).slice(0, 8);
  const pad = variant === "underline" ? 0 : variant === "outline" ? 0 : body.h >= 30 ? 3 : 2;
  const inner: Box = { x: body.x + pad, y: body.y + pad, w: body.w - 2 * pad, h: body.h - 2 * pad };
  const segments = options.map((_, i) => {
    const x0 = inner.x + Math.round((i * inner.w) / options.length);
    const x1 = inner.x + Math.round(((i + 1) * inner.w) / options.length);
    return { x: x0, y: inner.y, w: x1 - x0, h: inner.h };
  });
  const value = Math.round(job.value ?? 0);
  const chosen = (i: number) => !job.disabled && (job.lit || i === value);
  const colour = job.tone === "neutral" ? t.text : toneColour(t, job.tone);
  // One size for all segments: the largest at which the longest still fits.
  let textSize = textSizeOf(job, body.h);
  for (let i = 0; i < options.length; i++) {
    if (iconName(options[i])) continue;
    textSize = Math.min(textSize, fitText(ctx, options[i], labelStyle(job, textSize, t.text), segments[i].w - 8).size);
  }
  return { variant, options, segments, chosen, colour, textSize };
}

/** An option written "icon:play" shows that icon instead of text. */
function iconName(option: string): string | null {
  const m = /^icon:\s*(\w+)$/.exec(option.trim());
  return m && hasIcon(m[1]) ? m[1] : null;
}

export const segmented: KindDef = {
  states: ["normal", "on", "disabled"],
  defaults: () => ({ variant: "filled", tone: "accent", options: ["Clean", "Drive", "Lead"] }),
  fields: [
    { key: "options", label: "Choices", control: "texts", default: ["Clean", "Drive", "Lead"], hint: "\"icon:play\" shows an icon instead of a text." },
    variantField(VARIANTS, "filled"),
    toneField("accent", "Colour of the chosen one"),
    textSizeField,
    radiusField,
  ],
  draw(ctx, job) {
    const { t, body } = job;
    const p = plan(ctx, job);
    const quiet = job.disabled ? mix(t.surface, t.muted, 0.5) : mix(t.muted, t.text, 0.25);
    const pillRadius = Math.max(0, job.r - (body.h >= 30 ? 3 : 2));
    if (p.variant === "filled" || p.variant === "tonal") {
      // A sunk track the chosen segment stands on.
      fillRound(ctx, body, job.r, t.sunk);
      strokeRound(ctx, body, job.r, mix(t.sunk, t.muted, t.light ? 0.25 : 0.22), 1);
    } else if (p.variant === "outline") {
      strokeRound(ctx, body, job.r, mix(t.surface, t.muted, job.disabled ? 0.35 : 0.62), 2);
    } else {
      fillRect(ctx, body.x, body.y + body.h - 2, body.w, 2, mix(t.surface, t.muted, 0.35));
    }
    p.segments.forEach((s, i) => {
      const on = p.chosen(i);
      let ink = quiet;
      if (on && p.variant === "filled") {
        if (t.glow) halo(ctx, s, pillRadius, p.colour, 2, 0.3);
        fillRound(ctx, s, pillRadius, p.colour);
        ink = inkOnTone(t, p.colour);
      } else if (on && p.variant === "tonal") {
        drawBody(ctx, t, s, pillRadius, { ...skinOf(t, "tonal", "neutral", { pressed: false, lit: false, disabled: false }), fill: t.light ? t.raised : mix(t.raised, t.text, 0.1) }, 1);
        ink = job.tone === "neutral" ? t.text : t.light ? mix(p.colour, t.text, 0.3) : p.colour;
      } else if (on && p.variant === "outline") {
        ctx.save();
        // The tint follows the outline's corners at the two ends.
        ctx.beginPath();
        ctx.rect(s.x, s.y, s.w, s.h);
        ctx.clip();
        fillRound(ctx, body, job.r, tintOn(t, t.surface, p.colour, 0.3));
        strokeRound(ctx, body, job.r, p.colour, 2);
        ctx.restore();
        fillRect(ctx, s.x, s.y, i > 0 ? 2 : 0, s.h, p.colour);
        fillRect(ctx, s.x + s.w - 2, s.y, i < p.segments.length - 1 ? 2 : 0, s.h, p.colour);
        ink = t.light ? mix(p.colour, t.text, 0.3) : mix(p.colour, t.text, 0.1);
      } else if (on) {
        fillRect(ctx, s.x + 2, body.y + body.h - 3, s.w - 4, 3, p.colour);
        ink = t.text;
      }
      if (p.variant === "outline" && i > 0 && !on && !p.chosen(i - 1)) {
        fillRect(ctx, s.x - 1, s.y + 2, 2, s.h - 4, mix(t.surface, t.muted, job.disabled ? 0.25 : 0.4));
      } else if ((p.variant === "filled" || p.variant === "tonal") && i > 0 && !on && !p.chosen(i - 1)) {
        fillRect(ctx, s.x, s.y + Math.round(s.h * 0.25), 1, Math.round(s.h * 0.5), t.light ? mix(t.sunk, t.text, 0.14) : darken(mix(t.sunk, t.muted, 0.3), 0));
      }
      const name = iconName(p.options[i]);
      const area: Box = p.variant === "underline" ? { ...s, h: s.h - 3 } : s;
      if (name) {
        const size = Math.max(12, Math.min(24, area.h - 6, area.w - 6));
        drawIcon(ctx, name, Math.round(area.x + (area.w - size) / 2), Math.round(area.y + (area.h - size) / 2), size, ink, { weight: t.weight });
      } else {
        drawText(ctx, p.options[i], { x: area.x + 4, y: area.y, w: area.w - 8, h: area.h }, { ...labelStyle(job, p.textSize, ink), minSize: p.textSize });
      }
    });
  },
  labels: () => [],
  parts(ctx, job) {
    return plan(ctx, job).segments.map((s, i): PartBox => ({ part: `segment${i}`, ...s }));
  },
};
