// A block in front of another's input (the guitar in front of a drive model: chain.ts
// ChainInput): on the chain, a slim tab on the left edge of the block it feeds, bright while
// the part in use takes it; in its editor, which parts take it and whether the one in use
// does, and its main values put on an expression pedal in one click.

import { Check, Guitar } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { inputState, type ChainUnit } from "@/amplifire/chain";
import { pedals, pedalTarget } from "@/amplifire/expression";
import { formatValue, paramLabel, type SchemaParam } from "@/amplifire/schema";
import { getSession, useEditable, useParams } from "./store";

/** The parameters whose values decide what the tab and the note say. */
function useInputValues(unit: ChainUnit) {
  const input = unit.input!;
  const s = getSession();
  const pickup = s.schema.blockParams(input.block).find((p) => p.type === "enum");
  const indices = [unit.on?.index, unit.chooser?.index, pickup?.index, ...input.users.map((u) => u.param.index)].filter(
    (i): i is number => i !== undefined
  );
  const values = useParams(indices);
  const on = !unit.on || values[unit.on.index] !== 0;
  return { values, on, pickup, ...inputState(input, values) };
}

const listNames = (names: string[]) => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`);

/** What the tab's tooltip and the editor's note say. */
const SOURCE_HEARD = "The drive hears your guitar as the real pedal would: its pickup, volume and cable from these settings, or a wah's output when a wah is on in front.";
const SOURCE_OFF = "The drive is then fed as if from a buffer in front, with these settings ignored: no gating, and its controls keep their full range.";

function inputText(unit: ChainUnit, st: ReturnType<typeof useInputValues>): { text: string; heard: boolean; more?: string } {
  const input = unit.input!;
  const what = input.block.name;
  const owner = unit.block.name.toLowerCase();
  const takers = listNames(input.users.map((u) => u.part.name));
  const model = unit.chooser ? unit.chooser.values[st.values[unit.chooser.index]] : unit.block.name;
  if (st.state === "unused")
    return {
      text: `Not heard: ${model} does not use it. ${takers} do, with ${input.users[0]?.param.name ?? "Source"} set to ${what}.`,
      heard: false,
    };
  const u = st.user!;
  if (st.state === "off")
    return {
      text: `Not heard: the ${u.part.name}'s ${u.param.name} is ${formatValue(u.param, st.values[u.param.index])}.`,
      heard: false,
      more: SOURCE_OFF,
    };
  if (!st.on) return { text: `Not heard: the ${owner} is off.`, heard: false };
  return { text: `Heard in front of the ${u.part.name}.`, heard: true, more: SOURCE_HEARD };
}

/** On the chain: a tab on the unit it feeds (below it in the standalone editor). A click opens its editor
 * whether it is heard or not (it can be set up before the model is chosen). */
export function InputTab({ unit, selected, onSelect }: { unit: ChainUnit; selected: boolean; onSelect: (id: string) => void }) {
  const input = unit.input!;
  const st = useInputValues(unit);
  const { text, heard } = inputText(unit, st);
  const pickup = st.pickup ? ` ${st.pickup.name}: ${formatValue(st.pickup, st.values[st.pickup.index])}.` : "";
  return (
    <button
      type="button"
      title={`${input.block.name}: ${text}${pickup}`}
      aria-pressed={selected}
      aria-label={`${input.block.name}, in front of the ${unit.block.name}${heard ? "" : " (not heard now)"}`}
      data-heard={heard}
      onClick={(e) => {
        e.stopPropagation();
        onSelect(input.block.id);
      }}
      className={cn(
        "af-input-tab flex shrink-0 flex-col items-start justify-between gap-1 rounded-l-[7px] border-r border-dashed px-1 py-1.5 text-left min-[1680px]:px-1.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-sky-400",
        selected ? "border-sky-500/70 bg-sky-950/50" : heard ? "border-slate-600 bg-slate-900/70 hover:bg-slate-900" : "border-slate-700 hover:bg-slate-900/50"
      )}
    >
      <span className={cn("whitespace-nowrap text-[11px] font-medium leading-tight min-[1680px]:text-[12px]", heard || selected ? "text-slate-100" : "text-slate-500")}>
        {input.block.short || input.block.name}
      </span>
      <Guitar aria-hidden className={cn("mb-0.5 size-4", heard ? "text-sky-300" : selected ? "text-slate-300" : "text-slate-600")} />
    </button>
  );
}

/** In the block's editor: what takes it and whether it is heard now, said plainly. */
export function InputNote({ unit }: { unit: ChainUnit }) {
  const s = getSession();
  const editable = useEditable();
  const st = useInputValues(unit);
  const { text, heard, more } = inputText(unit, st);
  const u = st.user;
  return (
    <div className={cn("flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md border px-3 py-2 text-[12px] leading-snug", heard ? "border-slate-800 text-slate-300" : "border-amber-500/40 bg-amber-950/20 text-amber-200")}>
      <span className="flex-1">
        {text}
        {more && <span className="mt-0.5 block text-[11px] opacity-80">{more}</span>}
      </span>
      {st.state === "off" && u && (
        <Button size="sm" variant="secondary" disabled={!editable} onClick={() => s.setParam(u.param.index, u.value)}>
          Set {u.param.name} to {u.param.values[u.value]}
        </Button>
      )}
    </div>
  );
}

/** A value put on an expression pedal in one click: the assignment in force (the preset's,
 * or the global one while the pedal's scope says Global) is set to it. */
export function ExpressionAssign({ target }: { target: SchemaParam }) {
  const s = getSession();
  const schema = s.schema;
  const editable = useEditable();
  const ns = pedals(schema);
  const indices = ns.flatMap((n) =>
    [`exp.par${n}`, `panel.gx_par${n}`, `panel.ex_scope${n}`].map((k) => schema.param(k)?.index).filter((i): i is number => i !== undefined)
  );
  const values = useParams(indices);
  if (!ns.length) return null;
  const ref = schema.ref(target);
  return (
    <div className="flex flex-wrap items-center gap-2 border-t border-slate-800 pt-3">
      <span className="text-[12px] text-slate-400">{target.name} on an expression pedal</span>
      {ns.map((n) => {
        const t = pedalTarget(schema, n, values);
        if (!t) return null;
        const now = schema.unref(values[t.ref.index]);
        const assigned = values[t.ref.index] === ref;
        const where = t.global ? "all presets" : "this preset";
        return (
          <Button
            key={n}
            size="sm"
            variant={assigned ? "default" : "secondary"}
            disabled={!editable || assigned}
            onClick={() => s.setParam(t.ref.index, ref)}
            title={
              assigned
                ? `Expression pedal ${n + 1} moves ${paramLabel(schema, target)} (${where})`
                : `Expression pedal ${n + 1} ${now ? `moves ${paramLabel(schema, now)}` : "moves nothing"} (${where}): this makes it move ${paramLabel(schema, target)} instead`
            }
          >
            {assigned && <Check />}
            Pedal {n + 1}
            <span className="text-[11px] opacity-70">({where})</span>
          </Button>
        );
      })}
    </div>
  );
}
