// The Mod block (firmware 1.3, src/amplifire/mod.ts): what it is now, in a line, its rate large: a
// tremolo and its shape, the harmonic tremolo and its split, the phaser and its stages, the Uni-Vibe
// between chorus and vibrato. Its controls are grouped by mode in the block editor.

import { modLine } from "@/amplifire/mod";
import type { SchemaParam } from "@/amplifire/schema";
import { getSession, useParams } from "./store";

export function ModView() {
  const s = getSession();
  const own = s.schema.block("mod");
  const params: SchemaParam[] = own ? s.schema.blockParams(own) : [];
  const values = useParams(params.map((p) => p.index));
  const rate = s.schema.param("mod.rate");
  if (!own || !rate) return null;
  const hz = values[rate.index] * rate.step;
  return (
    <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-[12px] text-slate-400">
      <span className="text-[20px] font-semibold tabular-nums text-slate-100">{`${hz < 1 ? hz.toFixed(2) : hz.toFixed(hz < 10 ? 2 : 1)} Hz`}</span>
      <span>{modLine(s.schema, values)}</span>
    </div>
  );
}
