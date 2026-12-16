// What a person chose for the page itself, kept in this browser (and nowhere else): whether the
// advanced views (diagnostics) are shown, and whether an amp model's delay is shortened when it
// is added. A browser that keeps nothing just starts without either.

import React from "react";

/** A choice kept under `key`, off until it is made, with whoever shows it told of a change. */
function booleanPref(key: string) {
  const listeners = new Set<() => void>();
  let on = false;
  try {
    on = localStorage.getItem(key) === "1";
  } catch {
    // nothing kept
  }
  const set = (v: boolean) => {
    on = v;
    try {
      localStorage.setItem(key, v ? "1" : "0");
    } catch {
      // kept for this visit only
    }
    for (const fn of listeners) fn();
  };
  const subscribe = (fn: () => void) => {
    listeners.add(fn);
    return () => {
      listeners.delete(fn);
    };
  };
  return { set, use: (): [boolean, (v: boolean) => void] => [React.useSyncExternalStore(subscribe, () => on), set] };
}

const advanced = booleanPref("amplifire.advanced");
const shortenNam = booleanPref("amplifire.namShorten");

export const setAdvanced = advanced.set;

/** Whether the advanced views are shown, and the setter. */
export function useAdvanced(): [boolean, (on: boolean) => void] {
  return advanced.use();
}

/** Whether a .nam capture is re-fitted to answer sooner when it is added (off unless the person
 * turned it on), and the setter. */
export function useShortenNam(): [boolean, (on: boolean) => void] {
  return shortenNam.use();
}
