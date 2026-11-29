// Hooks and helpers of the inspector that are not components.

import React from "react";

const PREFIX = "nextionInspector.";
const memory = new Map<string, unknown>();
const listeners = new Set<() => void>();

const read = <T,>(key: string, fallback: T): T => {
  if (memory.has(key)) return memory.get(key) as T;
  let value = fallback;
  try {
    const stored = localStorage.getItem(PREFIX + key);
    if (stored !== null) value = JSON.parse(stored) as T;
  } catch {
    // Storage may be unavailable or hold something else; the fallback stands.
  }
  memory.set(key, value);
  return value;
};

const write = (key: string, value: unknown) => {
  memory.set(key, value);
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify(value));
  } catch {
    // Remembered for this session only.
  }
  listeners.forEach((listener) => listener());
};

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/**
 * State shared by every inspector on the page and kept across reloads, so a
 * collapsed group stays collapsed when another component is selected.
 */
export function useRemembered<T>(key: string, fallback: T) {
  const value = React.useSyncExternalStore(subscribe, () => read(key, fallback));
  const set = React.useCallback(
    (next: T | ((previous: T) => T)) =>
      write(key, typeof next === "function" ? (next as (p: T) => T)(read(key, fallback)) : next),
    // The fallback only matters before the first write.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [key]
  );
  return [value, set] as const;
}

export type Range = { min: number; max: number };

export const clamp = (value: number, { min, max }: Range) => Math.max(min, Math.min(max, value));

/**
 * Dragging sideways over the element changes the number, one unit per pixel
 * (ten with Shift), the way design tools scrub values.
 */
export function useScrub({
  value,
  range,
  disabled,
  onChange,
  onEnd,
}: {
  value: number | undefined;
  range: Range;
  disabled?: boolean;
  onChange: (value: number) => void;
  onEnd: () => void;
}) {
  const drag = React.useRef<{ startX: number; startValue: number; moved: boolean } | null>(null);
  if (disabled || value === undefined) return {};
  return {
    style: { cursor: "ew-resize", touchAction: "none" } as React.CSSProperties,
    onPointerDown: (event: React.PointerEvent<HTMLElement>) => {
      if (event.button !== 0) return;
      event.preventDefault();
      event.currentTarget.setPointerCapture(event.pointerId);
      drag.current = { startX: event.clientX, startValue: value, moved: false };
    },
    onPointerMove: (event: React.PointerEvent<HTMLElement>) => {
      const state = drag.current;
      if (!state) return;
      const delta = Math.round(event.clientX - state.startX) * (event.shiftKey ? 10 : 1);
      if (delta === 0 && !state.moved) return;
      state.moved = true;
      onChange(clamp(state.startValue + delta, range));
    },
    onPointerUp: () => {
      const state = drag.current;
      drag.current = null;
      if (state?.moved) onEnd();
    },
    onPointerCancel: () => {
      const state = drag.current;
      drag.current = null;
      if (state?.moved) onEnd();
    },
  };
}

/** Bytes the text takes on the display. Text is stored one byte per character. */
export const byteLength = (text: string) => text.length;

/** Characters the project file can't hold yet (anything beyond Latin-1). */
export const unstorable = (text: string) => [...text].filter((c) => c.charCodeAt(0) > 255 || c.length > 1);

