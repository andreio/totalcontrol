// What the first words of an amp model's record say (tools/nam_model.py, model_words): its
// kind, name, gains and the levels its file gave, and whether the editor shortened its delay
// (namRefit.ts). Read from a slot without the weights.

export interface NamHead {
  channels: number;
  words: number;
  gainIn: number;
  gainOut: number;
  name: string;
  inputLevel: number | null;
  loudness: number | null;
  /** samples the editor's head re-fit made it answer sooner by (namRefit.ts); 0: as its file */
  shift: number;
}

/** Word 10 says what the file gives: bit 0 an input level, bit 1 a loudness (nam_model.py).
 * The editor keeps a re-fit's shift in bits 2 to 5 (namRefit.ts markShift); the firmware reads
 * bit 0 only. */
export const SHIFT_BIT = 2;
export const SHIFT_MASK = 0xf << SHIFT_BIT;

const f32 = (w: number) => new DataView(Uint32Array.of(w).buffer).getFloat32(0, true);

/** The model's own words from the first (at least 11): magic, channels, length, gains, name,
 * input level, loudness, flags. */
export function decodeHead(w: ArrayLike<number>): NamHead {
  let name = "";
  for (let k = 0; k < 3; k++) for (let b = 3; b >= 0; b--) name += String.fromCharCode((w[5 + k] >>> (8 * b)) & 0xff);
  return {
    channels: w[1],
    words: w[2],
    gainIn: f32(w[3]),
    gainOut: f32(w[4]),
    name: name.trim(),
    inputLevel: w[10] & 1 ? f32(w[8]) : null,
    loudness: w[10] & 2 ? f32(w[9]) : null,
    shift: (w[10] & SHIFT_MASK) >>> SHIFT_BIT,
  };
}

/** What a shortened model's mark means, in words. */
export const shortenedText = (shift: number) =>
  `Shortened in the editor by ${shift} ${shift === 1 ? "sample" : "samples"} (${(shift / 48).toFixed(2)} ms): it answers that much sooner than its .nam file`;

export const modelKind = (channels: number) =>
  channels === 8 ? "A2-Full" : channels === 3 ? "A2-Lite" : `${channels} channels`;
