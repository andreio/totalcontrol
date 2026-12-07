// Marks for a schema.json that does not carry them yet (marks.ts; the fields are specified
// in the firmware repository's build/handover/schema-marks.md). Each is used only where the
// schema has no value of its own, so this file can be deleted once the pedal's schema has
// every mark: nothing imports it by name (store.ts looks for it).

import type { Hints } from "./marks.ts";
import type { BandMark, BandType, Schema, SchemaBlock, SchemaParam } from "./schema.ts";

/** Preset blocks that are not on the signal path. */
const OFF_PATH = ["exp"];
/** docs/effects.md: "mono up to the tri chorus, stereo from there". */
const STEREO_FROM = "tri";
/** The gate listens at the input (its place) and applies its gain after the amp model. */
const ACTS_AFTER: Record<string, string> = { gate: "nam" };
const MODE: Record<string, string> = {
  wah: "wah.model",
  comp: "comp.type",
  chorus: "chorus.voice",
  flanger: "flanger.mode",
  tri: "tri.mode",
  delay: "delay.mode",
};
/** docs/protocol.md section 7. */
const SLOT: Record<string, "cab" | "nam"> = { "cab.ir": "cab", "nam.model": "nam" };
/** `panel.kn_par<i>` sets what the knob named by value i + 1 of `panel.kn_map0` does. */
const KNOB_TARGET = /^panel\.kn_par(\d+)$/;
const KNOB_NAMES = "panel.kn_map0";
/** A block's first values are taken as its main controls (params.toml: the order is "the
 * order an editor shows them"); the amp's are all on its panel. */
const MAIN_COUNT = 6;
const ALL_MAIN = ["nam"];
/** Until the firmware reports the quality its blocks run at, the simulated pedal does, in
 * one meter word after the firmware's twelve: four bits a quality setting, in the schema's
 * order (build/handover/schema-marks.md, `running`). A real pedal's reply ends before it. */
const RUNNING_METER = "quality";
const RUNNING_WORD = 12;

const BAND: [RegExp, BandType][] = [
  [/^lc$/, "lowcut"],
  [/^hc$/, "highcut"],
  [/^ls$/, "lowshelf"],
  [/^hs$/, "highshelf"],
  [/^b\d+$/, "bell"],
];

/** The EQ blocks name their parameters <band>_freq, _gain, _q, _slope, the band's name
 * saying its kind; their `level` in dB is the equaliser's own. Low cuts are the plain
 * design, everything else the matched one (ref/fx_eq/fx_eq.c, ref/fx_cab/fx_cab.c). */
function bands(params: SchemaParam[]): BandMark[] {
  const found = new Map<string, Partial<Record<"freq" | "gain" | "q" | "slope", SchemaParam>>>();
  for (const p of params) {
    const m = /^(.+)_(freq|gain|q|slope)$/.exec(p.id);
    if (!m) continue;
    const entry = found.get(m[1]) ?? {};
    entry[m[2] as "freq"] = p;
    found.set(m[1], entry);
  }
  const out: BandMark[] = [];
  for (const [id, e] of found) {
    const type = BAND.find(([re]) => re.test(id))?.[1];
    if (!type || !e.freq) continue;
    const cut = type === "lowcut" || type === "highcut";
    if (cut ? !e.slope : !e.gain) continue;
    out.push({
      type,
      name: e.freq.name.replace(/\s*freq(uency)?$/i, "") || id,
      design: type === "lowcut" ? "plain" : "matched",
      freq: e.freq.key,
      gain: cut ? "" : e.gain!.key,
      q: type === "bell" ? e.q?.key ?? "" : "",
      slope: cut ? e.slope!.key : "",
    });
  }
  const level = params.find((p) => p.id === "level" && p.unit === "dB");
  if (out.length && level) {
    out.push({ type: "level", name: level.name, design: "", freq: "", gain: level.key, q: "", slope: "" });
  }
  return out;
}

function block(schema: Schema, b: SchemaBlock): ReturnType<Hints["block"]> {
  const own = schema.blockParams(b);
  const main = schema.block(b.of) ?? b;
  const chain = schema.mainBlocks("preset").filter((x) => !OFF_PATH.includes(x.id));
  const at = chain.indexOf(main);
  const stereoAt = chain.findIndex((x) => x.id === STEREO_FROM);
  return {
    path: at < 0 ? "" : stereoAt >= 0 && at >= stereoAt ? "stereo" : "mono",
    acts_after: schema.block(ACTS_AFTER[b.id] ?? "") ? ACTS_AFTER[b.id] : "",
    mode: schema.param(MODE[b.id] ?? "")?.block === b.id ? MODE[b.id] : undefined,
    bands: bands(own),
  };
}

function params(schema: Schema, b: SchemaBlock): ReturnType<Hints["params"]> {
  const own = schema.blockParams(b);
  const out: ReturnType<Hints["params"]> = new Map();
  const banded = new Set(bands(own).flatMap((x) => [x.freq, x.gain, x.q, x.slope]));
  const mode = MODE[b.id];
  // what an editor shows elsewhere (the switch, the mode, the slot, the bands) does not count
  const rest = own.filter((p) => !(p.type === "switch" && p.id === "on") && p.key !== mode && !SLOT[p.key] && !banded.has(p.key) && p.parts.length === 0);
  const short = rest.length <= MAIN_COUNT + 2 || ALL_MAIN.includes(b.id);
  let values = 0;
  let leading = true;
  const knobNames = schema.param(KNOB_NAMES)?.values ?? [];
  const isQuality = (p: SchemaParam) => (p.tier ? p.tier === "quality" : p.type === "enum" && p.values[0] === "Auto");
  const reported = schema.params.filter(isQuality).slice(0, 8);
  for (const p of own) {
    const quality = isQuality(p);
    let tier: "main" | "fine" | "quality" = quality ? "quality" : "main";
    if (!quality && !short && rest.includes(p)) {
      if (leading && values >= MAIN_COUNT) leading = false;
      tier = leading && p.type !== "ref" ? "main" : "fine";
      if (leading && p.type === "value") values++;
    }
    const knob = KNOB_TARGET.exec(p.key);
    out.set(p.key, {
      tier,
      slot: SLOT[p.key] ?? "",
      knob: knob && p.type === "ref" ? knobNames[Number(knob[1]) + 1] ?? "" : "",
      running: reported.includes(p) ? { meter: RUNNING_METER, shift: 4 * reported.indexOf(p) } : null,
    });
  }
  return out;
}

export const HINTS: Hints = { block, params, meters: { [RUNNING_METER]: RUNNING_WORD } };
