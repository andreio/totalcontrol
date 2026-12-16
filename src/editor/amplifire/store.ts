// The pane's one session with the pedal, kept while the app runs (switching to another pane
// and back keeps the connection), and the hooks that read it. Each control subscribes to its
// own parameter only, the meters to the meters only: a turned knob or a meter update
// re-renders what shows it and nothing else.

import React from "react";
import schemaText from "@/amplifire/schema.json?raw";
import { Schema } from "@/amplifire/schema";
import { Session } from "@/amplifire/session";
import { buildChain, type Chain } from "@/amplifire/chain";
import { Marks, type Hints } from "@/amplifire/marks";
import type { SchemaParam } from "@/amplifire/schema";
import { limitsOff, limitsParam } from "@/amplifire/limits";

// hints.ts stands in for the marks schema.json does not carry yet. It is looked for, not
// imported, so that deleting the file is all it takes once the schema has them.
const hints = Object.values(import.meta.glob<{ HINTS: Hints }>("@/amplifire/hints.ts", { eager: true }))[0]?.HINTS;

// The schemas of images before the shipped one, which the editor still serves: a pedal that
// reports one of their hashes is edited with it (connect.ts). scripts/copy-amplifire-schema.mjs
// keeps the schema it replaces there. Loaded only when such a pedal is met (a file of its own in
// the built page).
const olderLoaders = Object.values(import.meta.glob<string>("@/amplifire/schemas/*.json", { query: "?raw", import: "default" }));

let session: Session | null = null;
let marks: Marks | null = null;
let chain: Chain | null = null;
let shippedSchema: Schema | null = null;
const older = new Map<number, Schema>();

/** The schema this editor ships (the newest image's). */
export function shipped(): Schema {
  if (!shippedSchema) shippedSchema = Schema.parse(schemaText);
  return shippedSchema;
}

/** The schema of a pedal with this hash, if the editor knows it: the shipped one, or one kept
 * for an older image. */
export async function knownSchema(hash: number): Promise<Schema | null> {
  if (shipped().hash === hash >>> 0) return shipped();
  if (!older.size) {
    for (const load of olderLoaders) {
      const s = Schema.parse(await load());
      older.set(s.hash, s);
    }
  }
  return older.get(hash >>> 0) ?? null;
}

function newSession(schema: Schema) {
  // meter words the hints name beyond the schema's: read where a reply is long enough
  for (const [name, word] of Object.entries(hints?.meters ?? {})) schema.proto.meter[name] ??= word;
  return new Session(schema);
}

export function getSession(): Session {
  if (!session) session = newSession(shipped());
  return session;
}

// Which schema the pane works with: the views are built anew when it changes.
let generation = 0;
const generationListeners = new Set<() => void>();

/** Works with another schema from now on (a pedal of an older image); the views follow. */
export function switchSchema(schema: Schema) {
  if (session?.schema === schema) return;
  session = newSession(schema);
  marks = null;
  chain = null;
  generation++;
  for (const fn of generationListeners) fn();
}

/** Changes when the pane's schema changes: a key for the views built from it. */
export function useSchemaGeneration() {
  return React.useSyncExternalStore(
    (fn) => {
      generationListeners.add(fn);
      return () => generationListeners.delete(fn);
    },
    () => generation
  );
}

export function getMarks(): Marks {
  if (!marks) marks = new Marks(getSession().schema, hints);
  return marks;
}

export function getChain(): Chain {
  if (!chain) chain = buildChain(getMarks());
  return chain;
}

export function useView() {
  const s = getSession();
  const view = React.useSyncExternalStore(s.subscribe, s.getView);
  // Polling must still follow the pedal's actual preset until the user saves.
  return React.useMemo(() => view.emptyTarget === null ? view : {
    ...view, preset: view.emptyTarget, currentEmpty: true, stored: null,
  }, [view]);
}

/** One parameter's raw value. */
export function useParam(index: number | undefined): number {
  const s = getSession();
  const subscribe = React.useCallback(
    (fn: () => void) => (index === undefined ? () => {} : s.subscribeParam(index, fn)),
    [s, index]
  );
  return React.useSyncExternalStore(subscribe, () => (index === undefined ? 0 : s.values[index]));
}

/** Re-renders when any value changes; returns the values. */
export function useValues(): Int16Array {
  const s = getSession();
  React.useSyncExternalStore(s.subscribeValues, s.getValuesVersion);
  return s.values;
}

/** Re-renders when one of these parameters changes. */
export function useParams(indices: number[]): Int16Array {
  const s = getSession();
  const key = indices.join(",");
  const version = React.useRef(0);
  const subscribe = React.useCallback(
    (fn: () => void) => {
      const offs = key
        .split(",")
        .filter(Boolean)
        .map((i) =>
          s.subscribeParam(Number(i), () => {
            version.current++;
            fn();
          })
        );
      return () => offs.forEach((off) => off());
    },
    [s, key]
  );
  React.useSyncExternalStore(subscribe, () => version.current);
  return s.values;
}

export function useMeters() {
  const s = getSession();
  return React.useSyncExternalStore(s.subscribeMeters, s.getMeters);
}

/** The diagnostics' table, read while a component using this is shown (`read` false: what
 * was read last, without asking for more). */
export function useDiag(read = true) {
  const s = getSession();
  const subscribe = React.useCallback((fn: () => void) => (read ? s.subscribeDiag(fn) : () => {}), [s, read]);
  return React.useSyncExternalStore(subscribe, s.getDiag);
}

/** Late samples, the amp DSP late or lost (session.ts Alarms). With `readTable` the
 * diagnostics' table is read while this is shown: its counters stand in for meter words the
 * firmware does not have yet; without, what the meters and the last read of it say. */
export function useAlarms(readTable = true) {
  const s = getSession();
  const subscribe = React.useCallback(
    (fn: () => void) => {
      const offs = [s.subscribeMeters(fn), ...(readTable && s.needsTable ? [s.subscribeDiag(fn)] : [])];
      return () => offs.forEach((off) => off());
    },
    [s, readTable]
  );
  return React.useSyncExternalStore(subscribe, s.getAlarms);
}

/** Whether the load account's limits are off (limits.ts); null: this pedal has no such
 * setting. */
export function useLimitsOff(): boolean | null {
  const s = getSession();
  const raw = useParam(limitsParam(s.schema)?.index);
  const flags = useView().flags;
  return React.useMemo(() => {
    void raw; // (the setting's value is read through s.values)
    return limitsOff(s.schema, s.values, flags);
  }, [s, raw, flags]);
}

/** Calls fn on each meter update without re-rendering (for bars drawn by hand). */
export function useMeterEffect(fn: (m: ReturnType<Session["getMeters"]>) => void) {
  const s = getSession();
  const ref = React.useRef(fn);
  ref.current = fn;
  React.useEffect(() => {
    const off = s.subscribeMeters(() => ref.current(s.getMeters()));
    return () => {
      off();
    };
  }, [s]);
}

/** Whether the person asked for less motion. */
export function useReducedMotion() {
  const [reduced, setReduced] = React.useState(
    () => typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
  );
  React.useEffect(() => {
    const m = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    if (!m) return;
    const on = () => setReduced(m.matches);
    m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, []);
  return reduced;
}

/** Whether values may be changed now (connected, the state read, the schema the same). */
export function useEditable() {
  const s = getSession();
  return React.useSyncExternalStore(s.subscribe, () => s.editable);
}

/** A value with a small whole range and no unit (a slot, a number, a bit): a number field. */
export const isCount = (p: SchemaParam) =>
  p.type === "value" && p.step === 1 && p.unit === "" && p.max - p.min <= 255;

