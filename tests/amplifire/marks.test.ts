// (The released firmware's schema, 1.2.0's 0xc656c633: on the development branch fx-1.3 the shipped one is 1.3's.)
// The schema's marks (src/amplifire/marks.ts) and what the pane makes of them: the chain, a
// block's layout, an equaliser's bands, the quality a block runs at. Three things are held:
//   - with the schema.json of the repository (and the hints, while that schema has no
//     marks) the chain is the pedal's;
//   - a schema that carries the marks is read by them alone: here one whose marks say
//     something else than the hints do on every point;
//   - where the schema has a mark the hint is not asked, mark by mark.
//
//   node --test tests/amplifire/marks.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { arrange, buildChain, layoutParams, placingParams } from "../../src/amplifire/chain.ts";
import { resolveBands } from "../../src/amplifire/eq.ts";
import { Marks, type Hints } from "../../src/amplifire/marks.ts";
import { Schema, shortValue, type SchemaJson } from "../../src/amplifire/schema.ts";

const text = readFileSync(new URL("../../src/amplifire/schemas/schema-c656c633.json", import.meta.url), "utf8");
const json = () => JSON.parse(text) as SchemaJson;
// hints.ts goes when the schema has every mark; what needs it is then skipped
const hints: Hints | undefined = await import("../../src/amplifire/hints.ts").then(
  (m) => m.HINTS,
  () => undefined
);
const marked = json().blocks.some((b) => b.path !== undefined);

test("the repository's schema: the chain is the pedal's", { skip: !marked && !hints && "schema.json has no marks and hints.ts is gone" }, () => {
  const schema = new Schema(json());
  const chain = buildChain(new Marks(schema, hints));
  // the gate first, where it listens; its gain acts after the amp (a note, not its place)
  assert.deepEqual(
    chain.units.map((u) => u.block.id),
    ["gate", "wah", "comp", "chorus", "flanger", "drive", "preeq", "nam", "cab", "posteq", "room", "loop", "tri", "delay", "reverb", "out"]
  );
  // the gate's gain after the amp; the Room IR, which listens behind the post-EQ, added after the reverb
  assert.deepEqual(chain.units.filter((u) => u.actsAfter).map((u) => [u.block.id, u.actsAfter!.id]), [["gate", "nam"], ["room", "reverb"]]);
  // the guitar is drawn in front of the drive's input, not beside the path; the footswitches'
  // B preset is the preset's own setting
  assert.deepEqual(chain.aside.map((b) => b.id), ["exp"]);
  assert.deepEqual(chain.presetSettings.map((b) => b.id), ["fs"]);
  assert.deepEqual(chain.units.filter((u) => u.input).map((u) => [u.block.id, u.input!.block.id]), [["drive", "gtr"]]);
  assert.deepEqual(chain.units.filter((u) => u.stereo).map((u) => u.block.id), ["cab", "posteq", "room", "loop", "tri", "delay", "reverb", "out"]);
  // the FX loop by its Position: "Before amp" behind the pre-EQ, "After amp" behind the post-EQ
  // (and behind where the Room IR listens)
  assert.deepEqual(placingParams(chain).map((p) => p.key), ["loop.pos"]);
  const loop = chain.units.find((u) => u.block.id === "loop")!;
  assert.equal(loop.chooser?.key, "loop.pos", "its place is chosen on the chain");
  const at = (raw: number) => {
    const v = Int16Array.from(schema.params, (p) => p.default);
    v[schema.param("loop.pos")!.index] = raw;
    return arrange(chain, v).map((u) => u.block.id);
  };
  assert.deepEqual(at(0).slice(5, 10), ["drive", "preeq", "loop", "nam", "cab"]);
  assert.deepEqual(at(1).slice(9, 13), ["posteq", "room", "loop", "tri"]);
  assert.equal(at(0).length, chain.units.length, "moved, nothing lost");
  const unit = (id: string) => chain.units.find((u) => u.block.id === id)!;
  assert.equal(unit("drive").chooser?.key, "drive.model");
  assert.equal(unit("delay").chooser?.key, "delay.mode");
  assert.equal(unit("nam").slot?.bank, "nam");
  assert.equal(unit("cab").slot?.param.key, "cab.ir");
  assert.equal(unit("room").slot?.param.key, "room.ir");
  const bands = (id: string) => resolveBands(schema, new Marks(schema, hints).block(schema.block(id)!).bands).map((b) => b.type);
  assert.deepEqual(bands("preeq"), ["lowcut", "lowshelf", "bell", "bell", "bell", "highshelf", "level"]);
  assert.deepEqual(bands("cab"), ["lowcut", "highcut", "bell", "bell", "level"]);
  assert.deepEqual(bands("comp"), []);
});

/** A schema with every mark, each saying something the hints do not. */
function markedSchema(): SchemaJson {
  const j = json();
  const param = (key: string) => j.params.find((p) => p.key === key)!;
  for (const b of j.blocks) {
    b.path = b.scope === "preset" && !["wah", "exp", "gtr", "fs"].includes(b.id) ? (["reverb", "out"].includes(b.of) ? "stereo" : "mono") : "";
    b.acts_after = b.id === "comp" ? "drive" : "";
    b.mode = b.id === "wah" ? "wah.voice" : b.id === "delay" ? "delay.clip" : b.id === "drive" ? "drive.model" : "";
    b.bands =
      b.id === "posteq"
        ? [
            { type: "bell", name: "Mid", design: "plain", freq: "posteq.b2_freq", gain: "posteq.b2_gain", q: "posteq.b2_q", slope: "" },
            { type: "level", name: "Level", design: "", freq: "", gain: "posteq.level", q: "", slope: "" },
          ]
        : [];
  }
  for (const p of j.params) {
    p.tier = p.key === "gate.thresh" ? "main" : p.key === "gate.knee" ? "quality" : "fine";
    p.when = null;
    p.slot = "";
    p.knob = "";
  }
  for (const p of j.params) p.running = null;
  param("gate.knee").running = { meter: "cost", shift: 4 };
  param("cab.level").slot = "cab";
  param("exp.par0").knob = "WHAMMY";
  param("delay.flutter").when = { param: "delay.mode", index: param("delay.mode").index, values: [2] };
  param("delay.mode").values_short = param("delay.mode").values.map((v) => v.slice(0, 3));
  return j;
}

function expectMarked(marks: Marks) {
  const schema = marks.schema;
  const chain = buildChain(marks);
  // every block at its own place; the compressor's mark says it acts behind the drive
  assert.deepEqual(
    chain.units.map((u) => u.block.id),
    ["gate", "comp", "chorus", "flanger", "drive", "preeq", "nam", "cab", "posteq", "room", "loop", "tri", "delay", "reverb", "out"]
  );
  assert.deepEqual(chain.aside.map((b) => b.id), ["wah", "exp"]);
  assert.deepEqual(chain.units.filter((u) => u.stereo).map((u) => u.block.id), ["reverb", "out"]);
  assert.deepEqual(chain.units.filter((u) => u.actsAfter).map((u) => [u.block.id, u.actsAfter!.id]), [["comp", "drive"]]);
  const unit = (id: string) => chain.units.find((u) => u.block.id === id)!;
  assert.equal(unit("delay").chooser?.key, "delay.clip");
  assert.equal(unit("drive").chooser?.key, "drive.model");
  assert.equal(marks.block(schema.block("wah")!).mode?.key, "wah.voice");
  assert.equal(unit("nam").slot, undefined);
  assert.equal(unit("cab").slot?.param.key, "cab.level");
  const bands = resolveBands(schema, marks.block(schema.block("posteq")!).bands);
  assert.deepEqual(bands.map((b) => [b.type, b.design, b.gain?.key]), [["bell", "plain", "posteq.b2_gain"], ["level", "", "posteq.level"]]);
  assert.deepEqual(marks.block(schema.block("preeq")!).bands, []);
  const layout = layoutParams(marks, schema.blockParams(schema.block("gate")!));
  assert.deepEqual(layout.main.map((p) => p.key), ["gate.thresh"]);
  assert.deepEqual(marks.quality(schema.blocks).map((p) => p.key), ["gate.knee"]);
  // what the gate "runs": four bits of the meter word named, level 2 and no room
  const knee = schema.param("gate.knee")!;
  assert.deepEqual(marks.running(knee, { cost: 0xa0 }), { level: 2, short: true });
  assert.deepEqual(marks.running(knee, { cost: 0x3f }), { level: 3, short: false });
  assert.equal(marks.running(knee, { cost: 0x0f }), null, "level 0: nothing to report");
  assert.equal(marks.running(knee, {}), null, "a pedal without the word");
  assert.equal(marks.running(schema.param("delay.quality")!, { cost: 0xff, quality: 0xffffffff }), null, "no mark");
  assert.equal(marks.param(schema.param("exp.par0")!).knob, "WHAMMY");
  assert.equal(marks.param(schema.param("panel.kn_par0")!).knob, "");
  const flutter = schema.param("delay.flutter")!;
  const values = new Int16Array(schema.params.length);
  assert.equal(marks.live(flutter, values), false);
  values[schema.param("delay.mode")!.index] = 2;
  assert.equal(marks.live(flutter, values), true);
  assert.equal(shortValue(schema.param("delay.mode")!, 2), "Tap");
  assert.equal(shortValue(schema.param("drive.model")!, 1), "TubeScreamer");
}

test("a schema with the marks is read by them alone", () => {
  expectMarked(new Marks(new Schema(markedSchema())));
});

test("where the schema has a mark, the hint is not used", { skip: !hints && "hints.ts is gone" }, () => {
  expectMarked(new Marks(new Schema(markedSchema()), hints));
  // mark by mark: a schema with `path` only takes the rest from the hints
  const j = json();
  for (const b of j.blocks) {
    delete b.acts_after;
    delete b.mode;
    delete b.bands;
    b.path = b.scope === "preset" && !["wah", "exp", "gtr", "fs"].includes(b.id) ? "mono" : "";
  }
  for (const p of j.params) {
    delete p.tier;
    delete p.when;
    delete p.slot;
    delete p.knob;
    delete p.running;
  }
  const chain = buildChain(new Marks(new Schema(j), hints));
  assert.equal(chain.units.some((u) => u.block.id === "wah" || u.stereo), false);
  assert.deepEqual(chain.units.filter((u) => u.actsAfter).map((u) => u.block.id), ["gate"]);
  assert.equal(chain.units.find((u) => u.block.id === "delay")?.chooser?.key, "delay.mode");
});

test("a block's mode of \"\" is not a statement: the hint may still name one", { skip: !hints && "hints.ts is gone" }, () => {
  const j = json();
  for (const b of j.blocks) b.mode = b.id === "comp" ? "comp.curve" : "";
  const mode = (m: Marks, id: string) => m.block(m.schema.block(id)!).mode?.key;
  const withHints = new Marks(new Schema(j), hints);
  assert.equal(mode(withHints, "wah"), "wah.model");
  assert.equal(mode(withHints, "comp"), "comp.curve");
  assert.equal(mode(new Marks(new Schema(j)), "wah"), undefined);
});

test("the hints' running levels: a word of their own, four bits a quality setting", { skip: !hints && "hints.ts is gone" }, () => {
  const j = json();
  for (const p of j.params) delete p.running;
  const marks = new Marks(new Schema(j), hints);
  const quality = marks.quality(marks.schema.blocks);
  assert.ok(quality.length > 0 && quality.length <= 8);
  const at = quality.map((p) => marks.param(p).running);
  assert.deepEqual(at.map((r) => r?.shift), quality.map((_, i) => 4 * i));
  assert.equal(new Set(at.map((r) => r?.meter)).size, 1);
  // The firmware's schema names this word itself since hash 0x7307fb5d (protocol.meter.quality,
  // and a `running` mark on each quality setting). Where it does, the hints must mean the same
  // word and the same bits, and no other of the schema's words.
  const word = hints!.meters![at[0]!.meter];
  const named = j.protocol.meter[at[0]!.meter];
  if (named !== undefined) assert.equal(named, word, "the schema's word and the hints' are the same one");
  assert.ok(Object.entries(j.protocol.meter).every(([name, w]) => name === at[0]!.meter || w !== word));
  const own = new Marks(new Schema(json()));
  for (const [i, q] of quality.entries()) {
    const mark = own.param(own.schema.params[q.index]).running;
    if (mark) assert.deepEqual({ meter: mark.meter, shift: mark.shift }, { meter: at[i]!.meter, shift: at[i]!.shift }, q.key);
  }
});

test("without marks and without hints the pane still has the plain schema", () => {
  const j = json();
  for (const b of j.blocks) {
    delete b.path;
    delete b.acts_after;
    delete b.mode;
    delete b.bands;
  }
  for (const p of j.params) {
    delete p.tier;
    delete p.when;
    delete p.slot;
    delete p.knob;
    delete p.running;
  }
  const marks = new Marks(new Schema(j));
  const chain = buildChain(marks);
  assert.deepEqual(chain.units, []);
  assert.equal(chain.aside.length + chain.presetSettings.length, marks.schema.mainBlocks("preset").length);
  // a block's parts chooser is its mode even unmarked
  assert.equal(marks.block(marks.schema.block("reverb")!).mode?.key, "reverb.engine");
});
