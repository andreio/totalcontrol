// A cabinet's frequency response at the frequencies the pane draws (logFreqs(240)), from its
// taps (48 kHz) and gain, smoothed over a sixth of an octave as such responses are usually
// shown (the raw response of a 1024-tap IR is a comb of narrow peaks above a few kHz).

import { magnitudeDb } from "./irprep.ts";
import { logFreqs } from "./eq.ts";

const NFFT = 8192;
export const RESP_FREQS = logFreqs(240);

/** 20 log10 |gain x H| at RESP_FREQS, from the taps; `octaves`: the smoothing's width. */
export function responseDb(h: ArrayLike<number>, gain = 1, fs = 48000, octaves = 1 / 6): Float64Array {
  let n = NFFT;
  while (n < h.length) n *= 2;
  const bins = magnitudeDb(h, n);
  const power = Float64Array.from(bins, (d) => Math.pow(10, d / 10));
  const g = 20 * Math.log10(Math.max(gain, 1e-12));
  const half = Math.pow(2, octaves / 2);
  return Float64Array.from(RESP_FREQS, (f) => {
    const lo = Math.max(1, Math.floor(((f / half) * n) / fs));
    const hi = Math.min(power.length - 1, Math.max(lo, Math.ceil(((f * half) * n) / fs)));
    let sum = 0;
    for (let k = lo; k <= hi; k++) sum += power[k];
    return 10 * Math.log10(Math.max(sum / (hi - lo + 1), 1e-30)) + g;
  });
}
