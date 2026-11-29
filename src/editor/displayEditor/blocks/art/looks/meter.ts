// Meter: a level the firmware sets. A bar, a ladder of segments, or an arc.
// Drawn at value 0 and at value 1 the bar gives the two pictures a progress
// bar component reveals between (its filled end is a straight cut for that).

import { RGB, css, mix } from "../colour";
import { Job, KindDef, captionStyle, fillRect, fillRound, fillRoundPart, labelStyle, named, strokeRound, textSizeOf } from "../paint";
import { Box, drawText, measure } from "../text";
import { Resolved, toneColour } from "../theme";
import { Ctx2D } from "../types";
import { radiusField, textSizeField, toneField, variantField } from "./fields";
import { isUpright, laidFlat, turn } from "./upright";

const VARIANTS: [string, string][] = [
  ["bar", "Bar"],
  ["segments", "Segments"],
  ["arc", "Arc"],
];

type Plan = {
  variant: string;
  track: Box;
  caption: Box | null;
  readout: Box | null;
  textSize: number;
  fraction: number;
  count: number;
  /** Arc only. */
  cx: number;
  cy: number;
  radius: number;
  thickness: number;
};

const SWEEP_FROM = (150 * Math.PI) / 180;
const SWEEP = (240 * Math.PI) / 180;

function plan(ctx: Ctx2D, job: Job, flat: boolean): Plan {
  const { body } = job;
  const v = job.look.variant;
  const variant = v === "segments" || v === "arc" ? v : "bar";
  const fraction = Math.max(0, Math.min(1, job.value ?? 0));
  const textSize = textSizeOf(job, Math.min(body.h, 34));
  if (variant === "arc") {
    const thickness = Math.max(4, Math.min(12, Math.round(Math.min(body.w, body.h) * 0.11)));
    const radius = Math.max(4, Math.floor(Math.min(body.w / 2, body.h / 1.5) - thickness / 2 - 1));
    const cx = body.x + body.w / 2;
    const cy = Math.round(body.y + (body.h - radius * 1.5 - thickness) / 2 + radius + thickness / 2);
    const inner = Math.max(0, radius - thickness / 2 - 4);
    const size = job.look.textSize ? textSize : Math.max(11, Math.min(30, Math.round(inner * 0.62)));
    const half = Math.round(inner * 0.86);
    const readout: Box = { x: Math.round(cx - half), y: Math.round(cy - size * 0.6), w: 2 * half, h: Math.round(size * 1.2) };
    const captionBox: Box = { x: Math.round(cx - half), y: Math.round(cy + radius * 0.5 - 6), w: 2 * half, h: 10 };
    return { variant, track: body, caption: job.look.caption ? captionBox : null, readout, textSize: size, fraction, count: 0, cx, cy, radius, thickness };
  }
  let left = body.x;
  let right = body.x + body.w;
  let caption: Box | null = null;
  let readout: Box | null = null;
  if (flat && job.look.caption) {
    const width = Math.min(Math.round(body.w * 0.3), measure(ctx, job.look.caption, captionStyle(job, 10, job.t.muted)));
    caption = { x: left + 2, y: body.y, w: width, h: body.h };
    left += width + 8;
  }
  if (flat && job.look.readout) {
    const width = Math.min(Math.round(body.w * 0.3), body.h >= 36 ? 46 : 38);
    readout = { x: right - width, y: body.y, w: width, h: body.h };
    right -= width + 6;
  }
  const thickness = body.h <= 18 ? body.h : Math.max(8, Math.min(28, Math.round(body.h * 0.46)));
  const track: Box = { x: left, y: Math.round(body.y + (body.h - thickness) / 2), w: Math.max(0, right - left), h: thickness };
  const auto = Math.max(4, Math.min(32, Math.floor(track.w / (thickness >= 14 ? 9 : 7))));
  const count = job.look.count ? Math.max(2, Math.min(48, Math.round(job.look.count))) : auto;
  return { variant, track, caption, readout, textSize, fraction, count, cx: 0, cy: 0, radius: 0, thickness };
}

/** The colour a position along the meter has: the tone, or the warning and danger colours near the top. */
function zoneColour(t: Resolved, job: Job, position: number): RGB {
  const base = job.tone === "neutral" ? t.text : toneColour(t, job.tone);
  if (!job.look.zones) return base;
  return position >= 0.9 ? t.danger : position >= 0.7 ? t.warning : base;
}

function drawFlat(ctx: Ctx2D, job: Job, flat: boolean): void {
  const { t } = job;
  const p = plan(ctx, job, flat);
  const off = mix(t.surface, t.muted, 0.45);
  const well = t.sunk;
  const rim = mix(t.sunk, t.muted, t.light ? 0.25 : 0.22);
  const tone = (position: number) => (job.disabled ? off : zoneColour(t, job, position));
  if (p.variant === "arc") {
    ctx.lineCap = "round";
    ctx.lineWidth = p.thickness;
    ctx.beginPath();
    ctx.arc(p.cx, p.cy, p.radius, SWEEP_FROM, SWEEP_FROM + SWEEP);
    ctx.strokeStyle = css(t.light ? mix(t.surface, t.text, 0.14) : mix(t.surface, t.raised, 0.9));
    ctx.stroke();
    if (p.fraction > 0) {
      const stops = job.look.zones ? [0, 0.7, 0.9, 1] : [0, 1];
      for (let i = stops.length - 2; i >= 0; i--) {
        if (p.fraction <= stops[i] && i > 0) continue;
        // Later zones are drawn first so each earlier one covers their round start.
        ctx.beginPath();
        ctx.arc(p.cx, p.cy, p.radius, SWEEP_FROM, SWEEP_FROM + SWEEP * Math.min(p.fraction, stops[i + 1]));
        ctx.strokeStyle = css(tone(stops[i]));
        ctx.stroke();
      }
    }
    if (p.caption && job.look.caption) drawText(ctx, job.look.caption, p.caption, captionStyle(job, 10, job.disabled ? off : t.muted, "center"));
    if (p.readout && job.look.label && !job.look.labelLive) drawText(ctx, job.look.label, p.readout, { ...labelStyle(job, p.textSize, job.disabled ? off : t.text), tracking: 0 });
    return;
  }
  if (p.caption && job.look.caption) drawText(ctx, job.look.caption, p.caption, captionStyle(job, 10, job.disabled ? off : t.muted, "left"));
  if (p.variant === "bar") {
    const radius = Math.min(job.r, p.track.h / 2);
    fillRound(ctx, p.track, radius, well);
    strokeRound(ctx, p.track, radius, rim, 1);
    const end = Math.round(p.track.w * p.fraction);
    if (end > 0) {
      const stops = job.look.zones ? [0, 0.7, 0.9, 1] : [0, 1];
      for (let i = 0; i < stops.length - 1; i++) {
        const x0 = Math.round(p.track.w * stops[i]);
        const x1 = Math.min(end, Math.round(p.track.w * stops[i + 1]));
        if (x1 > x0) fillRoundPart(ctx, p.track, radius, { x: p.track.x + x0, y: p.track.y, w: x1 - x0, h: p.track.h }, tone(stops[i]));
      }
    }
  } else {
    const gap = 2;
    const width = (p.track.w - gap * (p.count - 1)) / p.count;
    const lit = Math.round(p.fraction * p.count);
    for (let i = 0; i < p.count; i++) {
      const x0 = Math.round(p.track.x + i * (width + gap));
      const x1 = Math.round(p.track.x + i * (width + gap) + width);
      const block: Box = { x: x0, y: p.track.y, w: Math.max(1, x1 - x0), h: p.track.h };
      const colour = tone(i / p.count);
      if (i < lit) fillRect(ctx, block.x, block.y, block.w, block.h, colour);
      else fillRect(ctx, block.x, block.y, block.w, block.h, job.disabled ? well : job.look.zones ? mix(well, colour, t.light ? 0.2 : 0.16) : mix(well, t.muted, 0.16));
    }
  }
  if (p.readout && job.look.label && !job.look.labelLive) {
    drawText(ctx, job.look.label, p.readout, { ...labelStyle(job, p.textSize, job.disabled ? off : t.text, "right"), tracking: 0 });
  }
}

const upright = (job: Job) => isUpright(job) && job.look.variant !== "arc";

export const meter: KindDef = {
  states: ["normal", "disabled"],
  defaults: () => ({ variant: "bar", tone: "positive", zones: false, readout: false }),
  fields: [
    variantField(VARIANTS, "bar"),
    toneField("positive"),
    { key: "zones", label: "Warning colours near the top", control: "switch", default: false },
    { key: "caption", label: "Caption", control: "text", default: "", hint: "What is measured, in small letters." },
    { key: "readout", label: "Room for the value", control: "switch", default: false, hint: "A live text at the right end (the arc always has one in its middle)." },
    { key: "label", label: "Value shown in the editor", control: "text", default: "" },
    { key: "labelLive", label: "Value can change", control: "switch", default: true },
    { key: "count", label: "Segments", control: "number", default: 0, min: 0, max: 48, step: 1, hint: "0: as many as fit." },
    textSizeField,
    radiusField,
  ],
  draw(ctx, job) {
    if (upright(job)) {
      ctx.save();
      turn(ctx, job);
      drawFlat(ctx, laidFlat(job), false);
      ctx.restore();
    } else drawFlat(ctx, job, true);
  },
  labels(ctx, job) {
    if (upright(job)) return [];
    const p = plan(ctx, job, true);
    if (!p.readout) return [];
    return [named("label", p.readout, job.t.text, p.variant === "arc" ? "center" : "right", p.textSize)];
  },
};
