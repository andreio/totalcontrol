// What on screen differs from the preset as stored, per block (a block with its parts). A
// stored record goes by parameter ids; one it lacks has its default.

import type { PresetRecord } from "@/amplifire/protocol";
import type { Schema, SchemaBlock, SchemaParam } from "@/amplifire/schema";

export function storedValue(p: SchemaParam, stored: PresetRecord): number {
  const raw = stored.values.get(p.id16 & 0xffff);
  return raw === undefined ? p.default : Math.min(p.max, Math.max(p.min, raw));
}

/** Whether any parameter of the block or of its parts in the preset (those shown now) differs. A
 * part that is pedal settings (the Outputs on the Output page, the Amp settings) is not counted:
 * it is no part of a preset. */
export function blockChanged(
  schema: Schema,
  block: SchemaBlock,
  values: ArrayLike<number>,
  stored: PresetRecord | null
): boolean {
  if (!stored || block.scope !== "preset") return false;
  for (const b of [block, ...schema.partsOf(block)]) {
    if (b.scope !== block.scope || (b.when && values[b.when.index] !== b.when.value)) continue;
    for (const p of schema.blockParams(b)) {
      if (values[p.index] !== storedValue(p, stored)) return true;
    }
  }
  return false;
}

/** What "Revert block" sets: each value of the block and of its parts in the preset (those shown
 * now) that differs from the stored preset, with the stored value. */
export function revertValues(
  schema: Schema,
  block: SchemaBlock,
  values: ArrayLike<number>,
  stored: PresetRecord
): { index: number; raw: number }[] {
  const out: { index: number; raw: number }[] = [];
  for (const b of [block, ...schema.partsOf(block)]) {
    if (b.scope !== block.scope || (b.when && values[b.when.index] !== b.when.value)) continue;
    for (const p of schema.blockParams(b)) {
      const raw = storedValue(p, stored);
      if (values[p.index] !== raw) out.push({ index: p.index, raw });
    }
  }
  return out;
}
