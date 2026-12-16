// The AmpliFIRE's parameter schema (src/amplifire/schema.json, a copy of the firmware's
// build/gen/schema.json made by tools/gen_params.py: scripts/copy-amplifire-schema.mjs
// refreshes it). Everything the pane shows of an effect and every number of the protocol
// comes from here; nothing in the app knows an effect by itself.
//
// A raw value is a signed 16-bit integer; raw x step is the value in the parameter's unit.
// Blocks with `of` naming another block are parts of it (a drive model, a reverb engine);
// `when` says which value of which enum shows a part. The optional fields are the schema's
// marks (marks.ts reads them): a schema.json from before they existed has none.

export type ParamType = "switch" | "enum" | "value" | "ref";

export interface SchemaParam {
  index: number;
  key: string;
  block: string;
  id: string;
  id16: number;
  keyname: string;
  name: string;
  short: string;
  type: ParamType;
  min: number;
  max: number;
  default: number;
  step: number;
  decimals: number;
  unit: string;
  taper: "lin" | "log";
  values: string[];
  parts: string[];
  values_short?: string[];
  tier?: "main" | "fine" | "quality";
  when?: ParamWhen | null;
  /** Firmware 1.3: a value offered only while another parameter has one of some values (by the
   * value's index; docs/protocol.md): delay.place's Before amp in the Analog and Tape modes. */
  values_when?: Record<string, ParamWhen> | null;
  slot?: "cab" | "nam" | "room" | "";
  knob?: string;
  running?: ParamRunning | null;
}

/** Where a quality setting's block reports the level it is running: four bits of the meter
 * word `meter` from bit `shift` (bits 0-2 the level, numbered like the parameter's values,
 * 0 for none; bit 3 set while that is less than was asked for, for lack of room). `more`:
 * the names of levels a block runs that are no value of the setting, from the setting's
 * value count on (the drive's "4x 2 rounds", level 5). */
export interface ParamRunning {
  meter: string;
  shift: number;
  more?: string[];
}

/** A parameter does something only while `param` has one of `values`. */
export interface ParamWhen {
  param: string;
  index: number;
  values: number[];
}

export type BandType = "lowcut" | "highcut" | "lowshelf" | "highshelf" | "bell" | "level";

/** One band of an equaliser block; `freq`, `gain`, `q`, `slope` are parameter keys or "". */
export interface BandMark {
  type: BandType;
  name: string;
  design: "plain" | "matched" | "";
  freq: string;
  gain: string;
  q: string;
  slope: string;
}

export interface SchemaBlock {
  index: number;
  id: string;
  name: string;
  scope: "preset" | "global";
  first: number;
  count: number;
  ctl: string | null;
  of: string;
  part: string;
  short: string;
  when: { param: string; index: number; value: number } | null;
  path?: "mono" | "stereo" | "";
  acts_after?: string;
  mode?: string;
  bands?: BandMark[];
}

export interface SchemaProtocol {
  version: number;
  frame: { crc_init: number; max_payload: number; reply: number; request: number };
  op: Record<string, number>;
  status: Record<string, number>;
  event: Record<string, number>;
  flag: Record<string, number>;
  record: {
    erased: number;
    format: number;
    magic_preset: number;
    magic_settings: number;
    settings: number;
    staging: number;
  };
  bank: {
    cab: number;
    nam: number;
    erased: number;
    format: number;
    header: number;
    magic_cab: number;
    magic_nam: number;
    /** A side of a Room IR response, kept in the model slots (2026-12-05: room.ts); a schema
     * from before the Room block has none. */
    magic_room?: number;
    staging: number;
  };
  state: Record<string, number>;
  store: { format_key: number; layout: number; magic: number };
  flash: Record<string, number>;
  meter: Record<string, number>;
  meters: { clear: string[]; float: string[] };
  /** The words of the request ACCOUNT by name (the schema step after the tuner); a schema
   * from before it has none. */
  account?: Record<string, number>;
}

export interface SchemaSizes {
  params: number;
  preset_params: number;
  blocks: number;
  presets: number;
  name_len: number;
  record_words: number;
  record_header: number;
  cabs: number;
  cab_taps: number;
  cab_words: number;
  nams: number;
  nam_words: number;
  bank_name_len: number;
}

export interface SchemaJson {
  schema_version: number;
  hash: number;
  protocol: SchemaProtocol;
  sizes: SchemaSizes;
  blocks: SchemaBlock[];
  params: SchemaParam[];
  /** The load account's blocks by their bit (bit k of its kept-off words is account[k]); a
   * schema from before it has none (account.ts). */
  account?: string[];
  /** Continuous controls with a DSP-only picking override, from the firmware's router table. */
  pick_targets?: string[];
}

export const hex32 = (h: number) =>
  "0x" + (h >>> 0).toString(16).padStart(8, "0");

/** A signed 16-bit value from 16 bits. */
export const raw16 = (v: number) => ((v & 0xffff) ^ 0x8000) - 0x8000;

export class Schema {
  readonly json: SchemaJson;
  readonly hash: number;
  readonly version: number;
  readonly proto: SchemaProtocol;
  readonly sizes: SchemaSizes;
  readonly params: SchemaParam[];
  readonly blocks: SchemaBlock[];
  private readonly byKey = new Map<string, SchemaParam>();
  private readonly byId = new Map<number, SchemaParam>();
  private readonly blockById = new Map<string, SchemaBlock>();
  private readonly opNames = new Map<number, string>();
  private readonly statusNames = new Map<number, string>();
  private readonly stateNames = new Map<number, string>();

  constructor(json: SchemaJson) {
    for (const key of ["hash", "protocol", "sizes", "blocks", "params"] as const) {
      if (!(key in json)) {
        throw new Error(`not a schema.json: no "${key}"`);
      }
    }
    this.json = json;
    this.hash = json.hash >>> 0;
    this.version = json.schema_version;
    this.proto = json.protocol;
    this.sizes = json.sizes;
    this.params = json.params;
    this.blocks = json.blocks;
    for (const p of this.params) {
      this.byKey.set(p.key, p);
      this.byId.set(p.id16 & 0xffff, p);
    }
    for (const b of this.blocks) {
      this.blockById.set(b.id, b);
    }
    for (const [name, n] of Object.entries(this.proto.op)) {
      this.opNames.set(n, name);
    }
    for (const [name, n] of Object.entries(this.proto.status)) {
      this.statusNames.set(n, name);
    }
    for (const [name, n] of Object.entries(this.proto.state)) {
      this.stateNames.set(n, name);
    }
  }

  static parse(text: string): Schema {
    return new Schema(JSON.parse(text) as SchemaJson);
  }

  /** A parameter by "block.id" or by index; undefined if there is none. */
  param(key: string | number): SchemaParam | undefined {
    return typeof key === "number" ? this.params[key] : this.byKey.get(key);
  }

  /** The parameter with this 16-bit id (a `ref` value, an id in a stored record). */
  paramById(id16: number): SchemaParam | undefined {
    return this.byId.get(id16 & 0xffff);
  }

  /** The parameter a raw `ref` value points at, or undefined for none (-1) or unknown. */
  unref(raw: number): SchemaParam | undefined {
    return raw === -1 ? undefined : this.paramById(raw);
  }

  /** The raw value of a `ref` parameter that points at `p` (or -1 for none). */
  ref(p: SchemaParam | undefined): number {
    return p ? raw16(p.id16) : -1;
  }

  block(id: string): SchemaBlock | undefined {
    return this.blockById.get(id);
  }

  blockParams(b: SchemaBlock): SchemaParam[] {
    return this.params.slice(b.first, b.first + b.count);
  }

  /** The parts of a block (blocks whose `of` is it), in schema order. */
  partsOf(b: SchemaBlock): SchemaBlock[] {
    return this.blocks.filter((x) => x.of === b.id && x.id !== b.id);
  }

  /** Blocks that are no part of another one, in schema order. */
  mainBlocks(scope?: "preset" | "global"): SchemaBlock[] {
    return this.blocks.filter(
      (b) => b.of === b.id && (scope === undefined || b.scope === scope)
    );
  }

  opName(n: number) {
    return this.opNames.get(n) ?? `request ${n}`;
  }

  statusName(n: number) {
    return this.statusNames.get(n) ?? `status ${n}`;
  }

  stateName(n: number) {
    return this.stateNames.get(n) ?? String(n);
  }

  /** Parameters per preset: indices 0 .. nPreset - 1; the rest are settings. */
  get nPreset() {
    return this.sizes.preset_params;
  }

  bankSlots(bank: Bank) {
    return bank === "cab" ? this.sizes.cabs : this.sizes.nams;
  }

  /** 32-bit words a slot of this kind of large record has room for. */
  bankWords(bank: Bank) {
    return bank === "cab" ? this.sizes.cab_words : this.sizes.nam_words;
  }
}

export type Bank = "cab" | "nam";

// ------------------------------------------------------------------ values

/** A raw value in the parameter's unit (a number; for an enum, its index). */
export const units = (p: SchemaParam, raw: number) => raw * p.step;

/** The raw value nearest to `value` (in the unit), held to the range. */
export const toRaw = (p: SchemaParam, value: number) =>
  clampRaw(p, Math.round(value / p.step));

export const clampRaw = (p: SchemaParam, raw: number) =>
  Math.min(p.max, Math.max(p.min, Math.round(raw)));

const logTaper = (p: SchemaParam) => p.taper === "log" && p.min > 0 && p.max > p.min;

/** Where a raw value sits on a control's travel, 0..1, by the parameter's taper. */
export function position(p: SchemaParam, raw: number): number {
  if (p.max === p.min) {
    return 0;
  }
  const r = Math.min(p.max, Math.max(p.min, raw));
  if (logTaper(p)) {
    return Math.log(r / p.min) / Math.log(p.max / p.min);
  }
  return (r - p.min) / (p.max - p.min);
}

/** The raw value at a place on a control's travel (0..1), by the parameter's taper. */
export function fromPosition(p: SchemaParam, pos: number): number {
  const x = Math.min(1, Math.max(0, pos));
  if (logTaper(p)) {
    return clampRaw(p, p.min * Math.pow(p.max / p.min, x));
  }
  return clampRaw(p, p.min + x * (p.max - p.min));
}

/** A raw value as a person reads it: the number with its unit; an enum's name; on/off. */
export function formatValue(
  p: SchemaParam,
  raw: number,
  opts: { unit?: boolean; schema?: Schema } = {}
): string {
  const withUnit = opts.unit ?? true;
  if (p.type === "switch") {
    return raw ? "On" : "Off";
  }
  if (p.type === "enum") {
    return p.values[raw] ?? `?${raw}`;
  }
  if (p.type === "ref") {
    if (raw === -1) {
      return "None";
    }
    const target = opts.schema?.unref(raw);
    return target ? paramLabel(opts.schema!, target) : `id ${(raw & 0xffff).toString(16)}`;
  }
  const v = units(p, raw);
  // Thousands of Hz and of ms read better as kHz and s; what is stored stays as the schema says.
  if (p.unit === "Hz" && Math.abs(v) >= 1000) {
    return trimNumber(v / 1000, 2) + (withUnit ? " kHz" : "k");
  }
  if (p.unit === "ms" && Math.abs(v) >= 1000) {
    return trimNumber(v / 1000, 2) + (withUnit ? " s" : "s");
  }
  const text = v.toFixed(p.decimals);
  if (!withUnit || !p.unit) {
    return text;
  }
  return p.unit === "%" || p.unit === ":1" || p.unit === "x" ? text + p.unit : `${text} ${p.unit}`;
}

const trimNumber = (v: number, digits: number) => {
  const t = v.toFixed(digits);
  return t.includes(".") ? t.replace(/0+$/, "").replace(/\.$/, "") : t;
};

/**
 * What a person typed, in the parameter's unit, as a raw value: "-6", "-6 dB", "2.5k",
 * "2.5 kHz", "1.2 s"; an enum's name or number; on/off. Undefined if it is no value.
 */
export function parseValue(p: SchemaParam, text: string): number | undefined {
  const t = text.trim();
  if (p.type === "switch") {
    if (/^(on|1|true|yes)$/i.test(t)) return 1;
    if (/^(off|0|false|no)$/i.test(t)) return 0;
    return undefined;
  }
  if (p.type === "enum") {
    const i = p.values.findIndex((v) => v.toLowerCase() === t.toLowerCase());
    if (i >= 0) return i;
    const n = Number(t);
    return Number.isInteger(n) && n >= p.min && n <= p.max ? n : undefined;
  }
  const m = /^([-+]?(?:\d+\.?\d*|\.\d+))\s*(k|khz|s|ms|hz|db|dbu|dbfs|%|x|m|bpm|:1)?$/i.exec(t);
  if (!m) {
    return undefined;
  }
  let v = Number(m[1]);
  const suffix = (m[2] ?? "").toLowerCase();
  if ((suffix === "k" || suffix === "khz") && p.unit === "Hz") v *= 1000;
  if (suffix === "s" && p.unit === "ms") v *= 1000;
  if (!Number.isFinite(v)) {
    return undefined;
  }
  return toRaw(p, v);
}

/** An enum's value where room is short: its short name if the schema has one. */
export const shortValue = (p: SchemaParam, raw: number) => p.values_short?.[raw] ?? p.values[raw] ?? `?${raw}`;

/** "Block: name" for a parameter shown away from its block (a ref's target). */
export function paramLabel(schema: Schema, p: SchemaParam): string {
  const b = schema.block(p.block);
  const owner = b ? schema.block(b.of) : undefined;
  const blockName = b && owner && b.id !== owner.id ? `${owner.name} ${b.name}` : b?.name ?? p.block;
  return `${blockName}: ${p.name}`;
}

/** The parameter whose value chooses between a block's parts (drive model, reverb engine). */
export function partChooser(schema: Schema, b: SchemaBlock): SchemaParam | undefined {
  return schema.blockParams(b).find((p) => p.type === "enum" && p.parts.length > 0);
}

/** The block's own on/off switch: a switch whose id is "on". */
export function onSwitch(schema: Schema, b: SchemaBlock): SchemaParam | undefined {
  return schema.blockParams(b).find((p) => p.type === "switch" && p.id === "on");
}

// ------------------------------------------------------------------ arrays and groups

/**
 * A run of parameters generated from one schema entry with `count` (sw_map0 .. sw_map15:
 * "Switch is 0" .. "Switch is 15"), recognised by their ids and names.
 */
export interface ParamArray {
  stem: string;
  label: string;
  params: SchemaParam[];
}

export type ParamGroup =
  | { kind: "single"; param: SchemaParam }
  | { kind: "family"; label: string; params: SchemaParam[]; labels: string[] }
  | { kind: "table"; arrays: ParamArray[] };

const arrayMember = (p: SchemaParam) => {
  const m = /^(.*?)(\d+)$/.exec(p.id);
  if (!m || !p.name.endsWith(" " + Number(m[2]))) {
    return undefined;
  }
  return { stem: m[1], n: Number(m[2]), label: p.name.slice(0, -(" " + Number(m[2])).length) };
};

/**
 * A block's parameters arranged for showing, in schema order:
 *  - runs made from one `count` entry become tables (several runs of the same length side
 *    by side: CC number / CC does / CC target ...);
 *  - consecutive parameters whose names share their first word ("Intensity L", "Intensity
 *    C", "Intensity R"; "Band 1 freq", "Band 1 gain") become a family under that word;
 *  - the rest stand alone.
 */
export function groupParams(params: SchemaParam[]): ParamGroup[] {
  const out: ParamGroup[] = [];
  let i = 0;
  while (i < params.length) {
    const head = arrayMember(params[i]);
    if (head && head.n === 0) {
      // a run stem0, stem1, ...
      const run: SchemaParam[] = [params[i]];
      let j = i + 1;
      while (j < params.length) {
        const m = arrayMember(params[j]);
        if (!m || m.stem !== head.stem || m.n !== run.length) break;
        run.push(params[j]);
        j++;
      }
      if (run.length >= 2) {
        const arr: ParamArray = { stem: head.stem, label: head.label, params: run };
        const last = out[out.length - 1];
        if (last && last.kind === "table" && last.arrays[0].params.length === run.length) {
          last.arrays.push(arr);
        } else {
          out.push({ kind: "table", arrays: [arr] });
        }
        i = j;
        continue;
      }
    }
    const word = familyWord(params[i]);
    if (word) {
      let j = i + 1;
      while (j < params.length && familyWord(params[j]) === word && !arrayMember(params[j])) j++;
      if (j - i >= 2) {
        const members = params.slice(i, j);
        out.push({
          kind: "family",
          label: word,
          params: members,
          labels: members.map((p) => {
            const rest = p.name.slice(word.length).trim() || p.name;
            return rest.charAt(0).toUpperCase() + rest.slice(1);
          }),
        });
        i = j;
        continue;
      }
    }
    out.push({ kind: "single", param: params[i] });
    i++;
  }
  return out;
}

/** "Band 1" of "Band 1 gain", "Intensity" of "Intensity L": the words a family shares. */
function familyWord(p: SchemaParam): string | undefined {
  const words = p.name.split(" ");
  if (words.length < 2) return undefined;
  // "Band 1 freq": the number belongs to the family's name
  if (words.length >= 3 && /^\d+$/.test(words[1])) return `${words[0]} ${words[1]}`;
  return words[0];
}
