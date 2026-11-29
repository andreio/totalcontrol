// Toggle: stays on until touched again (or until the firmware says otherwise).
// Off is quiet; on is a filled, glowing area in the block's colour, because
// that is what still reads from two metres away.

import { RGB, darken, mix } from "../colour";
import { drawIcon } from "../icons";
import {
  Content,
  Job,
  KindDef,
  Skin,
  arrange,
  drawBody,
  drawLamp,
  fillCircle,
  fillRound,
  halo,
  iconOf,
  isStacked,
  labelStyle,
  named,
  skinOf,
  strokeRound,
  textSizeOf,
  tint,
  tintOn,
} from "../paint";
import { Box, drawText, measure } from "../text";
import { inkOnTone, toneColour } from "../theme";
import { Ctx2D } from "../types";
import { contentArea } from "./button";
import { iconField, iconSizeField, labelField, layoutField, liveField, radiusField, textSizeField, toneField, variantField } from "./fields";

const VARIANTS: [string, string][] = [
  ["fill", "Lights up whole"],
  ["bar", "Light bar"],
  ["lamp", "Lamp"],
  ["outline", "Outline"],
  ["switch", "Switch"],
];

type ToggleVariant = "fill" | "bar" | "lamp" | "outline" | "switch";

function variantOf(job: Job): ToggleVariant {
  const v = job.look.variant;
  return v === "bar" || v === "lamp" || v === "outline" || v === "switch" ? v : "fill";
}

type Plan = {
  variant: ToggleVariant;
  skin: Skin;
  colour: RGB;
  /** Where icon and label go. */
  content: Content;
  icon: string | null;
  label: string;
  textSize: number;
  ink: RGB;
  /** The light bar, lamp or switch. */
  mark: Box | null;
};

/** Label colour of an idle toggle: quieter than text, still easy to read. */
const idleInk = (job: Job) => mix(job.t.muted, job.t.text, 0.35);

function plan(ctx: Ctx2D, job: Job): Plan {
  const { t, body } = job;
  const variant = variantOf(job);
  const tone = job.tone;
  const colour = tone === "neutral" ? t.text : toneColour(t, tone);
  const icon = iconOf(job);
  const label = job.look.label ?? "";
  const live = !!job.look.labelLive;
  const hasLabel = live || label !== "";
  const flags = { pressed: job.pressed, lit: false, disabled: job.disabled };

  let skin: Skin;
  let ink: RGB;
  let area = contentArea(body);
  let mark: Box | null = null;

  if (variant === "fill") {
    skin = job.lit ? skinOf(t, "tonal", tone, { ...flags, lit: true }) : skinOf(t, "tonal", job.pressed ? tone : "neutral", flags);
    ink = job.lit || job.disabled ? skin.ink : job.pressed ? skin.ink : idleInk(job);
  } else if (variant === "bar") {
    skin = skinOf(t, "tonal", "neutral", flags);
    if (job.lit && !job.disabled && !job.pressed) skin = { ...skin, fill: tint(t, colour, 0.1) };
    ink = job.disabled ? skin.ink : job.lit ? t.text : idleInk(job);
    const barHeight = body.h >= 36 ? 4 : 3;
    const barWidth = Math.max(12, Math.round(body.w * 0.4));
    const top = body.y + (body.h >= 44 ? 7 : body.h >= 30 ? 5 : 3);
    mark = { x: Math.round(body.x + (body.w - barWidth) / 2), y: top, w: barWidth, h: barHeight };
    // The label starts below the bar's glow, so a live label lies on one flat colour.
    const below = top + barHeight + (t.glow && body.h >= 30 ? 3 : 1);
    area = { ...area, y: below, h: Math.max(0, body.y + body.h - 2 - below) };
  } else if (variant === "outline") {
    skin = skinOf(t, "outline", job.lit || job.pressed ? tone : "neutral", flags);
    if (job.lit && !job.disabled) {
      skin = { ...skin, fill: tintOn(t, t.surface, colour, job.pressed ? 0.4 : 0.2), border: colour, glow: job.pressed ? null : colour };
    } else if (!job.pressed && !job.disabled) {
      skin = { ...skin, border: mix(t.surface, t.muted, 0.62) };
    }
    ink = job.disabled ? skin.ink : job.lit ? (t.light ? mix(colour, t.text, 0.3) : mix(colour, t.text, 0.1)) : idleInk(job);
  } else {
    // Lamp and switch sit straight on the page; pressing shows a faint body.
    skin = skinOf(t, "ghost", "neutral", flags);
    ink = job.disabled ? skin.ink : job.lit ? t.text : idleInk(job);
    if (variant === "lamp") {
      const wide = hasLabel && body.w >= body.h * 2.2;
      if (wide) {
        const d = even(Math.min(body.h - 8, 40));
        mark = { x: body.x + 6, y: Math.round(body.y + (body.h - d) / 2), w: d, h: d };
        area = { x: mark.x + d + 8, y: body.y + 2, w: Math.max(0, body.x + body.w - 6 - (mark.x + d + 8)), h: body.h - 4 };
      } else if (hasLabel) {
        const line = body.h >= 44 ? 11 : 10;
        const d = even(Math.max(8, Math.min(body.w - 8, body.h - line - 9, 40)));
        const top = Math.round(body.y + (body.h - (d + 4 + line)) / 2);
        mark = { x: Math.round(body.x + (body.w - d) / 2), y: top, w: d, h: d };
        area = { x: body.x + 2, y: top + d + 4, w: body.w - 4, h: line };
      } else {
        const d = even(Math.max(8, Math.min(body.w - 8, body.h - 8, 44)));
        mark = { x: Math.round(body.x + (body.w - d) / 2), y: Math.round(body.y + (body.h - d) / 2), w: d, h: d };
        area = { ...area, w: 0, h: 0 };
      }
    } else {
      const trackHeight = even(Math.max(12, Math.min(28, Math.round(body.h * 0.5))));
      const trackWidth = Math.round(trackHeight * 1.75);
      const x = hasLabel || icon ? body.x + body.w - 6 - trackWidth : Math.round(body.x + (body.w - trackWidth) / 2);
      mark = { x, y: Math.round(body.y + (body.h - trackHeight) / 2), w: trackWidth, h: trackHeight };
      area = { x: body.x + 6, y: body.y + 2, w: Math.max(0, x - 8 - (body.x + 6)), h: body.h - 4 };
    }
  }

  const stacked = !!icon && hasLabel && variant !== "lamp" && variant !== "switch" && isStacked(job, area);
  const small = variant === "lamp" && !(hasLabel && body.w >= body.h * 2.2);
  const textSize = job.look.textSize
    ? textSizeOf(job, area.h)
    : small
      ? area.h
      : stacked
        ? Math.max(10, Math.min(13, Math.round(body.h * 0.21)))
        : textSizeOf(job, variant === "bar" ? area.h + 6 : body.h);
  const style = labelStyle(job, textSize, ink);
  const sideways = variant === "switch" || (variant === "lamp" && !small);
  const labelWidth = live ? area.w : Math.min(area.w, measure(ctx, label, style));
  const iconShown = variant === "switch" && area.w < 24 ? null : icon;
  const content =
    variant === "lamp"
      ? { icon: null, label: hasLabel ? area : null, align: sideways ? ("left" as const) : ("center" as const), stacked: false }
      : arrange(job, area, iconShown, hasLabel, textSize, labelWidth, sideways || (live && icon && !stacked) ? "left" : undefined);
  return { variant, skin, colour, content, icon: iconShown, label, textSize, ink, mark };
}

const even = (v: number) => Math.max(2, Math.floor(v / 2) * 2);

export const toggle: KindDef = {
  states: ["normal", "pressed", "on", "onPressed", "disabled"],
  defaults: () => ({ label: "Toggle", variant: "fill", tone: "positive" }),
  fields: [
    labelField(),
    liveField,
    iconField,
    variantField(VARIANTS, "fill"),
    toneField("positive", "Colour when on"),
    layoutField,
    textSizeField,
    iconSizeField,
    radiusField,
  ],
  draw(ctx, job) {
    const { t, body } = job;
    const p = plan(ctx, job);
    drawBody(ctx, t, body, job.r, p.skin, t.spacing);
    const lit = job.lit && !job.disabled;
    if (p.mark && p.variant === "bar") {
      const m = p.mark;
      const radius = m.h / 2;
      if (lit) {
        if (t.glow) halo(ctx, m, radius, p.colour, 3, 0.36);
        fillRound(ctx, m, radius, job.pressed ? mix(p.colour, t.raised, 0.25) : p.colour);
      } else {
        fillRound(ctx, m, radius, job.disabled ? mix(t.surface, t.raised, 0.2) : t.light ? mix(t.raised, t.text, 0.16) : darken(t.surface, 0.3));
      }
    } else if (p.mark && p.variant === "lamp") {
      const m = p.mark;
      const reach = Math.max(0, Math.min(4, m.x, m.y, job.w - (m.x + m.w), job.h - (m.y + m.h)));
      drawLamp(ctx, t, m.x + m.w / 2, m.y + m.h / 2, m.w / 2, job.pressed ? mix(p.colour, t.surface, 0.3) : p.colour, lit, reach, job.disabled);
    } else if (p.mark && p.variant === "switch") {
      const m = p.mark;
      const radius = m.h / 2;
      const knob = radius - 3;
      if (lit) {
        const track = job.pressed ? mix(p.colour, t.surface, 0.25) : p.colour;
        if (t.glow && !job.pressed) halo(ctx, m, radius, p.colour, Math.min(3, m.y, job.h - m.y - m.h), 0.36);
        fillRound(ctx, m, radius, track);
        fillCircle(ctx, m.x + m.w - radius, m.y + radius, knob, inkOnTone(t, track));
      } else {
        fillRound(ctx, m, radius, t.light ? mix(t.surface, t.text, 0.16) : darken(t.surface, 0.3));
        strokeRound(ctx, m, radius, mix(t.surface, t.muted, job.disabled ? 0.25 : 0.55), 1);
        fillCircle(ctx, m.x + radius, m.y + radius, knob, job.disabled ? mix(t.surface, t.muted, 0.4) : mix(t.muted, t.text, 0.3));
      }
    }
    const dy = p.skin.sunk && p.variant !== "lamp" && p.variant !== "switch" ? 1 : 0;
    if (p.content.icon && p.icon) {
      drawIcon(ctx, p.icon, p.content.icon.x, p.content.icon.y + dy, p.content.icon.size, p.ink, { weight: t.weight });
    }
    if (p.content.label && p.label && !job.look.labelLive) {
      const box = { ...p.content.label, y: p.content.label.y + dy };
      drawText(ctx, p.label, box, { ...labelStyle(job, p.textSize, p.ink), align: p.content.align });
    }
  },
  labels(ctx, job) {
    const p = plan(ctx, job);
    if (!p.content.label) return [];
    return [named("label", p.content.label, p.ink, p.content.align, p.textSize)];
  },
};
