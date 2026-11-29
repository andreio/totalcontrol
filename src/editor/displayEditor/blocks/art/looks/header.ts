// Header: a bar across the page with a title and a few status fields the
// firmware fills (bank, tempo, connection).

import { RGB, mix } from "../colour";
import { drawIcon } from "../icons";
import { Job, KindDef, captionStyle, drawBody, fillRect, iconOf, labelStyle, named, skinOf, textSizeOf } from "../paint";
import { Box, drawText, measure } from "../text";
import { inkOnTone, toneColour } from "../theme";
import { Ctx2D } from "../types";
import { iconField, labelField, liveField, textSizeField, toneField, variantField } from "./fields";

const VARIANTS: [string, string][] = [
  ["bar", "Bar, edge to edge"],
  ["card", "Card"],
  ["plain", "Line only"],
  ["filled", "Coloured bar"],
];

type Field = { caption: string; value: string; captionBox: Box | null; valueBox: Box; rule: number | null };

type Plan = {
  variant: string;
  area: Box;
  ink: RGB;
  quiet: RGB;
  line: RGB;
  icon: { x: number; y: number; size: number } | null;
  title: Box | null;
  titleSize: number;
  fields: Field[];
  valueSize: number;
  captionSize: number;
};

/** "Tempo:120" is a caption with a fixed value; "Tempo" alone leaves the value to a live text. */
export function splitOption(text: string): [string, string] {
  const at = text.indexOf(":");
  return at < 0 ? [text.trim(), ""] : [text.slice(0, at).trim(), text.slice(at + 1).trim()];
}

function plan(ctx: Ctx2D, job: Job): Plan {
  const { t } = job;
  const v = job.look.variant;
  const variant = v === "card" || v === "plain" || v === "filled" ? v : "bar";
  const area: Box = variant === "card" ? job.body : { x: 0, y: 0, w: job.w, h: job.h };
  const fill = variant === "filled" ? (job.tone === "neutral" ? t.text : toneColour(t, job.tone)) : null;
  const ink = fill ? inkOnTone(t, fill) : t.text;
  const quiet = fill ? mix(fill, ink, 0.72) : t.muted;
  const line = fill ? mix(fill, ink, 0.25) : variant === "plain" ? mix(t.surface, t.muted, 0.45) : t.hairline;
  const pad = area.h >= 28 ? 8 : 5;
  const iconName = iconOf(job);
  let x = area.x + pad;
  let icon: Plan["icon"] = null;
  if (iconName) {
    const size = Math.max(12, Math.min(24, area.h - 8));
    icon = { x, y: Math.round(area.y + (area.h - size) / 2), size };
    x += size + 6;
  }
  const titleSize = textSizeOf(job, Math.min(area.h, 34));
  const options = (job.look.options ?? []).slice(0, 6);
  const hasTitle = !!job.look.labelLive || !!job.look.label;
  const right = area.x + area.w - pad;
  let titleWidth = 0;
  if (hasTitle) {
    const wanted = job.look.labelLive ? Math.round(area.w * 0.3) : measure(ctx, job.look.label ?? "", labelStyle(job, titleSize, ink));
    titleWidth = Math.min(wanted, options.length ? Math.round((right - x) * 0.5) : right - x);
  }
  // Text areas keep clear of the bar's edge lines.
  const title = hasTitle ? { x, y: area.y + 2, w: Math.max(0, options.length ? titleWidth : right - x), h: area.h - 4 } : null;
  const stacked = area.h >= 36;
  const captionSize = area.h >= 44 ? 11 : 10;
  const valueSize = job.look.textSize ? titleSize : stacked ? Math.max(12, Math.min(20, area.h - captionSize - 12)) : titleSize;
  const fields: Field[] = [];
  if (options.length) {
    const start = hasTitle || icon ? x + titleWidth + 10 : area.x;
    const each = Math.floor((area.x + area.w - start) / options.length);
    options.forEach((option, i) => {
      const [caption, value] = splitOption(option);
      const left = start + i * each;
      const inner: Box = { x: left + pad, y: area.y + 2, w: Math.max(0, each - 2 * pad), h: area.h - 4 };
      let captionBox: Box | null = null;
      let valueBox: Box = inner;
      if (caption && stacked) {
        const top = Math.round(area.y + (area.h - (captionSize + 3 + valueSize)) / 2);
        captionBox = { x: inner.x, y: top, w: inner.w, h: captionSize };
        valueBox = { x: inner.x, y: top + captionSize + 3, w: inner.w, h: valueSize };
      } else if (caption) {
        const width = Math.min(Math.round(inner.w * 0.55), measure(ctx, caption, captionStyle(job, captionSize, quiet)));
        captionBox = { x: inner.x, y: inner.y, w: width, h: inner.h };
        valueBox = { x: inner.x + width + 5, y: inner.y, w: Math.max(0, inner.w - width - 5), h: inner.h };
      }
      fields.push({ caption, value, captionBox, valueBox, rule: i > 0 || hasTitle || icon ? left : null });
    });
  }
  return { variant, area, ink, quiet, line, icon, title, titleSize, fields, valueSize, captionSize };
}

export const header: KindDef = {
  states: ["normal"],
  defaults: () => ({ label: "Total Control", variant: "bar", tone: "accent", options: ["Bank", "Tempo"] }),
  fields: [
    labelField("The title, at the left."),
    liveField,
    iconField,
    {
      key: "options",
      label: "Status fields",
      control: "texts",
      default: [],
      hint: "A caption each; its value is a live text. \"Tempo:120\" fixes the value instead.",
    },
    variantField(VARIANTS, "bar"),
    toneField("accent", "Colour of a coloured bar"),
    textSizeField,
  ],
  draw(ctx, job) {
    const { t } = job;
    const p = plan(ctx, job);
    if (p.variant === "card") drawBody(ctx, t, job.body, job.r, skinOf(t, "tonal", "neutral", { pressed: false, lit: false, disabled: false }), t.spacing);
    else if (p.variant === "bar") fillRect(ctx, 0, 0, job.w, job.h, t.raised);
    else if (p.variant === "filled") fillRect(ctx, 0, 0, job.w, job.h, job.tone === "neutral" ? t.text : toneColour(t, job.tone));
    if (p.variant === "bar" || p.variant === "plain") fillRect(ctx, 0, job.h - 1, job.w, 1, p.variant === "bar" ? t.shadow : p.line);
    if (p.variant === "bar" && t.depth === "raised") fillRect(ctx, 0, 0, job.w, 1, mix(t.raised, t.text, t.light ? 0 : 0.1));
    const iconName = iconOf(job);
    if (p.icon && iconName) {
      const colour = p.variant === "filled" || job.tone === "neutral" ? p.ink : toneColour(t, job.tone);
      drawIcon(ctx, iconName, p.icon.x, p.icon.y, p.icon.size, colour, { weight: t.weight });
    }
    if (p.title && job.look.label && !job.look.labelLive) drawText(ctx, job.look.label, p.title, labelStyle(job, p.titleSize, p.ink, "left"));
    for (const f of p.fields) {
      if (f.rule !== null) fillRect(ctx, f.rule, p.area.y + Math.round(p.area.h * 0.25), 1, Math.round(p.area.h * 0.5), p.line);
      if (f.captionBox && f.caption) drawText(ctx, f.caption, f.captionBox, captionStyle(job, p.captionSize, p.quiet, "left"));
      if (f.value) drawText(ctx, f.value, f.valueBox, labelStyle(job, p.valueSize, p.ink, "left"));
    }
  },
  labels(ctx, job) {
    const p = plan(ctx, job);
    const out = p.title ? [named("label", p.title, p.ink, "left", p.titleSize)] : [];
    p.fields.forEach((f, i) => out.push(named(`field${i}`, f.valueBox, p.ink, "left", p.valueSize)));
    return out;
  },
};
