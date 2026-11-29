// Banner: a short message across the page ("Saved", "No MIDI clock").

import { RGB, mix } from "../colour";
import { drawIcon, hasIcon } from "../icons";
import { Job, KindDef, Skin, drawBody, fillRound, labelStyle, named, skinOf, textSizeOf, tint } from "../paint";
import { Box, drawText, measure } from "../text";
import { toneColour } from "../theme";
import { Ctx2D } from "../types";
import { labelField, liveField, radiusField, textSizeField, toneField, variantField } from "./fields";

const VARIANTS: [string, string][] = [
  ["filled", "Filled"],
  ["tonal", "Tonal"],
  ["outline", "Outline"],
  ["strip", "Colour strip"],
];

type Plan = {
  variant: string;
  skin: Skin;
  ink: RGB;
  quiet: RGB;
  mark: RGB;
  iconName: string | null;
  icon: { x: number; y: number; size: number } | null;
  strip: Box | null;
  label: Box;
  detail: Box | null;
  textSize: number;
  colour: RGB;
};

/** The icon a banner gets from its colour when none is chosen; "none" leaves it out. */
function iconFor(job: Job): string | null {
  const asked = job.look.icon;
  if (asked === "none") return null;
  if (hasIcon(asked)) return asked;
  return job.tone === "positive" ? "check" : job.tone === "warning" || job.tone === "danger" ? "warning" : "info";
}

function plan(ctx: Ctx2D, job: Job): Plan {
  const { t, body } = job;
  const v = job.look.variant;
  const variant = v === "tonal" || v === "outline" || v === "strip" ? v : "filled";
  const colour = job.tone === "neutral" ? t.text : toneColour(t, job.tone);
  const flags = { pressed: false, lit: false, disabled: false };
  let skin: Skin;
  if (variant === "filled") skin = skinOf(t, "filled", job.tone, flags);
  else if (variant === "outline") skin = skinOf(t, "outline", job.tone, flags);
  else if (variant === "tonal") skin = { ...skinOf(t, "tonal", "neutral", flags), fill: job.tone === "neutral" ? t.raised : tint(t, colour, t.light ? 0.14 : 0.25) };
  else skin = skinOf(t, "tonal", "neutral", flags);
  const ink = variant === "filled" ? skin.ink : t.text;
  const quiet = variant === "filled" ? mix(skin.fill ?? colour, skin.ink, 0.7) : t.muted;
  const mark = variant === "filled" ? skin.ink : job.tone === "neutral" ? t.text : t.light ? mix(colour, t.text, 0.2) : colour;
  const pad = body.h >= 30 ? 10 : 6;
  let left = body.x + pad;
  let right = body.x + body.w - pad;
  let strip: Box | null = null;
  if (variant === "strip") {
    strip = { x: body.x + 5, y: body.y + 5, w: 4, h: Math.max(4, body.h - 10) };
    left = strip.x + strip.w + 8;
  }
  const iconName = iconFor(job);
  let icon: Plan["icon"] = null;
  if (iconName) {
    const size = Math.max(12, Math.min(24, body.h - 8));
    icon = { x: left, y: Math.round(body.y + (body.h - size) / 2), size };
    left += size + 8;
  }
  const textSize = textSizeOf(job, Math.min(body.h, 38));
  let detail: Box | null = null;
  if (job.look.detailLive || job.look.detail) {
    const room = right - left;
    const wanted = job.look.detailLive ? Math.round(room * 0.35) : measure(ctx, job.look.detail ?? "", labelStyle(job, textSize, quiet));
    const width = Math.min(Math.round(room * 0.5), wanted);
    detail = { x: right - width, y: body.y + 2, w: width, h: body.h - 4 };
    right -= width + 8;
  }
  return { variant, skin, ink, quiet, mark, iconName, icon, strip, label: { x: left, y: body.y + 2, w: Math.max(0, right - left), h: body.h - 4 }, detail, textSize, colour };
}

export const banner: KindDef = {
  states: ["normal"],
  defaults: () => ({ label: "Preset stored", variant: "tonal", tone: "positive" }),
  fields: [
    labelField("The message."),
    liveField,
    { key: "detail", label: "Second text", control: "text", default: "", hint: "At the right, in the quiet colour." },
    { key: "detailLive", label: "Second text can change", control: "switch", default: false },
    { key: "icon", label: "Icon", control: "icon", default: "", hint: "Empty: by the colour (info, check or warning). \"none\": no icon." },
    variantField(VARIANTS, "tonal"),
    toneField("positive"),
    textSizeField,
    radiusField,
  ],
  draw(ctx, job) {
    const { t, body } = job;
    const p = plan(ctx, job);
    drawBody(ctx, t, body, job.r, p.skin, t.spacing);
    if (p.strip) fillRound(ctx, p.strip, 2, p.colour);
    if (p.icon && p.iconName) drawIcon(ctx, p.iconName, p.icon.x, p.icon.y, p.icon.size, p.mark, { weight: t.weight });
    if (job.look.label && !job.look.labelLive) drawText(ctx, job.look.label, p.label, labelStyle(job, p.textSize, p.ink, job.look.align ?? "left"));
    if (p.detail && job.look.detail && !job.look.detailLive) drawText(ctx, job.look.detail, p.detail, { ...labelStyle(job, p.textSize, p.quiet, "right"), weight: Math.max(500, t.weight - 100) });
  },
  labels(ctx, job) {
    const p = plan(ctx, job);
    const out = [named("label", p.label, p.ink, job.look.align ?? "left", p.textSize)];
    if (p.detail) out.push(named("detail", p.detail, p.quiet, "right", p.textSize));
    return out;
  },
};
