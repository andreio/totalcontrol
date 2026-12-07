// The pictures' geometry: their width as laid out, and the log-frequency / dB axes.

import React from "react";

export function useWidth<T extends HTMLElement>(): [React.RefObject<T>, number] {
  const ref = React.useRef<T>(null);
  const [width, setWidth] = React.useState(0);
  React.useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    setWidth(el.clientWidth);
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, width];
}

const F_LO = 20;
const F_HI = 20000;

export const freqToX = (f: number, w: number) => (Math.log(f / F_LO) / Math.log(F_HI / F_LO)) * w;
export const xToFreq = (x: number, w: number) => F_LO * Math.pow(F_HI / F_LO, Math.min(1, Math.max(0, x / w)));
export const dbToY = (db: number, h: number, range: number) => h / 2 - (db / range) * (h / 2);
export const yToDb = (y: number, h: number, range: number) => ((h / 2 - y) / (h / 2)) * range;

export const freqLabel = (f: number) => (f >= 1000 ? `${f / 1000}k` : String(f));

/** An SVG path through points (x, y). */
export function pathOf(xs: ArrayLike<number>, ys: ArrayLike<number>) {
  let d = "";
  for (let i = 0; i < xs.length; i++) d += `${i ? "L" : "M"}${xs[i].toFixed(1)} ${ys[i].toFixed(1)}`;
  return d;
}
