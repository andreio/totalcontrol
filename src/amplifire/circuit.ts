// The layout is panel-specific. The ranges, tapers, defaults, enum names and wire
// indices, including those of the two shared level controls, belong to the schema.
export interface Circuit {
  prefix: "px" | "bf" | "vx";
  dials: [string, string][];
}

export const CIRCUITS: Partial<Record<number, Circuit>> = {
  1: {
    prefix: "px",
    dials: [
      ["presence", "Presence"], ["bass", "Bass"], ["mid", "Middle"], ["treble", "Treble"],
      ["volume", "Bright vol"], ["normal", "Normal vol"],
    ],
  },
  2: {
    prefix: "bf",
    dials: [["volume", "Volume"], ["treble", "Treble"], ["mid", "Middle"], ["bass", "Bass"]],
  },
  3: {
    prefix: "vx",
    dials: [["cut", "Tone cut"], ["bass", "Bass"], ["treble", "Treble"], ["volume", "Volume"]],
  },
};

export function isCircuitKey(key: string) {
  return /^nam\.(px|bf|vx)_/.test(key);
}

/** Both sensitivities of a channel have the same signal path. Unplugging a
 * channel leaves its settings intact for the next time it is used. */
export function circuitRouting({ prefix }: Circuit, input: number): { idle: string[]; note: string } {
  const normal = input === 2 || input === 3;
  if (prefix === "px") {
    if (input === 4) return { idle: [], note: "Jumped · Blend the Bright and Normal channels with their volume controls." };
    return normal
      ? { idle: ["volume"], note: "Normal input · Bright volume is out of circuit." }
      : { idle: ["normal"], note: "Bright input · Normal volume is out of circuit." };
  }
  if (prefix === "bf" && normal) return { idle: ["mid"], note: "Normal input · The midrange is fixed." };
  if (prefix === "vx" && normal) return { idle: ["bass", "treble"], note: "Normal input · Bass and Treble are bypassed. Tone Cut still works." };
  return { idle: [], note: prefix === "bf" ? "Vibrato input · Bright adds top end at lower volume settings." : "Brilliant input · Turn Tone Cut clockwise to soften the highs." };
}
