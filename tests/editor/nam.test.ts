// The NAMplifire on Total Control's footswitches, as the editor writes it
// (src/lib/nam.ts, src/lib/utils.ts; the firmware's src/nam_actions.h): the
// 7/7/2-bit packing of the loops bytes, the bytes of a NAM message for a few
// operations and what the message editor makes of an operation, the four
// views (the NAMplifire view the fourth, unread from a firmware that has
// three), and a view with NAM links.
//
//   node --experimental-transform-types --test tests/editor/nam.test.ts
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";

import { Schema } from "../../src/amplifire/schema.ts";
import {
  EMPTY_CONTROLLER_STATE,
  FOOTSWITCH_MODE_NAM,
  FOOTSWITCH_MODES,
  type IControllerMessageState,
  type IViewSlot,
  MsgAction,
  MsgType,
  NAM_VIEW,
  NamOp,
  SYSEX_REQUESTS,
  TargetType,
  UNREAD_VIEWS,
  VIEW_NAMES,
  VIEWS,
} from "../../src/consts.ts";
import {
  namBlocks,
  namMessageOfOp,
  namMessageOfParam,
  namMessageText,
  namPack,
  namParamId,
  namUnpack,
  namValueA,
  namValueB,
  withNamValueA,
  withNamValueB,
} from "../../src/lib/nam.ts";
import {
  makeControllerPresetData,
  makeViewData,
  messageOfType,
  parseControllerPresetData,
  parseViewData,
  targetName,
  targetPlace,
} from "../../src/lib/utils.ts";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const schema = Schema.parse(read("../../src/amplifire/schema.json"));
const param = (key: string) => {
  const found = schema.param(key);
  assert.ok(found, key);
  return found;
};
const blockIndex = (id: string) => schema.blocks.findIndex((block) => block.id === id);

// A preset's SysEx: F0, 23, the request, the index, three names of 9 bytes,
// then the messages of 17 bytes.
const MESSAGE_AT = 4 + 3 * 9;
const MESSAGE_BYTES = 17;
const messageBytes = (message: IControllerMessageState) => {
  const data = makeControllerPresetData({
    ...EMPTY_CONTROLLER_STATE,
    messages: [message, ...EMPTY_CONTROLLER_STATE.messages.slice(1)],
  });
  return data.slice(MESSAGE_AT, MESSAGE_AT + MESSAGE_BYTES);
};
// type, action, ccNumber, pcNumber, ccValue, midiChannel, omni, rackPreset,
// then the 9 loops bytes.
const bytesOf = (omni: number, pcNumber: number, loops: number[]) => [
  MsgType.nam,
  MsgAction.press,
  0,
  pcNumber,
  0,
  0,
  omni,
  0,
  ...loops,
];
const newNamMessage = () =>
  messageOfType(MsgType.nam, EMPTY_CONTROLLER_STATE.messages[0]);

test("16 bits go into three bytes of 7, 7 and 2 bits, low bits first", () => {
  assert.deepEqual(namPack(0), [0, 0, 0]);
  assert.deepEqual(namPack(0x7f), [0x7f, 0, 0]);
  assert.deepEqual(namPack(0x80), [0, 1, 0]);
  assert.deepEqual(namPack(0x3fff), [0x7f, 0x7f, 0]);
  assert.deepEqual(namPack(0x4000), [0, 0, 1]);
  assert.deepEqual(namPack(0xffff), [0x7f, 0x7f, 3]);
  assert.deepEqual(namPack(-1), [0x7f, 0x7f, 3], "an int16 as its 16 bits");
  assert.deepEqual(namPack(-10), [0x76, 0x7f, 3]);
  assert.deepEqual(namPack(45914), [90, 102, 2], "delay.on's id16");
  for (const value of [0, 1, 0x7f, 0x80, 0x1234, 0x3fff, 0x4000, 0x8000, 0xabcd, 0xffff]) {
    const bytes = namPack(value);
    assert.ok(bytes.every((byte) => byte < 0x80), `${value}: SysEx bytes`);
    assert.equal(namUnpack(bytes), value);
    assert.equal(namUnpack([9, ...bytes], 1), value, "read at its place");
  }
  for (const { key, id16 } of schema.params) {
    assert.equal(namUnpack(namPack(id16)), id16, key);
  }
});

test("a NAM message's bytes: Load, a block toggled, a value set, toggled and stepped", () => {
  const load = { ...newNamMessage(), pcNumber: 11 };
  assert.deepEqual(messageBytes(load), bytesOf(NamOp.load, 11, [0, 0, 0, 0, 0, 0, 0, 0, 0]));

  const toggle = namMessageOfOp(schema, load, NamOp.blockToggle);
  assert.deepEqual(messageBytes(toggle), bytesOf(NamOp.blockToggle, 0, [...namPack(namBlocks(schema)[0].on.id16), 0, 0, 0, 0, 0, 0]), "the first block (the Drop since firmware 1.5.0), the preset gone");
  const delayOn = param("delay.on").id16;
  const delay = { ...toggle, loops: [...namPack(delayOn), 0, 0, 0, 0, 0, 0] };
  assert.deepEqual(messageBytes(delay), bytesOf(NamOp.blockToggle, 0, [90, 102, 2, 0, 0, 0, 0, 0, 0]));

  const time = param("delay.time");
  const set = withNamValueA(namMessageOfParam(namMessageOfOp(schema, delay, NamOp.paramSet), time), 350);
  assert.deepEqual(messageBytes(set), bytesOf(NamOp.paramSet, 0, [...namPack(time.id16), ...namPack(350), 0, 0, 0]));

  const mix = param("delay.mix");
  const toggled = withNamValueB(withNamValueA(namMessageOfParam(namMessageOfOp(schema, set, NamOp.paramToggle), mix), 30), 60);
  assert.deepEqual(messageBytes(toggled), bytesOf(NamOp.paramToggle, 0, [...namPack(mix.id16), 30, 0, 0, 60, 0, 0]));

  const stepped = withNamValueB(namMessageOfOp(schema, toggled, NamOp.paramStep), -10);
  assert.deepEqual(messageBytes(stepped), bytesOf(NamOp.paramStep, 0, [...namPack(mix.id16), 30, 0, 0, 0x76, 0x7f, 3]));

  for (const message of [load, delay, set, toggled, stepped]) {
    const data = makeControllerPresetData({ ...EMPTY_CONTROLLER_STATE, messages: [message, ...EMPTY_CONTROLLER_STATE.messages.slice(1)] });
    assert.ok(data.slice(1, -1).every((byte) => byte < 0x80), "every byte of the SysEx below 0x80");
    // What the pedal sends back: the payload after F0, 23 and the answer's type.
    const back = parseControllerPresetData(data.slice(3, -1)).messages[0];
    assert.deepEqual(
      [back.omni, back.pcNumber, namParamId(back), namValueA(back), namValueB(back)],
      [message.omni, message.pcNumber, namParamId(message), namValueA(message), namValueB(message)]
    );
  }
  assert.equal(namValueB(parseControllerPresetData(makeControllerPresetData({ ...EMPTY_CONTROLLER_STATE, messages: [stepped, ...EMPTY_CONTROLLER_STATE.messages.slice(1)] }).slice(3, -1)).messages[0]), -10, "a negative step comes back signed");
});

test("the message editor's operations keep what the new one can use", () => {
  const fresh = newNamMessage();
  assert.equal(fresh.type, MsgType.nam);
  assert.equal(fresh.action, MsgAction.press);
  assert.equal(fresh.omni, NamOp.load);
  assert.equal(fresh.midiChannel, 0);

  const delayOn = param("delay.on");
  const block = { ...namMessageOfOp(schema, fresh, NamOp.blockOn), loops: [...namPack(delayOn.id16), 0, 0, 0, 0, 0, 0] };
  assert.equal(namParamId(namMessageOfOp(schema, block, NamOp.blockOff)), delayOn.id16, "a block stays");

  const setOn = namMessageOfOp(schema, block, NamOp.paramSet);
  assert.equal(namParamId(setOn), delayOn.id16, "the block's on is a parameter too");
  assert.equal(namValueA(setOn), delayOn.default);

  const mix = param("delay.mix");
  const set = withNamValueA(namMessageOfParam(setOn, mix), 40);
  const toggle = namMessageOfOp(schema, set, NamOp.paramToggle);
  assert.deepEqual([namParamId(toggle), namValueA(toggle), namValueB(toggle)], [mix.id16, 40, mix.max], "A stays, B another value");
  const step = namMessageOfOp(schema, toggle, NamOp.paramStep);
  assert.deepEqual([namValueA(step), namValueB(step)], [40, 1], "a step of 1");

  const fromMix = namMessageOfOp(schema, step, NamOp.blockToggle);
  assert.equal(namParamId(fromMix), namBlocks(schema)[0].on.id16, "a value is no block: the first block");
  const loaded = namMessageOfOp(schema, fromMix, NamOp.load);
  assert.deepEqual(loaded.loops, [0, 0, 0, 0, 0, 0, 0, 0, 0], "Load names no parameter");

  const enumParam = param("delay.mode");
  const toggleEnum = namMessageOfParam(toggle, enumParam);
  assert.deepEqual([namValueA(toggleEnum), namValueB(toggleEnum)], [enumParam.default, enumParam.default + 1]);
});

test("a NAM message in a few words", () => {
  const fresh = newNamMessage();
  assert.equal(namMessageText(schema, { ...fresh, pcNumber: 11 }), "Load preset 012");
  assert.equal(namMessageText(schema, { ...fresh, omni: NamOp.presetUp }), "Preset up");
  const delay = { ...fresh, omni: NamOp.blockToggle, loops: [...namPack(param("delay.on").id16), 0, 0, 0, 0, 0, 0] };
  assert.equal(namMessageText(schema, delay), "Delay: toggle");
  const time = withNamValueB(withNamValueA(namMessageOfParam({ ...fresh, omni: NamOp.paramToggle }, param("delay.time")), 350), 500);
  assert.equal(namMessageText(schema, time), "Delay: Time 350 ms / 500 ms");
  assert.equal(namMessageText(schema, withNamValueB({ ...time, omni: NamOp.paramStep }, 10)), "Delay: Time +10 ms");
  assert.match(namMessageText(schema, { ...time, loops: [1, 0, 0, 0, 0, 0, 0, 0, 0] }), /^Parameter 1: not in/);
});

test("four views: the fourth is the NAMplifire view; a firmware with three leaves it unread", () => {
  assert.equal(VIEWS, 4);
  assert.equal(NAM_VIEW, 3);
  assert.equal(VIEW_NAMES[NAM_VIEW], "NAMplifire");
  assert.equal(FOOTSWITCH_MODES[FOOTSWITCH_MODE_NAM], "NAMplifire");
  assert.equal(FOOTSWITCH_MODES.length, 7);
  assert.equal(UNREAD_VIEWS.length, 4);

  const empty: IViewSlot[] = Array.from({ length: 8 }, () => ({ type: TargetType.none, momentary: false, target: 0 }));
  for (let view = 0; view < VIEWS; view++) {
    const data = makeViewData(view, empty);
    assert.deepEqual(data.slice(0, 4), [0xf0, 23, SYSEX_REQUESTS.SEND_VIEW_STATE, view]);
    assert.equal(data.length, 4 + 16 + 1);
    assert.deepEqual(parseViewData(data.slice(3, -1)), { view, slots: empty });
  }
  assert.equal(parseViewData([4, ...Array.from({ length: 16 }, () => 0)]), undefined, "no fifth view");

  // The answers of a firmware with three views, as the state takes them.
  const views = UNREAD_VIEWS.slice();
  for (let view = 0; view < 3; view++) {
    const answer = parseViewData([view, ...Array.from({ length: 16 }, () => 0)]);
    assert.ok(answer);
    views[answer.view] = answer.slots;
  }
  assert.deepEqual(views.map((slots) => slots !== undefined), [true, true, true, false]);
});

test("a view with NAM links: its bytes, read back, and the names on its tiles", () => {
  const delay = blockIndex("delay");
  const slots: IViewSlot[] = [
    { type: TargetType.namFunction, momentary: false, target: 0 },
    { type: TargetType.namFunction, momentary: false, target: 1 },
    { type: TargetType.namBlock, momentary: false, target: blockIndex("comp") },
    { type: TargetType.namBlock, momentary: true, target: delay },
    { type: TargetType.namPreset, momentary: false, target: 11 },
    // Momentary is for a block only: it is not sent for a preset.
    { type: TargetType.namPreset, momentary: true, target: 127 },
    { type: TargetType.loop, momentary: true, target: 2 },
    { type: TargetType.none, momentary: false, target: 0 },
  ];
  const data = makeViewData(NAM_VIEW, slots);
  assert.deepEqual(data, [
    0xf0, 23, SYSEX_REQUESTS.SEND_VIEW_STATE, 3,
    8, 0, 8, 1, 6, blockIndex("comp"), 6 | 0x40, delay, 7, 11, 7, 127, 1 | 0x40, 2, 0, 0,
    0xf7,
  ]);
  const back = parseViewData(data.slice(3, -1));
  assert.ok(back);
  assert.equal(back.view, NAM_VIEW);
  assert.deepEqual(back.slots, slots.map((slot, index) => (index === 5 ? { ...slot, momentary: false } : slot)));

  const state = { getRackLoopNames: () => [], getAllRackPresetIds: () => [], getAllControllerPresetIds: () => [] };
  assert.equal(targetName(TargetType.namBlock, delay, state, schema), "Delay");
  assert.equal(targetName(TargetType.namBlock, delay, state), `Block ${delay}`, "without a schema");
  assert.equal(targetName(TargetType.namBlock, blockIndex("drive_klon"), state, schema), `Block ${blockIndex("drive_klon")}`, "a block without an on");
  assert.equal(targetName(TargetType.namPreset, 11, state), "NAM preset 12");
  assert.equal(targetPlace(TargetType.namPreset, 11), "012");
  assert.equal(targetName(TargetType.namFunction, 0, state), "Preset -");
  assert.equal(targetName(TargetType.namFunction, 1, state), "Preset +");
});

test("the blocks a NAM block names are the firmware's, with an on parameter", () => {
  const ids = namBlocks(schema).map(({ block }) => block.id);
  for (const id of ["comp", "drive", "mod", "delay", "reverb", "tuner"]) {
    assert.ok(ids.includes(id), `${id}: in the NAMplifire view's starting layout`);
  }
  for (const { block, on } of namBlocks(schema)) {
    assert.equal(on.key, `${block.id}.on`);
    assert.equal(schema.blocks[block.index], block, "a block's target is its place in the schema");
  }
});

// The Teensy's parameter table, when its repository is on this computer: a
// NAM block slot is its place in kBlocks, so the two must agree.
const TEENSY_PARAMS = new URL("../../../totalcontrol_teensy/Total%20Control/src/amplifire_params.h", import.meta.url);
test("the Teensy's table has the same blocks in the same places", { skip: !existsSync(TEENSY_PARAMS) && "no Teensy repository here" }, (t) => {
  const header = readFileSync(TEENSY_PARAMS, "utf8");
  const hash = Number(/kSchemaHash = (0x[0-9a-f]+)u/.exec(header)?.[1]);
  if (hash !== schema.hash) {
    t.skip(`the Teensy's table is of schema 0x${hash.toString(16)}, the editor's 0x${schema.hash.toString(16)}`);
    return;
  }
  const table = /kBlocks\[kBlockCount\] = \{([\s\S]*?)\n\};/.exec(header)?.[1] ?? "";
  const teensyIds = [...table.matchAll(/^\s*\{"([^"]+)"/gm)].map((match) => match[1]);
  assert.deepEqual(teensyIds, schema.blocks.map((block) => block.id));
});
