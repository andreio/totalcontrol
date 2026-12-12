import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { startDemo } from "../../src/amplifire/demo.ts";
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
