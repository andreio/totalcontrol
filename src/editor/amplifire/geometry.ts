// The pictures' geometry: their width as laid out, and the log-frequency / dB axes.

import React from "react";

export function useWidth<T extends HTMLElement>(): [React.RefObject<T>, number] {
  const ref = React.useRef<T>(null);
  const [width, setWidth] = React.useState(0);
  const watched = React.useRef<{ el: T | null; ro: ResizeObserver | null }>({ el: null, ro: null });
  // after every render: the element the ref is on now is the one watched (a page that draws
  // another picture in its place, the delay's for the Doubler's, hands the ref to a new element)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  React.useLayoutEffect(() => {
    const el = ref.current;
    const w = watched.current;
    if (el === w.el) return;
    w.ro?.disconnect();
    w.el = el;
    w.ro = null;
    if (!el) return;
    setWidth(el.clientWidth);
    w.ro = new ResizeObserver(() => setWidth(el.clientWidth));
    w.ro.observe(el);
  });
  React.useEffect(() => () => {
    watched.current.ro?.disconnect();
    // Strict Mode replays effects on mount; let the next setup observe the element again.
    watched.current = { el: null, ro: null };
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
