// "New project" and "Device settings" can be asked for from anywhere in the
// pane (the empty state, the project menu, the command palette) without
// handing callbacks down to each of them: they call these, and the one
// <ProjectSetup> the pane mounts answers.

export type SetupRequest = "new" | "device" | null;

let current: SetupRequest = null;
const listeners = new Set<() => void>();

const set = (next: SetupRequest) => {
  current = next;
  listeners.forEach((listener) => listener());
};

/** Open the New project dialog. */
export const requestNewProject = () => set("new");

/** Open the Device settings of the open project. */
export const requestDeviceSettings = () => set("device");

export const closeSetup = () => set(null);

export const subscribeSetup = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export const currentSetup = () => current;
