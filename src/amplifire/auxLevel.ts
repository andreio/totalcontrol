// The AUX input's level (out_set.aux_lvl): firmware 1.1.0 (schema 0x3601c24c on) takes it from
// -40 to +40 dB, so that a microphone can come in at the AUX jacks; before, it stopped at +12 dB.
// Two quick settings beside its slider: Line (0 dB) and Mic (+30 dB), the latter only where the
// range reaches it. Above +12 dB a line says what that gain is: no microphone preamp, the gain is
// after the converter. No React here.

import type { SchemaParam } from "./schema.ts";

export const AUX_LEVEL_KEY = "out_set.aux_lvl";
export const LINE_DB = 0;
export const MIC_DB = 30;
/** The old range's top: above it the note is shown. */
export const AUX_NOTE_ABOVE_DB = 12;

export const AUX_NOTE =
  "The pedal has no microphone preamp: this is gain after the converter, so its hiss comes up with it, and a loud source will clip.";

export const isAuxLevel = (p: SchemaParam) => p.key === AUX_LEVEL_KEY;

const rawOf = (p: SchemaParam, db: number) => Math.round(db / p.step);

/** The quick settings for this schema's AUX level: Line and Mic where the range reaches +30 dB;
 * none where it does not (1.0.0 and before: the control as it was). */
export function auxChoices(p: SchemaParam): { label: "Line" | "Mic"; raw: number }[] {
  if (!isAuxLevel(p) || p.max < rawOf(p, MIC_DB) || p.min > rawOf(p, LINE_DB)) return [];
  return [
    { label: "Line", raw: rawOf(p, LINE_DB) },
    { label: "Mic", raw: rawOf(p, MIC_DB) },
  ];
}

/** Which quick setting the level stands exactly at (it is lit), if any. */
export function auxLit(p: SchemaParam, raw: number): "Line" | "Mic" | null {
  return auxChoices(p).find((c) => c.raw === raw)?.label ?? null;
}

/** The note under the control: only while the level is above +12 dB. */
export function auxNote(p: SchemaParam, raw: number): string | null {
  return isAuxLevel(p) && raw * p.step > AUX_NOTE_ABOVE_DB ? AUX_NOTE : null;
}
