// Dialog: a question with its answers, on a panel above the page.

import { RGB, mix } from "../colour";
import { drawIcon } from "../icons";
import { Job, KindDef, Skin, drawBody, fillRect, fillRoundPart, iconOf, labelStyle, named, skinOf, strokeRound } from "../paint";
import { Box, TextStyle, drawText, wrapText } from "../text";
import { lift, toneColour } from "../theme";
import { PartBox } from "../types";
import { iconField, labelField, liveField, radiusField, toneField, variantField } from "./fields";

const VARIANTS: [string, string][] = [
  ["panel", "Buttons on the panel"],
  ["sheet", "Buttons across the bottom"],
];

type Plan = {
  sheet: boolean;
  radius: number;
  icon: { x: number; y: number; size: number } | null;
  title: Box;
  titleSize: number;
  message: Box;
  messageStyle: TextStyle;
  lineHeight: number;
  buttons: Box[];
  options: string[];
  buttonSize: number;
  colour: RGB;
};

function plan(job: Job): Plan {
  const { body, t } = job;
  const sheet = job.look.variant === "sheet";
  const pad = body.h >= 120 && body.w >= 200 ? 14 : 8;
  const options = (job.look.options?.length ? job.look.options : ["Cancel", "OK"]).slice(0, 3);
  const buttonHeight = Math.max(22, Math.min(40, Math.round(body.h * 0.24)));
  const titleSize = body.h >= 120 ? 18 : 15;
  const messageSize = body.h >= 120 ? 14 : 12;
  let left = body.x + pad;
  let icon: Plan["icon"] = null;
  const titleHeight = Math.max(24, titleSize + 6);
  if (iconOf(job)) {
    icon = { x: left, y: body.y + pad + Math.round((titleHeight - 24) / 2), size: 24 };
    left += 24 + 8;
  }
  const title: Box = { x: left, y: body.y + pad, w: Math.max(0, body.x + body.w - pad - left), h: titleHeight };
  const buttons: Box[] = [];
  let buttonsTop: number;
  if (sheet) {
    buttonsTop = body.y + body.h - buttonHeight;
    options.forEach((_, i) => {
      const x0 = body.x + Math.round((i * body.w) / options.length);
      const x1 = body.x + Math.round(((i + 1) * body.w) / options.length);
      buttons.push({ x: x0, y: buttonsTop, w: x1 - x0, h: buttonHeight });
    });
  } else {
    buttonsTop = body.y + body.h - pad - buttonHeight;
    const gap = 6;
    const room = body.w - 2 * pad;
    const width = Math.min(112, Math.floor((room - gap * (options.length - 1)) / options.length));
    let x = body.x + body.w - pad - (width * options.length + gap * (options.length - 1));
    options.forEach(() => {
      buttons.push({ x, y: buttonsTop, w: width, h: buttonHeight });
      x += width + gap;
    });
  }
  const messageTop = title.y + title.h + (body.h >= 120 ? 4 : 2);
  const message: Box = { x: body.x + pad, y: messageTop, w: body.w - 2 * pad, h: Math.max(0, buttonsTop - (sheet ? 6 : 8) - messageTop) };
  return {
    sheet,
    radius: Math.min(job.r + 3, body.w / 2, body.h / 2),
    icon,
    title,
    titleSize,
    message,
    // The message is a sentence: never in capitals, a step lighter.
    messageStyle: { typeface: t.typeface, weight: Math.max(400, t.weight - 100), size: messageSize, colour: t.muted, align: "left", caps: false },
    lineHeight: messageSize + 4,
    buttons,
    options,
    buttonSize: buttonHeight >= 32 ? 16 : buttonHeight >= 26 ? 14 : 12,
    colour: job.tone === "neutral" ? t.text : toneColour(t, job.tone),
  };
}

export const dialog: KindDef = {
  states: ["normal", "pressed"],
  defaults: () => ({ label: "Overwrite preset?", detail: "Preset 12 already holds settings. Storing replaces them.", options: ["Cancel", "Store"], variant: "panel", tone: "accent" }),
  fields: [
    labelField("The question, in a few words."),
    liveField,
    { key: "detail", label: "Message", control: "text", default: "", hint: "What happens, in a sentence. It wraps." },
    { key: "detailLive", label: "Message can change", control: "switch", default: false },
    { key: "options", label: "Buttons", control: "texts", default: ["Cancel", "OK"], hint: "Up to three. The last one is the answer the dialog proposes." },
    iconField,
    variantField(VARIANTS, "panel"),
    toneField("accent", "Colour of the proposed answer"),
    radiusField,
  ],
  draw(ctx, job) {
    const { t, body } = job;
    const p = plan(job);
    const base = skinOf(t, "tonal", "neutral", { pressed: false, lit: false, disabled: false });
    const panel: Skin = { ...base, fill: t.light ? t.raised : lift(t, t.raised, 0.03), border: t.light ? mix(t.surface, t.text, 0.18) : mix(t.raised, t.text, 0.16), borderWidth: 1 };
    drawBody(ctx, t, body, p.radius, panel, t.spacing);
    const name = iconOf(job);
    if (p.icon && name) drawIcon(ctx, name, p.icon.x, p.icon.y, p.icon.size, t.light ? mix(p.colour, t.text, 0.2) : p.colour, { weight: t.weight });
    if (job.look.label && !job.look.labelLive) drawText(ctx, job.look.label, p.title, labelStyle(job, p.titleSize, t.text, "left"));
    if (job.look.detail && !job.look.detailLive) {
      const lines = wrapText(ctx, job.look.detail, p.messageStyle, p.message.w, Math.max(1, Math.floor(p.message.h / p.lineHeight)));
      lines.forEach((line, i) => drawText(ctx, line, { x: p.message.x, y: p.message.y + i * p.lineHeight, w: p.message.w, h: p.lineHeight }, { ...p.messageStyle, minSize: p.messageStyle.size }));
    }
    const pressed = (i: number) => job.pressed && (job.value === undefined || Math.round(job.value) === i);
    if (p.sheet) {
      const rule = t.light ? mix(t.raised, t.text, 0.14) : mix(t.raised, t.text, 0.14);
      p.buttons.forEach((b, i) => {
        if (pressed(i)) fillRoundPart(ctx, body, p.radius, b, lift(t, t.raised, 0.16));
      });
      fillRect(ctx, body.x + 1, p.buttons[0].y, body.w - 2, 1, rule);
      p.buttons.forEach((b, i) => {
        if (i > 0) fillRect(ctx, b.x, b.y, 1, b.h - 1, rule);
      });
      strokeRound(ctx, body, p.radius, panel.border ?? rule, 1);
      p.buttons.forEach((b, i) => {
        const last = i === p.options.length - 1;
        const ink = last ? (job.tone === "neutral" ? t.text : t.light ? mix(p.colour, t.text, 0.25) : p.colour) : mix(t.muted, t.text, 0.5);
        drawText(ctx, p.options[i], { x: b.x + 4, y: b.y + (pressed(i) ? 1 : 0), w: b.w - 8, h: b.h }, labelStyle(job, p.buttonSize, ink));
      });
    } else {
      p.buttons.forEach((b, i) => {
        const last = i === p.options.length - 1;
        const flags = { pressed: pressed(i), lit: false, disabled: false };
        let skin = last ? skinOf(t, "filled", job.tone, flags) : skinOf(t, "tonal", "neutral", flags);
        if (!last) skin = { ...skin, fill: lift(t, t.raised, pressed(i) ? 0.24 : 0.11) };
        drawBody(ctx, t, b, Math.max(2, job.r - 1), skin, 1);
        drawText(ctx, p.options[i], { x: b.x + 4, y: b.y + (pressed(i) ? 1 : 0), w: b.w - 8, h: b.h }, labelStyle(job, p.buttonSize, skin.ink));
      });
    }
  },
  labels(_ctx, job) {
    const p = plan(job);
    return [named("label", p.title, job.t.text, "left", p.titleSize), named("detail", p.message, job.t.muted, "left", p.messageStyle.size)];
  },
  parts(_ctx, job) {
    return plan(job).buttons.map((b, i): PartBox => ({ part: `button${i}`, ...b }));
  },
};
