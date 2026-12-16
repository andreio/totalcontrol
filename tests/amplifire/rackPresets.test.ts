import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { FakePedal, VirtualTransport } from "../../src/amplifire/fakePedal.ts";
import { rackPrograms, rackTaps } from "../../src/amplifire/rackPresets.ts";
import { Schema } from "../../src/amplifire/schema.ts";
import { Session } from "../../src/amplifire/session.ts";

const load = (file: string) => Schema.parse(readFileSync(new URL(`../../src/amplifire/${file}`, import.meta.url), "utf8"));
const schema = load("schema.json");

test("every rack program resolves as a whole; old pedals never see unsupported patterns", () => {
  const old = load("schemas/schema-15ec129a.json");
  const delays = rackPrograms(schema, "delay");
  const reverbs = rackPrograms(schema, "reverb");
  assert.equal(delays.length, 6);
  assert.equal(reverbs.length, 7);
  assert.equal(rackPrograms(schema, "dbl").length, 4);
  assert.deepEqual(rackPrograms(old, "dbl"), []);
  assert.deepEqual(rackPrograms(old, "delay").map(p => p.name), delays.slice(2).map(p => p.name));
  assert.deepEqual(rackPrograms(old, "reverb"), reverbs.map(program => ({
    ...program,
    edits: program.edits.map(({ index, raw }) => ({ index: old.param(schema.params[index].key)!.index, raw })),
  })));
});

test("rack presets round-trip through a rig without changing tempo, trails or other blocks", async () => {
  const pedal = new FakePedal(schema);
  const session = new Session(schema);
  const indexOf = (key: string) => schema.param(key)!.index;
  await session.connect(new VirtualTransport(pedal));
  try {
    const keep = { "delay.tempo": 1380, "delay.trails": 0, "reverb.trails": 0, "nam.gain": -37, "cab.ir": 3 };
    for (const [key, raw] of Object.entries(keep)) session.setParam(indexOf(key), raw);
    session.setParam(indexOf("delay.hold"), 1);
    session.setParam(indexOf("reverb_plate.freeze"), 1);
    for (const block of ["delay", "reverb", "dbl"] as const) {
      for (const { name, edits } of rackPrograms(schema, block)) {
        const before = session.values.slice();
        for (const { index, raw } of edits) {
          assert.ok(schema.params[index].block.split("_")[0] === block);
          session.setParam(index, raw);
          before[index] = raw;
        }
        assert.deepEqual(session.values, before, name);
        await session.storePreset(1, "Rack test");
        session.setParam(indexOf(`${block}.on`), 0);
        await session.loadPreset(1);
        for (const { index, raw } of edits) assert.equal(session.values[index], raw, name);
        for (const [key, raw] of Object.entries(keep)) assert.equal(session.values[indexOf(key)], raw, `${name}: ${key}`);
      }
    }
    assert.equal(session.values[indexOf("delay.hold")], 0);
    assert.equal(session.values[indexOf("reverb_plate.freeze")], 0);
  } finally {
    await session.disconnect();
  }
});

test("the stereo diagram scales the whole tap group, uses the last tap for feedback and folds to mono", () => {
  const circular = rackTaps("Circular", 888, .3, .3, 1)!;
  assert.deepEqual(circular.slice(0, 5).map(({ t, lane }) => [Math.round(t), lane]),
    [[292, "L"], [584, "R"], [888, "L"], [888, "R"], [1180, "L"]]);
  assert.equal(circular[2].a, circular[3].a);
  assert.ok(Math.abs(circular[4].a / circular[0].a - .3) < 1e-10);
  const pan = rackTaps("Pan", 384, .3, 0, 0)!;
  assert.deepEqual(pan.map(({ t, lane }) => [Math.round(t), lane]), [[188, "L"], [188, "R"], [384, "L"], [384, "R"]]);
  assert.equal(pan[0].a, pan[1].a);
  assert.equal(pan[2].a, pan[3].a);
  const stereo = rackTaps("Pan", 768, .28, .31, 1)!;
  assert.deepEqual(stereo.slice(0, 2), [{ lane: "R", t: 376, a: .28 }, { lane: "L", t: 768, a: .28 }]);
});
