// Colour arithmetic for the block art. Colours are [r, g, b], 0 to 255.
//
// The display is RGB565. Every flat colour the art uses is first moved onto
// the display's grid (`snap`), so large areas need no dithering and compress
// to long runs; only edges and the few gradients fall between two levels.

export type RGB = readonly [number, number, number];

const clamp255 = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : Math.round(v));

/** "#rrggbb" or "#rgb"; anything else gives the fallback. */
export function parseColour(text: string | undefined, fallback: RGB = [255, 0, 255]): RGB {
  if (typeof text !== "string") return fallback;
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(text.trim());
  if (!m) return fallback;
  const h = m[1].length === 3 ? m[1].replace(/./g, "$&$&") : m[1];
  const n = parseInt(h, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function toHex(c: RGB): string {
  return "#" + c.map((v) => clamp255(v).toString(16).padStart(2, "0")).join("");
}

/** A CSS colour for canvas styles. */
export function css(c: RGB, alpha = 1): string {
  return alpha >= 1 ? `rgb(${c[0]},${c[1]},${c[2]})` : `rgba(${c[0]},${c[1]},${c[2]},${Math.round(alpha * 1000) / 1000})`;
}

/** The display's nearest colour: 5, 6 and 5 bits, expanded by repeating the top bits. */
export function snap(c: RGB): RGB {
  const r = Math.round((clamp255(c[0]) * 31) / 255);
  const g = Math.round((clamp255(c[1]) * 63) / 255);
  const b = Math.round((clamp255(c[2]) * 31) / 255);
  return [(r << 3) | (r >> 2), (g << 2) | (g >> 4), (b << 3) | (b >> 2)];
}

/** The RGB565 value the display stores for a colour (top bits, as the picture encoder takes them). */
export function to565(c: RGB): number {
  const s = snap(c);
  return ((s[0] >> 3) << 11) | ((s[1] >> 2) << 5) | (s[2] >> 3);
}

/** `a` moved `t` of the way to `b` (0 = a, 1 = b), on the display's grid. */
export function mix(a: RGB, b: RGB, t: number): RGB {
  return snap([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]);
}

const BLACK: RGB = [0, 0, 0];
const WHITE: RGB = [255, 255, 255];

export const darken = (c: RGB, t: number) => mix(c, BLACK, t);
export const lighten = (c: RGB, t: number) => mix(c, WHITE, t);

/** Relative luminance, 0 (black) to 1 (white). */
export function luminance(c: RGB): number {
  const f = (v: number) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]);
}

export function contrast(a: RGB, b: RGB): number {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** Whichever of two inks reads better on a ground. */
export function inkOn(ground: RGB, first: RGB, second: RGB): RGB {
  return contrast(ground, first) >= contrast(ground, second) ? first : second;
}
