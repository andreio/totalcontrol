// List row: a setting with its value, or an entry of a menu.

import { RGB, mix } from "../colour";
import { drawIcon } from "../icons";
import { Job, KindDef, drawBody, fillRect, fillRound, iconOf, labelStyle, named, skinOf, textSizeOf, tint, tintOn } from "../paint";
import { Box, drawText, measure } from "../text";
import { toneColour } from "../theme";
import { Ctx2D } from "../types";
import { iconField, labelField, liveField, radiusField, textSizeField, toneField, variantField } from "./fields";

const VARIANTS: [string, string][] = [
  ["plain", "Row with a line under it"],
  ["card", "Card"],
];

type Plan = {
  card: boolean;
  area: Box;
  icon: { x: number; y: number; size: number } | null;
  label: Box;
  detail: Box | null;
  chevron: { x: number; y: number; size: number } | null;
  textSize: number;
  ink: RGB;
  quiet: RGB;
  colour: RGB;
};

function plan(ctx: Ctx2D, job: Job): Plan {
  const { t } = job;
  const card = job.look.variant === "card";
  const area: Box = card ? job.body : { x: 0, y: 0, w: job.w, h: job.h };
  const pad = area.h >= 30 ? 10 : 6;
  let left = area.x + pad;
  let right = area.x + area.w - pad;
  let icon: Plan["icon"] = null;
  let chevron: Plan["chevron"] = null;
  if (iconOf(job)) {
    const size = Math.max(12, Math.min(24, area.h - 10));
    icon = { x: left, y: Math.round(area.y + (area.h - size) / 2), size };
    left += size + 8;
  }
  if (job.look.arrows !== false) {
    const size = area.h >= 36 ? 20 : 16;
    chevron = { x: right - size + 4, y: Math.round(area.y + (area.h - size) / 2), size };
    right -= size;
  }
  const textSize = textSizeOf(job, Math.min(area.h, 38));
  const off = mix(t.surface, t.muted, 0.5);
  const ink = job.disabled ? off : t.text;
  const quiet = job.disabled ? off : t.muted;
  let detail: Box | null = null;
  const hasDetail = !!job.look.detailLive || !!job.look.detail;
  if (hasDetail) {
    const room = right - left;
    const wanted = job.look.detailLive ? Math.round(room * 0.4) : measure(ctx, job.look.detail ?? "", labelStyle(job, textSize, quiet));
    const width = Math.min(Math.round(room * 0.5), wanted);
    detail = { x: right - width, y: area.y + 2, w: width, h: area.h - 4 };
    right -= width + 8;
  }
  return {
    card,
    area,
    icon,
    label: { x: left, y: area.y + 2, w: Math.max(0, right - left), h: area.h - 4 },
    detail,
    chevron,
    textSize,
    ink,
    quiet,
    colour: job.tone === "neutral" ? t.text : toneColour(t, job.tone),
  };
}

export const list: KindDef = {
  states: ["normal", "pressed", "on", "disabled"],
  defaults: () => ({ label: "Brightness", detail: "80 %", variant: "plain", tone: "accent" }),
  fields: [
    labelField(),
    liveField,
    { key: "detail", label: "Value", control: "text", default: "", hint: "At the right, in the quiet colour." },
    { key: "detailLive", label: "Value can change", control: "switch", default: false },
    iconField,
    { key: "arrows", label: "Chevron", control: "switch", default: true },
    variantField(VARIANTS, "plain"),
    toneField("accent", "Colour when chosen"),
    textSizeField,
    radiusField,
  ],
  draw(ctx, job) {
    const { t } = job;
    const p = plan(ctx, job);
    const lit = job.lit && !job.disabled;
    if (p.card) {
      let skin = skinOf(t, "tonal", "neutral", { pressed: job.pressed, lit: false, disabled: job.disabled });
      if (lit && !job.pressed) skin = { ...skin, fill: tint(t, p.colour, 0.12) };
      drawBody(ctx, t, p.area, job.r, skin, t.spacing);
    } else {
      if (job.pressed) fillRect(ctx, 0, 0, job.w, job.h, mix(t.surface, t.text, t.light ? 0.1 : 0.14));
      else if (lit) fillRect(ctx, 0, 0, job.w, job.h, tintOn(t, t.surface, p.colour, 0.16));
      fillRect(ctx, 0, job.h - 1, job.w, 1, mix(t.surface, t.muted, t.light ? 0.3 : 0.32));
    }
    if (lit) {
      const strip: Box = p.card ? { x: p.area.x + 3, y: p.area.y + 6, w: 3, h: p.area.h - 12 } : { x: 0, y: 0, w: 3, h: job.h - 1 };
      fillRound(ctx, strip, p.card ? 1.5 : 0, p.colour);
    }
    const name = iconOf(job);
    if (p.icon && name) drawIcon(ctx, name, p.icon.x, p.icon.y, p.icon.size, lit ? p.colour : p.quiet, { weight: t.weight });
    if (job.look.label && !job.look.labelLive) drawText(ctx, job.look.label, p.label, labelStyle(job, p.textSize, p.ink, "left"));
    if (p.detail && job.look.detail && !job.look.detailLive) drawText(ctx, job.look.detail, p.detail, { ...labelStyle(job, p.textSize, p.quiet, "right"), weight: Math.max(500, t.weight - 100) });
    if (p.chevron) drawIcon(ctx, "chevronRight", p.chevron.x, p.chevron.y, p.chevron.size, job.disabled ? p.quiet : mix(t.surface, t.muted, 0.8), { weight: t.weight });
  },
  labels(ctx, job) {
    const p = plan(ctx, job);
    const out = [named("label", p.label, p.ink, "left", p.textSize)];
    if (p.detail) out.push(named("detail", p.detail, p.quiet, "right", p.textSize));
    return out;
  },
};
