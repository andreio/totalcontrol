/** The model byte in the controller's B5 reply. AF3: the original three-switch AmpliFIRE ("AA3"),
 * supported from firmware 1.4.2 (its images packed to fit its 256 KB boot flashes). */
export const MODEL_AF3 = 0;
export const MODEL_AF12 = 1;
export const MODEL_AF6 = 2;
export const SUPPORTED_MODELS = [MODEL_AF12, MODEL_AF6, MODEL_AF3] as const;
export const MODEL_NAMES: Record<number, string> = {
  [MODEL_AF3]: "AmpliFIRE 3",
  [MODEL_AF12]: "AmpliFIRE 12",
  [MODEL_AF6]: "AmpliFIRE 6",
};

export const isSupportedModel = (model: number) => SUPPORTED_MODELS.some((m) => m === model);
export function modelName(model: number | null | undefined, namFirmware = false): string {
  const name = model == null ? "AmpliFIRE" : MODEL_NAMES[model] ?? `AmpliFIRE (model ${model})`;
  return namFirmware ? name.replace("AmpliFIRE", "NAMplifire") : name;
}

/** Each DSP's boot flash, which holds its image: an M25P80 (1 MB) on the 12 and the 6, an M25P20
 * (256 KB) on the AmpliFIRE 3 (amplifire-nam docs/notes/sharc-boot.md). Unknown: the larger. */
export const BOOT_FLASH_BYTES = 1 << 20;
export const BOOT_FLASH_BYTES_AF3 = 1 << 18;
export const bootFlashBytes = (model: number | null | undefined) => (model === MODEL_AF3 ? BOOT_FLASH_BYTES_AF3 : BOOT_FLASH_BYTES);

/** A reason to stop before writing, shared by the confirmation dialog and the flasher. */
export function firmwareModelProblem(model: number | null): string | null {
  if (model === null) return "Select your pedal model before continuing.";
  if (!isSupportedModel(model)) return `${modelName(model)} is not supported by this installer.`;
  return null;
}

/** The store's flash chip, as FLASH reports what it answered when asked who it is (the maker,
 * then three words of device; amplifire-nam docs/protocol.md, FLASH bytes 6-13). The firmware
 * uses only the Macronix MX29GL640E (0x00C2, 0x227E, 0x220C, 0x2201 or 0x2200) and leaves any
 * other chip alone (state none): an owner sends these words so that support for it can be added. */
export const STORE_CHIP = "Macronix MX29GL640E";
const CHIP_MAKERS: Record<number, string> = {
  0x01: "AMD / Spansion / Cypress",
  0x04: "Fujitsu",
  0x20: "ST / Numonyx / Micron",
  0x89: "Intel",
  0xbf: "SST / Microchip",
  0xc2: "Macronix",
  0xec: "Samsung",
};

export interface StoreChip {
  /** The four words as read, e.g. "00C2 227E 220C 2201". */
  id: string;
  /** Nothing answered (all zeros or all ones). */
  silent: boolean;
  /** The chip the firmware uses. */
  known: boolean;
  /** The chip, or "made by" its maker (by the first word's low byte); null when nothing answered or the maker is not listed. */
  name: string | null;
}

export function storeChip(id: readonly number[]): StoreChip {
  const words = id.map((w) => w & 0xffff);
  const text = words.map((w) => w.toString(16).toUpperCase().padStart(4, "0")).join(" ");
  const silent = words.every((w) => w === 0) || words.every((w) => w === 0xffff);
  const known = (words[0] & 0xff) === 0xc2 && words[1] === 0x227e && words[2] === 0x220c && (words[3] & 0xfffe) === 0x2200;
  const maker = CHIP_MAKERS[words[0] & 0xff];
  const name = silent ? null : known ? STORE_CHIP : maker ? `made by ${maker}` : null;
  return { id: text, silent, known, name };
}

/** One sentence on the chip for the user, in three parts around the ID (so a page can make the ID
 * easy to select): what it is and, when the firmware does not use it, what to do. */
export function storeChipParts(id: readonly number[]): [string, string, string] {
  const c = storeChip(id);
  if (c.silent) return ["No chip answered (chip ID ", c.id, ")."];
  if (c.known) return ["Chip ID ", c.id, `: ${STORE_CHIP}.`];
  return ["Chip ID ", c.id, `${c.name ? `, ${c.name}` : ""}: not a chip this firmware knows yet. Send this chip ID so that support for it can be added.`];
}

export const storeChipText = (id: readonly number[]) => storeChipParts(id).join("");
