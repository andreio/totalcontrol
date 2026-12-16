import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { startDemo } from "../../src/amplifire/demo.ts";
import { Pedal } from "../../src/amplifire/client.ts";
import { VirtualTransport } from "../../src/amplifire/fakePedal.ts";
import { summarize } from "../../src/amplifire/diag.ts";
import { pickPosition, pickTarget } from "../../src/amplifire/expression.ts";
import { Schema } from "../../src/amplifire/schema.ts";

// The presentation demo should remain clean past the old six-second synthetic fault.
// Hardware warning decoding and real-pedal handling are intentionally not changed.
test("demo runs chosen quality without synthetic warnings or held effects", (t) => {
  t.mock.timers.enable({ apis: ["setInterval"] });
  const schema = Schema.parse(readFileSync(new URL("../../src/amplifire/schema.json", import.meta.url), "utf8"));
  const param = schema.param("drive.os")!;
  const demo = startDemo(schema, [{ param, meter: "quality", shift: 0 }]);
  try {
    demo.pedal.values[param.index] = 0; // Auto: the best available quality.
    t.mock.timers.tick(10000);
    assert.equal(demo.pedal.meterWords[11] & 0xfff, 0, "no warning flags");
    assert.equal(demo.pedal.account.kept, 0, "no held-off effects");
    assert.equal(demo.pedal.account.late, 0, "no injected late samples");
    const word = schema.proto.meter.quality;
    assert.equal(demo.pedal.meterWords[word] & 0xf, param.max, "Auto is not stepped down");
    demo.pedal.values[param.index] = 2;
    t.mock.timers.tick(40);
    assert.equal(demo.pedal.meterWords[word] & 0xf, 2, "explicit quality is honoured");
  } finally {
    demo.stop();
  }
});

test("demo picking drives a reversible range without changing the saved knob or clip flags", async (t) => {
  t.mock.timers.enable({ apis: ["setInterval"] });
  const schema = Schema.parse(readFileSync(new URL("../../src/amplifire/schema.json", import.meta.url), "utf8"));
  const demo = startDemo(schema);
  try {
    const { values, meterWords } = demo.pedal;
    const client = new Pedal(new VirtualTransport(demo.pedal), schema);
    await client.connect();
    const dest = schema.param("delay.mix")!;
    const base = values[dest.index];
    assert.ok(pickTarget(schema, dest));
    assert.ok(!pickTarget(schema, schema.param("delay.mode")!));
    const enabled = schema.param("exp.pick_on")!.index;
    values[schema.param("exp.pick_target0")!.index] = schema.ref(dest);
    values[enabled] = 1;
    meterWords[4] = 0x80008002;
    t.mock.timers.tick(40);
    const level = (meterWords[4] >>> 4) & 1023;
    assert.ok(level > 0 && level <= 1000);
    assert.equal(summarize({ clip: meterWords[4] }).clipBits, 2);
    assert.equal(meterWords[4] >>> 15, 0x10001);
    assert.equal(pickPosition(dest, 1000, 0, 0).raw, dest.max);
    assert.equal(pickPosition(dest, 1000, 0, 1000).raw, dest.min);
    assert.equal(values[dest.index], base);
    const first = await client.meters();
    assert.equal((first.clip >>> 4) & 1023, level, "the player must not overwrite the picking field on METERS");
    assert.equal(first.clip >>> 15, 0x10001);
    assert.equal(first.clip & 2, 2);
    const next = await client.meters();
    assert.equal(next.clip >>> 4, first.clip >>> 4, "only clip flags clear on read");
    assert.equal(next.clip & 2, 0);
    values[enabled] = 0;
    t.mock.timers.tick(40);
    assert.equal(meterWords[4], 0x80008000);
  } finally {
    demo.stop();
  }
});
