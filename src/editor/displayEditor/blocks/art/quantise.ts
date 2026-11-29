// What the display will show: RGB565.
//
// The picture encoder keeps the top 5, 6 and 5 bits of each channel, and the
// display (like the editor) shows them with the top bits repeated below. So a
// channel has 32 or 64 levels, and the result here is written in exactly
// those levels: quantising twice changes nothing, and the encoder stores what
// the preview showed.
//
// Dithering is ordered (a fixed 4 by 4 threshold pattern), not error
// diffusion, for three reasons that matter for this display:
//  - a pixel's result depends only on its own colour and position, so a block
//    quantised alone is pixel-identical to the same block quantised as part of
//    a full-screen sheet, and two state sheets differ only where the blocks
//    differ. Crops that swap between sheets leave no seam. Error diffusion
//    spreads every difference down and to the right.
//  - a colour that is already one of the display's stays untouched; the art
//    uses such colours for all flat areas, so only edges and gradients dither
//    and the pictures still compress to long runs.
//  - at 128 pixels per inch the 4 by 4 pattern is too fine to see from where
//    the device is used, while diffusion's worms show on the short gradients
//    this art has (glows, shadow lines).
// Error diffusion is still offered ("diffusion") for photographs.

const EXPAND5 = new Uint8Array(32);
const EXPAND6 = new Uint8Array(64);
for (let i = 0; i < 32; i++) EXPAND5[i] = (i << 3) | (i >> 2);
for (let i = 0; i < 64; i++) EXPAND6[i] = (i << 2) | (i >> 4);

/** For each 8-bit value: the level at or below it, and how far it is towards the next (0 to 1). */
function tables(expand: Uint8Array): { low: Uint8Array; part: Float32Array } {
  const low = new Uint8Array(256);
  const part = new Float32Array(256);
  let level = 0;
  for (let v = 0; v < 256; v++) {
    while (level + 1 < expand.length && expand[level + 1] <= v) level++;
    low[v] = level;
    part[v] = level + 1 < expand.length ? (v - expand[level]) / (expand[level + 1] - expand[level]) : 0;
  }
  return { low, part };
}

const T5 = tables(EXPAND5);
const T6 = tables(EXPAND6);

// The classic 4 by 4 ordered-dither matrix, as thresholds between 0 and 1.
const BAYER4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16);

export type DitherMode = boolean | "ordered" | "diffusion";

function copyOf(image: ImageData): ImageData {
  return new ImageData(new Uint8ClampedArray(image.data), image.width, image.height);
}

function nearest(data: Uint8ClampedArray): void {
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] === 0) continue;
    data[i] = EXPAND5[T5.low[data[i]] + (T5.part[data[i]] >= 0.5 ? 1 : 0)];
    data[i + 1] = EXPAND6[T6.low[data[i + 1]] + (T6.part[data[i + 1]] >= 0.5 ? 1 : 0)];
    data[i + 2] = EXPAND5[T5.low[data[i + 2]] + (T5.part[data[i + 2]] >= 0.5 ? 1 : 0)];
  }
}

function ordered(data: Uint8ClampedArray, width: number, height: number, ox: number, oy: number): void {
  for (let y = 0; y < height; y++) {
    const row = ((y + oy) & 3) * 4;
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      if (data[i + 3] === 0) continue;
      const t = BAYER4[row + ((x + ox) & 3)];
      // Green steps the other way round from red and blue, so where the three
      // would rise together (greys) the brightness changes in half steps.
      const tg = 1 - t;
      data[i] = EXPAND5[T5.low[data[i]] + (T5.part[data[i]] > t ? 1 : 0)];
      data[i + 1] = EXPAND6[T6.low[data[i + 1]] + (T6.part[data[i + 1]] > tg ? 1 : 0)];
      data[i + 2] = EXPAND5[T5.low[data[i + 2]] + (T5.part[data[i + 2]] > t ? 1 : 0)];
    }
  }
}

/** Floyd-Steinberg, alternating direction row by row. */
function diffusion(data: Uint8ClampedArray, width: number, height: number): void {
  const expand = [EXPAND5, EXPAND6, EXPAND5];
  const table = [T5, T6, T5];
  let current = new Float32Array((width + 2) * 3);
  let next = new Float32Array((width + 2) * 3);
  for (let y = 0; y < height; y++) {
    const forward = (y & 1) === 0;
    next.fill(0);
    for (let step = 0; step < width; step++) {
      const x = forward ? step : width - 1 - step;
      const i = (y * width + x) * 4;
      if (data[i + 3] === 0) continue;
      for (let c = 0; c < 3; c++) {
        const wanted = Math.max(0, Math.min(255, data[i + c] + current[(x + 1) * 3 + c]));
        const v = Math.round(wanted);
        const level = table[c].low[v] + (table[c].part[v] >= 0.5 ? 1 : 0);
        const shown = expand[c][level];
        const error = wanted - shown;
        data[i + c] = shown;
        const ahead = forward ? 1 : -1;
        current[(x + 1 + ahead) * 3 + c] += (error * 7) / 16;
        next[(x + 1 - ahead) * 3 + c] += (error * 3) / 16;
        next[(x + 1) * 3 + c] += (error * 5) / 16;
        next[(x + 1 + ahead) * 3 + c] += error / 16;
      }
    }
    [current, next] = [next, current];
  }
}

/**
 * The image as the display shows it. `dither`: false = nearest colour,
 * true or "ordered" = the 4 by 4 pattern, "diffusion" = error diffusion.
 * `origin` is where the image's top left pixel sits on the screen, so that a
 * block's own picture carries the same pattern as the sheet it lies on.
 * The size and the alpha stay; invisible pixels are left alone.
 */
export function quantise565(image: ImageData, dither: DitherMode, origin?: { x: number; y: number }): ImageData {
  const out = copyOf(image);
  if (dither === "diffusion") diffusion(out.data, out.width, out.height);
  else if (dither) ordered(out.data, out.width, out.height, Math.round(origin?.x ?? 0), Math.round(origin?.y ?? 0));
  else nearest(out.data);
  return out;
}
