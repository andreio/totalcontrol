// Translation: which components a drawn block consists of, with which
// attributes, pictures and generated code. Nothing here changes a document;
// blocks.ts applies a plan and compares it with what is there.
//
// The shapes (all checked in the compiler through dev/pane-tests/blocks):
//
// art "sheet" (the page's full-screen state pictures; components crop them)
//   no live label          one Crop:  touch + state            NAME.picc = sheet
//   live label, centred    one Text with a crop background:    NAME.picc, NAME.txt
//   live label elsewhere   Crop (art, state) + Text over the label area (crop
//                          background too) + Hotspot on top, a pixel larger (touch)
// art "own" (pictures of the block's size)
//   button                 Button with pic / pic2: the display shows the pressed look itself
//   toggle, by touch       Dual-state button with pic / pic2; state is NAME.val
//   toggle by firmware,    Text with a picture background (live label) or a
//   tile, banner, field    Picture; state is NAME.pic
//   meter                  Progress bar with bpic / ppic; level is NAME.val
// kinds made of pieces (header, stepper, segmented, list, dialog; sheets only)
//                          Crop for the whole block + a Crop per touched piece
//                          (pressed look, or "one of several" for segments) + a
//                          Text with a crop background per live text
//
// Pure, so it runs under Node for the tests.

import type { DisplayComponent, DisplayPage, Font } from "../api";
import { componentName, Rect, rectOf, TYPE } from "../model";
import type { ArtRequest, BlockLook, BlockState, LabelBox, NamedLabelBox } from "./art/types";
import {
  BlockContext,
  BlockInstance,
  BlockKind,
  BlockSpec,
  NO_PICTURE,
  PageRecord,
  SheetName,
  TouchReport,
} from "./types";

/** A picture a component shows: one of the page's sheets, or one of the block's own. */
export type PictureRef = { sheet: SheetName } | { own: BlockState };

/** Generated code of one event: lines put at its top and at its bottom. */
export type GenPlan = { top?: string[]; bottom?: string[] };

/** One component of a block as the block wants it. */
export type PartPlan = {
  /** Every role it fills; the first is what it is mainly for. */
  roles: string[];
  name: string;
  type: number;
  /** Null for components with no place on screen. */
  rect: Rect | null;
  /** True: x, y, w and h are the user's to choose (the block follows them). */
  free: boolean;
  /** Attribute values the block decides. */
  values: Record<string, number | string>;
  /** Picture attributes the block decides. */
  pictures: Record<string, PictureRef>;
  /** Event section → generated lines. `{{sheet.lit}}` and `{{own.on}}` stand for picture ids. */
  code: Record<string, GenPlan>;
  /** True for a separately touched piece of a composite block (a stepper's plus, a segment). */
  piece?: boolean;
};

export type KindTraits = {
  /** The role whose component carries the block's name. */
  main: "touch" | "state" | "label" | "art";
  /** Can be touched. */
  touch: boolean;
  /** Shows a pressed look while touched. */
  press: boolean;
  /** Has an on/off state. */
  toggles: boolean;
  /** Opens a keyboard page when touched. */
  keyboard?: boolean;
  /** Shows a level. */
  level?: boolean;
  /** Can only be drawn into its own pictures. */
  ownOnly?: boolean;
  /**
   * Made of several pieces: the art code says where each live text and each
   * separately touched piece is (`labelBoxes`, `partBoxes`), and each becomes
   * a component of its own over the block's art. Drawn on the page's sheets only.
   */
  composite?: boolean;
  /** When its touch is reported if the block doesn't say: "both" when absent. */
  defaultReport?: TouchReport;
};

const COMPOSITE: KindTraits = { main: "art", touch: false, press: false, toggles: false, composite: true };

/** The kinds the engine can translate. A kind not listed can still be wrapped ("wrap"). */
export const KIND_TRAITS: Partial<Record<BlockKind, KindTraits>> = {
  button: { main: "touch", touch: true, press: true, toggles: false },
  toggle: { main: "state", touch: true, press: false, toggles: true },
  tile: { main: "label", touch: true, press: false, toggles: false },
  banner: { main: "label", touch: false, press: false, toggles: false },
  // Touching a field opens its keyboard; the touch can be reported and given actions as well.
  field: { main: "label", touch: true, press: false, toggles: false, keyboard: true, defaultReport: "none" },
  meter: { main: "state", touch: false, press: false, toggles: false, level: true, ownOnly: true },
  header: COMPOSITE,
  stepper: COMPOSITE,
  segmented: COMPOSITE,
  // A settings row is touched as a whole.
  list: { ...COMPOSITE, touch: true, defaultReport: "none" },
  dialog: COMPOSITE,
};

export const TRANSLATED_KINDS = Object.keys(KIND_TRAITS) as BlockKind[];

export const SENDKEY: Record<TouchReport, number> = { none: 0, release: 1, press: 2, both: 3 };

export const reportOf = (sendkey: number | undefined): TouchReport =>
  (Object.keys(SENDKEY) as TouchReport[]).find((key) => SENDKEY[key] === sendkey) ?? "none";

/** When a drawn block's touch is reported: what it says, or what its kind does by itself. */
export const reportOfSpec = (spec: BlockSpec): TouchReport => spec.report ?? KIND_TRAITS[spec.kind]?.defaultReport ?? "both";

// ---- instances ----------------------------------------------------------------------

export const isPattern = (name: string) => name.includes("%d");

const fill = (pattern: string, number: number | null) =>
  number === null ? pattern : pattern.replace("%d", String(number));

/** The copies of a block: one, or `repeat.count` with the numbers filled into every name. */
export function instancesOf(spec: BlockSpec): BlockInstance[] {
  const count = spec.repeat ? Math.max(0, Math.floor(spec.repeat.count)) : 1;
  const start = spec.repeat?.start ?? 0;
  const out: BlockInstance[] = [];
  for (let index = 0; index < count; index++) {
    const number = spec.repeat ? start + index : null;
    const parts: Record<string, string> = {};
    for (const [role, name] of Object.entries(spec.parts)) parts[role] = fill(name, number);
    out.push({ spec, index, number, name: fill(spec.name, number), parts });
  }
  return out;
}

/** A behaviour's timer name for one copy. */
export const instanceName = (pattern: string, instance: BlockInstance) => fill(pattern, instance.number);

/** Every component name a block refers to: its parts and its behaviours' timers. */
export function partNames(spec: BlockSpec): string[] {
  const names = new Set<string>();
  for (const instance of instancesOf(spec)) {
    for (const name of Object.values(instance.parts)) names.add(name);
    for (const timer of [spec.behaviours?.longPress?.timer, spec.behaviours?.repeat?.timer]) {
      if (timer) names.add(instanceName(timer, instance));
    }
  }
  return [...names];
}

export const componentNamed = (page: DisplayPage, name: string): DisplayComponent | undefined =>
  page.components.find((c, index) => index > 0 && componentName(c) === name);

export const indexNamed = (page: DisplayPage, name: string): number =>
  page.components.findIndex((c, index) => index > 0 && componentName(c) === name);

/** The role whose component carries the block's name. */
export const mainRole = (spec: BlockSpec): string => {
  const preferred = KIND_TRAITS[spec.kind]?.main ?? "touch";
  if (spec.parts[preferred] === spec.name) return preferred;
  return Object.keys(spec.parts).find((role) => spec.parts[role] === spec.name) ?? preferred;
};

/** Where a copy of a block is on the page: the box of its art, or of its main part. Null if that is missing. */
export function blockRect(instance: BlockInstance, page: DisplayPage): Rect | null {
  const name = instance.parts.art ?? instance.name;
  const component = componentNamed(page, name);
  return component ? rectOf(component) : null;
}

/** Where copy `index` of a drawn repeater goes, from the box of copy 0. */
export function repeatRect(spec: BlockSpec, origin: Rect, index: number): Rect {
  const repeat = spec.repeat;
  if (!repeat) return origin;
  const cols = Math.max(1, repeat.cols ?? repeat.count);
  return {
    x: origin.x + (index % cols) * (origin.w + (repeat.gapX ?? 0)),
    y: origin.y + Math.floor(index / cols) * (origin.h + (repeat.gapY ?? 0)),
    w: origin.w,
    h: origin.h,
  };
}

// ---- looks and pictures ---------------------------------------------------------------

/**
 * The text copy `index` of a repeater shows instead of the look's own: its
 * entry of `repeat.texts`, else `repeat.textPattern` with its number filled
 * in. Undefined: the look's own text (also for a block that is not repeated).
 */
export function copyText(spec: BlockSpec, index: number): string | undefined {
  const repeat = spec.repeat;
  if (!repeat) return undefined;
  const listed = repeat.texts?.[index];
  if (listed !== undefined && listed !== "") return listed;
  if (repeat.textPattern) return repeat.textPattern.replace("%d", String((repeat.textStart ?? 1) + index));
  return undefined;
}

/** Which text of the look the copies of a repeater differ in. */
export const copyTextTarget = (spec: BlockSpec, look: BlockLook): "label" | "caption" =>
  spec.repeat?.textOf ?? (spec.kind === "tile" && look.variant === "badge" ? "caption" : "label");

/**
 * The look a block is drawn with: its own, over the kind's default for the
 * theme. With `index`, the look of that copy of a repeater: its own text
 * where the copies have texts of their own.
 */
export const lookOf = (spec: BlockSpec, ctx: BlockContext, index?: number): BlockLook => {
  const look: BlockLook = { ...ctx.art.defaultLook(spec.kind, ctx.theme), ...(spec.look ?? {}) };
  const text = index === undefined ? undefined : copyText(spec, index);
  return text === undefined ? look : { ...look, [copyTextTarget(spec, look)]: text };
};

/** The states of a kind that a sheet block shows on each sheet. */
export function sheetState(kind: BlockKind, sheet: SheetName, ctx: BlockContext): BlockState {
  if (sheet === "normal") return "normal";
  const states = ctx.art.statesOf(kind);
  const wanted: BlockState[] = KIND_TRAITS[kind]?.press ? ["pressed", "on"] : ["on", "pressed"];
  return wanted.find((state) => states.includes(state)) ?? "normal";
}

/** True if this kind looks different on the lit sheet. */
export const hasLitState = (kind: BlockKind, ctx: BlockContext) => sheetState(kind, "lit", ctx) !== "normal";

/** The pictures of its own that a block needs, by state. */
export function ownStates(spec: BlockSpec, ctx: BlockContext): BlockState[] {
  const traits = KIND_TRAITS[spec.kind];
  if (!traits) return [];
  if (traits.level) return ["normal", "on"];
  const lit = sheetState(spec.kind, "lit", ctx);
  return lit === "normal" ? ["normal"] : ["normal", lit];
}

/** What the art code is asked to draw for one state of a block of a size; with `index`, of that copy of a repeater. */
export function artRequest(
  spec: BlockSpec,
  state: BlockState,
  size: { w: number; h: number },
  ctx: BlockContext,
  index?: number
): ArtRequest {
  const request: ArtRequest = {
    kind: spec.kind,
    look: lookOf(spec, ctx, index),
    theme: ctx.theme,
    state,
    width: size.w,
    height: size.h,
  };
  const traits = KIND_TRAITS[spec.kind];
  // A meter's two pictures are the empty and the full bar.
  if (traits?.level) return { ...request, state: "normal", value: state === "on" ? 1 : 0 };
  // A block made of pieces is drawn with nothing chosen or pressed; the lit sheet has every piece lit.
  if (traits?.composite && state === "normal") return { ...request, value: -1 };
  return request;
}

/** The id of a picture a plan refers to; null while it has not been made (before the first save). */
export function pictureId(ref: PictureRef, spec: BlockSpec, record: PageRecord): number | null {
  const id = "sheet" in ref ? record.sheets?.[ref.sheet] : spec.pictures?.[ref.own];
  return typeof id === "number" && id >= 0 && id < NO_PICTURE ? id : null;
}

const REF = /\{\{(sheet|own)\.([A-Za-z]+)\}\}/g;

const sheetRef = (sheet: SheetName) => `{{sheet.${sheet}}}`;

/**
 * Generated lines with their picture ids filled in. `pending` is true if an
 * id is not known yet; such a line carries 65535 until the pictures are made.
 */
export function fillLines(
  lines: string[],
  spec: BlockSpec,
  record: PageRecord
): { lines: string[]; pending: boolean } {
  let pending = false;
  const out = lines.map((line) =>
    line.replace(REF, (_, family: string, name: string) => {
      const ref = family === "sheet" ? { sheet: name as SheetName } : { own: name as BlockState };
      const id = pictureId(ref, spec, record);
      if (id === null) pending = true;
      return String(id ?? NO_PICTURE);
    })
  );
  return { lines: out, pending };
}

/**
 * The height of a display font whose letters are as large as lettering of
 * `size` pixels in the art. A font's height is its whole line; its letters
 * are about four fifths of that (a "32" font is drawn at 26 pixels).
 */
export const fontHeightFor = (size: number) => Math.round(size * 1.25);

/**
 * The project font for a live text: among the fonts that fit the text's box
 * (`h`), the one whose height is nearest to what the art's lettering asks for
 * (`size`), rather smaller than larger. If none fits, the smallest there is.
 * A number alone is a lettering size with any room.
 */
export function pickFont(fonts: Font[] | undefined, box: number | { size: number; h?: number }): number {
  const size = typeof box === "number" ? box : box.size;
  const room = typeof box === "number" ? Infinity : (box.h ?? Infinity);
  const wanted = fontHeightFor(size);
  const known = (fonts ?? []).filter((font): font is Font & { height: number } => font.height != null);
  const fitting = known.filter((font) => font.height <= room);
  let best = 0;
  let bestCost = Infinity;
  if (fitting.length === 0) {
    // Nothing fits: the smallest cuts off least.
    for (const font of known) {
      if (font.height < bestCost) {
        best = font.id;
        bestCost = font.height;
      }
    }
    return best;
  }
  for (const font of fitting) {
    const cost = font.height > wanted ? (font.height - wanted) * 2 : wanted - font.height;
    if (cost < bestCost) {
      best = font.id;
      bestCost = cost;
    }
  }
  return best;
}

/** The part of `spec.fonts` a live text goes by: its own name, or "field" for every field of a header. */
export const fontGroup = (part: string) => (/^field\d+$/.test(part) ? "field" : part);

/**
 * The font of a live text. What the block says (for this text, else for all
 * of them); else the font the text component has already, because a font
 * that was chosen once never changes by itself; else, for a text that is
 * being made, the project font that fits best (`pickFont`).
 */
export function fontOf(
  spec: BlockSpec,
  part: string,
  box: { size: number; h?: number },
  existing: DisplayComponent | undefined,
  ctx: BlockContext
): number {
  const asked = spec.fonts?.[fontGroup(part)] ?? spec.font;
  if (asked !== undefined) return asked;
  const has = existing?.attributes.find((a) => a.name === "font")?.value;
  if (typeof has === "number" && (!ctx.fonts || ctx.fonts.some((font) => font.id === has))) return has;
  return pickFont(ctx.fonts, box);
}

const byteLength = (text: string) => new TextEncoder().encode(text).length;

/** A live label that one component can show by alignment alone, over the whole block. */
function fitsWhole(box: LabelBox, size: { w: number; h: number }): boolean {
  const centredV = Math.abs(box.y + box.h / 2 - size.h / 2) <= 1;
  if (!centredV) return false;
  if (box.align === "center") return Math.abs(box.x + box.w / 2 - size.w / 2) <= 1;
  if (box.align === "left") return box.x <= 1;
  return box.x + box.w >= size.w - 1;
}

const XCEN = { left: 0, center: 1, right: 2 } as const;

// ---- the shape of a block ---------------------------------------------------------------

type ShapePart = Omit<PartPlan, "name" | "code"> & { suffix: string };

function labelValues(
  spec: BlockSpec,
  look: BlockLook,
  box: LabelBox,
  existing: DisplayComponent | undefined,
  ctx: BlockContext,
  part = "label"
): Record<string, number | string> {
  const txt = look.label ?? "";
  const values: Record<string, number | string> = {
    txt,
    font: fontOf(spec, part, box, existing, ctx),
    pco: box.colour,
    xcen: XCEN[box.align],
    ycen: 1,
    isbr: 0,
  };
  // The length is the user's (or the firmware's) to choose, as long as the label fits.
  const has = existing?.attributes.find((a) => a.name === "txt_maxl")?.value;
  const least = Math.max(byteLength(txt), 1);
  if (spec.textLength !== undefined) values.txt_maxl = Math.max(spec.textLength, least);
  else if (typeof has !== "number") values.txt_maxl = Math.max(10, least);
  else if (has < least) values.txt_maxl = least;
  return values;
}

/** The number a component's `key` takes for a keyboard page; 255 = none. */
export function keyboardNumber(spec: BlockSpec, ctx: BlockContext): number {
  if (!KIND_TRAITS[spec.kind]?.keyboard) return 255;
  const pages = ctx.catalog.pages.filter((p) => (p.keyboard ?? 0) > 0);
  const page = pages.find((p) => p.template === spec.keyboard) ?? pages[0];
  return page?.keyboard ?? 255;
}

/** The keyboard page a field needs in the project, by name; null if the block needs none. */
export function keyboardPage(spec: BlockSpec, ctx: BlockContext): string | null {
  if (!KIND_TRAITS[spec.kind]?.keyboard) return null;
  const pages = ctx.catalog.pages.filter((p) => (p.keyboard ?? 0) > 0);
  return (pages.find((p) => p.template === spec.keyboard) ?? pages[0])?.template ?? null;
}

/**
 * The art a block is really drawn with: kinds that need pictures of their own
 * get them, kinds made of pieces are always on the page's sheets.
 */
export const effectiveArt = (spec: BlockSpec) => {
  const traits = KIND_TRAITS[spec.kind];
  if (spec.art === "wrap" || !traits) return spec.art;
  return traits.ownOnly ? "own" : traits.composite ? "sheet" : spec.art;
};

/** "segment0" → "S0", "minus" → "M", "label" → "T": what a piece's name adds to the block's. */
function suffixes(parts: string[]): Map<string, string> {
  const out = new Map<string, string>();
  const used = new Set<string>();
  for (const part of parts) {
    const digits = /\d+$/.exec(part)?.[0] ?? "";
    const word = part.slice(0, part.length - digits.length) || "p";
    let suffix = (word === "label" ? "T" : word[0].toUpperCase()) + digits;
    for (let n = 2; used.has(suffix) && n <= word.length; n++) suffix = word[0].toUpperCase() + word.slice(1, n) + digits;
    used.add(suffix);
    out.set(part, suffix);
  }
  return out;
}

/**
 * The smallest side a component may have. The official editor refuses to open
 * a project with a component narrower than 2 ("Width can not be less than 2");
 * below 4 nothing can be shown or touched anyway.
 */
export const MIN_SIDE = 4;

const bigEnough = (box: { w: number; h: number }) => box.w >= MIN_SIDE && box.h >= MIN_SIDE;

const sameRect = (a: Rect, b: Rect) => a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;

/**
 * A block made of pieces: a crop for the whole block (so it has a body in
 * either editor), a crop per separately touched piece, a text with a crop
 * background per live text. All show the page's sheets.
 */
function compositeShape(
  spec: BlockSpec,
  rect: Rect,
  existing: (role: string) => DisplayComponent | undefined,
  ctx: BlockContext,
  index?: number
): ShapePart[] {
  const request = artRequest(spec, "normal", rect, ctx, index);
  const look = lookOf(spec, ctx, index);
  const one = ctx.art.labelBox(request);
  // Areas the art has no real room for (a header too narrow for its fields) get no component.
  // The art code names every text area, also those whose text it draws itself; only a live one gets a component.
  const live = (part: string) => {
    if (part === "label") return !!look.labelLive;
    if (part === "detail") return !!look.detailLive;
    const field = /^field(\d+)$/.exec(part);
    // A header's field with its value fixed ("Tempo:120") is drawn into the art.
    return field ? !/:\s*\S/.test(look.options?.[Number(field[1])] ?? "") : true;
  };
  const labels = (ctx.art.labelBoxes?.(request) ?? (one && look.labelLive ? [{ ...one, part: "label" }] : []))
    .filter(bigEnough)
    .filter((box) => live(box.part));
  const pieces = (ctx.art.partBoxes?.(request) ?? []).filter(bigEnough);
  const suffix = suffixes([...pieces.map((p) => p.part), ...labels.map((l) => l.part)]);
  const sendkey = SENDKEY[reportOfSpec(spec)];
  const place = (box: { x: number; y: number; w: number; h: number }) => ({ x: rect.x + box.x, y: rect.y + box.y, w: box.w, h: box.h });
  // A block that is touched as a whole (a settings row): its art is what is touched, unless
  // texts lie over it. Those would take the touch, so a hotspot goes on top of everything.
  const whole = KIND_TRAITS[spec.kind]?.touch === true;
  const artTouched = whole && labels.length === 0;
  const parts: ShapePart[] = [
    {
      roles: whole ? ["art", "state", ...(artTouched ? ["touch"] : [])] : ["art"],
      type: TYPE.CROP,
      rect,
      free: true,
      values: { sendkey: artTouched ? sendkey : 0 },
      pictures: { picc: { sheet: "normal" } },
      suffix: "",
    },
  ];
  const chosen = sheetState(spec.kind, "lit", ctx) === "on" ? spec.value : undefined;
  pieces.forEach((piece, index) => {
    let at = place(piece);
    // Two components with exactly the same box make the compiler warn.
    if (sameRect(at, rect)) at = { ...at, w: Math.max(1, at.w - 1) };
    parts.push({
      roles: [piece.part],
      type: TYPE.CROP,
      rect: at,
      free: false,
      values: { sendkey },
      pictures: { picc: { sheet: index === chosen ? "lit" : "normal" } },
      suffix: suffix.get(piece.part)!,
      piece: true,
    });
  });
  for (const label of labels) {
    const text = label.part === "label" ? (look.label ?? "") : label.part === "detail" ? (look.detail ?? "") : "";
    const values = labelValues(spec, { ...look, label: text }, label, existing(label.part), ctx, label.part);
    // What a header's field shows before the firmware fills it is a sample of the user's: only a new field starts empty.
    if (/^field\d+$/.test(label.part) && existing(label.part)) delete values.txt;
    parts.push({
      // The texts of a block that lights up as a whole show their piece of the lit sheet with it.
      roles: whole ? [label.part, "state"] : [label.part],
      type: TYPE.TEXT,
      rect: place(label),
      free: false,
      values: { sta: 0, style: 0, sendkey: 0, ...values },
      pictures: { picc: { sheet: "normal" } },
      suffix: suffix.get(label.part)!,
    });
  }
  if (whole && !artTouched) {
    const around = { x: rect.x - 1, y: rect.y - 1, w: rect.w + 2, h: rect.h + 2 };
    parts.push({ roles: ["touch"], type: TYPE.HOTSPOT, rect: around, free: false, values: { sendkey }, pictures: {}, suffix: "H" });
  }
  return parts;
}

function shape(
  spec: BlockSpec,
  rect: Rect,
  existing: (role: string) => DisplayComponent | undefined,
  ctx: BlockContext,
  index?: number
): ShapePart[] {
  const traits = KIND_TRAITS[spec.kind];
  if (!traits) return [];
  if (traits.composite) return compositeShape(spec, rect, existing, ctx, index);
  const look = lookOf(spec, ctx, index);
  const request = artRequest(spec, "normal", rect, ctx, index);
  const box = look.labelLive ? ctx.art.labelBox(request) : null;
  const sendkey = traits.touch ? SENDKEY[reportOfSpec(spec)] : 0;
  const touchRoles = traits.touch ? ["touch"] : [];
  const keyboard: Record<string, number> = traits.keyboard ? { key: keyboardNumber(spec, ctx), vscope: 1 } : {};
  const art = effectiveArt(spec);
  // A toggle that is on at first shows its lit picture from the start.
  const on = traits.toggles && spec.value === 1 && sheetState(spec.kind, "lit", ctx) !== "normal";
  const first: PictureRef = art === "own" ? { own: on ? sheetState(spec.kind, "lit", ctx) : "normal" } : { sheet: on ? "lit" : "normal" };

  if (art === "own") {
    if (traits.level) {
      return [
        {
          roles: ["state"],
          type: TYPE.PROGRESS_BAR,
          rect,
          free: true,
          values: { sta: 1, dez: rect.h > rect.w ? 1 : 0 },
          pictures: { bpic: { own: "normal" }, ppic: { own: "on" } },
          suffix: "",
        },
      ];
    }
    const lit = sheetState(spec.kind, "lit", ctx);
    const label = box ? labelValues(spec, look, box, existing(traits.main), ctx) : { txt: "" };
    if (traits.press || (traits.toggles && (spec.stateBy ?? "touch") === "touch")) {
      const pictures: Record<string, PictureRef> = { pic: { own: "normal" } };
      pictures.pic2 = { own: lit === "normal" ? "normal" : lit };
      return [
        {
          roles: ["touch", "state", ...(box ? ["label"] : [])],
          type: traits.press ? TYPE.BUTTON : TYPE.DUAL_STATE_BUTTON,
          rect,
          free: true,
          values: { sta: 2, sendkey, ...label, ...(box ? { pco2: box.colour } : {}), ...(traits.toggles ? { val: on ? 1 : 0 } : {}) },
          pictures,
          suffix: "",
        },
      ];
    }
    return [
      box
        ? {
            roles: [...(traits.main === "label" ? ["label", "state"] : ["state", "label"]), ...touchRoles],
            type: TYPE.TEXT,
            rect,
            free: true,
            values: { sta: 2, style: 0, sendkey, ...label, ...keyboard },
            pictures: { pic: first },
            suffix: "",
          }
        : {
            roles: ["state", ...touchRoles],
            type: TYPE.PICTURE,
            rect,
            free: true,
            values: { sendkey },
            pictures: { pic: first },
            suffix: "",
          },
    ];
  }

  // art "sheet"
  // A second text that can change (a banner's) is a text component of its own over the art.
  const extras: NamedLabelBox[] = look.detailLive
    ? (ctx.art.labelBoxes?.(request) ?? []).filter((extra) => extra.part === "detail" && bigEnough(extra))
    : [];
  if (!box && extras.length === 0) {
    return [
      {
        roles: ["state", ...touchRoles],
        type: TYPE.CROP,
        rect,
        free: true,
        values: { sendkey },
        pictures: { picc: first },
        suffix: "",
      },
    ];
  }
  if (box && extras.length === 0 && (fitsWhole(box, rect) || !bigEnough(box))) {
    return [
      {
        roles: [...(traits.main === "label" ? ["label", "state"] : ["state", "label"]), ...touchRoles],
        type: TYPE.TEXT,
        rect,
        free: true,
        values: { sta: 0, style: 0, sendkey, ...labelValues(spec, look, box, existing(traits.main), ctx), ...keyboard },
        pictures: { picc: first },
        suffix: "",
      },
    ];
  }
  const within = (inner: { x: number; y: number; w: number; h: number }) => ({ x: rect.x + inner.x, y: rect.y + inner.y, w: inner.w, h: inner.h });
  const parts: ShapePart[] = [
    {
      roles: ["art", "state"],
      type: TYPE.CROP,
      rect,
      free: true,
      values: { sendkey: 0 },
      pictures: { picc: first },
      suffix: "A",
    },
  ];
  const labelled = box !== null && bigEnough(box);
  if (box && labelled) {
    parts.push({
      // Its background is a piece of the sheet too, so it changes state with the art.
      // A field's text is also what is touched: that is what opens the keyboard.
      roles: ["label", "state", ...(traits.keyboard ? touchRoles : [])],
      type: TYPE.TEXT,
      rect: within(box),
      free: false,
      values: {
        sta: 0,
        style: 0,
        sendkey: traits.keyboard ? sendkey : 0,
        ...labelValues(spec, look, box, existing("label"), ctx),
        ...keyboard,
      },
      pictures: { picc: first },
      suffix: "T",
    });
  }
  for (const extra of extras) {
    parts.push({
      roles: [extra.part, "state"],
      type: TYPE.TEXT,
      rect: within(extra),
      free: false,
      values: { sta: 0, style: 0, sendkey: 0, ...labelValues(spec, { ...look, label: look.detail ?? "" }, extra, existing(extra.part), ctx, extra.part) },
      pictures: { picc: first },
      suffix: "D",
    });
  }
  if (traits.touch && !(traits.keyboard && labelled)) {
    // One pixel larger all round: the compiler warns ("Component overlap") about
    // two components with exactly the same box, and about nothing else that overlaps.
    const around = { x: rect.x - 1, y: rect.y - 1, w: rect.w + 2, h: rect.h + 2 };
    parts.push({ roles: ["touch"], type: TYPE.HOTSPOT, rect: around, free: false, values: { sendkey }, pictures: {}, suffix: "H" });
  }
  return parts;
}

/** The parts of a shape with their names: the main one has the block's name. */
function named(spec: BlockSpec, parts: ShapePart[]): { part: ShapePart; pattern: string }[] {
  const traits = KIND_TRAITS[spec.kind];
  const preferred = traits?.main ?? "touch";
  let main = parts.findIndex((part) => part.roles.includes(preferred));
  if (main < 0) main = 0;
  return parts.map((part, index) => {
    if (index === main) return { part, pattern: spec.name };
    const had = spec.parts[part.roles[0]];
    return { part, pattern: had !== undefined && had !== spec.name ? had : spec.name + part.suffix };
  });
}

/** Role → name (patterns for a repeater) for a block of this look and size: what `parts` should be. */
export function shapeParts(spec: BlockSpec, rect: Rect, ctx: BlockContext): Record<string, string> {
  const out: Record<string, string> = {};
  for (const { part, pattern } of named(spec, shape(spec, rect, () => undefined, ctx, spec.repeat ? 0 : undefined))) {
    for (const role of part.roles) if (!(role in out)) out[role] = pattern;
  }
  return out;
}

export type PlanEnv = { ctx: BlockContext; page: DisplayPage; record: PageRecord };

/**
 * What one copy of a drawn block should be: its components in drawing order,
 * then the timers of its behaviours. `rect` is the block's box on the page.
 */
export function planInstance(instance: BlockInstance, rect: Rect, env: PlanEnv): PartPlan[] {
  const { spec } = instance;
  const { ctx, page } = env;
  const traits = KIND_TRAITS[spec.kind];
  if (!traits || spec.art === "wrap") return [];
  const number = instance.number;
  const existing = (role: string) => {
    const name = instance.parts[role];
    return name === undefined ? undefined : componentNamed(page, name);
  };
  const plans: PartPlan[] = named(spec, shape(spec, rect, existing, ctx, spec.repeat ? instance.index : undefined)).map(({ part, pattern }) => ({
    roles: part.roles,
    name: fill(pattern, number),
    type: part.type,
    rect: part.rect,
    // In a grid only the first copy is placed by the user; the grid places the rest.
    free: part.free && (instance.index === 0 || spec.repeat?.cols === undefined),
    values: part.values,
    pictures: part.pictures,
    code: {},
    ...(part.piece ? { piece: true } : {}),
  }));
  const touch = plans.find((plan) => plan.roles.includes("touch"));
  const states = plans.filter((plan) => plan.roles.includes("state") && "picc" in plan.pictures);
  const add = (plan: PartPlan, section: string, where: "top" | "bottom", lines: string[]) => {
    const gen = (plan.code[section] ??= {});
    gen[where] = [...(gen[where] ?? []), ...lines];
  };

  if (touch && states.length > 0 && effectiveArt(spec) === "sheet" && hasLitState(spec.kind, ctx)) {
    const set = (sheet: SheetName) => states.map((state) => `${state.name}.picc=${sheetRef(sheet)}`);
    if (traits.press) {
      add(touch, "codesdown", "top", set("lit"));
      add(touch, "codesup", "top", set("normal"));
    } else if (traits.toggles && (spec.stateBy ?? "touch") === "touch") {
      add(touch, "codesdown", "top", [
        `if(${states[0].name}.picc==${sheetRef("normal")})`,
        "{",
        ...set("lit").map((line) => "  " + line),
        "}else",
        "{",
        ...set("normal").map((line) => "  " + line),
        "}",
      ]);
    }
  }

  if (traits.composite && hasLitState(spec.kind, ctx)) {
    const pieces = plans.filter((plan) => plan.piece);
    const chosen = sheetState(spec.kind, "lit", ctx) === "on";
    for (const piece of pieces) {
      if (chosen) {
        // One of several: touching a piece lights it and puts the others out.
        add(piece, "codesdown", "top", [
          ...pieces.filter((other) => other !== piece).map((other) => `${other.name}.picc=${sheetRef("normal")}`),
          `${piece.name}.picc=${sheetRef("lit")}`,
        ]);
      } else {
        add(piece, "codesdown", "top", [`${piece.name}.picc=${sheetRef("lit")}`]);
        add(piece, "codesup", "top", [`${piece.name}.picc=${sheetRef("normal")}`]);
      }
    }
  }

  const { longPress, repeat } = spec.behaviours ?? {};
  // What repeats while held: the block's touch, or each piece that has a pressed look (a stepper's minus and plus).
  const held = touch ? [touch] : traits.composite && hasLitState(spec.kind, ctx) && sheetState(spec.kind, "lit", ctx) !== "on" ? plans.filter((plan) => plan.piece) : [];
  if (repeat && held.length > 0) {
    const timer = instanceName(repeat.timer, instance);
    for (const part of held) {
      add(part, "codesdown", "top", [`if(${timer}.en==0)`, "{", `  ${timer}.tim=${repeat.delay}`, `  ${timer}.en=1`, "}"]);
      add(part, "codesup", "top", [`${timer}.en=0`]);
    }
    // One timer for all pieces: the piece that is held is the one that shows its pressed look.
    const again = touch
      ? [`click ${touch.name},1`]
      : held.flatMap((part) => [`if(${part.name}.picc==${sheetRef("lit")})`, "{", `  click ${part.name},1`, "}"]);
    plans.push({
      roles: ["repeat"],
      name: timer,
      type: TYPE.TIMER,
      rect: null,
      free: false,
      values: { en: 0 },
      pictures: {},
      code: { codestimer: { top: [`${timer}.tim=${repeat.every}`, ...again] } },
    });
  }
  if (touch && longPress) {
    const timer = instanceName(longPress.timer, instance);
    add(touch, "codesdown", "top", [`${timer}.en=1`]);
    // What the user writes between the two regions is the short press; it is skipped after a long one.
    add(touch, "codesup", "top", [`if(${timer}.en==1)`, "{", `  ${timer}.en=0`]);
    add(touch, "codesup", "bottom", ["}"]);
    plans.push({
      roles: ["longPress"],
      name: timer,
      type: TYPE.TIMER,
      rect: null,
      free: false,
      values: { tim: longPress.ms, en: 0 },
      pictures: {},
      // The rest of the timer's code is what a long press does.
      code: { codestimer: { top: [`${timer}.en=0`] } },
    });
  }
  return plans;
}

/** The names of the generated regions of one copy: at the top and at the bottom of an event. */
export const genNames = (instance: BlockInstance) => ({ top: instance.name, bottom: `${instance.name}.end` });
