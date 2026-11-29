// What the editor remembers in this browser, none of which is in the project
// file: how the canvas is shown, and which components are locked or hidden
// while editing.

import React from "react";
import { DisplayComponent, DisplayPage } from "../api";
import { componentName } from "../model";

export type Prefs = {
  /** Snap to other components and the page while dragging. */
  snap: boolean;
  /** Dashed outlines around every component. */
  outlines: boolean;
  /** Pixel grid, shown from 600% up. */
  grid: boolean;
  rulers: boolean;
  /** Draw the art of blocks in the display's own colours (RGB565, dithered) instead of as drawn. */
  display: boolean;
};

const DEFAULT_PREFS: Prefs = { snap: true, outlines: true, grid: true, rulers: false, display: false };

function read<T>(key: string, fallback: T): T {
  try {
    const text = localStorage.getItem(key);
    return text === null ? fallback : { ...fallback, ...JSON.parse(text) };
  } catch {
    return fallback;
  }
}

function write(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage may be full or switched off; the setting then lasts for this visit.
  }
}

export function usePrefs() {
  const [prefs, setPrefs] = React.useState(() => read("displayEditor.prefs", DEFAULT_PREFS));
  const change = React.useCallback((changed: Partial<Prefs>) => {
    setPrefs((current) => {
      const next = { ...current, ...changed };
      write("displayEditor.prefs", next);
      return next;
    });
  }, []);
  return [prefs, change] as const;
}

export type LayerFlag = "locked" | "hidden";

type Flags = Record<LayerFlag, string[]>;

const NO_FLAGS: Flags = { locked: [], hidden: [] };

/** How a component is known across visits: by its page and its name. */
export const layerId = (page: DisplayPage, component: DisplayComponent) =>
  `${page.name}.${componentName(component)}`;

/**
 * Components locked (can't be picked or moved on the canvas) or hidden (not
 * drawn) while editing. This is the editor's own state, kept per project
 * name; it changes nothing on the display.
 */
export function useLayerFlags(projectName: string | undefined) {
  const key = `displayEditor.layers.${projectName ?? ""}`;
  const [flags, setFlags] = React.useState<Flags>(NO_FLAGS);
  React.useEffect(() => {
    setFlags(projectName === undefined ? NO_FLAGS : read(key, NO_FLAGS));
  }, [key, projectName]);

  const setFlag = React.useCallback(
    (flag: LayerFlag, ids: string[], on: boolean) => {
      setFlags((current) => {
        const set = new Set(current[flag]);
        for (const id of ids) {
          if (on) set.add(id);
          else set.delete(id);
        }
        const next = { ...current, [flag]: [...set] };
        write(key, next);
        return next;
      });
    },
    [key]
  );

  const locked = React.useMemo(() => new Set(flags.locked), [flags.locked]);
  const hidden = React.useMemo(() => new Set(flags.hidden), [flags.hidden]);
  return { locked, hidden, setFlag };
}
