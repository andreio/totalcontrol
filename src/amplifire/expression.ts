// What an expression pedal moves: the reference parameters that choose its target (a preset's
// exp.par0 and par1, the global panel.gx_par0 and gx_par1), which of them is in force (the
// setting panel.ex_scope<n>: Preset or Global), and the targets offered first wherever one is
// chosen: those the schema's assignments default to (the wah's position) and the main values
// of the blocks in front of another's input (the guitar's volume knob: gtr.toml says it is
// there "for an expression pedal").

import { FEEDS } from "./chain.ts";
import type { Schema, SchemaParam } from "./schema.ts";

/** The reference parameters that choose what an expression pedal moves ("Exp target 1",
 * "Exp G target 1"). */
export function expressionRefs(schema: Schema): SchemaParam[] {
  return schema.params.filter((p) => p.type === "ref" && /^exp\b/i.test(p.name));
}

export const isExpressionRef = (p: SchemaParam) => p.type === "ref" && /^exp\b/i.test(p.name);

export function pickTarget(schema: Schema, p: SchemaParam): boolean {
  return p.type === "value" && p.index < schema.nPreset && !!schema.json.pick_targets?.includes(p.key);
}

/** The controller works in the raw range, even when the editor knob has a log taper. */
export function pickPosition(p: SchemaParam, soft: number, hard: number, level: number) {
  const fraction = (soft + (hard - soft) * level / 1000) / 1000;
  return { fraction, raw: p.min + Math.round(fraction * (p.max - p.min)) };
}

/** The targets offered first for an expression pedal, in this order: the defaults of the
 * schema's assignments, then the main values of the blocks that feed another's input. */
export function suggestedTargets(schema: Schema): SchemaParam[] {
  const out: SchemaParam[] = [];
  const add = (p: SchemaParam | undefined) => {
    if (p && p.type === "value" && !out.includes(p)) out.push(p);
  };
  for (const r of expressionRefs(schema)) add(schema.unref(r.default));
  for (const id of Object.keys(FEEDS)) {
    const b = schema.block(id);
    if (b) for (const p of schema.blockParams(b)) if ((p.tier ?? "main") === "main") add(p);
  }
  return out;
}

/** Expression pedal n's assignment in force: the preset's (exp.par<n>) or, while
 * panel.ex_scope<n> says Global, the global one (panel.gx_par<n>). */
export function pedalTarget(schema: Schema, n: number, values: ArrayLike<number>): { ref: SchemaParam; global: boolean } | undefined {
  const scope = schema.param(`panel.ex_scope${n}`);
  const global = !!scope && /global/i.test(scope.values[values[scope.index]] ?? "");
  const ref = schema.param(global ? `panel.gx_par${n}` : `exp.par${n}`) ?? schema.param(`exp.par${n}`);
  return ref && ref.type === "ref" ? { ref, global: global && ref.key !== `exp.par${n}` } : undefined;
}

/** The expression pedals (0, 1, ...) this schema assigns. */
export function pedals(schema: Schema): number[] {
  const out: number[] = [];
  for (let n = 0; schema.param(`exp.par${n}`); n++) out.push(n);
  return out;
}

/** A footswitch's or a controller's "toggles" target ("Stomp toggles 1", "Hybrid toggles 6"). */
export const isToggleRef = (p: SchemaParam) => p.type === "ref" && /toggles/i.test(p.name);

/** What a stomp switch is for, offered first: every preset block's on switch, in the schema's
 * order (the FX loop's among them). */
export function toggleTargets(schema: Schema): SchemaParam[] {
  return schema
    .mainBlocks("preset")
    .map((b) => schema.blockParams(b).find((p) => p.type === "switch" && p.id === "on"))
    .filter((p): p is SchemaParam => !!p);
}
