// Slider: a level set by dragging, with a readout if wanted.

import { RGB, mix } from "../colour";
import { drawIcon } from "../icons";
import { Job, KindDef, fillCircle, fillRound, fillRoundPart, halo, haloCircle, iconOf, labelStyle, named, strokeRound, textSizeOf } from "../paint";
import { Box, drawText } from "../text";
import { toneColour } from "../theme";
import { Ctx2D, PartBox } from "../types";
import { iconField, radiusField, textSizeField, toneField, variantField } from "./fields";
import { isUpright, laidFlat, turn, turned } from "./upright";

const VARIANTS: [string, string][] = [
  ["line", "Line and knob"],
  ["bar", "Filling bar"],
  ["steps", "Steps"],
];

type Plan = {
  variant: string;
  /** The whole track's box. */
  track: Box;
  /** Where the value runs from and to (the knob's centre). */
  from: number;
  to: number;
  fraction: number;
  knob: number;
  icon: { x: number; y: number; size: number } | null;
  readout: Box | null;
  textSize: number;
  colour: RGB;
  steps: number;
};

function plan(job: Job, flat: boolean): Plan {
  const { body, t } = job;
  const v = job.look.variant;
  const variant = v === "bar" || v === "steps" ? v : "line";
  let left = body.x;
  let right = body.x + body.w;
  let icon: Plan["icon"] = null;
  let readout: Box | null = null;
  const textSize = textSizeOf(job, Math.min(body.h, 34));
  if (flat && iconOf(job)) {
    const size = Math.max(12, Math.min(24, body.h - 6));
    icon = { x: left + 2, y: Math.round(body.y + (body.h - size) / 2), size };
    left += size + 8;
  }
  if (flat && job.look.readout) {
    const width = Math.min(Math.round(body.w * 0.3), body.h >= 36 ? 46 : 38);
    readout = { x: right - width, y: body.y, w: width, h: body.h };
    right -= width + 6;
  }
  const knob = variant === "line" ? Math.max(5, Math.min(13, Math.round(body.h * 0.3))) : 0;
  const thickness = variant === "line" ? (body.h >= 26 ? 6 : 4) : body.h;
  const track: Box = { x: left, y: Math.round(body.y + (body.h - thickness) / 2), w: Math.max(0, right - left), h: thickness };
  const edge = variant === "line" ? knob + 1 : variant === "bar" ? 4 : 0;
  const raw = job.part === "track" ? 0 : (job.value ?? 0.5);
  return {
    variant,
    track,
    from: track.x + edge,
    to: track.x + track.w - edge,
    fraction: Math.max(0, Math.min(1, raw)),
    knob,
    icon,
    readout,
    textSize,
    colour: job.tone === "neutral" ? t.text : toneColour(t, job.tone),
    steps: Math.max(2, Math.min(32, Math.round(job.look.count ?? 8))),
  };
}

function drawKnob(ctx: Ctx2D, job: Job, cx: number, cy: number, radius: number, colour: RGB): void {
  const { t } = job;
  const off = job.disabled;
  if (job.pressed && t.glow) haloCircle(ctx, cx, cy, radius, colour, 3, 0.4);
  if (t.depth === "raised" && !off) fillCircle(ctx, cx, cy + 1, radius, t.shadow);
  fillCircle(ctx, cx, cy, radius, off ? mix(t.surface, t.muted, 0.5) : t.light ? t.raised : t.text);
  if (t.light && !off) {
    ctx.beginPath();
    ctx.arc(cx, cy, radius - 0.5, 0, Math.PI * 2);
    ctx.strokeStyle = `rgb(${mix(t.surface, t.text, 0.3).join(",")})`;
    ctx.lineWidth = 1;
    ctx.stroke();
  }
  if (!off) fillCircle(ctx, cx, cy, Math.max(1.5, radius * (job.pressed ? 0.55 : 0.36)), colour);
}

function drawFlat(ctx: Ctx2D, job: Job, flat: boolean): void {
  const { t, body } = job;
  const p = plan(job, flat);
  const colour = job.disabled ? mix(t.surface, t.muted, 0.45) : p.colour;
  const well = t.sunk;
  const rim = mix(t.sunk, t.muted, t.light ? 0.25 : 0.22);
  const at = Math.round(p.from + (p.to - p.from) * p.fraction);
  if (job.part === "thumb") {
    const cx = job.w / 2;
    const cy = job.h / 2;
    if (p.variant === "line") drawKnob(ctx, job, cx, cy, Math.max(2, Math.min(job.w, job.h) / 2 - 4), colour);
    else fillRound(ctx, { x: Math.round(cx - 2), y: 3, w: 4, h: job.h - 6 }, 2, t.text);
    return;
  }
  const name = iconOf(job);
  if (p.icon && name) drawIcon(ctx, name, p.icon.x, p.icon.y, p.icon.size, job.disabled ? colour : t.muted, { weight: t.weight });
  if (p.variant === "line") {
    const radius = p.track.h / 2;
    fillRound(ctx, p.track, radius, well);
    strokeRound(ctx, p.track, radius, rim, 1);
    if (job.part !== "track") {
      fillRound(ctx, { x: p.track.x, y: p.track.y, w: Math.max(p.track.h, at - p.track.x), h: p.track.h }, radius, colour);
      drawKnob(ctx, job, at, body.y + body.h / 2, p.knob, colour);
    }
  } else if (p.variant === "bar") {
    fillRound(ctx, p.track, job.r, well);
    strokeRound(ctx, p.track, job.r, rim, 1);
    if (job.part !== "track") {
      // The fill ends two pixels short of the handle: a short upright line in the text colour.
      const handle: Box = { x: Math.max(p.track.x + 3, Math.min(p.track.x + p.track.w - 6, at - 1)), y: p.track.y + 4, w: 3, h: Math.max(2, p.track.h - 8) };
      fillRoundPart(ctx, p.track, job.r, { x: p.track.x, y: p.track.y, w: Math.max(0, handle.x - 2 - p.track.x), h: p.track.h }, job.pressed ? mix(colour, t.text, 0.18) : colour);
      if (job.pressed && t.glow) halo(ctx, handle, 1.5, t.text, 2, 0.3);
      fillRound(ctx, handle, 1.5, job.disabled ? mix(t.surface, t.muted, 0.7) : t.text);
    }
  } else {
    const gap = 2;
    const width = (p.track.w - gap * (p.steps - 1)) / p.steps;
    const lit = job.part === "track" ? 0 : Math.round(p.fraction * p.steps);
    for (let i = 0; i < p.steps; i++) {
      const x0 = Math.round(p.track.x + i * (width + gap));
      const x1 = Math.round(p.track.x + i * (width + gap) + width);
      const block: Box = { x: x0, y: p.track.y, w: x1 - x0, h: p.track.h };
      const radius = Math.min(job.r, 3);
      if (i < lit) fillRound(ctx, block, radius, job.pressed ? mix(colour, t.text, 0.18) : colour);
      else {
        fillRound(ctx, block, radius, well);
        strokeRound(ctx, block, radius, rim, 1);
      }
    }
  }
  if (p.readout && job.look.detail && !job.look.detailLive) {
    drawText(ctx, job.look.detail, p.readout, { ...labelStyle(job, p.textSize, job.disabled ? colour : t.text, "right"), tracking: 0 });
  }
}

export const slider: KindDef = {
  states: ["normal", "pressed", "disabled"],
  defaults: () => ({ variant: "line", tone: "accent", readout: false }),
  fields: [
    variantField(VARIANTS, "line"),
    toneField("accent"),
    iconField,
    { key: "readout", label: "Room for the value", control: "switch", default: false, hint: "A live text at the right end." },
    { key: "detail", label: "Value shown in the editor", control: "text", default: "" },
    { key: "detailLive", label: "Value can change", control: "switch", default: true },
    { key: "count", label: "Steps", control: "number", default: 8, min: 2, max: 32, step: 1, hint: "For the steps style." },
    textSizeField,
    radiusField,
  ],
  draw(ctx, job) {
    if (isUpright(job) && job.part !== "thumb") {
      ctx.save();
      turn(ctx, job);
      drawFlat(ctx, laidFlat(job), false);
      ctx.restore();
    } else drawFlat(ctx, job, true);
  },
  labels(_ctx, job) {
    if (isUpright(job)) return [];
    const p = plan(job, true);
    return p.readout ? [named("detail", p.readout, job.t.text, "right", p.textSize)] : [];
  },
  parts(_ctx, job) {
    const upright = isUpright(job);
    const flat = upright ? laidFlat(job) : job;
    const p = plan(flat, !upright);
    const hit: Box = { x: p.track.x, y: flat.body.y, w: p.track.w, h: flat.body.h };
    const size = p.variant === "line" ? 2 * p.knob + 8 : 10;
    const at = Math.round(p.from + (p.to - p.from) * p.fraction);
    const thumb: Box = p.variant === "line" ? { x: at - size / 2, y: Math.round(flat.body.y + (flat.body.h - size) / 2), w: size, h: size } : { x: at - 5, y: flat.body.y, w: size, h: flat.body.h };
    const out: PartBox[] = [
      { part: "track", ...(upright ? turned(job, hit) : hit) },
      { part: "thumb", ...(upright ? turned(job, thumb) : thumb) },
    ];
    return out.map((b) => {
      const x = Math.max(0, Math.round(b.x));
      const y = Math.max(0, Math.round(b.y));
      return { part: b.part, x, y, w: Math.max(0, Math.min(job.w - x, Math.round(b.w))), h: Math.max(0, Math.min(job.h - y, Math.round(b.h))) };
    });
  },
};
