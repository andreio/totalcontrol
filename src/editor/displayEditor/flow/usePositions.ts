// Where the user has put nodes, kept in the browser per project. The layout
// works with nothing stored; this only remembers what was dragged.

import React from "react";
import type { Point, Positions } from "./layout";

const PREFIX = "displayEditor.flow.positions.";

const read = (project: string): Positions => {
  try {
    const stored = JSON.parse(localStorage.getItem(PREFIX + project) ?? "{}");
    if (!stored || typeof stored !== "object") return {};
    const out: Positions = {};
    for (const [key, value] of Object.entries(stored as Record<string, Partial<Point>>)) {
      if (typeof value?.x === "number" && typeof value?.y === "number") out[key] = { x: value.x, y: value.y };
    }
    return out;
  } catch {
    return {};
  }
};

const write = (project: string, positions: Positions) => {
  try {
    if (Object.keys(positions).length === 0) localStorage.removeItem(PREFIX + project);
    else localStorage.setItem(PREFIX + project, JSON.stringify(positions));
  } catch {
    // Remembered for this visit only.
  }
};

/** Positions by a name that survives reordering: a page's name, "firmware". */
export function usePositions(project: string) {
  const [positions, setPositions] = React.useState<Positions>(() => read(project));
  const [loadedFor, setLoadedFor] = React.useState(project);
  if (loadedFor !== project) {
    setLoadedFor(project);
    setPositions(read(project));
  }
  const move = React.useCallback(
    (key: string, point: Point, keep: boolean) => {
      setPositions((previous) => {
        const next = { ...previous, [key]: point };
        if (keep) write(project, next);
        return next;
      });
    },
    [project]
  );
  const reset = React.useCallback(() => {
    setPositions({});
    write(project, {});
  }, [project]);
  return { positions, move, reset };
}
