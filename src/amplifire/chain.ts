// The signal path as the pane draws it, and a block's parameters arranged for its editor:
// both from the schema and its marks (marks.ts).
//
// A block is drawn where it listens (the gate first, at the input), with a note of where it
// acts when that is elsewhere (`actsAfter`: the gate's gain, behind the amp). A block whose
// place is a setting (the FX loop: before or after the amp) moves with it (`arrange`).

import type { Marks } from "./marks.ts";
import { groupParams, onSwitch, type ParamGroup, type Schema, type SchemaBlock, type SchemaParam } from "./schema.ts";
import { placeInForce } from "./place.ts";

export interface ChainUnit {
  block: SchemaBlock;
  on?: SchemaParam;
  /** The enum chosen on the chain: a part chooser (drive model, reverb engine) or a mode. */
  chooser?: SchemaParam;
  /** The slot parameter of a block whose sound is a stored record (cabinet, amp model, the
   * place of a Room IR response). */
  slot?: { param: SchemaParam; bank: SlotBank };
  stereo: boolean;
  /** Where the block acts when that is not its place on the path (the gate listens at the
   * input and acts after the amp): the block it acts behind. */
  actsAfter?: SchemaBlock;
  /** A block off the path that this one's parts may take in front of their input (the guitar
   * in front of a drive model): drawn as part of this unit. */
  input?: ChainInput;
  /** Where the block goes, by a setting of its own (PLACED); `also`: the parameters its values'
   * conditions name (values_when: the delay's mode), which move it too. */
  place?: { param: SchemaParam; after: string[]; also: SchemaParam[] };
}

/** A block in front of another's input, and what decides whether it is heard. */
export interface ChainInput {
  block: SchemaBlock;
  /** The parts that can take it: each by an enum of its own with a value named as the block
   * ("Source": None / Guitar). */
  users: { part: SchemaBlock; param: SchemaParam; value: number }[];
}

export interface Chain {
  units: ChainUnit[];
  /** Preset blocks off the signal path (the expression pedals' assignment). */
  aside: SchemaBlock[];
  /** Preset blocks that are the preset's own settings, shown with the preset (its B preset). */
  presetSettings: SchemaBlock[];
}

/** Preset blocks off the path that are settings of the preset itself (the footswitches' B
 * preset), shown where the preset is named and stored rather than beside the path. */
export const PRESET_SETTINGS = ["fs"];

/** What a slot parameter chooses among: cabinets, amp models, the places of Room IR responses. */
export type SlotBank = "cab" | "nam" | "room";

/** Parameters that choose a place of the store where the schema has no `slot` mark for it:
 * room.ir, "which stored response" (room.toml says it in words; room.ts). Taken only where the
 * schema's store has the room record (`bank.magic_room`). */
export const STORE_SLOTS: Record<string, SlotBank> = { "room.ir": "room" };

/** Blocks whose place on the path is a setting: the enum that places them, and for each of
 * its values the block they follow, the first of those named that the path has (the FX loop:
 * "Before amp" behind the pre-EQ, in front of the amp; "After amp" behind the post-EQ, in front
 * of the tri chorus: build/loop/out/NOTES.txt; and behind where the Room IR listens, which
 * main.asm runs between the two since 2026-12-05). */
export const PLACED: Record<string, { param: string; after: string[][] }> = {
  loop: { param: "loop.pos", after: [["preeq"], ["room", "posteq"]] },
  // firmware 1.3's Positions (place.ts; amplifire-nam docs/notes/main.md 23, 24, and 26 for 1.3.1's two):
  // the compressor, the chorus and the flanger behind the wah or the amp; the Mod block behind them in
  // front of the drive, behind the drive, or behind the amp; where several sit at one place they keep
  // the firmware's order there (compressor, chorus, flanger, Mod: the schema's, which `arrange` keeps);
  // the delay last in front of the amp (behind the pre-EQ and an FX loop there) or at its own place
  comp: { param: "comp.place", after: [["wah", "gate"], ["nam"]] },
  chorus: { param: "chorus.place", after: [["wah", "gate"], ["nam"]] },
  flanger: { param: "flanger.place", after: [["wah", "gate"], ["nam"]] },
  mod: { param: "mod.place", after: [["wah", "gate"], ["drive"], ["nam"]] },
  delay: { param: "delay.place", after: [["preeq"], ["dbl", "tri"]] },
};

/** The parameters whose values decide the order (`arrange` reads them). */
export function placingParams(chain: Chain): SchemaParam[] {
  return chain.units.flatMap((u) => (u.place ? [u.place.param, ...u.place.also] : []));
}

/** The units in the order they are on the path with these values: each placed unit behind the
 * block its place in force names (place.ts: a value whose condition does not hold puts it at its
 * default place), behind the placed units already there (the order of the schema: the compressor,
 * the chorus, the flanger, then the Mod block; the FX loop then the delay behind the pre-EQ). A unit moved in
 * front of where the path turns stereo is one channel there (the delay in front of the amp). */
export function arrange(chain: Chain, values: ArrayLike<number>): ChainUnit[] {
  const placed = chain.units.filter((u) => u.place);
  const out = chain.units.filter((u) => !u.place);
  const inserted = new Set<ChainUnit>();
  for (const u of placed) {
    const after = u.place!.after[placeInForce(u.place!.param, values)] ?? u.place!.after[u.place!.after.length - 1];
    const at = out.findIndex((x) => x.block.id === after);
    let k = at >= 0 ? at + 1 : out.length;
    while (k < out.length && inserted.has(out[k])) k++;
    out.splice(k, 0, u);
    inserted.add(u);
  }
  const stereoFrom = out.findIndex((x) => x.stereo && !x.place);
  return out.map((x, i) => (x.place && x.stereo && stereoFrom >= 0 && i < stereoFrom ? { ...x, stereo: false } : x));
}

/** Preset blocks off the path that feed another block's input, by id: the block they feed.
 * (The schema has no mark for it yet: gtr.toml says it in words, "the guitar in front of a
 * drive model".) */
export const FEEDS: Record<string, string> = { gtr: "drive" };

/** The parts of `target` that can take `input`, and by which value of which enum. */
export function inputUsers(schema: Schema, target: SchemaBlock, input: SchemaBlock): ChainInput["users"] {
  const name = input.name.toLowerCase();
  return schema.partsOf(target).flatMap((part) =>
    schema
      .blockParams(part)
      .filter((p) => p.type === "enum")
      .flatMap((param) => {
        const value = param.values.findIndex((v) => v.toLowerCase() === name);
        return value >= 0 ? [{ part, param, value }] : [];
      })
  );
}

/** Whether the input block is heard now: the part in use takes it. "unused" (the part in
 * use cannot), "off" (it can, its choice is set otherwise), "used". */
export function inputState(input: ChainInput, values: ArrayLike<number>): { state: "used" | "off" | "unused"; user?: ChainInput["users"][number] } {
  const user = input.users.find((u) => !u.part.when || values[u.part.when.index] === u.part.when.value);
  if (!user) return { state: "unused" };
  return { state: values[user.param.index] === user.value ? "used" : "off", user };
}

export function buildChain(marks: Marks): Chain {
  const schema = marks.schema;
  const blocks = schema.mainBlocks("preset");
  const path = blocks.filter((b) => marks.block(b).path !== "");
  const stereoAt = path.findIndex((b) => marks.block(b).path === "stereo");
  const storeSlot = (p: SchemaParam) => (schema.proto.bank.magic_room !== undefined ? STORE_SLOTS[p.key] : undefined);
  const bankOf = (p: SchemaParam): SlotBank | undefined => marks.param(p).slot || storeSlot(p);
  const units = path.map((block, i): ChainUnit => {
    const slot = schema.blockParams(block).find((p) => bankOf(p) !== undefined);
    const after = path.find((x) => x.id === marks.block(block).actsAfter);
    const placing = PLACED[block.id];
    const place = placing && schema.param(placing.param);
    // each place: the first block it may follow that this path has
    const placeAfter = placing?.after.map((ids) => ids.find((id) => path.some((x) => x.id === id)));
    return {
      block,
      on: onSwitch(schema, block),
      // a placed block's place is chosen on the chain (it has no mode of its own)
      chooser: marks.block(block).mode ?? (place?.type === "enum" ? place : undefined),
      slot: slot && { param: slot, bank: bankOf(slot)! },
      stereo: stereoAt >= 0 && i >= stereoAt && marks.block(block).path === "stereo",
      actsAfter: after,
      place:
        place && placeAfter?.every((id) => id !== undefined)
          ? { param: place, after: placeAfter as string[], also: Object.values(place.values_when ?? {}).flatMap((w) => (schema.params[w.index] ? [schema.params[w.index]] : [])) }
          : undefined,
    };
  });
  const all = blocks.filter((b) => !path.includes(b));
  const presetSettings = all.filter((b) => PRESET_SETTINGS.includes(b.id));
  const aside = all.filter((b) => !PRESET_SETTINGS.includes(b.id));
  const fed = new Set<string>();
  for (const b of aside) {
    const unit = units.find((u) => u.block.id === FEEDS[b.id]);
    const users = unit ? inputUsers(schema, unit.block, b) : [];
    if (unit && users.length) {
      unit.input = { block: b, users };
      fed.add(b.id);
    }
  }
  return { units, aside: aside.filter((b) => !fed.has(b.id)), presetSettings };
}

/** A block's parameters for its editor, by their tier: the main ones large (values as
 * knobs, switches and choices beside them), fine tuning behind them. The quality settings
 * are not among them: they have their own place (Marks.quality). */
export interface BlockLayout {
  main: SchemaParam[];
  choices: SchemaParam[];
  fine: ParamGroup[];
}

export function layoutParams(marks: Marks, params: SchemaParam[], skip: Set<number> = new Set()): BlockLayout {
  const rest = params.filter((p) => !skip.has(p.index));
  const tier = (t: string) => rest.filter((p) => marks.param(p).tier === t);
  const main = tier("main");
  return {
    main: main.filter((p) => p.type === "value"),
    choices: main.filter((p) => p.type !== "value"),
    fine: groupParams(tier("fine")),
  };
}
