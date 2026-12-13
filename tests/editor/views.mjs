// The Views pane: it reads the four views (the fake pedal, as firmware 1.2,
// answers for three: the NAMplifire view stays unread); every slot type and
// target; Momentary on loop and rack slots; each change sends the whole view;
// a view that was not read can't be overwritten; a firmware without views.
import { LINK, MOMENTARY, REQUEST, request, session, viewWrite } from "./lib.mjs";

const t = await session("views");
const { check, checkBytes, pedal, ui, q } = t;

const typeOf = (slot) => `__ui.all(${ui.slot(slot)}, "[role=combobox]")[0]`;
// The target select: the second select of a slot, when its type has one.
const targetOf = (slot) => `__ui.all(${ui.slot(slot)}, "[role=combobox]")[1]`;
const momentaryOf = (slot) => `${ui.slot(slot)}.querySelector("[role=switch]")`;
const nameOf = (slot) => t.text(`${ui.slot(slot)}.querySelector("span.truncate")`);
const placeOf = (slot) => t.text(`${ui.slot(slot)}.querySelector("span.ml-auto")`);
const tabStatus = (view) => t.text(`${ui.tab(view)}.querySelector("span")`);
const slotCount = () => q(`__ui.all(document.querySelector("[role=tabpanel][data-state=active]"), "[role=group]").length`);
const viewRequests = [0, 1, 2, 3].map((view) => request(REQUEST.REQUEST_VIEW_STATE, view));

await t.run(async () => {
  await t.open();
  let mark = await pedal.count();
  await ui.pane("Views");
  await pedal.settle();

  // ---- reading -------------------------------------------------------------
  let sent = await pedal.since(mark);
  check("opening the pane asks for the four views", sent.length === 4, sent.length);
  viewRequests.forEach((want, view) => checkBytes(`the request for view ${view + 1}`, sent[view], want));
  check("View 1 is the pedal's default: all 8 set", (await tabStatus(0)) === "8 of 8 set", await tabStatus(0));
  check("Views 2 and 3 are empty", (await tabStatus(1)) === "empty" && (await tabStatus(2)) === "empty");
  check("a firmware with three views leaves the NAMplifire view unread", (await t.text(ui.tab(3))).startsWith("NAMplifire") && (await tabStatus(3)) === "not read", await t.text(ui.tab(3)));
  check("View 1 shows 8 footswitches", (await slotCount()) === 8);
  const shown = [];
  for (let slot = 1; slot <= 8; slot++) {
    shown.push(`${await t.text(typeOf(slot))}/${await t.text(targetOf(slot))}/${await nameOf(slot)}/${await placeOf(slot)}`);
  }
  check(
    "bank presets 1-4 above, loops L1-L4 below, with their names",
    shown.join("|") ===
      "Bank preset/Preset 1 (A)/Preset 1/any bank|Bank preset/Preset 2 (B)/Preset 2/any bank|Bank preset/Preset 3 (C)/Preset 3/any bank|Bank preset/Preset 4 (D)/Preset 4/any bank|Loop/L1.COMP/COMP/L1|Loop/L2.DRIVE/DRIVE/L2|Loop/L3.FUZZ/FUZZ/L3|Loop/L4.CHORUS/CHORUS/L4",
    shown
  );
  check("the note on the foot controls", await t.says("7 + 8 tapped: the next view of your flow. Held: build the flow (on the pedal). 5 + 6 tapped: the view before. Held: back to Presets. 1 + 2 and 2 + 3: bank or page down and up."));
  check("with the sentence on turning pairs off", await t.says("With pairs on, every footswitch except 4 acts after a short wait (in the Loops view only 5 to 8 do). Turn pairs off on the pedal (Menu, Device, Foot pairs) and they act at once."));
  check("no word of the old pairs: 6 + 7, the bottom row, switches 5 to 8 alone", !(await t.says("6 + 7")) && !(await t.says("bottom row")) && !(await t.says("footswitches 5 to 8 act")));
  check("nothing says a view is swapped, browsed or skipped", !(await q(`/swap|browse|skipped/i.test(document.body.innerText)`)));

  // ---- View 2: every type and target ---------------------------------------
  await t.click(ui.tab(1));
  check("View 2 shows 8 empty footswitches", (await slotCount()) === 8 && (await nameOf(1)) === "Empty");
  const slots = Array.from({ length: 8 }, () => [LINK.none, 0]);
  // One change in the page, and what must go out for it.
  const change = async (what, slot, bytes, act) => {
    mark = await pedal.count();
    await act();
    await pedal.settle();
    slots[slot - 1] = bytes;
    sent = await pedal.since(mark);
    const ok = sent.length === 1;
    check(`${what}: one message`, ok, sent.length);
    checkBytes(`${what}: the whole view`, sent.at(-1), viewWrite(1, slots));
  };
  const types = await t.offered(typeOf(1));
  check("the slot types", types.join() === "None,Loop,Rack preset,Preset,Bank preset,Function,NAM block,NAM preset,NAM function", types);

  // Loops
  await change("slot 1, Loop", 1, [LINK.loop, 0], () => t.pick(typeOf(1), "Loop"));
  const loops = await t.offered(targetOf(1));
  check("a Loop slot offers the nine loops", loops.join() === "L1.COMP,L2.DRIVE,L3.FUZZ,L4.CHORUS,L5.DELAY,L6.REVERB,L7,S1.CLEAN,S2.LEAD", loops);
  for (let loop = 1; loop < 9; loop++) {
    await change(`slot 1, loop ${loops[loop]}`, 1, [LINK.loop, loop], () => t.pick(targetOf(1), loops[loop]));
  }
  check("the tile names the loop and its place", (await nameOf(1)) === "LEAD" && (await placeOf(1)) === "S2", [await nameOf(1), await placeOf(1)]);

  // Rack presets
  await change("slot 2, Rack preset", 2, [LINK.rack, 0], () => t.pick(typeOf(2), "Rack preset"));
  check("a Rack preset slot offers the 128 rack presets", (await t.offered(targetOf(2))).length === 128);
  await change("slot 2, rack preset 12", 2, [LINK.rack, 12], () => t.pick(targetOf(2), "012 E.R012"));
  await change("slot 2, rack preset 127", 2, [LINK.rack, 127], () => t.pick(targetOf(2), "127 H.R127"));
  check("the tile names the rack preset and its number", (await nameOf(2)) === "R127" && (await placeOf(2)) === "127", [await nameOf(2), await placeOf(2)]);

  // Presets
  await change("slot 3, Preset", 3, [LINK.preset, 0], () => t.pick(typeOf(3), "Preset"));
  check("a Preset slot offers the 128 presets", (await t.offered(targetOf(3))).length === 128);
  await change("slot 3, preset 77", 3, [LINK.preset, 77], () => t.pick(targetOf(3), "F.N077"));
  await change("slot 3, preset 127", 3, [LINK.preset, 127], () => t.pick(targetOf(3), "H.N127"));
  check("the tile names the preset, its bank and its letter", (await nameOf(3)) === "N127" && (await placeOf(3)) === "B15 H", [await nameOf(3), await placeOf(3)]);

  // Bank presets 1-8
  await change("slot 4, Bank preset", 4, [LINK.bankPreset, 0], () => t.pick(typeOf(4), "Bank preset"));
  const bankPresets = await t.offered(targetOf(4));
  check("a Bank preset slot offers presets 1 to 8", bankPresets.join() === "Preset 1 (A),Preset 2 (B),Preset 3 (C),Preset 4 (D),Preset 5 (E),Preset 6 (F),Preset 7 (G),Preset 8 (H)", bankPresets);
  for (let preset = 1; preset < 8; preset++) {
    await change(`slot 4, bank preset ${preset + 1}`, 4, [LINK.bankPreset, preset], () => t.pick(targetOf(4), bankPresets[preset]));
  }

  // Functions
  await change("slot 5, Function", 5, [LINK.function, 0], () => t.pick(typeOf(5), "Function"));
  const functions = await t.offered(targetOf(5));
  check("a Function slot offers the five functions", functions.join() === "Bank down,Bank up,Next view,Tap tempo,Save", functions);
  for (let fn = 1; fn < 5; fn++) {
    await change(`slot 5, function ${functions[fn]}`, 5, [LINK.function, fn], () => t.pick(targetOf(5), functions[fn]));
  }
  check("the tile names the function", (await nameOf(5)) === "Save", await nameOf(5));
  const icon = (slot, name) => t.exists(`${ui.slot(slot)}.querySelector("svg.lucide-${name}")`);
  check(
    "each kind has its icon: loop, rack preset, preset, bank preset, Save",
    (await icon(1, "repeat")) && (await icon(2, "speaker")) && (await icon(3, "circle-dot")) && (await icon(4, "layers")) && (await icon(5, "database"))
  );
  check("the pane says what Save does", await t.says("hold the footswitch to save the loops into the active preset"));

  // Momentary
  check("Preset, Bank preset and Function slots have no Momentary", !(await t.exists(momentaryOf(3))) && !(await t.exists(momentaryOf(4))) && !(await t.exists(momentaryOf(5))));
  check("an empty slot has no Momentary and no target", !(await t.exists(momentaryOf(6))) && !(await t.exists(targetOf(6))));
  await change("slot 6, Loop", 6, [LINK.loop, 0], () => t.pick(typeOf(6), "Loop"));
  await change("slot 6, momentary: bit 6 of its type byte", 6, [LINK.loop | MOMENTARY, 0], () => t.click(momentaryOf(6)));
  await change("slot 6, its loop changed: still momentary", 6, [LINK.loop | MOMENTARY, 4], () => t.pick(targetOf(6), "L5.DELAY"));
  await change("slot 7, Rack preset", 7, [LINK.rack, 0], () => t.pick(typeOf(7), "Rack preset"));
  await change("slot 7, momentary", 7, [LINK.rack | MOMENTARY, 0], () => t.click(momentaryOf(7)));
  await change("slot 6, from Loop to Rack preset: still momentary, target 0", 6, [LINK.rack | MOMENTARY, 0], () => t.pick(typeOf(6), "Rack preset"));
  await change("slot 6, momentary off", 6, [LINK.rack, 0], () => t.click(momentaryOf(6)));
  await change("slot 7, to Preset: Momentary goes", 7, [LINK.preset, 0], () => t.pick(typeOf(7), "Preset"));
  await change("slot 7, back to Loop: not momentary", 7, [LINK.loop, 0], () => t.pick(typeOf(7), "Loop"));
  check("and its Momentary switch is off", (await q(`${momentaryOf(7)}.getAttribute("aria-checked")`)) === "false");

  // None
  await change("slot 8, Loop", 8, [LINK.loop, 0], () => t.pick(typeOf(8), "Loop"));
  await change("slot 8, None again", 8, [LINK.none, 0], () => t.pick(typeOf(8), "None"));
  check("it reads Empty", (await nameOf(8)) === "Empty");
  check("View 2 now has 7 of 8 set", (await tabStatus(1)) === "7 of 8 set", await tabStatus(1));

  const held = await pedal.store("views[1]");
  check(
    "the pedal holds View 2 as the page shows it",
    held.map((slot) => [slot.type | (slot.momentary ? MOMENTARY : 0), slot.target]).join() === slots.join(),
    held
  );
  check("Views 1 and 3 were never written", (await pedal.sent()).every((bytes) => bytes[2] !== REQUEST.SEND_VIEW_STATE || bytes[3] === 1));
  check("View 1 still reads 8 of 8, View 3 empty", (await tabStatus(0)) === "8 of 8 set" && (await tabStatus(2)) === "empty");

  // ---- the pedal's answer is what the page shows ---------------------------
  // A pedal that doesn't take a slot answers with it empty.
  await q(`__pedal.mangle = (bytes, type) => { if (type === 7) { bytes[4 + 2 * 7] = 0; bytes[5 + 2 * 7] = 0; } return bytes; }`);
  await t.pick(typeOf(8), "Function");
  await pedal.settle();
  check("a slot the pedal answers as empty shows as empty", (await nameOf(8)) === "Empty", await nameOf(8));
  await q(`__pedal.mangle = null`);

  // ---- the pane opened again reads again -----------------------------------
  await ui.pane("Control unit");
  await pedal.set(`__pedal.store.views[2][0] = { type: 2, momentary: 1, target: 99 }`);
  mark = await pedal.count();
  await ui.pane("Views");
  await pedal.settle();
  sent = await pedal.since(mark);
  check("the pane opened again asks for the four views again", sent.length === 4 && sent.every((bytes, view) => bytes.join() === viewRequests[view].join()), sent);
  check("and shows what the pedal has now", (await tabStatus(2)) === "1 of 8 set", await tabStatus(2));
  await t.click(ui.tab(2));
  check(
    "a momentary rack slot is read from the pedal",
    (await t.text(typeOf(1))) === "Rack preset" && (await t.text(targetOf(1))) === "099 D.R099" && (await q(`${momentaryOf(1)}.getAttribute("aria-checked")`)) === "true",
    [await t.text(typeOf(1)), await t.text(targetOf(1))]
  );

  // ---- a view that was not read can't be overwritten -----------------------
  await t.open({
    setup: (pedal) => {
      pedal.store.views[1][2] = { type: 1, momentary: 0, target: 5 };
      // Only View 1 is answered.
      pedal.mangle = (bytes, type) => (type === 7 && bytes[3] !== 0 ? null : bytes);
    },
  });
  await ui.pane("Views");
  await pedal.settle();
  check("only View 1 arrived: Views 2 and 3 read \"not read\"", (await tabStatus(0)) === "8 of 8 set" && (await tabStatus(1)) === "not read" && (await tabStatus(2)) === "not read", [await tabStatus(0), await tabStatus(1), await tabStatus(2)]);
  await t.click(ui.tab(1));
  check("a view that was not read has no slots to change", (await slotCount()) === 0 && (await t.says("Not read from the pedal yet")));
  await t.click(ui.tab(0));
  mark = await pedal.count();
  await t.pick(typeOf(8), "None");
  await pedal.settle();
  sent = await pedal.since(mark);
  check("a change to View 1 writes View 1 only", sent.length === 1 && sent[0][2] === REQUEST.SEND_VIEW_STATE && sent[0][3] === 0, sent);
  const untouched = await pedal.store("views[1]");
  check("the pedal's View 2 is as it was", untouched[2].type === 1 && untouched[2].target === 5 && untouched.filter((slot) => slot.type !== 0).length === 1, untouched);
  await q(`__pedal.mangle = null`);
  await t.click(ui.tab(1));
  mark = await pedal.count();
  await t.click(ui.button(`document.querySelector("[role=tabpanel][data-state=active]")`, "Read"));
  await pedal.settle();
  sent = await pedal.since(mark);
  check("Read asks for the four views", sent.length === 4 && sent.every((bytes, view) => bytes.join() === viewRequests[view].join()), sent);
  check("and View 2 shows", (await tabStatus(1)) === "1 of 8 set" && (await slotCount()) === 8 && (await t.text(targetOf(3))) === "L6.REVERB", await tabStatus(1));

  // ---- the pane opened before the pedal is there -----------------------------
  await t.open({ plug: false });
  await ui.pane("Views");
  await t.sleep(700);
  check("without a pedal the views read \"not read\" and nothing is sent", (await tabStatus(0)) === "not read" && (await pedal.count()) === 0);
  await q("__pedal.plug()");
  await t.until(`__pedal.sent.filter((bytes) => bytes[2] === 11).length >= 4`);
  await pedal.settle();
  check("when the pedal appears the pane reads the views", (await tabStatus(0)) === "8 of 8 set" && (await tabStatus(1)) === "empty", await tabStatus(0));
  await t.started();
  check("each view was asked once", (await pedal.sent()).filter((bytes) => bytes[2] === REQUEST.REQUEST_VIEW_STATE).length === 4);

  // ---- a firmware without views --------------------------------------------
  await t.open({
    setup: (pedal) => {
      pedal.config.firmware = "1.1";
    },
  });
  mark = await pedal.count();
  await ui.pane("Views");
  await t.sleep(600);
  sent = await pedal.since(mark);
  check("firmware 1.1 is asked for the four views", sent.length === 4, sent.length);
  check("it never answers: all three read \"not read\"", (await tabStatus(0)) === "not read" && (await tabStatus(1)) === "not read" && (await tabStatus(2)) === "not read");
  check("no slots, and the pane says why", (await slotCount()) === 0 && (await t.says("a firmware that has views")));
  for (const view of [1, 2]) {
    await t.click(ui.tab(view));
    check(`View ${view + 1} has no slots either`, (await slotCount()) === 0);
  }
  mark = await pedal.count();
  await t.click(ui.button(`document.querySelector("[role=tabpanel][data-state=active]")`, "Read"));
  await t.sleep(300);
  check("Read asks again, and nothing breaks", (await pedal.since(mark)).length === 4 && (await tabStatus(0)) === "not read");
  check("nothing was written", (await pedal.sent()).every((bytes) => bytes[2] !== REQUEST.SEND_VIEW_STATE));
});
