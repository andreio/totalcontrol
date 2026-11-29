import { DisplayComponent, DisplayPage, Font } from "./api";
import { advanceIn, drawGlyphs, FontProvider, GlyphAtlas } from "./fonts/atlas";
import { layoutText, textCodes } from "./fonts/layout";
import {
  componentName,
  hasAttr,
  intAttr,
  isVisual,
  NONE,
  rectOf,
  rgb565ToHex,
  textAttr,
  TYPE,
  typeInfo,
} from "./model";

/**
 * A decoded picture: one of the project's as an image, or a drawing made here
 * (the art of blocks before it has been stored as a picture).
 */
export type PictureSource = HTMLImageElement | HTMLCanvasElement;

export type PictureImages = Map<number, PictureSource>;

const pictureSize = (image: PictureSource): [number, number] =>
  image instanceof HTMLImageElement ? [image.naturalWidth, image.naturalHeight] : [image.width, image.height];

// ---- Fonts ----------------------------------------------------------------------

// The glyph atlas types live with the font code; they are exported from here
// too, where the canvas has always found them.
export type { FontProvider, Glyph, GlyphAtlas } from "./fonts/atlas";

export type DrawOptions = {
  /**
   * Real glyphs for text (see shell/useFonts.ts). With an atlas, text
   * is set by the display's own rules and comes out pixel for pixel; fonts
   * without one use the stand-in font.
   */
  fontProvider?: FontProvider;
  /**
   * Components drawn in their pressed look, by index in `page.components`:
   * buttons use their pressed colours and pictures, 3D-auto edges go down.
   */
  pressed?: number | ReadonlySet<number> | readonly number[];
  /**
   * Design-time hints that the display itself would not show: sample traces
   * in waveforms. On unless set to false. Placeholders for media components
   * are always drawn, since nothing else marks their place.
   */
  hints?: boolean;
};

export type ComponentDrawOptions = Omit<DrawOptions, "pressed"> & { pressed?: boolean };

// Without an atlas, text is drawn with a stand-in font at about the right
// size: boxes, alignment and line breaks follow the real font's height and
// the display's rules, the glyph shapes and widths do not.
const STAND_IN_FONT = '"DIN Alternate", "Bahnschrift", "Arial Narrow", sans-serif';
const UI_FONT = 'ui-sans-serif, system-ui, "Helvetica Neue", Arial, sans-serif';

/** Measures and draws single lines of text in one font. Characters are code points. */
type Typesetter = {
  /** Line height. */
  height: number;
  /** How the font reads a txt's bytes: "utf-8", or one character per byte. */
  encoding: string | undefined;
  /** How far the pen moves for a character, spacing aside. */
  advance: (code: number) => number;
  /** One line, with the pen starting at `x` and the line's top at `y`. */
  drawLine: (codes: readonly number[], x: number, y: number, colour: string, spacing: number) => void;
};

const standInWidths = new Map<string, Map<number, number>>();

const standInTypesetter = (
  context: CanvasRenderingContext2D,
  height: number,
  encoding: string | undefined
): Typesetter => {
  const font = `${Math.max(6, Math.round(height * 0.78))}px ${STAND_IN_FONT}`;
  let widths = standInWidths.get(font);
  if (!widths) {
    if (standInWidths.size >= 32) standInWidths.clear();
    widths = new Map();
    standInWidths.set(font, widths);
  }
  const known = widths;
  // Control characters (a lone CR or LF) leave a gap, as they do on the display.
  const shown = (code: number) => String.fromCodePoint(code < 32 ? 32 : code);
  const advance = (code: number) => {
    let width = known.get(code);
    if (width === undefined) {
      context.font = font;
      width = context.measureText(shown(code)).width;
      known.set(code, width);
    }
    return width;
  };
  return {
    height,
    encoding,
    advance,
    drawLine: (codes, x, y, colour, spacing) => {
      context.font = font;
      context.fillStyle = colour;
      context.textAlign = "left";
      context.textBaseline = "middle";
      let pen = x;
      for (const code of codes) {
        if (code > 32) context.fillText(shown(code), pen, y + height / 2);
        pen += advance(code) + spacing;
      }
    },
  };
};

const atlasTypesetter = (context: CanvasRenderingContext2D, atlas: GlyphAtlas, encoding: string | undefined): Typesetter => ({
  height: atlas.height,
  encoding: atlas.encoding ?? encoding,
  advance: advanceIn(atlas),
  drawLine: (codes, x, y, colour, spacing) =>
    drawGlyphs(context, atlas, codes, Math.round(x), Math.round(y), colour, spacing),
});

const typesetterFor = (
  context: CanvasRenderingContext2D,
  fontId: number,
  fonts: Font[],
  provider: FontProvider | undefined
): Typesetter => {
  const font = fonts.find((f) => f.id === fontId) ?? fonts[fontId];
  const atlas = provider?.(fontId);
  if (atlas) return atlasTypesetter(context, atlas, font?.encoding);
  return standInTypesetter(context, font?.height ?? 16, font?.encoding);
};

const lineWidth = (typesetter: Typesetter, codes: readonly number[], spacing: number) =>
  codes.reduce((pen, code) => pen + typesetter.advance(code) + spacing, codes.length > 0 ? -spacing : 0);

// ---- Values as the display writes them -------------------------------------------

/** Keeps the last `digits` digits, padding with zeros; 0 leaves it alone. */
const fixDigits = (digits: string, count: number) =>
  count > 0 ? digits.padStart(count, "0").slice(-count) : digits;

/** A Number component's text: `lenth` fixes the digit count, `format` the base. */
export function formatNumber(value: number, digits = 0, format = 0): string {
  if (format === 2) return fixDigits((value >>> 0).toString(16).toUpperCase(), digits);
  const sign = value < 0 ? "-" : "";
  let text = fixDigits(String(Math.abs(value)), digits);
  if (format === 1) text = text.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return sign + text;
}

/** An Xfloat's text: the whole number `value` with `decimals` digits after the point. */
export function formatXfloat(value: number, wholeDigits = 0, decimals = 0): string {
  const sign = value < 0 ? "-" : "";
  const digits = String(Math.abs(value)).padStart(decimals + 1, "0");
  const whole = fixDigits(digits.slice(0, digits.length - decimals), wholeDigits);
  return decimals > 0 ? `${sign}${whole}.${digits.slice(-decimals)}` : sign + whole;
}

/** The text a component holds, after number formatting: a txt as the file's bytes. */
function valueText(component: DisplayComponent): string {
  if (component.type === TYPE.NUMBER) {
    return formatNumber(
      intAttr(component, "val") ?? 0,
      intAttr(component, "lenth") ?? 0,
      intAttr(component, "format") ?? 0
    );
  }
  if (component.type === TYPE.XFLOAT) {
    return formatXfloat(
      intAttr(component, "val") ?? 0,
      intAttr(component, "vvs0") ?? 0,
      intAttr(component, "vvs1") ?? 0
    );
  }
  return textAttr(component, "txt") ?? "";
}

/**
 * The text a component shows, after number formatting and password masking.
 * A txt is still the file's bytes; drawing reads them by the font's encoding.
 */
export function displayText(component: DisplayComponent): string {
  const text = valueText(component);
  return intAttr(component, "pw") === 1 ? "*".repeat([...text].length) : text;
}

// ---- Small helpers ----------------------------------------------------------------

type Context = CanvasRenderingContext2D;
type Box = { x: number; y: number; w: number; h: number };

const colour = (component: DisplayComponent, name: string) => {
  const value = intAttr(component, name);
  return value === undefined ? undefined : rgb565ToHex(value);
};

const picture = (component: DisplayComponent, name: string, images: PictureImages) => {
  const id = intAttr(component, name);
  return id === undefined || id === NONE ? undefined : images.get(id);
};

const clipTo = (context: Context, { x, y, w, h }: Box) => {
  context.beginPath();
  context.rect(x, y, w, h);
  context.clip();
};

/** A crop: the part of a full-screen picture that lies under the box. */
const drawCrop = (context: Context, image: PictureSource | undefined, { x, y, w, h }: Box) => {
  if (image && w > 0 && h > 0) context.drawImage(image, x, y, w, h, x, y, w, h);
};

const drawPictureAt = (context: Context, image: PictureSource | undefined, x: number, y: number) => {
  if (image) context.drawImage(image, x, y);
};

/**
 * Background by fill mode: 0 crop picture, 1 solid colour, 2 picture,
 * 3 transparent. Components without a fill mode are a solid colour.
 */
function drawBackground(
  context: Context,
  component: DisplayComponent,
  images: PictureImages,
  box: Box,
  names: { colour: string; picture: string; crop: string } = { colour: "bco", picture: "pic", crop: "picc" }
) {
  const fill = intAttr(component, "sta") ?? 1;
  if (fill === 0) {
    drawCrop(context, picture(component, names.crop, images), box);
  } else if (fill === 1) {
    const value = colour(component, names.colour);
    if (value) {
      context.fillStyle = value;
      context.fillRect(box.x, box.y, box.w, box.h);
    }
  } else if (fill === 2) {
    drawPictureAt(context, picture(component, names.picture, images), box.x, box.y);
  }
  return fill;
}

/** The two-pixel bevel of the 3D styles: light from the top left. */
function drawBevel(context: Context, { x, y, w, h }: Box, raised: boolean) {
  const edge = (shade: string, inset: number, topLeft: boolean) => {
    context.fillStyle = shade;
    if (topLeft) {
      context.fillRect(x + inset, y + inset, w - 2 * inset, 1);
      context.fillRect(x + inset, y + inset, 1, h - 2 * inset);
    } else {
      context.fillRect(x + inset, y + h - 1 - inset, w - 2 * inset, 1);
      context.fillRect(x + w - 1 - inset, y + inset, 1, h - 2 * inset);
    }
  };
  if (w < 4 || h < 4) return;
  edge(raised ? "#ffffff" : "#000000", 0, true);
  edge(raised ? "#000000" : "#ffffff", 0, false);
  edge(raised ? "#d4d4d4" : "#6b6b6b", 1, true);
  edge(raised ? "#6b6b6b" : "#d4d4d4", 1, false);
}

/** Edge style of a solid-colour box: flat, border, or one of the 3D looks. */
function drawEdge(context: Context, component: DisplayComponent, box: Box, pressed: boolean) {
  const style = intAttr(component, "style") ?? 0;
  if (style === 1) {
    const width = Math.min(intAttr(component, "borderw") ?? 0, Math.floor(Math.min(box.w, box.h) / 2));
    if (width > 0) {
      context.strokeStyle = colour(component, "borderc") ?? "#000";
      context.lineWidth = width;
      context.strokeRect(box.x + width / 2, box.y + width / 2, box.w - width, box.h - width);
    }
  } else if (style === 2) {
    drawBevel(context, box, false);
  } else if (style === 3) {
    drawBevel(context, box, true);
  } else if (style === 4) {
    drawBevel(context, box, !pressed);
  }
}

// ---- Text -------------------------------------------------------------------------

const ASTERISK = 42;

/**
 * A component's text in a text area, set the way the display sets it (the
 * rules are in fonts/layout.ts): the bytes read by the font's encoding,
 * lines broken at CR LF and, with `isbr`, before a character that would pass
 * the right edge, the block placed by `xcen` / `ycen`, glyphs cut at the
 * area's edges. A password field shows one asterisk per character.
 */
function drawTextIn(
  context: Context,
  component: DisplayComponent,
  text: string,
  area: Box,
  fonts: Font[],
  options: ComponentDrawOptions,
  colourName = "pco"
) {
  if (!text || area.w <= 0 || area.h <= 0) return;
  const typesetter = typesetterFor(context, intAttr(component, "font") ?? 0, fonts, options.fontProvider);
  const spacing = intAttr(component, "spax") ?? 0;
  let codes = textCodes(text, typesetter.encoding);
  if (intAttr(component, "pw") === 1) codes = codes.map(() => ASTERISK);
  const block = layoutText(codes, typesetter.advance, typesetter.height, area, {
    xcen: intAttr(component, "xcen"),
    ycen: intAttr(component, "ycen"),
    spax: spacing,
    spay: intAttr(component, "spay"),
    isbr: intAttr(component, "isbr"),
  });
  const ink = colour(component, colourName) ?? "#000";
  context.save();
  clipTo(context, area);
  let y = area.y + block.top;
  for (const line of block.lines) {
    if (y >= area.h + area.y) break;
    typesetter.drawLine(line.codes, area.x + block.left, y, ink, spacing);
    y += block.pitch;
  }
  context.restore();
}

/**
 * Where text may go in a box whose edge is drawn: inside the border. That is
 * `borderw` for the border style and one pixel for the 3D styles.
 */
function insideEdge(component: DisplayComponent, box: Box): Box {
  const style = intAttr(component, "style") ?? 0;
  const inset = style === 1 ? Math.max(0, intAttr(component, "borderw") ?? 0) : style >= 2 && style <= 4 ? 1 : 0;
  return { x: box.x + inset, y: box.y + inset, w: box.w - 2 * inset, h: box.h - 2 * inset };
}

/** A short label in the editor's own type, for placeholders. */
function drawLabel(context: Context, text: string, box: Box, ink: string, size = 11) {
  context.save();
  clipTo(context, box);
  context.font = `${size}px ${UI_FONT}`;
  context.fillStyle = ink;
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillText(text, box.x + box.w / 2, box.y + box.h / 2, Math.max(1, box.w - 6));
  context.restore();
}

// ---- Component types ----------------------------------------------------------------

/** Text, number, xfloat, scrolling text and both kinds of button. */
function drawTextBox(
  context: Context,
  component: DisplayComponent,
  images: PictureImages,
  fonts: Font[],
  options: ComponentDrawOptions
) {
  const box = rectOf(component);
  const isButton = component.type === TYPE.BUTTON || component.type === TYPE.DUAL_STATE_BUTTON;
  const pressed = isButton && (options.pressed === true || intAttr(component, "val") === 1);
  const names = pressed
    ? { colour: "bco2", picture: "pic2", crop: "picc2" }
    : { colour: "bco", picture: "pic", crop: "picc" };
  const fill = drawBackground(context, component, images, box, names);
  if (fill === 1) drawEdge(context, component, box, pressed);
  const area = fill === 1 ? insideEdge(component, box) : box;
  drawTextIn(context, component, valueText(component), area, fonts, options, pressed ? "pco2" : "pco");
}

function drawProgressBar(context: Context, component: DisplayComponent, images: PictureImages) {
  const box = rectOf(component);
  const value = Math.max(0, Math.min(100, intAttr(component, "val") ?? 0));
  const vertical = intAttr(component, "dez") === 1;
  const done: Box = vertical
    ? { x: box.x, y: box.y + box.h - Math.round((box.h * value) / 100), w: box.w, h: Math.round((box.h * value) / 100) }
    : { x: box.x, y: box.y, w: Math.round((box.w * value) / 100), h: box.h };
  const rest: Box = vertical
    ? { x: box.x, y: box.y, w: box.w, h: box.h - done.h }
    : { x: box.x + done.w, y: box.y, w: box.w - done.w, h: box.h };
  const part = (area: Box, colourName: string, pictureName: string) => {
    if (area.w <= 0 || area.h <= 0) return;
    context.save();
    clipTo(context, area);
    if (intAttr(component, "sta") === 1) {
      drawPictureAt(context, picture(component, pictureName, images), box.x, box.y);
    } else {
      context.fillStyle = colour(component, colourName) ?? "#000";
      context.fillRect(area.x, area.y, area.w, area.h);
    }
    context.restore();
  };
  part(rest, "bco", "bpic");
  part(done, "pco", "ppic");
}

function drawSlider(context: Context, component: DisplayComponent, images: PictureImages) {
  const box = rectOf(component);
  const vertical = intAttr(component, "mode") === 1;
  const minimum = intAttr(component, "minval") ?? 0;
  const maximum = intAttr(component, "maxval") ?? 100;
  const value = intAttr(component, "val") ?? minimum;
  const fraction =
    maximum === minimum ? 0 : Math.max(0, Math.min(1, (value - minimum) / (maximum - minimum)));
  // Intelligent displays have a second look for the part already passed, and
  // number their cursor shapes differently.
  const intelligent = hasAttr(component, "bco1") || hasAttr(component, "pic1");
  const shape = intAttr(component, "psta") ?? 0;
  const cursorImage = shape === 1 ? picture(component, "pic2", images) : undefined;

  const across = vertical ? box.w : box.h;
  const along = vertical ? box.h : box.w;
  const wid = intAttr(component, "wid") ?? 255;
  const hig = intAttr(component, "hig") ?? 255;
  // "Auto" sizes are the display's choice; a half-square block stands in.
  let cursorW = wid === 255 ? (vertical ? across : Math.max(6, Math.round(across / 2))) : wid;
  let cursorH = hig === 255 ? (vertical ? Math.max(6, Math.round(across / 2)) : across) : hig;
  if (intelligent && shape === 0 && (wid === 255 || hig === 255)) cursorW = cursorH = across;
  if (cursorImage) {
    [cursorW, cursorH] = pictureSize(cursorImage);
  }
  const travel = Math.max(0, along - (vertical ? cursorH : cursorW));
  const cursorX = vertical ? box.x + (box.w - cursorW) / 2 : box.x + fraction * travel;
  const cursorY = vertical ? box.y + (1 - fraction) * travel : box.y + (box.h - cursorH) / 2;

  context.save();
  clipTo(context, box);
  const fill = drawBackground(context, component, images, box);
  if (intelligent) {
    const centre = vertical ? cursorY + cursorH / 2 : cursorX + cursorW / 2;
    const passed: Box = vertical
      ? { x: box.x, y: centre, w: box.w, h: box.y + box.h - centre }
      : { x: box.x, y: box.y, w: centre - box.x, h: box.h };
    const passedPicture = fill === 0 ? "picc1" : "pic1";
    const hasPassedLook = fill === 1 ? hasAttr(component, "bco1") : picture(component, passedPicture, images);
    if (hasPassedLook && passed.w > 0 && passed.h > 0) {
      context.save();
      clipTo(context, passed);
      drawBackground(context, component, images, box, { colour: "bco1", picture: "pic1", crop: "picc1" });
      context.restore();
    }
  }
  if (cursorImage) {
    context.drawImage(cursorImage, Math.round(cursorX), Math.round(cursorY));
  } else if (shape !== 1) {
    context.fillStyle = colour(component, "pco") ?? "#000";
    if (intelligent && shape === 0) {
      context.beginPath();
      context.ellipse(cursorX + cursorW / 2, cursorY + cursorH / 2, cursorW / 2, cursorH / 2, 0, 0, 2 * Math.PI);
      context.fill();
    } else {
      context.fillRect(Math.round(cursorX), Math.round(cursorY), cursorW, cursorH);
    }
  }
  context.restore();
}

function drawGauge(context: Context, component: DisplayComponent, images: PictureImages) {
  const box = rectOf(component);
  context.save();
  clipTo(context, box);
  drawBackground(context, component, images, box);
  const centreX = box.x + box.w / 2;
  const centreY = box.y + box.h / 2;
  // 0 degrees points left; the angle grows clockwise.
  const angle = ((intAttr(component, "val") ?? 0) * Math.PI) / 180;
  const head = intAttr(component, "up");
  const reach = Math.max(0, Math.min(box.w, box.h) / 2 - 1);
  const length = head !== undefined && head !== 32767 && head > 0 ? Math.min(head, reach) : reach;
  const ink = colour(component, "pco") ?? "#000";
  context.strokeStyle = ink;
  context.lineWidth = Math.max(1, intAttr(component, "wid") ?? 1);
  context.lineCap = "butt";
  context.beginPath();
  context.moveTo(centreX, centreY);
  context.lineTo(centreX - Math.cos(angle) * length, centreY - Math.sin(angle) * length);
  context.stroke();
  const hub = intAttr(component, "hig");
  if (hub !== undefined && hub > 0 && hub < Math.min(box.w, box.h)) {
    context.fillStyle = ink;
    context.beginPath();
    context.arc(centreX, centreY, hub / 2, 0, 2 * Math.PI);
    context.fill();
  }
  context.restore();
}

function drawWaveform(
  context: Context,
  component: DisplayComponent,
  images: PictureImages,
  options: ComponentDrawOptions
) {
  const box = rectOf(component);
  context.save();
  clipTo(context, box);
  drawBackground(context, component, images, box);
  const gridWidth = intAttr(component, "gdw") ?? 0;
  const gridHeight = intAttr(component, "gdh") ?? 0;
  context.fillStyle = colour(component, "gdc") ?? "#000";
  if (gridWidth > 0) {
    for (let x = box.x; x < box.x + box.w; x += gridWidth) context.fillRect(x, box.y, 1, box.h);
  }
  if (gridHeight > 0) {
    for (let y = box.y; y < box.y + box.h; y += gridHeight) context.fillRect(box.x, y, box.w, 1);
  }
  if (options.hints !== false && box.w > 8 && box.h > 8) {
    // The display starts with an empty graph. A sample trace per channel
    // shows the channel colours at design time.
    const channels = Math.max(1, Math.min(4, intAttr(component, "ch") ?? 1));
    for (let channel = 0; channel < channels; channel++) {
      context.strokeStyle = colour(component, `pco${channel}`) ?? "#000";
      context.lineWidth = 1;
      context.beginPath();
      const middle = box.y + (box.h * (channel + 1)) / (channels + 1);
      const swing = Math.min(box.h / (channels + 1) / 1.5, box.h / 4);
      for (let step = 0; step <= box.w; step += 2) {
        const phase = (step / Math.max(24, box.w / 3)) * 2 * Math.PI + channel * 1.3;
        const y = middle - Math.sin(phase) * swing * (0.6 + 0.4 * Math.sin(phase * 0.37 + channel));
        if (step === 0) context.moveTo(box.x + step, y);
        else context.lineTo(box.x + step, y);
      }
      context.stroke();
    }
  }
  context.restore();
}

function drawCheckMark(context: Context, component: DisplayComponent, round: boolean) {
  const { x, y, w, h } = rectOf(component);
  const shape = (inset: number) => {
    context.beginPath();
    if (round) {
      context.arc(x + w / 2, y + h / 2, Math.max(0, Math.min(w, h) / 2 - inset), 0, 2 * Math.PI);
    } else {
      context.rect(x + inset, y + inset, Math.max(0, w - 2 * inset), Math.max(0, h - 2 * inset));
    }
    context.fill();
  };
  context.fillStyle = colour(component, "bco") ?? "#fff";
  shape(0);
  if (intAttr(component, "val")) {
    context.fillStyle = colour(component, "pco") ?? "#000";
    shape(Math.min(w, h) / 4);
  }
}

function drawSwitch(context: Context, component: DisplayComponent) {
  const { x, y, w, h } = rectOf(component);
  const on = intAttr(component, "val") === 1;
  const radius = Math.min(w, h) / 2;
  context.fillStyle = (on ? colour(component, "bco2") : undefined) ?? colour(component, "bco") ?? "#64748b";
  context.beginPath();
  context.roundRect(x, y, w, h, radius);
  context.fill();
  const knob = Math.max(0, radius - 2);
  context.fillStyle = colour(component, "pco") ?? "#fff";
  context.beginPath();
  context.arc(on ? x + w - radius : x + radius, y + h / 2, knob, 0, 2 * Math.PI);
  context.fill();
}

const hashOf = (text: string) => {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 16777619);
  return hash >>> 0;
};

/**
 * A stand-in that reads as a QR code: the three corner markers and timing
 * lines are where a real one has them, the data squares are noise seeded by
 * the text. It can't be scanned.
 */
function drawQrCode(context: Context, component: DisplayComponent, images: PictureImages) {
  const box = rectOf(component);
  const light = colour(component, "bco") ?? "#fff";
  const dark = colour(component, "pco") ?? "#000";
  context.fillStyle = light;
  context.fillRect(box.x, box.y, box.w, box.h);
  const modules = 25;
  const quiet = 1;
  const size = Math.floor(Math.min(box.w, box.h) / (modules + 2 * quiet));
  if (size < 1) return;
  const left = box.x + Math.floor((box.w - size * modules) / 2);
  const top = box.y + Math.floor((box.h - size * modules) / 2);
  let seed = hashOf(textAttr(component, "txt") ?? "") || 1;
  const random = () => {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    return (seed >>> 0) / 4294967296;
  };
  const inFinder = (column: number, row: number) =>
    (column < 8 && row < 8) || (column >= modules - 8 && row < 8) || (column < 8 && row >= modules - 8);
  context.fillStyle = dark;
  for (let row = 0; row < modules; row++) {
    for (let column = 0; column < modules; column++) {
      const noise = random() < 0.48;
      if (inFinder(column, row)) continue;
      const timing = row === 6 || column === 6;
      if (timing ? (row + column) % 2 === 0 : noise) {
        context.fillRect(left + column * size, top + row * size, size, size);
      }
    }
  }
  const finder = (column: number, row: number) => {
    context.fillStyle = dark;
    context.fillRect(left + column * size, top + row * size, 7 * size, 7 * size);
    context.fillStyle = light;
    context.fillRect(left + (column + 1) * size, top + (row + 1) * size, 5 * size, 5 * size);
    context.fillStyle = dark;
    context.fillRect(left + (column + 2) * size, top + (row + 2) * size, 3 * size, 3 * size);
  };
  finder(0, 0);
  finder(modules - 7, 0);
  finder(0, modules - 7);
  if (intAttr(component, "sta") === 1) {
    const logo = picture(component, "pic", images);
    if (logo) {
      const [logoW, logoH] = pictureSize(logo);
      context.drawImage(logo, Math.round(box.x + (box.w - logoW) / 2), Math.round(box.y + (box.h - logoH) / 2));
    }
  }
}

function drawComboBox(
  context: Context,
  component: DisplayComponent,
  images: PictureImages,
  fonts: Font[],
  options: ComponentDrawOptions
) {
  const box = rectOf(component);
  const fill = drawBackground(context, component, images, box);
  if (fill === 1) drawEdge(context, component, box, false);
  const arrow = Math.min(box.h, Math.max(0, box.w / 3));
  drawTextIn(context, component, valueText(component), { ...box, x: box.x + 4, w: box.w - arrow - 4 }, fonts, options);
  // The arrow that opens the list.
  const size = Math.max(3, Math.min(arrow, box.h) / 5);
  const centreX = box.x + box.w - arrow / 2;
  const centreY = box.y + box.h / 2;
  context.fillStyle = colour(component, "pco") ?? "#000";
  context.beginPath();
  context.moveTo(centreX - size, centreY - size / 2);
  context.lineTo(centreX + size, centreY - size / 2);
  context.lineTo(centreX, centreY + size / 2 + 1);
  context.closePath();
  context.fill();
}

function drawTextSelect(
  context: Context,
  component: DisplayComponent,
  images: PictureImages,
  fonts: Font[],
  options: ComponentDrawOptions
) {
  const box = rectOf(component);
  const fill = drawBackground(context, component, images, box);
  if (fill === 1) drawEdge(context, component, box, false);
  const listed = (textAttr(component, "path") ?? textAttr(component, "txt") ?? "")
    .split(/\r\n|\r|\n/)
    .filter((line) => line !== "");
  const items = listed.length > 0 ? listed : ["Option 1", "Option 2", "Option 3"];
  const selected = Math.max(0, Math.min(items.length - 1, intAttr(component, "val") ?? 0));
  const typesetter = typesetterFor(context, intAttr(component, "font") ?? 0, fonts, options.fontProvider);
  const row = typesetter.height + 4;
  const ink = colour(component, "pco") ?? "#000";
  context.save();
  clipTo(context, box);
  const middle = box.y + (box.h - row) / 2;
  // The chosen option sits in the middle between two rules.
  context.fillStyle = ink;
  context.globalAlpha *= 0.5;
  context.fillRect(box.x, Math.round(middle), box.w, 1);
  context.fillRect(box.x, Math.round(middle + row), box.w, 1);
  context.globalAlpha *= 2;
  for (let index = 0; index < items.length; index++) {
    const y = middle + (index - selected) * row;
    if (y + row < box.y || y > box.y + box.h) continue;
    context.save();
    if (index !== selected) context.globalAlpha *= 0.45;
    const codes = textCodes(items[index], typesetter.encoding);
    const width = lineWidth(typesetter, codes, 0);
    typesetter.drawLine(codes, Math.round(box.x + (box.w - width) / 2), Math.round(y + 2), ink, 0);
    context.restore();
  }
  context.restore();
}

function drawLongText(
  context: Context,
  component: DisplayComponent,
  images: PictureImages,
  fonts: Font[],
  options: ComponentDrawOptions
) {
  const box = rectOf(component);
  const fill = drawBackground(context, component, images, box);
  if (fill === 1) drawEdge(context, component, box, false);
  const bar = Math.min(8, box.w / 4);
  const wrapped = {
    ...component,
    attributes: component.attributes
      .filter((a) => a.name !== "isbr" && a.name !== "ycen")
      .concat({ name: "isbr", kind: "int", value: 1, min: 0, max: 1 }),
  };
  drawTextIn(context, wrapped, valueText(component), { ...box, x: box.x + 2, w: box.w - bar - 4 }, fonts, options);
  // The scroll bar at the right edge.
  context.fillStyle = colour(component, "pco") ?? "#000";
  context.save();
  context.globalAlpha *= 0.25;
  context.fillRect(box.x + box.w - bar, box.y, bar, box.h);
  context.globalAlpha *= 2.4;
  context.fillRect(box.x + box.w - bar, box.y, bar, Math.max(6, box.h / 3));
  context.restore();
}

/** A labelled box for components whose content only exists on the display. */
function drawPlaceholder(context: Context, component: DisplayComponent) {
  const box = rectOf(component);
  if (box.w <= 0 || box.h <= 0) return;
  context.save();
  clipTo(context, box);
  context.fillStyle = "#1e293b";
  context.fillRect(box.x, box.y, box.w, box.h);
  // Diagonal hatching, so it can't be mistaken for a drawn component.
  context.strokeStyle = "#334155";
  context.lineWidth = 1;
  context.beginPath();
  for (let offset = -box.h; offset < box.w; offset += 8) {
    context.moveTo(box.x + offset, box.y + box.h);
    context.lineTo(box.x + offset + box.h, box.y);
  }
  context.stroke();
  context.strokeStyle = "#64748b";
  context.setLineDash([4, 3]);
  context.strokeRect(box.x + 0.5, box.y + 0.5, box.w - 1, box.h - 1);
  context.setLineDash([]);
  const label = typeInfo(component.type, component.typeName).label;
  const name = componentName(component);
  const twoLines = box.h >= 34 && name !== "";
  if (twoLines) {
    drawLabel(context, label, { ...box, h: box.h - 14 }, "#e2e8f0", 11);
    drawLabel(context, name, { ...box, y: box.y + 14, h: box.h - 14 }, "#94a3b8", 10);
  } else {
    drawLabel(context, name ? `${label} ${name}` : label, box, "#e2e8f0", 10);
  }
  context.restore();
}

/** Draws one component in place. Non-visual components draw nothing. */
export function drawComponent(
  context: CanvasRenderingContext2D,
  component: DisplayComponent,
  images: PictureImages,
  fonts: Font[],
  options: ComponentDrawOptions = {}
) {
  if (!isVisual(component) || !typeInfo(component.type).visual) return;
  const box = rectOf(component);
  context.save();
  context.globalAlpha = Math.max(0, Math.min(1, (intAttr(component, "aph") ?? 127) / 127));
  switch (component.type) {
    case TYPE.TEXT:
    case TYPE.SCROLLING_TEXT:
    case TYPE.NUMBER:
    case TYPE.XFLOAT:
    case TYPE.BUTTON:
    case TYPE.DUAL_STATE_BUTTON:
      drawTextBox(context, component, images, fonts, options);
      break;
    case TYPE.CROP:
      drawCrop(context, picture(component, "picc", images), box);
      break;
    case TYPE.PICTURE:
      drawPictureAt(context, picture(component, "pic", images), box.x, box.y);
      break;
    case TYPE.PROGRESS_BAR:
      drawProgressBar(context, component, images);
      break;
    case TYPE.SLIDER:
      drawSlider(context, component, images);
      break;
    case TYPE.GAUGE:
      drawGauge(context, component, images);
      break;
    case TYPE.WAVEFORM:
      drawWaveform(context, component, images, options);
      break;
    case TYPE.CHECKBOX:
      drawCheckMark(context, component, false);
      break;
    case TYPE.RADIO:
      drawCheckMark(context, component, true);
      break;
    case TYPE.SWITCH:
      drawSwitch(context, component);
      break;
    case TYPE.QR_CODE:
      drawQrCode(context, component, images);
      break;
    case TYPE.COMBO_BOX:
      drawComboBox(context, component, images, fonts, options);
      break;
    case TYPE.TEXT_SELECT:
      drawTextSelect(context, component, images, fonts, options);
      break;
    case TYPE.SL_TEXT:
      drawLongText(context, component, images, fonts, options);
      break;
    case TYPE.HOTSPOT:
      break;
    default:
      // Video, animation, external picture, file browser, data record, and
      // any type this editor doesn't know.
      drawPlaceholder(context, component);
  }
  context.restore();
}

const isPressed = (pressed: DrawOptions["pressed"], index: number) =>
  pressed === undefined
    ? false
    : typeof pressed === "number"
      ? pressed === index
      : "has" in pressed
        ? pressed.has(index)
        : pressed.includes(index);

export function drawPage(
  context: CanvasRenderingContext2D,
  page: DisplayPage,
  width: number,
  height: number,
  images: PictureImages,
  fonts: Font[],
  options: DrawOptions = {}
) {
  context.clearRect(0, 0, width, height);
  context.fillStyle = "#fff";
  context.fillRect(0, 0, width, height);
  const [background, ...rest] = page.components;
  if (background) {
    const fill = intAttr(background, "sta");
    if (fill === 1) {
      context.fillStyle = colour(background, "bco") ?? "#fff";
      context.fillRect(0, 0, width, height);
    } else if (fill === 2) {
      drawPictureAt(context, picture(background, "pic", images), 0, 0);
    }
  }
  const { pressed, ...shared } = options;
  rest.forEach((component, index) => {
    drawComponent(context, component, images, fonts, {
      ...shared,
      pressed: isPressed(pressed, index + 1),
    });
  });
}
