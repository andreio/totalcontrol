import { DILATION, FULL, HEAD_TAPS, KERNEL, LITE, SLOPE, split, weightCount } from "./namModel.ts";

export interface NamProbe {
  channels: number;
  weights: Float64Array;
  gainIn: number;
  gainOut: number;
}

export interface NamTiming {
  initial: number;
  onset: number;
  peak: number;
  response: Float32Array;
}

export type NamTimingResult = { timing: NamTiming } | { error: string };

export const ONSET_PERCENT = 5;

/** A2's response to the same half-scale click as the pedal diagnostic, without the pedal.
 * Row zero is the steady state for silence, including each layer's bias. Row one is the
 * click. Process each layer backwards so all its earlier taps still see the layer's input. */
export function measureNamTiming({ channels: c, weights, gainIn, gainOut }: NamProbe): NamTiming {
  if ((c !== FULL && c !== LITE) || weights.length !== weightCount(c)) {
    throw new Error("Expected a complete A2-Full or A2-Lite capture.");
  }
  const w = Float32Array.from(weights);
  const layout = split(c);
  const length = KERNEL.reduce((n, k, i) => n + (k - 1) * DILATION[i], HEAD_TAPS);
  const x = new Float32Array((length + 1) * c);
  const head = new Float32Array(x.length);
  const active = new Float32Array(c);
  const click = Math.fround(0.5 * gainIn);
  for (let j = 0; j < c; j++) x[c + j] = w[layout.rech + j] * click;

  for (const [l, layer] of layout.layers.entries()) {
    const { k, conv, bias, mixin, w1, b1 } = layer;
    const stride = DILATION[l] * c;
    for (let row: number = length * c; row >= 0; row -= c) {
      for (let i = 0; i < c; i++) {
        let v = w[bias + i];
        for (let tap = 0; tap < k; tap++) {
          const read = Math.max(0, row - (k - 1 - tap) * stride);
          let wi = conv + i * c * k + tap;
          for (let j = 0; j < c; j++, wi += k) v += w[wi] * x[read + j];
        }
        if (row === c) v += w[mixin + i] * click;
        active[i] = v < 0 ? v * SLOPE : v;
        head[row + i] += active[i];
      }
      if (l === layout.layers.length - 1) continue;
      for (let i = 0; i < c; i++) {
        let residual = w[b1 + i];
        for (let j = 0; j < c; j++) residual += w[w1 + i * c + j] * active[j];
        x[row + i] += residual;
      }
    }
  }

  // Subtract the silent response before the linear head (its own bias cancels too).
  const response = new Float32Array(length);
  let peak = 0;
  for (let n = 0; n < length; n++) {
    let y = 0;
    for (let lag = 0; lag < HEAD_TAPS && lag <= n; lag++) {
      const row = (n + 1 - lag) * c;
      for (let j = 0; j < c; j++) {
        y += (head[row + j] - head[j]) * w[layout.head + (j + 1) * HEAD_TAPS - 1 - lag];
      }
    }
    response[n] = y * w[layout.scale] * gainOut;
    if (!Number.isFinite(response[n])) throw new Error("The capture produced an invalid response.");
    if (Math.abs(response[n]) > Math.abs(response[peak])) peak = n;
  }
  const magnitude = Math.abs(response[peak]);
  if (magnitude < 1e-7) throw new Error("The capture was too quiet to measure.");
  const initial = response.findIndex(v => v !== 0);
  const onset = response.findIndex(v => Math.abs(v) > (ONSET_PERCENT / 100) * magnitude);
  return { initial, onset, peak, response };
}
