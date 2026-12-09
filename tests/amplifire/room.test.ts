// (The released firmware's schema, 1.2.0's 0xc656c633: on the development branch fx-1.3 the shipped one is 1.3's.)
// The Room IR block and the empty current slot (the firmware of 2026-12-05: the Room's first image,
// schema 0x4413ad68, and the merged image, 0xde24022c, which adds BIG_RENAME and sides with a
// summary): the
// block in the chain and what it reports, the load account's fourteenth block, the store's places
// in the model slots (the slot arithmetic, the records, refusing to put a model over a side or a
// response over a model), backup and restore of the responses, and the pedal sitting on an empty
// preset slot. Against the stand-in pedal of fakePedal.ts; the responses are the synthetic room.
//
//   node --test tests/amplifire/room.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { ACCOUNT_BLOCKS, PUT_OUT_ORDER, accountBlocks, keptBits, keptOff, putOutText, runLines } from "../../src/amplifire/account.ts";
import { arrange, buildChain } from "../../src/amplifire/chain.ts";
import { Occupied, Pedal } from "../../src/amplifire/client.ts";
import { previewSchema } from "./preview.mjs";
import { cabRecord, prepare } from "../../src/amplifire/irprep.ts";
import { backup, restore, type BackupFile } from "../../src/amplifire/backup.ts";
import { FakePedal, VirtualTransport } from "../../src/amplifire/fakePedal.ts";
import type { Transport } from "../../src/amplifire/transport.ts";
import { Marks } from "../../src/amplifire/marks.ts";
import { Refused, buildBig } from "../../src/amplifire/protocol.ts";
import {
  ROOM_BITS,
  SIDE_WORDS,
  modelPutConflict,
  placeText,
  placeTrouble,
  roomOf,
  roomPill,
  roomPlaces,
  roomPutConflicts,
  roomRun,
  roomRunFromSettings,
  roomRunText,
  roomSide,
  roomSlots,
  sideTaps,
  sideText,
  sideWords,
  sidesTrouble,
} from "../../src/amplifire/room.ts";
import { level, responseSides, synthetic } from "../../src/amplifire/roomprep.ts";
import {
  BrowserSummaries,
  NO_SUMMARY_SCHEMAS,
  RoomSummaries,
  SUM_WORDS,
  decodeSummary,
  fullRead,
  pedalWords,
  prepLines,
  summarizeRoom,
  summaryFits,
  summaryTrouble,
  summaryWords,
  withSummary,
  type KeptStore,
  type RoomSummary,
  type SummaryProvider,
} from "../../src/amplifire/roomSummary.ts";
import { Schema } from "../../src/amplifire/schema.ts";
import { Session } from "../../src/amplifire/session.ts";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const schema = Schema.parse(read("../../src/amplifire/schemas/schema-c656c633.json"));
const before = Schema.parse(read("../../src/amplifire/schemas/schema-f16697aa.json"));
/** The Room's first image: no BIG_RENAME, sides only without a summary. */
const room1 = Schema.parse(read("../../src/amplifire/schemas/schema-4413ad68.json"));
const H = schema.proto.bank.header;
const REC = H + SIDE_WORDS + 2;

/** The synthetic room from these numbers, levelled: its two sides' words. */
function response(seed = 0x52564952) {
  const s = synthetic(undefined, seed);
  const x = level(s.left, s.right, s.info);
  return { x, sides: responseSides(x) };
}
const ROOM_A = response();
const ROOM_A_SUM = summaryWords(ROOM_A.x.left, ROOM_A.x.right, ROOM_A.x.info);
const ROOM_B = response(77);

async function rig(s: Schema = schema) {
  const fake = new FakePedal(s);
  const t = new VirtualTransport(fake);
  const p = new Pedal(t, s);
  assert.equal((await p.connect()).schemaMatches, true);
  return { fake, t, p };
}

/** A made-up model's words into a slot of the fake, straight. */
function putModel(fake: FakePedal, k: number, name: string) {
  const words = buildBig(schema, schema.proto.bank.magic_nam, name, Uint32Array.from({ length: 1886 }, (_, i) => (i * 2654435761) >>> 0));
  fake.big.nam[k].fill(0xffffffff);
  fake.big.nam[k].set(words);
}

/** The number of requests of a kind written on a transport since `from`. */
const sent = (t: VirtualTransport, op: number, from = 0) => t.written.slice(from).filter((r) => r[0] === 0xbe && r[3] === op).length;

// ------------------------------------------------------------------ the schema, the chain

test("the stereo schema (0xc656c633) and the Room's first (0x4413ad68) and the one before (0xf16697aa), kept", () => {
  assert.equal(schema.hash, 0xc656c633);
  assert.deepEqual([schema.params.length, schema.nPreset, schema.blocks.length], [506, 330, 42]);
  assert.equal(room1.hash, 0x4413ad68);
  assert.deepEqual([room1.params.length, room1.nPreset, room1.blocks.length], [492, 322, 42]);
  assert.ok(roomOf(room1));
  assert.equal(schema.proto.op.big_rename, 31);
  assert.equal(room1.proto.op.big_rename, undefined);
  assert.equal(before.hash, 0xf16697aa);
  const p = roomOf(schema)!;
  assert.deepEqual([p.on.key, p.ir.key, p.places, p.magic], ["room.on", "room.ir", 8, 0xafc0524d]);
  assert.deepEqual(schema.blockParams(p.block).map((x) => x.id), ["on", "ir", "level", "predelay", "locut", "hicut", "width"]);
  assert.equal(schema.proto.state.room, 5);
  assert.equal(roomOf(before), null, "the image before has no Room block");
  assert.equal(before.proto.bank.magic_room, undefined);
});

test("the chain: the Room IR listens behind the post-EQ and acts after the reverb; its place is a slot", () => {
  const chain = buildChain(new Marks(schema));
  const unit = chain.units.find((u) => u.block.id === "room")!;
  assert.equal(unit.slot?.bank, "room");
  assert.equal(unit.slot?.param.key, "room.ir");
  assert.equal(unit.actsAfter?.id, "reverb", "as the gate's acts_after = nam");
  assert.equal(unit.stereo, true, "stereo through path; the Room IR wet engine listens to its mono sum");
  assert.equal(unit.on?.key, "room.on");
  assert.equal(unit.chooser, undefined);
  // drawn where it listens: behind the post-EQ, in front of the FX loop after the amp (main.asm:
  // fx_room_send, then fx_loop_tick, then the tri chorus)
  const v = Int16Array.from(schema.params, (x) => x.default);
  v[schema.param("loop.pos")!.index] = 1;
  const ids = arrange(chain, v).map((u) => u.block.id);
  assert.deepEqual(ids.slice(ids.indexOf("posteq"), ids.indexOf("posteq") + 4), ["posteq", "room", "loop", "tri"]);
  assert.deepEqual(chain.units.find((u) => u.block.id === "loop")!.place?.after, ["preeq", "room"]);
  assert.deepEqual(buildChain(new Marks(before)).units.find((u) => u.block.id === "loop")!.place?.after, ["preeq", "posteq"], "no Room: behind the post-EQ");
  v[schema.param("loop.pos")!.index] = 0;
  const ids0 = arrange(chain, v).map((u) => u.block.id);
  assert.deepEqual(ids0.slice(ids0.indexOf("posteq"), ids0.indexOf("posteq") + 3), ["posteq", "room", "tri"]);
  assert.deepEqual(chain.units.filter((u) => u.actsAfter).map((u) => [u.block.id, u.actsAfter!.id]), [["gate", "nam"], ["room", "reverb"]]);
  // the image before: no such unit
  assert.equal(buildChain(new Marks(before)).units.some((u) => u.block.id === "room"), false);
});

// ------------------------------------------------------------------ what the block reports

test("METERS word 12, bits 24-28: what the block does, in the owner's words", () => {
  const bit = (k: number) => ((1 << k) | 0x0012_3456) >>> 0; // the quality nibbles and the loop's bits beside
  assert.equal(roomRun(0x0012_3456), null, "off: nothing");
  assert.equal(roomRun(undefined), null, "no report");
  assert.equal(roomRun(bit(ROOM_BITS.noEngine)), "no engine");
  assert.equal(roomRun(bit(ROOM_BITS.empty)), "empty");
  assert.equal(roomRun(bit(ROOM_BITS.plays)), "plays");
  assert.equal(roomRun(bit(ROOM_BITS.sending)), "sending");
  assert.equal(roomRun(bit(ROOM_BITS.failed)), "failed");
  assert.equal(roomRun(bit(ROOM_BITS.noEngine) | bit(ROOM_BITS.plays)), "no engine", "the reason it is silent comes first");
  assert.deepEqual(ROOM_BITS, { noEngine: 24, empty: 25, plays: 26, sending: 27, failed: 28 });
  assert.match(roomRunText("no engine", 0, ""), /amp DSP's firmware has no room engine.*silent/);
  assert.equal(roomRunText("empty", 2, ""), "No response stored in place 3: the Room IR is silent.");
  assert.match(roomRunText("failed", 0, ""), /could not be sent to the amp DSP \(three tries\)/);
  assert.match(roomRunText("sending", 0, ""), /silent for about a tenth of a second/);
  assert.equal(roomRunText("plays", 0, "Hall"), 'Plays "Hall".');
  assert.deepEqual(["no engine", "empty", "failed", "sending", "plays"].map((r) => roomPill(r as never)), ["No engine", "No response", "Not sent", "Sending", ""]);
  // without the pedal's report: from the settings and the store
  const p = roomOf(schema)!;
  const v = Int16Array.from(schema.params, (x) => x.default);
  const nams = Array.from({ length: 96 }, () => ({ state: "empty", name: " ".repeat(12) }));
  const places = roomPlaces(schema, nams, () => null);
  assert.equal(roomRunFromSettings(p, v, places), null, "off");
  v[p.on.index] = 1;
  assert.equal(roomRunFromSettings(p, v, places), "empty");
});

// ------------------------------------------------------------------ the load account

test("the account's fourteenth block: the Room IR, bits 13 and 29, last of the put-out order", () => {
  assert.deepEqual(schema.json.account, ACCOUNT_BLOCKS);
  assert.equal(ACCOUNT_BLOCKS[13], "room");
  assert.equal(accountBlocks(schema).length, 14);
  assert.deepEqual(accountBlocks(before), ACCOUNT_BLOCKS.slice(0, 13), "the image before: thirteen");
  assert.deepEqual(keptBits({ kept: (1 << 13) | (1 << 29) }, null, 14), { held: 1 << 13, out: 1 << 13 });
  assert.deepEqual(keptBits({ kept: (1 << 13) | (1 << 29) }, null, 13), { held: 0, out: 0 }, "a thirteen-block account has no bit 13");
  assert.deepEqual([...keptOff(0, 1 << 13, accountBlocks(schema))], [["room", "put out"]]);
  assert.deepEqual([...keptOff(1 << 13, 0, accountBlocks(schema))], [["room", "no room"]]);
  assert.equal(PUT_OUT_ORDER[PUT_OUT_ORDER.length - 1], "room");
  assert.equal(putOutText(accountBlocks(schema)), "Reverb, delay, tri chorus, flanger, chorus, wah, compressor and Room IR");
  assert.equal(putOutText(accountBlocks(before)), "Reverb, delay, tri chorus, flanger, chorus, wah and compressor", "a pedal without the block does not name it");
  assert.match(runLines({ steps: [], kept: "put out" }, accountBlocks(schema))[0], /compressor and Room IR give way, in that order; the rest never/);
});

// ------------------------------------------------------------------ the places

test("the places' slots: place r's left side in model slot 95 - 2r, its right side in 94 - 2r", () => {
  assert.deepEqual(roomSlots(schema, 0), [95, 94]);
  assert.deepEqual(roomSlots(schema, 7), [81, 80]);
  assert.deepEqual(roomSide(schema, 95), { place: 0, side: 0 });
  assert.deepEqual(roomSide(schema, 94), { place: 0, side: 1 });
  assert.deepEqual(roomSide(schema, 81), { place: 7, side: 0 });
  assert.deepEqual(roomSide(schema, 80), { place: 7, side: 1 });
  assert.equal(roomSide(schema, 79), null);
  assert.equal(roomSide(schema, 96), null);
  assert.equal(roomSide(before, 95), null, "the image before keeps no responses");
  for (let r = 0; r < 8; r++) for (const [i, k] of roomSlots(schema, r).entries()) assert.deepEqual(roomSide(schema, k), { place: r, side: i });
});

test("a side's words: its header, the taps last first; and back", () => {
  const { x, sides } = ROOM_A;
  assert.equal(sides[0].length, SIDE_WORDS);
  assert.deepEqual(Array.from(sides[0].subarray(0, 8)), [0x524d4952, 0, x.pair, 15872, 24000, 0, 0, 0]);
  assert.deepEqual(Array.from(sides[1].subarray(0, 8)), [0x524d4952, 1, x.pair, 15872, 24000, 0, 0, 0]);
  assert.deepEqual(sideTaps(sides[0]), x.left, "h[0] first again");
  const f = new DataView(new ArrayBuffer(4));
  f.setFloat32(0, x.left[15871], true);
  assert.equal(sides[0][8], f.getUint32(0, true), "the last tap first");
  assert.equal(sidesTrouble(sides[0], sides[1]), "");
  assert.match(sidesTrouble(sides[1], sides[0]), /left side is not one/);
  assert.match(sidesTrouble(sides[0], ROOM_B.sides[1]), /right side is not one/, "two responses' sides");
  assert.throws(() => sideWords(new Float32Array(100), 0, 1), /15872 taps/);
});

test("the places from the list: whole, empty, not whole, sides of two responses", () => {
  const nams = Array.from({ length: 96 }, () => ({ state: "empty", name: " ".repeat(12) }));
  const name = (n: string) => n.padEnd(12);
  nams[95] = nams[94] = { state: "room", name: name("Hall") };
  nams[93] = { state: "room", name: name("Half") };
  nams[91] = { state: "room", name: name("A") };
  nams[90] = { state: "room", name: name("B") };
  nams[80] = { state: "ok", name: name("Model 81") };
  const pairs: Record<number, number> = { 95: 7, 94: 7, 93: 9, 91: 1, 90: 2 };
  const places = roomPlaces(schema, nams, (k) => pairs[k]);
  assert.deepEqual(places.map((x) => [x.whole, x.name, placeText(x)]), [
    [true, "Hall", "Hall"],
    [false, "", "(not whole)"],
    [false, "", "(not whole)"],
    [false, "", "(empty)"],
    [false, "", "(empty)"],
    [false, "", "(empty)"],
    [false, "", "(empty)"],
    [false, "", "(slots hold other records)"],
  ]);
  assert.match(placeTrouble(places[2]), /^Sides of two different responses: the left side's slot 92 holds a side of "A"; the right side's slot 91 holds a side of "B"\. Not played/);
  assert.match(placeTrouble(places[7]), /right side's slot 81 holds the amp model "Model 81"/);
  assert.equal(placeTrouble(places[0]), "");
  // what an upload would replace, and what a model would break
  assert.deepEqual(roomPutConflicts(schema, nams, 7), [{ slot: 80, side: 1, state: "ok", name: "Model 81" }]);
  assert.deepEqual(roomPutConflicts(schema, nams, 0), [], "a response over a response: no question");
  assert.deepEqual(modelPutConflict(schema, nams, 94), { place: 0, side: 1, name: "Hall" });
  assert.equal(modelPutConflict(schema, nams, 80), null, "a model over a model");
  assert.equal(modelPutConflict(schema, nams, 3), null);
  assert.equal(sideText(schema, nams, 95), "Room IR 1, left side: Hall");
});

// ------------------------------------------------------------------ the store, on the stand-in pedal

test("a response into place 1: two records of the room magic, listed as state room, whole", async () => {
  const { fake, t, p } = await rig();
  const [l, r] = ROOM_A.sides;
  const recs = await p.roomPut(0, "Synthetic", l, r);
  assert.equal(recs[0].length, 15898);
  assert.equal(recs[0][0], 0xafc0524d);
  assert.deepEqual(Array.from(fake.big.nam[95].subarray(0, REC)), Array.from(recs[0]));
  assert.deepEqual(Array.from(fake.big.nam[94].subarray(0, REC)), Array.from(recs[1]));
  const list = await p.bigList("nam", 94, 2);
  assert.deepEqual(list, [{ state: "room", name: "Synthetic   " }, { state: "room", name: "Synthetic   " }]);
  const places = await p.roomList();
  assert.equal(places[0].whole, true);
  assert.equal(places[0].name, "Synthetic");
  assert.deepEqual(places[0].pairs, [ROOM_A.x.pair, ROOM_A.x.pair]);
  // read back: the side's body as sent; bigRead takes the room magic for a model slot
  const side = await p.roomSide(0, 1);
  assert.deepEqual(Array.from(side!.body), Array.from(r));
  assert.equal((await p.bigRead("nam", 95))!.length, 15898);
  // a model slot's reader never takes a side for a model (amp model heads, nam.model by name)
  assert.equal(fake.bigName("nam", 95), "");
  const commits = sent(t, schema.proto.op.big_commit);
  assert.equal(commits, 2);
  // erase: both sides go
  assert.deepEqual(await p.roomErase(0), [95, 94]);
  assert.equal((await p.roomList())[0].states.join(), "empty,empty");
});

test("the firmware's refusals: a side in another side's slot, below 80, with a wrong header or length", async () => {
  const { fake, p } = await rig();
  const [l, r] = ROOM_A.sides;
  const magic = schema.proto.bank.magic_room!;
  const refusal = async (words: Uint32Array, k: number) => {
    const was = fake.big.nam[k].slice();
    try {
      await p.bigWrite(words, "nam", k);
      return "ok";
    } catch (e) {
      assert.deepEqual(fake.big.nam[k], was, `slot ${k + 1} as it was`);
      return (e as Refused).statusName;
    }
  };
  const left = buildBig(schema, magic, "L", l);
  const right = buildBig(schema, magic, "R", r);
  assert.equal(await refusal(left, 94), "invalid", "the left side in the right side's slot");
  assert.equal(await refusal(right, 95), "invalid", "the right side in the left side's slot");
  assert.equal(await refusal(left, 79), "invalid", "below the room range");
  const short = buildBig(schema, magic, "L", l.subarray(0, SIDE_WORDS - 1));
  assert.equal(await refusal(short, 95), "invalid", "a tap short");
  const notRmir = l.slice();
  notRmir[0] = 0x524d4953;
  assert.equal(await refusal(buildBig(schema, magic, "L", notRmir), 95), "invalid", "its body is not RMIR");
  assert.equal(await refusal(left, 95), "ok");
});

test("an upload refuses a place whose slots hold a model; with the owner's word it goes", async () => {
  const { fake, t, p } = await rig();
  putModel(fake, 80, "Model 81");
  const [l, r] = ROOM_A.sides;
  const from = t.written.length;
  await assert.rejects(p.roomPut(7, "Hall", l, r), (e: unknown) => e instanceof Occupied && /model slot 81 holds the amp model "Model 81"/.test(e.message) && e.slots[0] === 80);
  assert.equal(sent(t, schema.proto.op.big_write, from), 0, "nothing was sent");
  assert.equal((await p.bigList("nam", 80, 1))[0].state, "ok", "the model is there");
  await p.roomPut(7, "Hall", l, r, undefined, { replace: true });
  assert.deepEqual((await p.roomList())[7].whole, true);
  // the other way round: a model over a side
  const model = Uint32Array.from({ length: 1886 }, (_, i) => i);
  const from2 = t.written.length;
  await assert.rejects(p.namPut(81, "New amp", model), (e: unknown) => e instanceof Occupied && /model slot 82 holds the left side of room response 8 "Hall"/.test(e.message));
  assert.equal(sent(t, schema.proto.op.big_write, from2), 0, "nothing was sent");
  await p.namPut(81, "New amp", model, undefined, { overRoom: true });
  assert.equal((await p.bigList("nam", 81, 1))[0].state, "ok");
  const place = (await p.roomList())[7];
  assert.equal(place.whole, false, "the response is no longer whole");
  assert.match(placeTrouble(place), /left side's slot 82 holds the amp model "New amp"/);
  // a model into a slot below the room range asks nothing of BIG_LIST
  const from3 = t.written.length;
  await p.namPut(3, "Low", model);
  assert.equal(sent(t, schema.proto.op.big_list, from3), 0);
  // erase leaves the model in a place's slot alone
  assert.deepEqual(await p.roomErase(7), [80]);
  assert.equal((await p.bigList("nam", 81, 1))[0].state, "ok");
});

test("a place not whole: one side, or sides of two responses, is never whole", async () => {
  const { p } = await rig();
  await p.bigWrite(buildBig(schema, schema.proto.bank.magic_room!, "Half", ROOM_A.sides[0]), "nam", 93);
  await p.bigWrite(buildBig(schema, schema.proto.bank.magic_room!, "A", ROOM_A.sides[0]), "nam", 91);
  await p.bigWrite(buildBig(schema, schema.proto.bank.magic_room!, "B", ROOM_B.sides[1]), "nam", 90);
  const places = await p.roomList();
  assert.deepEqual(places.slice(1, 3).map((x) => [x.states.join(), x.whole]), [["room,empty", false], ["room,room", false]]);
  assert.notEqual(places[2].pairs[0], places[2].pairs[1]);
});

test("a pedal of the image before: a side is unknown to it, never a model; the old schema reads no room", async () => {
  const { fake, p } = await rig(before);
  // a side written by the new firmware and the store booted by the old one (test_room_store.py b)
  fake.big.nam[95].set(buildBig(schema, schema.proto.bank.magic_room!, "Hall", ROOM_A.sides[0]));
  assert.deepEqual(await p.bigList("nam", 95, 1), [{ state: "unknown", name: " ".repeat(12) }]);
  assert.equal(await p.bigRead("nam", 95), null, "not a record of its kind");
  assert.equal((await p.bigRead("nam", 95, true))!.length, before.sizes.nam_words, "the whole slot, as for any unreadable one");
});

// ------------------------------------------------------------------ backup and restore

test("backup and restore: the responses' sides as their records, back into their own slots", async () => {
  const a = await rig();
  await a.p.roomPut(0, "Synthetic", ...ROOM_A.sides);
  await a.p.roomPut(2, "Other", ...ROOM_B.sides);
  putModel(a.fake, 80, "Model 81");
  putModel(a.fake, 4, "Low model");
  const steps: string[] = [];
  const data = JSON.parse(JSON.stringify(await backup(a.p, (what) => steps.push(what)))) as BackupFile;
  assert.deepEqual(Object.keys(data.nams).sort((x, y) => +x - +y), ["4", "80", "90", "91", "94", "95"]);
  for (const k of ["90", "91", "94", "95"]) assert.equal(data.nams[k].length, 15898, `slot ${k}: its record, not the whole slot`);
  assert.ok(steps.includes("room IR 1 Synthetic, left side") && steps.includes("room IR 3 Other, right side"), steps.join("; "));
  const b = await rig();
  const refused = await restore(b.p, data);
  assert.deepEqual(refused, []);
  for (const k of [4, 80, 90, 91, 94, 95]) assert.deepEqual(b.fake.big.nam[k], a.fake.big.nam[k], `slot ${k + 1}`);
  assert.deepEqual(await b.p.roomList(), await a.p.roomList());
  assert.equal((await b.p.roomList())[0].whole, true);
});

// ------------------------------------------------------------------ the session

/** A session on a fake pedal, connected, its libraries read. */
async function session(fake = new FakePedal(schema)) {
  const s = new Session(schema);
  await s.connect(new VirtualTransport(fake));
  for (let i = 0; i < 200 && !s.getView().rooms; i++) await new Promise((r) => setTimeout(r, 5));
  return { s, fake };
}
const until = async (ok: () => boolean, what: string) => {
  for (let i = 0; i < 400 && !ok(); i++) await new Promise((r) => setTimeout(r, 5));
  assert.ok(ok(), what);
};

test("the session: the places in its view, an upload, a read back, an erase", async () => {
  const { s, fake } = await session();
  try {
    assert.equal(s.getView().rooms?.length, 8);
    assert.ok(s.getView().rooms!.every((x) => !x.whole));
    assert.equal(await s.uploadRoom(1, "Synthetic", ...ROOM_A.sides), true);
    assert.equal(s.getView().rooms![1].whole, true);
    assert.equal(s.getView().nams![93].state, "room");
    const got = await s.readRoom(1, ROOM_A.x.pair);
    assert.deepEqual(got!.left, ROOM_A.x.left);
    assert.equal(got!.name, "Synthetic");
    // a model over its slot: refused by the client unless the owner said so
    putModel(fake, 80, "Model 81");
    assert.equal(await s.uploadRoom(7, "Hall", ...ROOM_B.sides), false);
    assert.match(s.getView().notice!.text, /model slot 81 holds the amp model "Model 81": nothing was sent/);
    assert.equal(await s.uploadRoom(7, "Hall", ...ROOM_B.sides, true), true);
    await s.renameRoom(1, "Renamed");
    assert.equal(s.getView().rooms![1].name, "Renamed");
    assert.equal(s.getView().rooms![1].whole, true, "the same response: its pair number is its taps'");
    await s.eraseRoom(1);
    assert.equal(s.getView().rooms![1].states.join(), "empty,empty");
  } finally {
    await s.disconnect();
  }
});

test("an empty current slot: the pedal lands there; shown as empty, nothing to compare; stored there", async () => {
  const fake = new FakePedal(schema);
  const v = new Map(schema.params.slice(0, schema.nPreset).map((p) => [p.id16, p.default]));
  fake.putPreset(0, "First", v);
  fake.pedalLoad(0);
  fake.events = [];
  const { s } = await session(fake);
  try {
    assert.equal(s.getView().currentEmpty, false);
    assert.equal(s.getView().stored?.name, "First       ");
    // the PRESET knob on slot 7, which is empty: nothing loaded, the values and the name stay
    const gain = schema.param("comp.on")!;
    fake.turn(gain.index, 1);
    fake.pedalLoad(6);
    assert.equal(fake.preset, 6);
    await until(() => s.getView().preset === 6 && s.getView().currentEmpty, "the session follows to slot 7, empty");
    assert.equal(s.getView().stored, null, "nothing stored to differ from");
    assert.ok(s.getView().flags.has("edited"));
    assert.equal(s.values[gain.index], 1, "the sound in use stays");
    assert.equal(s.getView().presetName, "First       ", "the name in use stays (shown as (empty))");
    // the editor's LOAD of an empty slot is refused by the pedal, as before
    await s.loadPreset(5);
    assert.match(s.getView().notice!.text, /the slot is empty/);
    // Store, with a name: an ordinary preset
    await s.storePreset(6, "Seventh");
    assert.equal(s.getView().currentEmpty, false);
    assert.equal(s.getView().stored?.name, "Seventh     ");
    assert.equal(s.getView().presets![6].state, "ok");
    // the same on the pedal: SAVE on another empty slot; the session reads what is stored there
    fake.pedalLoad(9);
    await until(() => s.getView().currentEmpty && s.getView().preset === 9, "slot 10, empty");
    fake.pedalSave();
    await until(() => !s.getView().currentEmpty && s.getView().presets?.[9].state === "ok", "stored on the pedal: read again");
    assert.equal(s.getView().stored?.name, "Seventh     ");
  } finally {
    await s.disconnect();
  }
});

// ------------------------------------------------------------------ the summary's providers

test("the summary: this browser first, the pedal's words next, a read only when asked; what comes is kept", async () => {
  const saved: Record<string, RoomSummary>[] = [];
  const store: KeptStore = { load: () => ({}), save: (all) => saved.push(all) };
  const kept = new BrowserSummaries(store, 2);
  let reads = 0;
  const read = fullRead(async () => {
    reads++;
    return { left: ROOM_A.x.left, right: ROOM_A.x.right };
  }, () => 18200);
  let looked = 0;
  const all = new RoomSummaries(kept, [pedalWords(async () => (looked++, null), () => 250), read]);
  const nams = Array.from({ length: 96 }, () => ({ state: "empty", name: " ".repeat(12) }));
  nams[95] = nams[94] = { state: "room", name: "Synthetic   " };
  const [place] = roomPlaces(schema, nams, () => ROOM_A.x.pair);
  const empty = roomPlaces(schema, nams, () => null)[1];
  assert.equal(all.known(place), null);
  assert.equal(await all.quiet(place), null, "nothing known, and nothing read without the owner");
  assert.equal(reads, 0);
  assert.equal(looked, 1, "the pedal's summary words looked for (two short reads)");
  assert.equal(all.onRequest(), read);
  assert.equal(all.onRequest()!.linkMs(), 18200);
  const got = await all.ask(place);
  assert.equal(reads, 1);
  assert.equal(got?.source, "read");
  assert.deepEqual(got?.summary, summarizeRoom(ROOM_A.x.left, ROOM_A.x.right));
  // kept: the next time at once, from this browser, and saved for the next visit
  assert.deepEqual(all.known(place), got!.summary);
  assert.equal((await all.ask(place))?.source, "browser");
  assert.equal(reads, 1, "read once");
  assert.deepEqual(Object.keys(saved[saved.length - 1]), [String(ROOM_A.x.pair)]);
  assert.equal(await all.ask(empty), null, "a place that is not whole has none");
  // the pedal's summary words (coming), where they are, before any read
  const words: SummaryProvider = { source: "pedal", onRequest: false, linkMs: () => 30, get: () => got!.summary };
  const fresh = new RoomSummaries(new BrowserSummaries(null), [words, read]);
  assert.equal((await fresh.quiet(place))?.source, "pedal");
  assert.equal(reads, 1, "no read");
  // the newest two kept
  kept.remember(1, got!.summary);
  kept.remember(2, got!.summary);
  assert.equal(kept.byPair(ROOM_A.x.pair), null);
  assert.ok(kept.byPair(1) && kept.byPair(2));
});

/** The stand-in pedal with a timer's turn before each reply: a long read takes real time (some
 * 2 s here, 18 s on the pedal), and the session's own requests can come between its own. */
class TurnTransport extends VirtualTransport {
  async read(timeoutMs: number) {
    await new Promise((r) => setTimeout(r, 0));
    return super.read(timeoutMs);
  }
}

test("while a response is read from the pedal, values set and the meters go between its requests", async () => {
  const fake = new FakePedal(schema);
  fake.big.nam[95].set(buildBig(schema, schema.proto.bank.magic_room!, "Synthetic", ROOM_A.sides[0]));
  fake.big.nam[94].set(buildBig(schema, schema.proto.bank.magic_room!, "Synthetic", ROOM_A.sides[1]));
  const s = new Session(schema);
  const t: Transport & TurnTransport = new TurnTransport(fake);
  await s.connect(t);
  try {
    await until(() => !!s.getView().rooms?.[0].whole, "the places listed");
    const from = t.written.length;
    const began = performance.now();
    const reading = s.readRoom(0, ROOM_A.x.pair);
    await until(() => s.getView().jobs.some((j) => j.label === "Reading room IR 1 from the pedal" && j.done > 1000), "the read under way");
    const lvl = schema.param("room.level")!;
    const calledAt = t.written.slice(from).filter((r) => r[3] === schema.proto.op.big_read).length;
    s.setParam(lvl.index, 77);
    const got = await reading;
    const tookMs = performance.now() - began;
    assert.deepEqual(got!.left, ROOM_A.x.left);
    assert.equal(fake.values[lvl.index], 77);
    // on the wire: the SET, POLL and the meters between the read's own requests, not after them
    const ops = t.written.slice(from).map((r) => r[3]);
    const first = ops.indexOf(schema.proto.op.big_read);
    const last = ops.lastIndexOf(schema.proto.op.big_read);
    const inside = ops.slice(first, last);
    const count = (op: number) => inside.filter((x) => x === op).length;
    assert.equal(count(schema.proto.op.set), 1, "the value set went while the read ran");
    const setAt = inside.indexOf(schema.proto.op.set);
    const readsBefore = inside.slice(0, setAt).filter((x) => x === schema.proto.op.big_read).length;
    assert.ok(readsBefore - calledAt <= 2, `sent within two of the read's requests of being set (${readsBefore - calledAt})`);
    assert.ok(count(schema.proto.op.poll) > 0 && count(schema.proto.op.meters) > 0, "POLL and the meters went on");
    // ... but at the transfer's pace (2026-12-05: at their usual pace the background reads took more than
    // a third of the one serial line from an upload on the pedal): POLL twice a second, the meters once,
    // the account and the warnings' PEEK not at all while it runs
    const polls = count(schema.proto.op.poll);
    const meters = count(schema.proto.op.meters);
    assert.ok(polls <= tookMs / 500 + 2, `POLL at most twice a second during a transfer (${polls} in ${Math.round(tookMs)} ms)`);
    assert.ok(meters <= tookMs / 1000 + 2, `the meters at most once a second during a transfer (${meters} in ${Math.round(tookMs)} ms)`);
    assert.equal(count(schema.proto.op.account), 0, "no ACCOUNT while a transfer runs");
    assert.equal(count(schema.proto.op.peek), 0, "no PEEK (the warnings, the diagnostics) while a transfer runs");
    // and back at their usual pace once it is over
    // (eight of them: four seconds' worth at the transfer's pace, well under two at the usual one,
    // however busy this computer is)
    const after = t.written.length;
    const resumed = performance.now();
    const pollsSince = () => t.written.slice(after).filter((r) => r[3] === schema.proto.op.poll).length;
    await until(() => pollsSince() >= 8, "POLL at its usual pace again");
    assert.ok(performance.now() - resumed < 2000, `POLL every 50 ms again after the transfer (8 in ${Math.round(performance.now() - resumed)} ms)`);
    // a read's estimate at the pace measured on the pedal: 22 ms a piece (11 ms written)
    assert.equal(s.roomReadMs(), 2 * Math.ceil(15898 / 14) * 22);
  } finally {
    await s.disconnect();
  }
});

// ------------------------------------------------------------------ the summary words

/** The shipped schema as a later image's: the same, another hash (one that takes summaries). */
const later = (() => {
  const j = JSON.parse(read("../../src/amplifire/schemas/schema-c656c633.json"));
  j.hash = 0x5eed0001;
  return new Schema(j);
})();

test("the summary's words: read back as made; none, another magic, a later format, the other side: none", () => {
  const [l, r] = ROOM_A_SUM;
  assert.equal(l.length, SUM_WORDS);
  assert.equal(l[0], 0x524d5301);
  assert.equal(l[1], 89 | (0 << 16));
  assert.equal(r[1] >>> 16 & 0xff, 1);
  const sum = decodeSummary(l, r)!;
  assert.deepEqual(sum, summarizeRoom(ROOM_A.x.left, ROOM_A.x.right, ROOM_A.x.info));
  assert.deepEqual(JSON.parse(JSON.stringify(sum)), sum, "kept in the browser as it is");
  assert.equal(sum.env[0].length, 132);
  assert.equal(sum.bands[0].length, 53);
  assert.equal(sum.thumb[1].hi.length, 64);
  assert.equal(sum.prep, null, "the synthetic room: no file");
  assert.equal(sum.mono, false);
  assert.ok(sum.rt60[0]! > 0.2 && sum.rt60[0]! < 0.45);
  assert.deepEqual(prepLines(sum), []);
  // none, empty, another magic, a later format, the sides swapped, a wrong length word
  assert.equal(decodeSummary(null, r), null);
  assert.equal(decodeSummary(new Uint32Array(0), r), null);
  assert.equal(summaryTrouble(new Uint32Array(0), 0), "none");
  const bad = (k: number, v: number) => {
    const w = l.slice();
    w[k] = v;
    return w;
  };
  assert.equal(decodeSummary(bad(0, 0x524d4952), r), null, "a side's own header word, not a summary");
  assert.equal(summaryTrouble(bad(0, 0x524d5302), 0), "format 2");
  assert.equal(decodeSummary(bad(0, 0x524d5302), r), null, "a later format: the read button");
  assert.equal(decodeSummary(r, l), null, "the sides swapped");
  assert.equal(decodeSummary(bad(1, 88), r), null, "its length word wrong");
  // padded to the most a side may carry, its length word saying so: read
  const padded = new Uint32Array(256);
  padded.set(l);
  padded[1] = (l[1] & 0xffff0000) | 256;
  assert.deepEqual(decodeSummary(padded, r), sum);
  // a response made from a file: its figures, and in the owner's words
  const mono = summarizeRoom(ROOM_A.x.left, ROOM_A.x.left, {
    rate: 44100, frames: 61740, onset: 265, cut_before: 250, ramp: 15, fade_taps: 3968, longer_than_kept: true,
    resample: { up: 80, down: 147 }, decay_at_cut_db: -43.5, decay_at_fade_start_db: -32.4, level_factor: 0.1162, energy: [1, 1],
  });
  assert.equal(mono.mono, true);
  assert.deepEqual(mono.prep, { rate: 44100, frames: 61740, onset: 265, cutBefore: 250, ramp: 15, fadeTaps: 3968, faded: true, resampled: true, decayAtCut: -43.5, decayAtFadeStart: -32.4, levelDb: -18.7, lrDb: 0 });
  assert.deepEqual(prepLines(mono), [
    "The sound starts 6.0 ms into the file: what lies before 5.7 ms is cut, the rest faded in.",
    "Kept 0.661 s of the file's 1.4 s. At the cut its energy is 43.5 dB down, where the fade begins 32.4 dB; faded over the last 0.165 s.",
    "Resampled from 44.1 kHz to 24 kHz.",
    "Levelled by -18.7 dB: white noise comes out as loud as it goes in.",
    "A mono file: both sides the same.",
  ]);
});

test("which pedal takes the summary: not the Room's first image (0x4413ad68), every later one with the block", () => {
  assert.deepEqual(NO_SUMMARY_SCHEMAS, [0x4413ad68]);
  assert.equal(summaryFits(room1), false);
  assert.equal(summaryFits(schema), true, "the merged image");
  assert.equal(summaryFits(later), true);
  assert.equal(summaryFits(before), false, "no Room block");
  const side = withSummary(ROOM_A.sides[0], ROOM_A_SUM[0]);
  assert.equal(side.length, SIDE_WORDS + 89);
  assert.deepEqual(Array.from(side.subarray(0, SIDE_WORDS)), Array.from(ROOM_A.sides[0]));
  assert.deepEqual(sideTaps(side), ROOM_A.x.left, "the taps where they were");
  assert.equal(sidesTrouble(side, withSummary(ROOM_A.sides[1], ROOM_A_SUM[1])), "");
  const long = new Uint32Array(SIDE_WORDS + 257);
  long.set(ROOM_A.sides[0]);
  assert.match(sidesTrouble(long, ROOM_A.sides[1]), /at most 256 words behind them/);
});

test("sides of every length in the store: 15,898 to 16,154 words, its summary read without its taps", async () => {
  const { fake, t, p } = await rig(later);
  const sides = (extra: number) =>
    [0, 1].map((i) => {
      const w = new Uint32Array(SIDE_WORDS + extra);
      w.set(ROOM_A.sides[i]);
      w.set(ROOM_A_SUM[i].subarray(0, Math.min(extra, SUM_WORDS)), SIDE_WORDS);
      if (extra > SUM_WORDS) w[SIDE_WORDS + 1] = (ROOM_A_SUM[i][1] & 0xffff0000) | extra;
      return w;
    }) as [Uint32Array, Uint32Array];
  for (const [r, extra] of [[0, 0], [1, SUM_WORDS], [2, 256]] as const) {
    await p.roomPut(r, `Place ${r + 1}`, ...sides(extra));
    const [k] = roomSlots(later, r);
    assert.equal(fake.big.nam[k][2], 15898 + extra, `place ${r + 1}: n`);
    assert.equal((await p.bigList("nam", k, 1))[0].state, "room");
    const words = await p.roomSummaryWords(r, 0);
    assert.equal(words!.length, extra);
    const sum = decodeSummary(words, await p.roomSummaryWords(r, 1));
    if (extra) assert.deepEqual(sum, decodeSummary(...ROOM_A_SUM), `place ${r + 1}: its summary`);
    else assert.equal(sum, null, "none: the read button");
    assert.deepEqual(sideTaps((await p.roomSide(r, 1))!.body), ROOM_A.x.right, "the taps read whole as before");
  }
  assert.ok((await p.roomList()).slice(0, 3).every((x) => x.whole));
  assert.equal(await p.roomSummaryWords(5, 0), null, "an empty place");
  // reading the summary costs a few requests: its record's head and its words
  const from = t.written.length;
  await p.roomSummaryWords(1, 0);
  assert.equal(sent(t, later.proto.op.big_read, from), 1 + Math.ceil(SUM_WORDS / 14));
  // a model over a side with a summary: still asked about; and the other way round
  await assert.rejects(p.namPut(91, "Amp", Uint32Array.from({ length: 1886 }, (_, i) => i)), (e: unknown) => e instanceof Occupied);
  // more than 256 words: refused before anything is sent; the firmware refuses it too
  const long = sides(256).map((w) => {
    const x = new Uint32Array(w.length + 1);
    x.set(w);
    return x;
  }) as [Uint32Array, Uint32Array];
  await assert.rejects(p.roomPut(3, "Long", ...long), /at most 256 words/);
  await assert.rejects(p.bigWrite(buildBig(later, later.proto.bank.magic_room!, "Long", long[0]), "nam", 89), (e: unknown) => e instanceof Refused && e.statusName === "invalid");
  // backup and restore: each side as its record, whatever its length, back in its slot
  const data = JSON.parse(JSON.stringify(await backup(p))) as BackupFile;
  assert.deepEqual([95, 93, 91].map((k) => data.nams[String(k)].length), [15898, 15898 + SUM_WORDS, 15898 + 256]);
  const b = await rig(later);
  assert.deepEqual(await restore(b.p, data), []);
  for (const k of [90, 91, 92, 93, 94, 95]) assert.deepEqual(b.fake.big.nam[k], fake.big.nam[k], `slot ${k + 1}`);
});

test("the Room's first image (0x4413ad68) takes a side only without a summary: the upload sends none there", async () => {
  const { p } = await rig(room1);
  const sides = [0, 1].map((i) => withSummary(ROOM_A.sides[i], ROOM_A_SUM[i])) as [Uint32Array, Uint32Array];
  await assert.rejects(p.roomPut(0, "With", ...sides), (e: unknown) => e instanceof Refused && e.statusName === "invalid");
  await p.roomPut(0, "Without", ...ROOM_A.sides);
  assert.deepEqual(await p.roomSummaryWords(0, 0), new Uint32Array(0));
});

test("the session: the summary words read by themselves, the taps only on request", async () => {
  const fake = new FakePedal(later);
  const s = new Session(later);
  await s.connect(new VirtualTransport(fake));
  try {
    await until(() => !!s.getView().rooms, "the places listed");
    const sides = [0, 1].map((i) => withSummary(ROOM_A.sides[i], ROOM_A_SUM[i])) as [Uint32Array, Uint32Array];
    assert.equal(await s.uploadRoom(0, "Synthetic", ...sides), true);
    assert.deepEqual(await s.readRoomSummary(0, ROOM_A.x.pair), decodeSummary(...ROOM_A_SUM));
    assert.equal(await s.readRoomSummary(0, 12345), null, "not this place's response");
    assert.equal(await s.readRoomSummary(1, ROOM_A.x.pair), null);
    // (16 short requests at the read pace measured on the pedal, 22 ms: a third of a second)
    assert.ok(s.roomSummaryMs() < 500 && s.roomReadMs() > 15000);
  } finally {
    await s.disconnect();
  }
});

// ------------------------------------------------------------------ renaming

/** The shipped schema with the request BIG_RENAME (31), as the next image's will have it. */
const renaming = new Schema(JSON.parse(previewSchema(read("../../src/amplifire/schemas/schema-c656c633.json"), ["rename"])));

/** A cabinet made here into slot k of a pedal. */
async function putCab(p: Pedal, k: number, name: string) {
  const x = new Float64Array(600).map((_, i) => Math.exp(-i / 60) * Math.cos(i / 3));
  await p.cabPut(k, name, cabRecord(prepare(x, 48000, name).cab));
}

test("BIG_RENAME: asked once a connection with kind 255; one request renames, a Room side's other side with it", async () => {
  const { fake, t, p } = await rig(renaming);
  const sides = [0, 1].map((i) => withSummary(ROOM_A.sides[i], ROOM_A_SUM[i])) as [Uint32Array, Uint32Array];
  await p.roomPut(4, "Old name", ...sides);
  await putCab(p, 3, "Old cab");
  await p.namPut(2, "Old amp", Uint32Array.from({ length: 1886 }, (_, i) => i));
  const before = [87, 86].map((k) => fake.big.nam[k].slice());
  const from = t.written.length;
  assert.equal(await p.probeRename(), true);
  const probe = t.written.slice(from).filter((r) => r[3] === 31);
  assert.equal(probe.length, 1);
  assert.deepEqual(Array.from(probe[0].subarray(4, 18)), [255, 0, ...Array(12).fill(0x20)], "kind 255, slot 0, 12 spaces");
  assert.equal(fake.renames, 0, "the question changed nothing");
  // the right side named: both renamed in one request, and no word of the records over the wire
  const from2 = t.written.length;
  assert.equal(await p.rename("nam", 86, "New name"), "request");
  const sent2 = t.written.slice(from2).map((r) => r[3]);
  assert.deepEqual(sent2, [31], "one request, no second question, no read, no write");
  assert.deepEqual(Array.from(t.written[t.written.length - 1].subarray(4, 18)), [1, 86, ..."New name    "].map((c) => (typeof c === "string" ? c.charCodeAt(0) : c)));
  const place = (await p.roomList())[4];
  assert.deepEqual([place.whole, place.name, place.names.join("|")], [true, "New name", "New name    |New name    "]);
  for (const [i, k] of [87, 86].entries()) {
    assert.deepEqual(fake.big.nam[k].subarray(16, 15896 + SUM_WORDS), before[i].subarray(16, 15896 + SUM_WORDS), "the body and the summary as they were");
    assert.equal((await p.bigList("nam", k, 1))[0].state, "room", "its check words right");
  }
  // cabinets and models the same way
  assert.equal(await p.rename("cab", 3, "New cab"), "request");
  assert.equal(await p.rename("nam", 2, "New amp"), "request");
  assert.deepEqual([(await p.bigList("cab", 3, 1))[0], (await p.bigList("nam", 2, 1))[0]], [{ state: "ok", name: "New cab     " }, { state: "ok", name: "New amp     " }]);
  // refused: an empty slot; a record it cannot read
  await assert.rejects(p.rename("cab", 9, "X"), (e: unknown) => e instanceof Refused && e.statusName === "empty");
  fake.big.cab[10].set([0xafc0cab1, 1, 1058, 0, 1, 2, 3]);
  await assert.rejects(p.rename("cab", 10, "X"), (e: unknown) => e instanceof Refused && e.statusName === "invalid");
});

test("rename without the request: the image before (bad_op), or a schema without it: the record rewritten", async () => {
  // the pedal's firmware has no request 31 (answers bad_op), the editor's schema names it
  const fake = new FakePedal(room1);
  const t = new VirtualTransport(fake);
  const p = new Pedal(t, renaming);
  fake.opts.schemaHash = renaming.hash;
  await p.connect();
  assert.equal(await p.probeRename(), false);
  await p.roomPut(4, "Old name", ...ROOM_A.sides);
  const from = t.written.length;
  assert.equal(await p.rename("nam", 87, "New name"), "rewrite");
  assert.equal(t.written.slice(from).filter((r) => r[3] === 31).length, 0, "asked once a connection");
  assert.equal((await p.roomList())[4].name, "New name");
  // a schema without it: not asked at all
  const q = await rig(room1);
  const from2 = q.t.written.length;
  assert.equal(await q.p.probeRename(), false);
  assert.equal(q.t.written.length, from2);
  await putCab(q.p, 1, "Cab");
  assert.equal(await q.p.rename("cab", 1, "Cab 2"), "rewrite");
  assert.equal((await q.p.bigList("cab", 1, 1))[0].name, "Cab 2       ");
});

test("after a rename: the cabinet read before is kept under its new name; a preset that names the old name plays its slot, marked missing", async () => {
  const fake = new FakePedal(renaming);
  const s = new Session(renaming);
  await s.connect(new VirtualTransport(fake));
  try {
    await until(() => !!s.getView().cabs, "listed");
    await new Promise((r) => setTimeout(r, 50)); // (the question: once, behind the lists)
    const p = (s as unknown as { pedal: Pedal }).pedal;
    await putCab(p, 3, "Old cab");
    const cab = renaming.param("cab.ir")!;
    s.setParam(cab.index, 3);
    await until(() => fake.values[cab.index] === 3, "slot 4 chosen");
    await s.storePreset(0, "Uses it");
    await s.refreshBank("cab");
    const body = await s.readCab(3, s.getView().cabs![3].name);
    assert.ok(body);
    assert.equal(s.renamesAtOnce, true);
    await s.renameBig("cab", 3, "New cab");
    assert.equal(s.getView().cabs![3].name, "New cab     ");
    const t = (p.t as VirtualTransport).written.length;
    assert.equal(await s.readCab(3, "New cab     "), body, "not read again");
    assert.equal((p.t as VirtualTransport).written.length, t);
    // the preset stored before names "Old cab": loaded, it plays slot 4 by its number, marked missing
    s.setParam(cab.index, 0);
    await until(() => fake.values[cab.index] === 0, "another slot chosen");
    await s.loadPreset(0);
    assert.equal(s.values[cab.index], 3);
    await until(() => s.getView().flags.has("cab_missing"), "cab_missing");
    assert.equal(s.getView().stored?.cab.trim(), "Old cab");
    // stored again: it names what plays
    await s.storePreset(0);
    await s.loadPreset(0);
    await until(() => !s.getView().flags.has("cab_missing"), "no longer missing");
    assert.equal(s.getView().stored?.cab.trim(), "New cab");
  } finally {
    await s.disconnect();
  }
});
