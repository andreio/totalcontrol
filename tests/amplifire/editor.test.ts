// The editor's pass of 2026-12-04 (then the new schema 0xf16697aa): the FX loop's status and the
// send jack, the Setup page's sections (the hardware's maps behind Advanced), the footswitch
// lists, the stomp targets, plain errors, the credits, pedals of the images before (0xd085bcd0,
// 0xf16697aa, the Room's first 0x4413ad68, the merged 0xde24022c, the input's 0xa8aba9ca (firmware
// 1.0.0, input.test.ts), 1.1.0's 0x3601c24c (the pans, pan.test.ts), 1.1.1's 0xa21dcbde (the
// Doubler's offset, doubler.test.ts), 1.1.2's 0x920b634d (startup.test.ts) and 1.2.0's 0xc656c633
// (stereo cabinets, cabStereo.test.ts). The shipped schema on this branch is firmware 1.3's in
// development (devFirmware.ts; the Doubler block, doubler.test.ts). Also the worst figures held until cleared.
//
//   node --test tests/amplifire/editor.test.ts
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";

import { COLLAB_URL, CONTACT_EMAIL, CONTACT_IS_PLACEHOLDER, CREDITS, MADE_BY, MADE_BY_LINE, MADE_BY_TEXT, MIT_TEXT, NAM_COPYRIGHTS } from "../../src/amplifire/credits.ts";
import { plainError } from "../../src/amplifire/errors.ts";
import { isExpressionRef, isToggleRef, toggleTargets } from "../../src/amplifire/expression.ts";
import { FakePedal, VirtualTransport } from "../../src/amplifire/fakePedal.ts";
import { LOOP_BITS, loopOf, loopState, sendTaken } from "../../src/amplifire/loop.ts";
import { Schema } from "../../src/amplifire/schema.ts";
import { Session } from "../../src/amplifire/session.ts";
import { DEV_FIRMWARE } from "../../src/amplifire/devFirmware.ts";
import { settingsSections, switchLabel, switchLayout, switchLists } from "../../src/amplifire/settings.ts";
import { panelFor } from "../../src/editor/amplifire/hardware.ts";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const schema = Schema.parse(read("../../src/amplifire/schema.json"));
const OLD = "../../src/amplifire/schemas/schema-d085bcd0.json";
const BEFORE = "../../src/amplifire/schemas/schema-f16697aa.json";
const ROOM1 = "../../src/amplifire/schemas/schema-4413ad68.json";
const MERGED = "../../src/amplifire/schemas/schema-de24022c.json";
const INPUT = "../../src/amplifire/schemas/schema-a8aba9ca.json";
const PANS = "../../src/amplifire/schemas/schema-3601c24c.json";
const DOUBLER = "../../src/amplifire/schemas/schema-a21dcbde.json";
const STARTUP = "../../src/amplifire/schemas/schema-920b634d.json";
const RELEASED = "../../src/amplifire/schemas/schema-c656c633.json";
const V131 = "../../src/amplifire/schemas/schema-15ec129a.json";

test("hardware follows model and active subtype edits in the live preset buffer", () => {
  const values = Int16Array.from(schema.params, (p) => p.default);
  const select = (key: string, name: string) => {
    const p = schema.param(key)!;
    const raw = p.values.indexOf(name);
    assert.notEqual(raw, -1, name);
    values[p.index] = raw;
  };
  for (const id of ["drive", "wah", "comp", "mod", "flanger", "chorus", "reverb", "delay", "dbl"]) {
    const block = schema.block(id)!;
    const models = schema.param(block.mode!)!.values;
    const faces = models.map((name) => {
      select(block.mode!, name);
      return panelFor(schema, block, values).panel.id;
    });
    assert.equal(new Set(faces).size, models.length, `${id}: each model has its own face`);
  }
  const drive = () => panelFor(schema, schema.block("drive")!, values);
  select("drive.model", "Big Muff");
  select("drive_muff.type", "Russian");
  assert.equal(drive().detail, "Russian");
  select("drive.model", "Fuzz Face Ge");
  assert.equal(drive().panel.chassis, "round");
  assert.notEqual(drive().detail, "Russian");
  select("tri.mode", "Rotary");
  select("tri.rt_speed", "Stop");
  assert.equal(panelFor(schema, schema.block("tri")!, values).detail, "Stop");
  select("tri.mode", "Both");
  assert.equal(panelFor(schema, schema.block("tri")!, values).detail, "Both");
});

test("capture and double tracking retain their panels before engine and pitch selectors existed", () => {
  for (const path of [V131, RELEASED]) {
    const s = Schema.parse(read(path));
    const values = Int16Array.from(s.params, (p) => p.default);
    assert.equal(panelFor(s, s.block("nam")!, values).panel.chassis, "head");
    const mode = s.param("delay.mode")!;
    values[mode.index] = mode.values.indexOf("Doubler");
    const dbl = s.block("dbl") ?? s.block("delay")!;
    assert.equal(panelFor(s, dbl, values).panel.title, "Doubler");
  }
});

test("the shipped schema is the newest image's; the ones before are kept for their pedals", () => {
  assert.equal(DEV_FIRMWARE, null, "use the released firmware for the demo");
  // firmware 1.5's schema (the Drop and the looper; provisional until the two branches are merged)
  assert.equal(schema.hash, 0xefb0c3cf);
  assert.equal(Schema.parse(read(V131)).hash, 0x15ec129a);
  assert.ok(schema.block("dbl"));
  const released = Schema.parse(read(RELEASED));
  assert.equal(released.hash, 0xc656c633);
  assert.deepEqual([released.params.length, released.nPreset, released.blocks.length], [506, 330, 42]);
  const kept = readdirSync(new URL("../../src/amplifire/schemas/", import.meta.url));
  for (const h of ["d085bcd0", "f16697aa", "4413ad68", "de24022c", "a8aba9ca", "3601c24c", "a21dcbde", "920b634d", "c656c633", "e169678c", "7fe22a19"]) assert.ok(kept.includes(`schema-${h}.json`), h);
  for (const file of kept.filter((name) => name.endsWith(".json"))) {
    const doc = JSON.parse(read(`../../src/amplifire/schemas/${file}`));
    const old = new Schema(doc);
    assert.equal(file, `schema-${old.hash.toString(16).padStart(8, "0")}.json`);
    assert.equal(old.block("cab")?.path === "stereo", doc.hashed.cab_stereo === true, `${file}: cabinet controls match the firmware capability`);
  }
  const startup = Schema.parse(read(STARTUP));
  for (const id of ["cab", "posteq", "room", "loop"]) {
    assert.equal(startup.block(id)?.path, "mono", `1.1.2 ${id}`);
    assert.equal(released.block(id)?.path, "stereo", `1.2.0 ${id}`);
    assert.equal(schema.block(id)?.path, "stereo", `1.3 ${id}`);
  }
  const doubler = Schema.parse(read(DOUBLER));
  assert.equal(doubler.hash, 0xa21dcbde);
  assert.deepEqual([doubler.params.length, doubler.nPreset, doubler.blocks.length], [505, 330, 42]);
  assert.ok(!kept.includes("schema-81adc59f.json"), "1.1.0's first schema, on no pedal: not kept");
  const pans = Schema.parse(read(PANS));
  assert.equal(pans.hash, 0x3601c24c);
  assert.deepEqual([pans.params.length, pans.nPreset, pans.blocks.length], [505, 330, 42]);
  const input = Schema.parse(read(INPUT));
  assert.equal(input.hash, 0xa8aba9ca);
  assert.deepEqual([input.params.length, input.nPreset, input.blocks.length], [503, 328, 42]);
  assert.equal(Schema.parse(read(MERGED)).hash, 0xde24022c);
  assert.equal(Schema.parse(read(ROOM1)).hash, 0x4413ad68);
  const old = Schema.parse(read(OLD));
  assert.equal(old.hash, 0xd085bcd0);
  assert.equal(loopOf(old), null, "the image before the FX loop has none");
  const before = Schema.parse(read(BEFORE));
  assert.equal(before.hash, 0xf16697aa);
  assert.deepEqual([before.params.length, before.nPreset, before.blocks.length], [485, 315, 41]);
  assert.ok(loopOf(before));
});

test("a pedal of an image before: edited with its own schema, not refused", async () => {
  for (const [path, hash] of [[OLD, 0xd085bcd0], [BEFORE, 0xf16697aa], [ROOM1, 0x4413ad68], [MERGED, 0xde24022c], [INPUT, 0xa8aba9ca], [PANS, 0x3601c24c], [DOUBLER, 0xa21dcbde], [STARTUP, 0x920b634d], [RELEASED, 0xc656c633], [V131, 0x15ec129a]] as const) {
    const old = Schema.parse(read(path));
    // the editor's new schema against it: no editing (what connect.ts then switches away from)
    const fakeOld = new FakePedal(old);
    const a = new Session(schema);
    await a.connect(new VirtualTransport(fakeOld));
    assert.equal(a.getView().phase, "mismatch");
    assert.equal(a.getView().hello?.schemaHash, hash);
    assert.match(a.getView().message, /does not know/);
    await a.disconnect();
    // its own schema: connected, its values read
    const b = new Session(old);
    await b.connect(new VirtualTransport(new FakePedal(old)));
    assert.equal(b.getView().phase, "connected");
    assert.equal(b.values.length, old.params.length);
    await b.disconnect();
  }
});

test("the FX loop: where it runs, the AUX jacks, the send jack, from word 12's bits 20-23", () => {
  const p = loopOf(schema)!;
  assert.equal(p.on.key, "loop.on");
  assert.equal(p.aux?.key, "out_set.aux");
  assert.equal(p.auxLoop, 3, "out_set.aux's \"FX loop\"");
  const v = Int16Array.from(schema.params, (x) => x.default);
  const bits = (...k: number[]) => k.reduce((w, b) => w | (1 << b), 0x0123) >>> 0; // the quality nibbles beside
  assert.deepEqual(loopState(p, v, bits(LOOP_BITS.before)), { runs: "before", auxNotLoop: false, idle: false });
  assert.deepEqual(loopState(p, v, bits(LOOP_BITS.after)), { runs: "after", auxNotLoop: false, idle: false });
  assert.deepEqual(loopState(p, v, bits(LOOP_BITS.auxNot, LOOP_BITS.after)), { runs: "after", auxNotLoop: true, idle: false });
  assert.deepEqual(loopState(p, v, bits(LOOP_BITS.idle)), { runs: null, auxNotLoop: false, idle: true });
  // without a report: from the settings (the loop on, the AUX jacks not its return)
  v[p.on.index] = 1;
  assert.equal(loopState(p, v, undefined).auxNotLoop, true);
  v[p.aux!.index] = p.auxLoop;
  assert.equal(loopState(p, v, undefined).auxNotLoop, false);
  // the send's two settings greyed while it runs, and only then
  assert.deepEqual([...sendTaken(p, loopState(p, v, bits(LOOP_BITS.before))).keys()], ["out_set.send", "out_set.send_lvl"]);
  assert.equal(sendTaken(p, loopState(p, v, bits())).size, 0);
});

test("the Setup page: every setting in one section; the hardware's behind Advanced", () => {
  const sections = settingsSections(schema);
  const all = sections.flatMap((x) => x.params.map((p) => p.key));
  assert.equal(all.length, schema.params.length - schema.nPreset, "every setting");
  assert.equal(new Set(all).size, all.length, "each once");
  const where = (key: string) => sections.find((x) => x.params.some((p) => p.key === key))!;
  for (const key of ["panel.sw_map0", "panel.kn_map3", "panel.led_map12", "panel.led_red0", "panel.press", "panel.led_inv"])
    assert.deepEqual([where(key).id, where(key).advanced], ["panel", true], key);
  for (const key of ["panel.ex_min0", "in.ratio", "nam_set.in_dbu"].filter((k) => schema.param(k))) assert.equal(where(key).advanced, true, key);
  assert.equal(where("sys_diag.page").advanced, true);
  for (const [key, id] of [
    ["panel.fs_mode", "footswitches"],
    ["panel.hy_par4", "footswitches"],
    ["panel.tap_par", "footswitches"],
    ["panel.kn_par0", "knobs"],
    ["panel.gx_par0", "expression"],
    ["panel.cc_num0", "midi"],
    ["out_set.aux", "outputs"],
    ["sys.limits", "system"],
    ["tuner.ref", "tuner"],
    ["looper.rate", "looper"],
  ] as const)
    assert.deepEqual([where(key).id, where(key).advanced], [id, false], key);
  assert.equal(sections.find((x) => x.id === "other"), undefined, "no setting left unsorted");
});

test("the footswitches: four modes, the Stomp list 1-0 and the Hybrid list 6-0", () => {
  // firmware 1.5: the Looper mode, Stomp with the first switches the looper's
  assert.deepEqual(schema.param("panel.fs_mode")!.values, ["Presets", "Stomp", "Hybrid", "Looper"]);
  assert.deepEqual(switchLayout(1).looper, { "1": "loop", "2": "stop", "3": "undo", "4": "clear" });
  assert.deepEqual(switchLayout(2, [1, 5, 0]).looper, { "1": "loop", "2": "stop", "4": "undo", "5": "clear" });
  assert.deepEqual([switchLayout(2, [1, 5, 0]).rows, switchLayout(2, [1, 5, 0]).arrows], [[["4", "5", "6"], ["1", "2", "3"]], { up: "6", down: "3" }]);
  const { stomp, hybrid } = switchLists(schema);
  assert.deepEqual(stomp.map(([fn]) => switchLabel(fn)), ["1", "2", "3", "4", "5", "6", "7", "8", "9", "0"]);
  assert.deepEqual(hybrid.map(([fn]) => switchLabel(fn)), ["6", "7", "8", "9", "0"]);
  // firmware 1.3.1: Hybrid is the default, and a 6 has its own layout (four switches, banks of four)
  assert.equal(schema.param("panel.fs_mode")!.default, 2);
  assert.deepEqual([switchLayout(1).bank, switchLayout(1).stomp, switchLayout(null).bank], [10, null, 10]);
  const six = switchLayout(2, [1, 3, 1]);
  assert.deepEqual([six.bank, six.stomp, six.hybrid, six.hybridTitle], [4, ["1", "2", "4", "5"], ["4", "5"], "Hybrid list (4, 5)"]);
  assert.equal(switchLayout(2, [1, 3, 0]).bank, 10, "a 6 on 1.3.0 still runs the 12's layout");
  assert.equal(switchLayout(2, [1, 4, 0]).bank, 4);
  // firmware 1.4.2: the AmpliFIRE 3 (model 0), three switches acting when let go, banks of three
  // ("Bank 00", presets 1-3, to "Bank 42", 127 and 128), 1+2 and 2+3 its arrows, no Hybrid
  for (const fw of [undefined, null, [1, 4, 2]]) {
    const three = switchLayout(0, fw);
    assert.deepEqual([three.bank, three.stomp, three.hybrid], [3, ["1", "2", "3"], []]);
  }
  const three = switchLayout(0);
  assert.deepEqual([Math.floor(0 / three.bank), Math.floor(2 / three.bank), Math.floor(126 / three.bank), Math.floor(127 / three.bank)], [0, 0, 42, 42]);
  assert.match(three.notes.presets, /^1, 2 and 3 load the bank's three presets.*its B.*1\+2 together \(down\) and 2\+3 \(up\) change the bank/);
  assert.match(three.notes.stomp, /first three entries of the Stomp list.*1\+2 together \(back\) and 2\+3 \(forward\) step through the stored presets/);
  assert.match(three.notes.hybrid, /no Hybrid mode: set to Hybrid, it acts as in Presets/);
  assert.match(three.hold, /acts when let go.*Hold 1 for the next mode, 3 for the tuner/);
  assert.ok(Object.values(three.notes).every((n) => !/arrow|[4-9]/.test(n)), "no switch the 3 lacks");
  assert.ok(stomp.every(([, par]) => par?.type === "ref") && hybrid.every(([, par]) => par?.type === "ref"));
  // a stomp's target: the blocks' on switches first, the FX loop's among them
  assert.ok(isToggleRef(schema.param("panel.fs_par0")!) && isToggleRef(schema.param("panel.hy_par0")!));
  assert.ok(!isToggleRef(schema.param("exp.par0")!) && isExpressionRef(schema.param("exp.par0")!));
  const first = toggleTargets(schema).map((p) => p.key);
  assert.ok(first.includes("loop.on"));
  assert.deepEqual(first.slice(0, 3), ["drop.on", "gate.on", "wah.on"]);
  // the B preset: none or a preset as the pedal numbers them
  const b = schema.param("fs.b")!;
  assert.deepEqual([b.min, b.max, b.default], [0, 128, 0]);
});

test("errors a person can act on", () => {
  assert.equal(plainError("NotFoundError: No device selected."), "", "closing the browser's list is no error");
  assert.match(plainError("The pedal runs Atomic's own firmware (DSP 3.1.0), not the NAM firmware: nothing was sent to it."), /original firmware.*Nothing was changed/);
  assert.match(plainError("The pedal's USB answers but its DSP is silent: no firmware running, or it is still starting."), /Wait a few seconds/);
  assert.match(plainError("The pedal is there but could not be opened (NotAllowedError: Failed to open the device.)."), /Another program or browser tab/);
  assert.match(plainError("The pedal stopped answering (no reply after 4 tries)."), /Check the USB cable/);
  assert.match(plainError("the pedal's USB cable was unplugged, or the pedal was switched off"), /connects by itself/);
  assert.equal(plainError("something else entirely"), "something else entirely", "what it does not know it passes on");
});

test("the credits: every project with its licence and a link; the placeholders marked", () => {
  for (const c of CREDITS) {
    assert.match(c.url, /^https?:\/\/\S+$/, c.project);
    assert.ok(c.author && c.block && c.contribution.trim(), c.project);
    if (c.licence === null) assert.ok(c.kind === "comparison" || c.kind === "reference", c.project);
    else assert.ok(c.licence, c.project);
  }
  for (const block of ["Noise gate", "Wah", "Compressor", "Chorus", "Flanger", "Mod", "Drive: Klon", "Drive: RAT", "Drive: DS-1", "Drive: SD-1", "Drive: oversampling", "Equalisers", "Tri chorus", "Rotary speaker", "Delay", "Reverb: plate", "Reverb: hall", "Reverb: spring", "Amp"])
    assert.ok(CREDITS.some((c) => c.block.startsWith(block)), block);
  assert.ok(CREDITS.some((c) => c.project === "hx-stomp-nam" && c.kind === "adapted" && c.licence === "GPL-3.0-or-later"));
  assert.ok(NAM_COPYRIGHTS.every((l) => /Steven Atkinson/.test(l)));
  assert.match(MIT_TEXT, /^Permission is hereby granted, free of charge/);
  assert.ok(!CONTACT_IS_PLACEHOLDER && /^[^@\s]+@oed\.ro$/.test(CONTACT_EMAIL), "the owner's address, set 2026-12-08");
  // who made it, the same everywhere it is said (the owner, 2026-12-10), the line about OED after it as worded on 2026-12-08
  assert.equal(MADE_BY.name, "Andrei Oprea");
  assert.equal(MADE_BY_LINE, "Made by Andrei Oprea.");
  assert.equal(MADE_BY_TEXT, "Developed in collaboration with OED.ro.");
  assert.equal(COLLAB_URL, "https://oed.ro/");
  const page = read("../../src/namplifire/index.html");
  assert.match(page, /<p>Made by Andrei Oprea\. Developed in collaboration with <a href="https:\/\/oed\.ro\/"[^>]*>OED\.ro<\/a>\.<\/p>/);
  assert.match(read("../../src/namplifire/main.tsx"), /\{MADE_BY_LINE\} Developed in collaboration with/);
});

test("GPL claims point to a pinned source, a notice and a location in the release", () => {
  for (const c of CREDITS) {
    if (c.kind === "comparison") assert.equal(c.licence, null, c.project);
    if (!c.licence?.startsWith("GPL-")) continue;
    assert.ok(c.trace && Object.keys(c.trace.locations).length, c.block);
    const pinned = /^https:\/\/github\.com\/[^/]+\/[^/]+\/blob\/[a-f0-9]{40}\//;
    const [upstream] = c.url.match(pinned) ?? [];
    assert.ok(upstream && c.trace.licenceUrl.startsWith(upstream), c.project);
  }
});

test("the worst figures: held until cleared, not for two seconds", async () => {
  const fake = new FakePedal(schema);
  const m = schema.proto.meter;
  const s = new Session(schema);
  await s.connect(new VirtualTransport(fake));
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
  try {
    assert.equal(s.getView().phase, "connected");
    // the frame's worst: 6,100 once, then smaller ones (METERS clears it when read on the pedal)
    fake.meterWords[m.cost_max] = 6100;
    fake.account = { pre_most: 2700 };
    await wait(700);
    fake.meterWords[m.cost_max] = 5200;
    fake.account = { pre_most: 1900 };
    await wait(2600); // past the two seconds the figures were once held
    assert.equal(s.getMeters()?.costMax, 6100);
    assert.equal(s.getMeters()?.words.pre_most, 2700);
    // cleared from the Diagnostics view: they start again
    await s.clearWorst();
    fake.account = { pre_most: 1800 }; // (the pedal clears it when read: what came since)
    await wait(700);
    assert.equal(s.getMeters()?.costMax, 5200);
    assert.equal(s.getMeters()?.words.pre_most, 1800);
  } finally {
    await s.disconnect();
  }
});
