// What the server knows about the firmware (GET /api/firmware), asked once
// and shared by the flow view and the inspector. A server that has no such
// endpoint, or no sources to read, gives null: everything that uses this
// works without it and says less.

import React from "react";
import { FirmwareInfo, getFirmware, getStatus } from "../api";

type State = { info: FirmwareInfo | null; loaded: boolean };

let state: State = { info: null, loaded: false };
let loading: Promise<void> | null = null;
const listeners = new Set<() => void>();

const publish = (next: State) => {
  state = next;
  listeners.forEach((listener) => listener());
};

function load(force = false) {
  if (loading && !force) return loading;
  // Only a server that says it has the endpoint is asked (`status.firmware`).
  loading = getStatus()
    .then((status) => (status.firmware ? getFirmware() : null))
    .then((info) => publish({ info: info && typeof info === "object" && Array.isArray(info.touches) ? info : null, loaded: true }))
    // No server, or one that answers something else: no firmware.
    .catch(() => publish({ info: null, loaded: true }));
  return loading;
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/**
 * `info` is null until the server has answered, and stays null when it has
 * nothing to say. `given` (a prop of the view) wins over the server's answer.
 */
export function useFirmware(given?: FirmwareInfo | null): State & { reload: () => void } {
  const current = React.useSyncExternalStore(subscribe, () => state);
  React.useEffect(() => {
    if (given === undefined) void load();
  }, [given]);
  const reload = React.useCallback(() => void load(true), []);
  return given !== undefined ? { info: given, loaded: true, reload } : { ...current, reload };
}
