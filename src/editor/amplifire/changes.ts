// What on screen differs from the preset as stored, per block (a block with its parts). A
// stored record goes by parameter ids; one it lacks has its default.

import type { PresetRecord } from "@/amplifire/protocol";
import type { Schema, SchemaBlock, SchemaParam } from "@/amplifire/schema";

export function storedValue(p: SchemaParam, stored: PresetRecord): number {
  const raw = stored.values.get(p.id16 & 0xffff);
  return raw === undefined ? p.default : Math.min(p.max, Math.max(p.min, raw));
}

/** Whether any parameter of the block or of its parts (those shown now) differs. */
export function blockChanged(
  schema: Schema,
  block: SchemaBlock,
  values: ArrayLike<number>,
  stored: PresetRecord | null
): boolean {
  if (!stored || block.scope !== "preset") return false;
  for (const b of [block, ...schema.partsOf(block)]) {
    if (b.when && values[b.when.index] !== b.when.value) continue;
    for (const p of schema.blockParams(b)) {
      if (values[p.index] !== storedValue(p, stored)) return true;
    }
  }
  return false;
}
