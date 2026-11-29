// Button: touched and released. A label, an icon, or both.

import { drawIcon } from "../icons";
import {
  Content,
  Job,
  KindDef,
  Skin,
  Variant,
  arrange,
  drawBody,
  iconOf,
  isStacked,
  labelStyle,
  named,
  skinOf,
  textSizeOf,
} from "../paint";
import { Box, drawText, measure } from "../text";
import { Ctx2D } from "../types";
import { alignField, iconField, iconSizeField, labelField, layoutField, liveField, radiusField, textSizeField, toneField, variantField } from "./fields";

const VARIANTS: [string, string][] = [
  ["filled", "Filled"],
  ["tonal", "Tonal"],
  ["outline", "Outline"],
  ["ghost", "Bare"],
];

export function variantOf(job: Job, fallback: Variant): Variant {
  const v = job.look.variant;
  return v === "filled" || v === "tonal" || v === "outline" || v === "ghost" ? v : fallback;
}

/** The room for icon and label inside a body: clear of the corners, a little air at the sides. */
export function contentArea(body: Box): Box {
  const side = body.w >= 80 ? 8 : body.w >= 48 ? 4 : 2;
  const edge = body.h >= 30 ? 3 : 1;
  return { x: body.x + side, y: body.y + edge, w: Math.max(0, body.w - 2 * side), h: Math.max(0, body.h - 2 * edge) };
}

type Plan = { skin: Skin; content: Content; icon: string | null; label: string; textSize: number };

function plan(ctx: Ctx2D, job: Job): Plan {
  const skin = skinOf(job.t, variantOf(job, "tonal"), job.tone, job);
  const area = contentArea(job.body);
  const icon = iconOf(job);
  const label = job.look.label ?? "";
  const live = !!job.look.labelLive;
  const hasLabel = live || label !== "";
  const stacked = !!icon && hasLabel && isStacked(job, area);
  const textSize = job.look.textSize
    ? textSizeOf(job, area.h)
    : stacked
      ? Math.max(10, Math.min(13, Math.round(job.body.h * 0.21)))
      : textSizeOf(job, job.body.h);
  const style = labelStyle(job, textSize, skin.ink);
  const labelWidth = live ? area.w : Math.min(area.w, measure(ctx, label, style));
  const content = arrange(job, area, icon, hasLabel, textSize, labelWidth, live && icon && !stacked ? "left" : undefined);
  return { skin, content, icon, label, textSize };
}

export const button: KindDef = {
  states: ["normal", "pressed", "disabled"],
  defaults: () => ({ label: "Button", variant: "tonal", tone: "neutral" }),
  fields: [
    labelField(),
    liveField,
    iconField,
    variantField(VARIANTS, "tonal"),
    toneField("neutral"),
    layoutField,
    alignField("center"),
    textSizeField,
    iconSizeField,
    radiusField,
  ],
  draw(ctx, job) {
    const p = plan(ctx, job);
    drawBody(ctx, job.t, job.body, job.r, p.skin, job.t.spacing);
    const dy = p.skin.sunk ? 1 : 0;
    if (p.content.icon && p.icon) {
      drawIcon(ctx, p.icon, p.content.icon.x, p.content.icon.y + dy, p.content.icon.size, p.skin.ink, { weight: job.t.weight });
    }
    if (p.content.label && p.label && !job.look.labelLive) {
      const box = { ...p.content.label, y: p.content.label.y + dy };
      drawText(ctx, p.label, box, { ...labelStyle(job, p.textSize, p.skin.ink), align: p.content.align });
    }
  },
  labels(ctx, job) {
    const p = plan(ctx, job);
    if (!p.content.label) return [];
    return [named("label", p.content.label, p.skin.ink, p.content.align, p.textSize)];
  },
};
