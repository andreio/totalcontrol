// What preset the pedal starts on (firmware 1.1.2, schema 0x920b634d on): `sys.start_last`
// "Start on", Start preset (the fixed one, `sys.start`) or Last used: the pedal then writes the
// number of the preset he settled on (about four seconds on a stored preset) into the stored
// settings' start preset, and starts on it, as stored. A schema without the setting: Setup as
// before. No React here.

import type { Schema, SchemaParam } from "./schema.ts";

export interface StartSettings {
  /** sys.start: the preset it starts on (0-based). */
  start: SchemaParam;
  /** sys.start_last: Start preset or Last used. */
  last: SchemaParam;
  /** The raw values of the two choices. */
  fixed: number;
  lastUsed: number;
}

export function startOf(schema: Schema): StartSettings | null {
  const start = schema.param("sys.start");
  const last = schema.param("sys.start_last");
  if (!start || !last || last.type !== "enum") return null;
  const lastUsed = last.values.findIndex((v) => /last/i.test(v));
  const fixed = last.values.findIndex((v) => /start preset/i.test(v));
  if (lastUsed < 0 || fixed < 0) return null;
  return { start, last, fixed, lastUsed };
}

/** The line under the choice: what "the last one used" means. */
export const START_LAST_TEXT = "The last one used: the preset as it is stored, remembered once you have stayed on it for a few seconds.";
