// Reaching the pedal: a device the browser lets this page use (found when the pane opens and
// whenever one is plugged in), or the simulated pedal of "try it without a pedal".

import React from "react";
import { hidSupport, HidTransport, knownPedal, onPedalPlugged, type HidDevice } from "@/amplifire/hid";
import { startDemo, type Demo } from "@/amplifire/demo";
import { plainError } from "@/amplifire/errors";
import { getMarks, getSession, knownSchema, shipped, switchSchema } from "./store";

let demo: Demo | null = null;

/** While the Firmware section writes, nothing else may open the pedal (it restarts on the way). */
let flashing = false;
export const setFlashing = (on: boolean) => {
  flashing = on;
};
export const isFlashing = () => flashing;

/** The pedal's USB device as last connected (the Firmware section writes through it). */
let lastDevice: HidDevice | null = null;
export const pedalDevice = () => lastDevice;

export async function connectDevice(d: HidDevice) {
  lastDevice = d;
  let s = getSession();
  demo?.stop();
  demo = null;
  try {
    await s.connect(await HidTransport.open(d));
    // a pedal of another image the editor knows: edited with that image's schema
    const hash = s.getView().hello?.schemaHash;
    const other = s.getView().phase === "mismatch" && hash !== undefined ? await knownSchema(hash) : null;
    if (other) {
      await s.disconnect();
      switchSchema(other);
      s = getSession();
      await s.connect(await HidTransport.open(d));
    }
  } catch (e) {
    const text = plainError(e instanceof Error ? e.message : String(e));
    if (text) s.notify("error", text);
  }
}

export async function connectDemo() {
  // the simulated pedal runs the newest image
  if (getSession().schema !== shipped()) {
    await getSession().disconnect();
    switchSchema(shipped());
  }
  const s = getSession();
  demo?.stop();
  const marks = getMarks();
  demo = startDemo(
    s.schema,
    marks.quality(s.schema.blocks).flatMap((param) => {
      const at = marks.param(param).running;
      return at ? [{ param, ...at }] : [];
    })
  );
  await s.connect(demo.transport);
}

/** Finds a pedal the page may use when the pane opens, and when one is plugged in. */
export function useAutoConnect() {
  React.useEffect(() => {
    const s = getSession();
    const idle = () => ["idle", "lost"].includes(s.getView().phase) && !flashing;
    if (hidSupport().ok && idle()) {
      void knownPedal().then((d) => {
        if (d && idle()) void connectDevice(d);
      });
    }
    return onPedalPlugged((d) => {
      if (idle()) void connectDevice(d);
    });
  }, []);
}

