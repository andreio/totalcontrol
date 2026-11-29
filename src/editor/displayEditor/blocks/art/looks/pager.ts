// Pager: which page of several is showing, as dots; optionally with arrows.

import { RGB, mix } from "../colour";
import { drawIcon } from "../icons";
import { Job, KindDef, fillRound, halo, labelStyle, named, textSizeOf } from "../paint";
import { Box, drawText } from "../text";
import { toneColour } from "../theme";
import { PartBox } from "../types";
import { liveField, toneField, variantField } from "./fields";

const VARIANTS: [string, string][] = [
  ["dots", "Dots"],
  ["pills", "Long dot for the current page"],
  ["bars", "Bars"],
  ["count", "Numbers (2 / 5)"],
];

type Plan = {
  variant: string;
  count: number;
  current: number;
  marks: Box[];
  left: Box | null;
  right: Box | null;
  middle: Box;
  colour: RGB;
  idle: RGB;
};

const even = (v: number) => Math.max(2, Math.round(v / 2) * 2);

function plan(job: Job): Plan {
  const { t, body } = job;
  const v = job.look.variant;
  const variant = v === "pills" || v === "bars" || v === "count" ? v : "dots";
  const count = Math.max(1, Math.min(12, Math.round(job.look.count ?? 3)));
  const current = job.lit ? -2 : Math.max(-1, Math.min(count - 1, Math.round(job.value ?? 0)));
  const arrow = job.look.arrows ? Math.min(body.h, Math.floor(body.w / 4)) : 0;
  const left = arrow ? { x: body.x, y: body.y, w: arrow, h: body.h } : null;
  const right = arrow ? { x: body.x + body.w - arrow, y: body.y, w: arrow, h: body.h } : null;
  const middle: Box = { x: body.x + arrow, y: body.y, w: Math.max(0, body.w - 2 * arrow), h: body.h };
  const colour = job.tone === "neutral" ? t.text : toneColour(t, job.tone);
  const idle = mix(t.surface, t.muted, job.disabled ? 0.35 : 0.6);
  const marks: Box[] = [];
  if (variant !== "count") {
    let d = even(Math.max(4, Math.min(10, body.h * 0.32)));
    const bars = variant === "bars";
    const thick = bars ? (body.h >= 20 ? 4 : 3) : d;
    let gap = bars ? 4 : d;
    const widthOf = (i: number) => (bars ? 0 : variant === "pills" && (i === current || current === -2) ? Math.round(d * 2.5) : d);
    let total = 0;
    const sum = () => {
      total = 0;
      for (let i = 0; i < count; i++) total += widthOf(i);
      total += gap * (count - 1);
    };
    sum();
    while (!bars && total > middle.w && d > 4) {
      d -= 2;
      gap = Math.max(3, d);
      sum();
    }
    const barWidth = bars ? Math.max(4, Math.min(28, Math.floor((middle.w - 8 - gap * (count - 1)) / count))) : 0;
    if (bars) total = barWidth * count + gap * (count - 1);
    let x = Math.round(middle.x + (middle.w - total) / 2);
    for (let i = 0; i < count; i++) {
      const w = bars ? barWidth : widthOf(i);
      const h = bars ? thick : d;
      marks.push({ x, y: Math.round(middle.y + (middle.h - h) / 2), w, h });
      x += w + gap;
    }
  }
  return { variant, count, current, marks, left, right, middle, colour, idle };
}

export const pager: KindDef = {
  states: ["normal", "on", "disabled"],
  defaults: () => ({ variant: "dots", tone: "neutral", count: 3 }),
  fields: [
    { key: "count", label: "Pages", control: "number", default: 3, min: 1, max: 12, step: 1 },
    variantField(VARIANTS, "dots"),
    toneField("neutral", "Colour of the current page"),
    { key: "arrows", label: "Arrows left and right", control: "switch", default: false },
    { ...liveField, label: "Numbers can change", hint: "For the numbers style: the text is a live text component." },
  ],
  draw(ctx, job) {
    const { t } = job;
    const p = plan(job);
    const arrowInk = job.disabled ? p.idle : mix(t.muted, t.text, 0.4);
    for (const [box, name] of [
      [p.left, "chevronLeft"],
      [p.right, "chevronRight"],
    ] as const) {
      if (!box) continue;
      const size = Math.max(12, Math.min(24, box.h - 4, box.w));
      drawIcon(ctx, name, Math.round(box.x + (box.w - size) / 2), Math.round(box.y + (box.h - size) / 2), size, arrowInk, { weight: t.weight });
    }
    if (p.variant === "count") {
      if (!job.look.labelLive) {
        const text = job.look.label || `${Math.max(0, p.current) + 1} / ${p.count}`;
        drawText(ctx, text, p.middle, labelStyle(job, textSizeOf(job, job.body.h), job.disabled ? p.idle : t.text));
      }
      return;
    }
    p.marks.forEach((m, i) => {
      const on = !job.disabled && (p.current === -2 || i === p.current);
      const radius = m.h / 2;
      if (on && t.glow && job.tone !== "neutral") halo(ctx, m, radius, p.colour, 2, 0.3);
      fillRound(ctx, m, radius, on ? p.colour : p.idle);
    });
  },
  labels(_ctx, job) {
    const p = plan(job);
    if (p.variant !== "count") return [];
    return [named("label", p.middle, job.t.text, "center", textSizeOf(job, job.body.h))];
  },
  parts(_ctx, job) {
    const p = plan(job);
    const out: PartBox[] = [];
    if (p.left) out.push({ part: "left", ...p.left });
    if (p.right) out.push({ part: "right", ...p.right });
    p.marks.forEach((m, i) => out.push({ part: `dot${i}`, ...m }));
    return out;
  },
};
