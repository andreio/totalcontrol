// The schema's marks: what it says about a block or a parameter beyond its name and range.
// On a block: whether it is on the signal path and what it puts out there (`path`), where it
// acts if not at its place (`acts_after`), its mode (`mode`), an equaliser's bands (`bands`).
// On a parameter: main control, fine tuning or quality setting (`tier`), the mode it belongs
// to (`when`), the bank whose slot it holds (`slot`), the panel knob it configures (`knob`),
// where its block reports the quality it is running (`running`).
//
// A schema.json from before a mark carries none of it. For such a one the pane may hand in
// hints (hints.ts): the same marks, guessed. A hint is asked for only where the schema has
// no value of its own. (A block's `mode` of "" is no value: its file states none.)

import {
  partChooser,
  type BandMark,
  type ParamRunning,
  type ParamWhen,
  type Schema,
  type SchemaBlock,
  type SchemaParam,
} from "./schema.ts";
import { rotaryWhen } from "./rotary.ts";
import { modAlso } from "./mod.ts";

export interface BlockMarks {
  /** What the block puts out on the signal path; "": it is not on the path. */
  path: "mono" | "stereo" | "";
  /** The block it acts behind, if it does not act at its own place (where it listens). */
  actsAfter: string;
  /** The enum that says what kind of thing the block is. */
  mode?: SchemaParam;
  bands: BandMark[];
}

export interface ParamMarks {
  tier: "main" | "fine" | "quality";
  when: ParamWhen | null;
  slot: "cab" | "nam" | "room" | "";
  knob: string;
  running: ParamRunning | null;
}

/** What a quality setting's block is running now. */
export interface Running {
  /** The level in use, numbered like the parameter's values. */
  level: number;
  /** Less than was asked for: the frame has no room for more. */
  short: boolean;
}

type BlockFields = Pick<SchemaBlock, "path" | "acts_after" | "mode" | "bands">;
type ParamFields = Pick<SchemaParam, "tier" | "when" | "slot" | "knob" | "running">;

/** Marks for a schema that has none, in the schema's own fields. */
export interface Hints {
  block(schema: Schema, b: SchemaBlock): BlockFields;
  /** For the parameters of one block, by key. */
  params(schema: Schema, b: SchemaBlock): Map<string, ParamFields>;
  /** Meter words the hints' `running` marks name that `protocol.meter` does not have. */
  meters?: Record<string, number>;
}

export class Marks {
  readonly schema: Schema;
  private readonly hints?: Hints;
  private readonly blockHints = new Map<string, BlockFields>();
  private readonly paramHints = new Map<string, Map<string, ParamFields>>();

  constructor(schema: Schema, hints?: Hints) {
    this.schema = schema;
    this.hints = hints;
  }

  block(b: SchemaBlock): BlockMarks {
    const hint = <K extends keyof BlockFields>(k: K): BlockFields[K] => {
      if (!this.hints) return undefined;
      if (!this.blockHints.has(b.id)) this.blockHints.set(b.id, this.hints.block(this.schema, b));
      return this.blockHints.get(b.id)![k];
    };
    const modeKey = (b.mode || hint("mode")) ?? partChooser(this.schema, b)?.key ?? "";
    const mode = this.schema.param(modeKey);
    return {
      path: b.path ?? hint("path") ?? "",
      actsAfter: b.acts_after ?? hint("acts_after") ?? "",
      mode: mode?.type === "enum" ? mode : undefined,
      bands: b.bands ?? hint("bands") ?? [],
    };
  }

  param(p: SchemaParam): ParamMarks {
    const hint = <K extends keyof ParamFields>(k: K): ParamFields[K] => {
      const b = this.schema.block(p.block);
      if (!this.hints || !b) return undefined;
      if (!this.paramHints.has(b.id)) this.paramHints.set(b.id, this.hints.params(this.schema, b));
      return this.paramHints.get(b.id)!.get(p.key)?.[k];
    };
    return {
      tier: p.tier ?? hint("tier") ?? "main",
      // (the tri chorus's own parameters that the rotary does not use: shown in the other modes)
      when: (p.when !== undefined ? p.when : hint("when") ?? null) ?? rotaryWhen(this.schema, p),
      slot: p.slot ?? hint("slot") ?? "",
      knob: p.knob ?? hint("knob") ?? "",
      running: p.running !== undefined ? p.running : hint("running") ?? null,
    };
  }

  /** The quality settings of these blocks: the parameters that trade sound for processing
   * time, each with what its block reports to be running (if it reports). */
  quality(blocks: SchemaBlock[]): SchemaParam[] {
    return blocks.flatMap((b) => this.schema.blockParams(b).filter((p) => this.param(p).tier === "quality"));
  }

  /** What the block of quality setting `p` is running, from the meter words by name; null
   * if it does not report (no mark, a pedal without the word, nothing to say now). */
  running(p: SchemaParam, words: Record<string, number>): Running | null {
    const at = this.param(p).running;
    const word = at ? words[at.meter] : undefined;
    if (!at || word === undefined) return null;
    const bits = (word >>> at.shift) & 15;
    return bits & 7 ? { level: bits & 7, short: (bits & 8) !== 0 } : null;
  }

  /** Whether the parameter does something at these values (its `when`), and the parameter its
   * `when` names does too: one that hangs on a hidden one is hidden (the delay's Tempo hangs on
   * Sync, which the Doubler hides). */
  live(p: SchemaParam, values: ArrayLike<number>, seen: Set<number> = new Set()): boolean {
    // (a condition the schema has no room for: the Mod's Cell speed in its Tremolo alone)
    const also = modAlso(this.schema, p);
    if (also && !also.values.includes(values[also.index])) return false;
    const w = this.param(p).when;
    if (!w) return true;
    if (!w.values.includes(values[w.index])) return false;
    const by = this.schema.params[w.index];
    if (!by || seen.has(p.index)) return true;
    seen.add(p.index);
    return this.live(by, values, seen);
  }
}
