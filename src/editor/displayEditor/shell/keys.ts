const MAC = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);

/** Shortcuts are written for a Mac; elsewhere ⌘ is Ctrl and ⌥ is Alt. */
export const keysFor = (keys: string) =>
  MAC
    ? keys
    : keys.replace(/⌘/g, "Ctrl ").replace(/⌥/g, "Alt ").replace(/⇧/g, "Shift ").replace(/⌫/g, "Del");
