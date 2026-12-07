// What a person chose for the page itself, kept in this browser (and nowhere else): whether the
// advanced views (diagnostics) are shown. A browser that keeps nothing just starts without them.

import React from "react";

const KEY = "amplifire.advanced";
const listeners = new Set<() => void>();

function read(): boolean {
  try {
    return localStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
}

let advanced = read();

export function setAdvanced(on: boolean) {
  advanced = on;
  try {
    localStorage.setItem(KEY, on ? "1" : "0");
  } catch {
    // kept for this visit only
  }
  for (const fn of listeners) fn();
}

/** Whether the advanced views are shown, and the setter. */
export function useAdvanced(): [boolean, (on: boolean) => void] {
  const on = React.useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    () => advanced
  );
  return [on, setAdvanced];
}
