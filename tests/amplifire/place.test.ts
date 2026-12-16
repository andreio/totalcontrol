// The Positions (firmware 1.3, in development: the shipped schema on the branch fx-1.3; amplifire-nam
// docs/notes/main.md 23, 24): comp.place, mod.place, delay.place. The chain draws each block where it
// sits and follows the setting (chain.ts arrange); the delay's Before amp only in the modes its
// values_when names, else after the amp; what the views say (place.ts); the Mod block's typical place
// by mode (mod.ts modPlaceFollow); the demo's presets. Schemas without the Positions: as before.
//
//   node --test tests/amplifire/place.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { arrange, buildChain, placingParams } from "../../src/amplifire/chain.ts";
import { startDemo } from "../../src/amplifire/demo.ts";
import { Marks } from "../../src/amplifire/marks.ts";
import { TYPICAL_PLACE, modPlaceFollow } from "../../src/amplifire/mod.ts";
import { offeredReason, placeDim, placeInForce, placeNote, valueOffered } from "../../src/amplifire/place.ts";
import { parseRecord } from "../../src/amplifire/protocol.ts";
import { Schema } from "../../src/amplifire/schema.ts";

const read = (path: string) => Schema.parse(readFileSync(new URL(path, import.meta.url), "utf8"));
const dev = read("../../src/amplifire/schema.json");
const released = read("../../src/amplifire/schemas/schema-c656c633.json");
const chain = buildChain(new Marks(dev));

/** The defaults with these set by value name (an enum) or raw. */
function at(schema: Schema, set: Record<string, string | number>) {
  const v = Int16Array.from(schema.params, (p) => p.default);
  for (const [k, x] of Object.entries(set)) {
    const p = schema.param(k)!;
    v[p.index] = typeof x === "string" ? p.values.indexOf(x) : x;
  }
  return v;
}
/** The path's blocks in order, those named here and their neighbours. */
const order = (set: Record<string, string | number>) => arrange(chain, at(dev, set)).map((u) => u.block.id);
const between = (ids: string[], id: string) => [ids[ids.indexOf(id) - 1], ids[ids.indexOf(id) + 1]];

test("the five Positions retain their stored IDs and block offsets; Before amp only in Analog and Tape", () => {
  const previous = read("../../src/amplifire/schemas/schema-15ec129a.json");
  for (const [key, values, def] of [
    ["comp.place", ["Before drive", "After amp"], 0],
    ["chorus.place", ["Before drive", "After amp"], 0],
    ["flanger.place", ["Before drive", "After amp"], 0],
    ["mod.place", ["Before drive", "After drive", "After amp"], 0],
    ["delay.place", ["Before amp", "After amp"], 1],
  ] as const) {
    const p = dev.param(key)!;
    assert.deepEqual([p.name, p.short, p.values, p.default], ["Position", "Place", values, def], key);
    const old = previous.param(key)!;
    assert.equal(p.id16, old.id16, key);
    assert.equal(p.index - dev.block(p.block)!.first, old.index - previous.block(old.block)!.first, key);
  }
  const place = dev.param("delay.place")!;
  assert.equal(dev.params[place.index + 1].key, "delay.diffusion");
  assert.deepEqual(Object.keys(place.values_when ?? {}), ["0"]);
  assert.equal(offeredReason(dev, place, 0), "Only with Mode Analog or Tape");
  assert.equal(offeredReason(dev, place, 1), null);
  for (const mode of dev.param("delay.mode")!.values) {
    assert.equal(valueOffered(place, 0, at(dev, { "delay.mode": mode })), mode === "Analog" || mode === "Tape", mode);
  }
});

test("the chain: each block where its Position puts it, following the setting", () => {
  // the defaults: the compressor behind the wah, the Mod block behind the flanger, the delay after the Doubler
  const d = order({});
  assert.deepEqual(between(d, "comp"), ["wah", "chorus"]);
  assert.deepEqual(between(d, "mod"), ["flanger", "drive"]);
  assert.deepEqual(between(d, "delay"), ["dbl", "reverb"]);
  assert.deepEqual(between(order({ "mod.place": "After drive" }), "mod"), ["drive", "preeq"]);
  // after the amp: right behind it, in front of the cabinet, the compressor first
  const amp = order({ "comp.place": "After amp", "mod.place": "After amp" });
  assert.deepEqual(amp.slice(amp.indexOf("nam"), amp.indexOf("nam") + 4), ["nam", "comp", "mod", "cab"]);
  assert.deepEqual(between(order({ "mod.place": "After amp" }), "mod"), ["nam", "cab"]);
  // firmware 1.3.1: the chorus and the flanger too; all four behind the amp keep the firmware's order
  assert.deepEqual(between(order({ "chorus.place": "After amp" }), "chorus"), ["nam", "cab"]);
  assert.deepEqual(between(order({ "flanger.place": "After amp" }), "flanger"), ["nam", "cab"]);
  const all = order({ "comp.place": "After amp", "chorus.place": "After amp", "flanger.place": "After amp", "mod.place": "After amp" });
  assert.deepEqual(all.slice(all.indexOf("nam"), all.indexOf("nam") + 6), ["nam", "comp", "chorus", "flanger", "mod", "cab"]);
  assert.deepEqual(all.slice(all.indexOf("wah"), all.indexOf("wah") + 2), ["wah", "drive"]);
  // the flanger behind the amp: the Mod block stays in front of the drive, behind the chorus
  const split = order({ "flanger.place": "After amp" });
  assert.deepEqual(between(split, "mod"), ["chorus", "drive"]);
  assert.deepEqual(between(order({ "chorus.place": "After amp" }), "comp"), ["wah", "flanger"]);
  // the delay in front of the amp: Analog or Tape only, the last thing there (behind an FX loop there), one channel
  const analog = { "delay.mode": "Analog", "delay.place": "Before amp" };
  assert.deepEqual(between(order(analog), "delay"), ["preeq", "nam"]);
  assert.deepEqual(between(order({ ...analog, "loop.pos": 0, "mod.place": "After drive" }), "delay"), ["loop", "nam"]);
  assert.deepEqual(between(order({ "delay.mode": "Tape", "delay.place": "Before amp" }), "delay"), ["preeq", "nam"]);
  assert.equal(arrange(chain, at(dev, analog)).find((u) => u.block.id === "delay")!.stereo, false);
  assert.equal(arrange(chain, at(dev, {})).find((u) => u.block.id === "delay")!.stereo, true);
  // in another mode it stays after the amp whatever the Position says
  assert.deepEqual(between(order({ "delay.mode": "Digital", "delay.place": "Before amp" }), "delay"), ["dbl", "reverb"]);
  // the chain re-arranges on the Positions and the delay's mode
  assert.deepEqual(placingParams(chain).map((p) => p.key).sort(), ["chorus.place", "comp.place", "delay.mode", "delay.place", "flanger.place", "loop.pos", "mod.place"]);
});

test("what the views say: the place's meaning, a Position not in force, the delay's settings that do nothing in front", () => {
  const mod = dev.param("mod.place")!;
  assert.match(placeNote(mod, at(dev, { "mod.place": "After amp" }))!, /tremolo belongs.*blackface Fender/);
  assert.match(placeNote(mod, at(dev, { "mod.place": "Before drive" }))!, /vintage place for a phaser or a Uni-Vibe/);
  assert.match(placeNote(dev.param("comp.place")!, at(dev, { "comp.place": "After amp" }))!, /levels the amped sound/);
  assert.match(placeNote(dev.param("chorus.place")!, at(dev, {}))!, /pedal-into-amp/);
  assert.match(placeNote(dev.param("chorus.place")!, at(dev, { "chorus.place": "After amp" }))!, /in front of the cabinet/);
  assert.match(placeNote(dev.param("flanger.place")!, at(dev, { "flanger.place": "After amp" }))!, /most pronounced/);
  const delay = dev.param("delay.place")!;
  assert.match(placeNote(delay, at(dev, { "delay.mode": "Tape", "delay.place": "Before amp" }))!, /into the amp's distortion/);
  assert.match(placeNote(delay, at(dev, { "delay.mode": "Digital", "delay.place": "Before amp" }))!, /^Before amp is not used in this mode: the block stays after amp\./);
  assert.equal(placeInForce(delay, at(dev, { "delay.mode": "Digital", "delay.place": "Before amp" })), 1);
  assert.deepEqual([...placeDim(dev, at(dev, { "delay.mode": "Analog", "delay.place": "Before amp" })).keys()], ["delay.spread", "delay.quality"]);
  assert.deepEqual([...placeDim(dev, at(dev, { "delay.mode": "Tape", "delay.place": "Before amp" })).keys()], ["delay.spread"]);
  assert.equal(placeDim(dev, at(dev, { "delay.mode": "Analog" })).size, 0, "after the amp: everything acts");
});

test("the Mod block's typical place follows its mode while untouched: phaser and vibe Before drive, tremolos After amp", () => {
  const mode = dev.param("mod.mode")!;
  const place = dev.param("mod.place")!;
  assert.deepEqual(TYPICAL_PLACE, { Tremolo: "After amp", Harmonic: "After amp", Phaser: "Before drive", "Uni-Vibe": "Before drive" });
  const go = (from: string, to: string, where: string) => modPlaceFollow(dev, mode, mode.values.indexOf(to), at(dev, { "mod.mode": from, "mod.place": where }));
  const raw = (name: string) => place.values.indexOf(name);
  assert.deepEqual(go("Phaser", "Tremolo", "Before drive"), [{ index: place.index, raw: raw("After amp") }]);
  assert.deepEqual(go("Harmonic", "Uni-Vibe", "After amp"), [{ index: place.index, raw: raw("Before drive") }]);
  assert.deepEqual(go("Tremolo", "Harmonic", "After amp"), [], "the same typical place");
  assert.deepEqual(go("Phaser", "Uni-Vibe", "Before drive"), [], "the same typical place");
  assert.deepEqual(go("Phaser", "Tremolo", "After drive"), [], "a place he chose, into the Tremolo");
  assert.deepEqual(go("Tremolo", "Phaser", "Before drive"), [], "a place he chose (not the Tremolo's), into the Phaser");
  assert.deepEqual(go("Uni-Vibe", "Tremolo", "After amp"), [], "a place he chose (not the vibe's), into the Tremolo");
  assert.deepEqual(modPlaceFollow(dev, place, 2, at(dev, {})), [], "another parameter");
});

test("the demo: the Photocell tremolo after the amp, the phaser before the drive", () => {
  const demo = startDemo(dev);
  try {
    const rec = (name: string) => demo.pedal.presets.map((w) => parseRecord(dev, w)).find((r) => r?.name.trim() === name)!;
    const place = dev.param("mod.place")!;
    assert.equal(place.values[rec("Photo Trem").values.get(place.id16 & 0xffff)!], "After amp");
    assert.equal(place.values[rec("Slow Phase").values.get(place.id16 & 0xffff)!], "Before drive");
  } finally {
    demo.stop();
  }
});

test("schemas without the Positions: the chain as before, nothing said, nothing follows", () => {
  const rchain = buildChain(new Marks(released));
  assert.deepEqual(placingParams(rchain).map((p) => p.key), ["loop.pos"]);
  const v = Int16Array.from(released.params, (p) => p.default);
  const ids = arrange(rchain, v).map((u) => u.block.id);
  assert.deepEqual(ids, rchain.units.filter((u) => !u.place).map((u) => u.block.id).flatMap((id) => (id === "room" ? ["room", "loop"] : [id])));
  assert.equal(placeDim(released, v).size, 0);
  assert.deepEqual(modPlaceFollow(released, released.param("tri.mode")!, 1, v), []);
  assert.ok(rchain.units.every((u) => !["comp", "delay"].includes(u.block.id) || !u.place));
});
