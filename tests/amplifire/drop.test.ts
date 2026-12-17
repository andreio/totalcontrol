// The Drop of firmware 1.5 (src/amplifire/drop.ts; amplifire-nam docs/notes/fx-drop.md): each of
// its nine settings as the tuning a guitar in standard tuning becomes (the six strings and the
// tuning's name), how late a picked note comes, the footswitches its Momentary acts on; its place
// first in the chain with its knob's setting on the tile and a panel of its own; and, the account's
// word having no bit for it, kept off for lack of room only from POLL's flag.
//
//   node --test tests/amplifire/drop.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { UNLISTED_BLOCKS, UNLISTED_KEPT_MS, accountBlocks, unlistedKept } from "../../src/amplifire/account.ts";
import { buildChain } from "../../src/amplifire/chain.ts";
import { dropOf, dropShift, dropSwitches, dropTuning } from "../../src/amplifire/drop.ts";
import { Marks } from "../../src/amplifire/marks.ts";
import { Schema } from "../../src/amplifire/schema.ts";
import { switchLayout } from "../../src/amplifire/settings.ts";
import { panelFor } from "../../src/editor/amplifire/hardware.ts";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const schema = Schema.parse(read("../../src/amplifire/schema.json"));
const OLDER = Schema.parse(read("../../src/amplifire/schemas/schema-7fe22a19.json"));
const d = dropOf(schema)!;

test("the nine settings: the tuning each makes of standard tuning, its name, how late a picked note comes", () => {
  const tunings = d.shift.values.map((v) => {
    const t = dropTuning(dropShift(v)!);
    return [t.name, t.strings.map((n) => `${n.name}${n.octave}`).join(" ")];
  });
  assert.deepEqual(tunings, [
    ["E♭ standard", "E♭2 A♭2 D♭3 G♭3 B♭3 E♭4"],
    ["D standard", "D2 G2 C3 F3 A3 D4"],
    ["C♯ standard", "C♯2 F♯2 B2 E3 G♯3 C♯4"],
    ["C standard", "C2 F2 B♭2 E♭3 G3 C4"],
    ["B standard", "B1 E2 A2 D3 F♯3 B3"],
    ["B♭ standard", "B♭1 E♭2 A♭2 D♭3 F3 B♭3"],
    ["A standard", "A1 D2 G2 C3 E3 A3"],
    ["An octave down", "E1 A1 D2 G2 B2 E3"],
    ["Octave and dry", "E1 A1 D2 G2 B2 E3"],
  ]);
  assert.deepEqual(d.shift.values.map((v) => dropShift(v)!.dial), ["−1", "−2", "−3", "−4", "−5", "−6", "−7", "OCT", "OCT+DRY"]);
  assert.equal(dropTuning(dropShift("Oct + Dry")!).dry, true);
  assert.equal(dropTuning(dropShift("Oct + Dry")!).open.map((n) => `${n.name}${n.octave}`).join(" "), "E2 A2 D3 G3 B3 E4", "the dry guitar beside it");
  // docs/notes/fx-drop.md: a picked note late by 1 / r ms (the C version measures 1.1 at -1, 1.6 at -7, 2.1 at the octave)
  const ms = (v: string) => Math.round(dropTuning(dropShift(v)!).pickMs * 10) / 10;
  assert.deepEqual([ms("-1 semitone"), ms("-2 semitones"), ms("-7 semitones"), ms("Octave")], [1.1, 1.1, 1.5, 2]);
  assert.equal(dropShift("Up a fifth"), null);
  // the schema's: default -2, the Switch Latching / Momentary
  assert.deepEqual([d.shift.values[d.shift.default], d.mom?.values], ["-2 semitones", ["Latching", "Momentary"]]);
  assert.equal(dropOf(OLDER), null, "1.4.1 has no Drop");
});

test("the footswitches Momentary acts on: those set to toggle the Drop, by mode and printed switch", () => {
  const v = Int16Array.from(schema.params, (p) => p.default);
  assert.deepEqual(dropSwitches(schema, v), [], "by default none");
  const set = (key: string, raw: number) => (v[schema.param(key)!.index] = raw);
  const toggle = schema.param("panel.fs_fn2")!.values.indexOf("Toggle");
  set("panel.fs_fn2", toggle);
  set("panel.fs_par2", schema.ref(d.on));
  set("panel.hy_fn0", toggle);
  set("panel.hy_par0", schema.ref(d.on));
  assert.deepEqual(dropSwitches(schema, v), ["Stomp 3", "Hybrid 6"]);
  // the 6: the Stomp list's third entry is its switch 4, the Hybrid list's first its 4
  assert.deepEqual(dropSwitches(schema, v, switchLayout(2, [1, 5, 0])), ["Stomp 4", "Hybrid 4"]);
  set("panel.fs_fn2", schema.param("panel.fs_fn2")!.values.indexOf("Tap tempo"));
  assert.deepEqual(dropSwitches(schema, v), ["Hybrid 6"], "only while it toggles");
});

test("first in the chain, its setting on the tile, a panel of its own; kept off only from POLL's flag", () => {
  const chain = buildChain(new Marks(schema));
  assert.deepEqual(chain.units.slice(0, 2).map((u) => u.block.id), ["drop", "gate"]);
  const unit = chain.units[0];
  assert.deepEqual([unit.on?.key, unit.chooser?.key, unit.stereo], ["drop.on", "drop.shift", false]);
  const v = Int16Array.from(schema.params, (p) => p.default);
  assert.deepEqual([panelFor(schema, unit.block, v).panel.id, panelFor(schema, unit.block, v).panel.title], ["drop", "Drop"]);
  // the account's word has 16 bits a half, none for the Drop (docs/protocol.md ACCOUNT word 9)
  assert.equal(accountBlocks(schema).length, 16);
  assert.ok(!accountBlocks(schema).includes("drop") && UNLISTED_BLOCKS.includes("drop"));
  assert.equal(unlistedKept(UNLISTED_KEPT_MS, 0, true), true, "the flag a while, no block of the account's kept: the Drop");
  assert.equal(unlistedKept(UNLISTED_KEPT_MS - 1, 0, true), false, "not while a block may be starting");
  assert.equal(unlistedKept(UNLISTED_KEPT_MS, 1 << 3, true), false, "another kept off: the flag cannot tell");
  assert.equal(unlistedKept(UNLISTED_KEPT_MS, 1 << 19, true), false, "another put out: the same");
  assert.equal(unlistedKept(UNLISTED_KEPT_MS, undefined, true), false, "the account's word not read");
  assert.equal(unlistedKept(null, 0, true), false);
  assert.equal(unlistedKept(UNLISTED_KEPT_MS, 0, false), false, "switched off: nothing kept");
});
