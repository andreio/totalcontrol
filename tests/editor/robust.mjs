// Robustness: types from a newer firmware are shown and written back
// unchanged; short or garbled answers are dropped and don't break the app.
import { REQUEST, RESPONSE, nameBytes, session } from "./lib.mjs";

const t = await session("robust");
const { check, checkBytes, pedal, ui, q } = t;

const J = JSON.stringify;
const m = ui.msg;
const link = ui.quickLink();
const typeOf = (slot) => `__ui.all(${ui.slot(slot)}, "[role=combobox]")[0]`;
const targetOf = (slot) => `__ui.all(${ui.slot(slot)}, "[role=combobox]")[1]`;
const nameIs = (name) => t.until(`__ui.input(null, "Short name:").value === ${J(name)}`);
const tabNames = () => q(`__ui.tabs().map(__ui.textOf).join()`);

// What the pedal holds of a preset, as the write that would put it there:
// what a Save must send when only the name was changed.
const writeOf = async (index, name) => {
  const preset = await pedal.store(`presets[${index}]`);
  const bank = await pedal.store(`bankNames[${Math.floor(index / 8)}]`);
  const held = await pedal.store(`links[${index}]`);
  return [
    0xf0,
    23,
    REQUEST.SEND_CONTROLLER_PRESET_STATE,
    index,
    ...bank,
    ...nameBytes(name),
    ...preset.slice(9),
    await pedal.store(`options[${index}]`),
    held.type | (held.momentary ? 0x40 : 0),
    held.target,
    0xf7,
  ];
};
const renameAndSave = async (what, index, name) => {
  const want = await writeOf(index, name);
  await t.type(ui.input(null, "Short name:"), name);
  const before = await pedal.count();
  await ui.save();
  checkBytes(what, (await pedal.since(before))[0], want);
};

await t.run(async () => {
  // ---- a newer firmware: types this editor doesn't know -----------------------
  await t.open({
    setup: (pedal) => {
      pedal.config.firmware = "newer";
      const message = (slot, ...bytes) =>
        pedal.store.presets[0].splice(18 + 17 * slot, 17, ...bytes, ...Array(17 - bytes.length).fill(0));
      message(0, 20, 12, 1, 2, 3, 4, 5, 6, 0, 1, 2, 3, 0, 1, 2, 3, 0); // type 20, action 12
      message(1, 3, 1, 0, 0, 0, 0, 0, 0, 3, 1, 2, 0, 0, 0, 0, 0, 3); // Loops with Toggle
      message(2, 12, 1, 9, 0, 1, 0, 2); // TAE, function 9
      message(3, 13, 1, 0, 0, 0, 0, 7); // View 7
      message(4, 4, 1, 0, 0, 0, 0, 1, 50); // Rack, the option an old editor left
      message(5, 2, 30, 5, 0, 6, 2); // CC, action 30
      message(6, 8, 1, 0, 0, 3, 0, 5); // Bank, option 5
      message(7, 1, 1, 0, 9, 0, 20); // PC, channel 21
      pedal.store.links[0] = { type: 10, momentary: 0, target: 99 };
      pedal.store.links[1] = { type: 10, momentary: 1, target: 99 };
      pedal.store.links[2] = { type: 1, momentary: 0, target: 20 };
      pedal.store.views[0][0] = { type: 9, momentary: 0, target: 3 };
      pedal.store.views[0][1] = { type: 5, momentary: 0, target: 7 };
      pedal.store.views[0][2] = { type: 9, momentary: 1, target: 3 };
      pedal.store.views[0][3] = { type: 1, momentary: 0, target: 20 };
      // Memory nobody wrote: every byte of a message as high as SysEx
      // carries, under each type in turn (presets 4 and 5), and a preset of
      // nothing else (preset 6).
      const wild = (index, types) => {
        pedal.store.presets[index].fill(127, 18);
        types.forEach((type, slot) => (pedal.store.presets[index][18 + 17 * slot] = type));
        pedal.store.links[index] = { type: 63, momentary: 1, target: 127 };
      };
      wild(4, [1, 2, 3, 4, 5, 6, 7, 8]);
      wild(5, [9, 10, 11, 12, 13, 0, 14, 127]);
      pedal.store.presets[6].fill(127);
      pedal.store.options[6] = 1;
      pedal.store.views[1] = Array.from({ length: 8 }, () => ({ type: 63, momentary: 1, target: 127 }));
      pedal.store.views[2] = [1, 2, 3, 4, 5, 6, 7, 8].map((type) => ({ type, momentary: 0, target: 127 }));
    },
  });
  check("a preset with unknown types shows", (await tabNames()).startsWith("N000,N001,N002,N003,N004,N005,") && (await t.value(ui.input(null, "Short name:"))) === "N000", await tabNames());
  check("an unknown message type reads \"Type 20\"", (await t.text(ui.select(m(1), "Type:"))) === "Type 20", await t.text(ui.select(m(1), "Type:")));
  check("an unknown action reads \"Action 12\"", (await t.text(ui.select(m(1), "Action:"))) === "Action 12", await t.text(ui.select(m(1), "Action:")));
  check("and \"Action 30\" on a CC message", (await t.text(ui.select(m(6), "Action:"))) === "Action 30" && (await t.text(ui.select(m(6), "CC Number:"))) === "5");
  check("a loop set to Toggle shows as Toggle, beside Keep, On, Off", (await ui.chosen(m(2), "COMP")) === "Toggle" && (await q(`__ui.all(${ui.group(m(2), "COMP")}, "button").map(__ui.textOf).join()`)) === "Keep,On,Off,Toggle");
  check("a Rack message with the old option 1 reads Apply", (await ui.chosen(m(5), "Apply or toggle")) === "Apply" && (await t.text(ui.select(m(5), "Rack preset:"))) === "050 C.R050");
  check("an unknown link type reads \"Type 10\"", await q(`__ui.textOf(${link}).includes("Type 10")`), await t.text(link));
  check("with no link choice lit", (await ui.chosen(link, "Quick link")) === null);
  check("the unknown action can be chosen away from, and is still offered", (await t.offered(ui.select(m(1), "Action:"))).includes("Action 12"));
  await renameAndSave("only the name changed: every unknown byte goes back as it came", 0, "RENAMED");
  check("the pedal answered: Saved", await t.says("Saved"));

  await t.click(ui.tab(1));
  await nameIs("N001");
  check("an unknown momentary link type reads \"Type 10\"", await q(`__ui.textOf(${link}).includes("Type 10")`));
  await renameAndSave("an unknown link type keeps its bit 6 when written back", 1, "RENAMED1");

  await t.click(ui.tab(2));
  await nameIs("N002");
  check("a link to a loop this editor doesn't have shows as a Loop link", (await ui.chosen(link, "Quick link")) === "Loop");
  await renameAndSave("a link target this editor doesn't know goes back as it came", 2, "RENAMED2");

  // Memory nobody wrote.
  for (const [index, name] of [[4, "N004"], [5, "N005"]]) {
    await t.click(ui.tab(index));
    await nameIs(name);
    const errors = await t.takeErrors();
    check(`preset ${index}, every field at 127 under each type: the page stands`, (await q("__ui.tabs().length")) === 8 && (await t.exists(m(8))) && errors.length === 0, errors[0]?.slice(0, 200));
    await renameAndSave(`preset ${index}: written back as it came`, index, `WILD ${index}`);
  }
  await t.click(ui.tab(6));
  await t.until(`__ui.input(null, "Short name:").value.length >= 8 && __ui.tab(6).dataset.state === "active"`);
  let wildErrors = await t.takeErrors();
  check("a preset of nothing but 127s: the page stands", (await q("__ui.tabs().length")) === 8 && (await t.text(ui.select(m(1), "Type:"))) === "Type 127" && (await t.text(ui.select(m(1), "Action:"))) === "Action 127" && wildErrors.length === 0, wildErrors[0]?.slice(0, 200));
  const wildWrite = await writeOf(6, "WILD 6");
  await t.type(ui.input(null, "Short name:"), "WILD 6");
  const wildMark = await pedal.count();
  await ui.save();
  const wildSent = (await pedal.since(wildMark))[0];
  checkBytes("its messages, options and link go back as they came", wildSent?.slice(31), wildWrite.slice(31));

  await ui.pane("Views");
  await pedal.settle();
  for (const tab of [1, 2]) {
    await t.click(ui.tab(tab));
    wildErrors = await t.takeErrors();
    check(`View ${tab + 1} with slots nobody wrote: the page stands`, (await q(`__ui.all(document.querySelector("[role=tabpanel][data-state=active]"), "[role=group]").length`)) === 8 && wildErrors.length === 0, wildErrors[0]?.slice(0, 200));
  }
  await t.click(ui.tab(0));
  check("an unknown slot type reads \"Type 9\"", (await t.text(typeOf(1))) === "Type 9", await t.text(typeOf(1)));
  check("an unknown function reads \"Function 7\"", (await t.text(typeOf(2))) === "Function" && (await t.text(targetOf(2))) === "Function 7", await t.text(targetOf(2)));
  const view = (await pedal.store("views[0]")).map((slot) => [slot.type | (slot.momentary ? 0x40 : 0), slot.target]);
  const mark = await pedal.count();
  await t.pick(typeOf(8), "None");
  await pedal.settle();
  view[7] = [0, 0];
  checkBytes("another slot changed: the unknown slots go back as they came", (await pedal.since(mark))[0], [0xf0, 23, REQUEST.SEND_VIEW_STATE, 0, ...view.flat(), 0xf7]);

  // ---- short and garbled answers ----------------------------------------------
  // The page with an edit that is not saved: an answer that is taken for a
  // preset would replace it.
  const fresh = async () => {
    await t.open();
    await ui.pane("Views");
    await pedal.settle();
    await ui.pane("Control unit");
    await t.type(ui.input(null, "Short name:"), "EDITED");
  };
  await fresh();
  const stands = () =>
    q(`__ui.tabs().length === 8 && __ui.tabs().map(__ui.textOf).join() === "N000,N001,N002,N003,N004,N005,N006,N007" && __ui.input(null, "Short name:")?.value === "EDITED" && __ui.input(null, "Bank name:")?.value === "BANK 0" && __ui.says("Unsaved changes")`);
  check("before any of it the page stands, with an unsaved edit", await stands());
  // Bytes from the pedal that must change nothing.
  const garbled = async (what, ...messages) => {
    for (const bytes of messages) {
      await q(`__pedal.inject(${J(bytes)})`);
    }
    await t.sleep(150);
    const errors = await t.takeErrors();
    const alive = await stands();
    check(`${what}: dropped`, alive && errors.length === 0, errors[0]?.slice(0, 160) ?? "the page shows something else");
    if (!alive) {
      // The next check starts from a page that stands.
      await fresh();
    }
  };
  const answers = await q("__pedal.answers");
  const full = (type) => answers.find((bytes) => bytes[2] === type);
  const cut = (type, length) => [...full(type).slice(0, 3 + length), 0xf7];
  const other = [...full(RESPONSE.RECEIVE_CONTROLLER_PRESET_STATE)];
  other.splice(13, 9, ...nameBytes("OTHER"));

  await garbled("a preset of 2 bytes", [0xf0, 23, RESPONSE.RECEIVE_CONTROLLER_PRESET_STATE, 5, 65, 0xf7]);
  await garbled("a preset cut in its messages (100 bytes)", cut(RESPONSE.RECEIVE_CONTROLLER_PRESET_STATE, 100));
  await garbled("a preset one byte short (163 bytes)", cut(RESPONSE.RECEIVE_CONTROLLER_PRESET_STATE, 163));
  await garbled("preset ids of 3 bytes", [0xf0, 23, RESPONSE.RECEIVE_CONTROLLER_PRESET_IDS, 0, 88, 0, 0xf7]);
  await garbled("preset ids cut at half", cut(RESPONSE.RECEIVE_CONTROLLER_PRESET_IDS, 1200));
  await garbled("a preset from another device", [0xf0, 22, ...other.slice(2)]);
  await garbled("a Control Change, a Note On and a Program Change on the same port", [0xb0, 23, 0], [0x90, 23, 2], [0xb0, 23, 4], [0xc0, 23], [0xb0, 23, 1]);
  await garbled("the MIDI clock and active sensing", [0xf8], [0xfe]);
  await garbled("an answer this editor doesn't know", [0xf0, 23, 99, 1, 2, 3, 0xf7], [0xf0, 23, 6, 4, 0xf7], [0xf0, 23, RESPONSE.PONG, 0xf7]);
  await garbled("nothing at all", [], [0xf0], [0xf0, 0xf7], [0xf0, 23, 0xf7]);
  await garbled("a view of 3 bytes, and a view 9", [0xf0, 23, RESPONSE.RECEIVE_VIEW_STATE, 0, 1, 2, 0xf7], [0xf0, 23, RESPONSE.RECEIVE_VIEW_STATE, 9, ...Array(16).fill(1), 0xf7]);
  await garbled(
    "a rack preset, rack ids and loop names cut short",
    [0xf0, 23, RESPONSE.RECEIVE_RACK_PRESET_STATE, 3, 65, 0xf7],
    cut(RESPONSE.RECEIVE_RACK_PRESET_STATE, 27),
    [0xf0, 23, RESPONSE.RECEIVE_RACK_PRESET_IDS, 1, 0xf7],
    cut(RESPONSE.RECEIVE_RACK_PRESET_IDS, 500),
    [0xf0, 23, RESPONSE.RECEIVE_RACK_LOOP_NAMES, 65, 0, 0xf7],
    cut(RESPONSE.RECEIVE_RACK_LOOP_NAMES, 80)
  );
  await ui.pane("Rack unit");
  check(
    "the Rack pane shows what it showed: rack preset 0, its loops by name",
    (await t.value(ui.input(null, "Name:"))) === "R000" &&
      (await t.value(ui.input(null, "Bank name:"))) === "RB 0" &&
      (await t.text(ui.select(null, "Presets:"))) === "000 A.R000" &&
      (await q(`__ui.all(null, "[role=group]").map((group) => group.getAttribute("aria-label") + ":" + __ui.textOf(group.querySelector("button[aria-pressed=true]"))).join()`)) ===
        "COMP:Off,DRIVE:Off,FUZZ:Off,CHORUS:Off,DELAY:Off,REVERB:Off,L7:Off,CLEAN:Off,LEAD:Off",
    [await t.value(ui.input(null, "Name:")), await t.text(ui.select(null, "Presets:"))]
  );
  check("the rack preset is not marked as edited", !(await t.says("Unsaved changes")));
  await ui.pane("Views");
  await pedal.settle();
  check("the Views pane shows the views", (await t.text(`${ui.tab(0)}.querySelector("span")`)) === "8 of 8 set" && (await t.text(typeOf(5))) === "Loop");
  check("no errors came with any of it", (await t.takeErrors()).length === 0);

  // ---- a longer answer: a newer firmware may add bytes ------------------------
  await ui.pane("Control unit");
  check("the unsaved edit is still there", await stands());
  const longer = [...full(RESPONSE.RECEIVE_CONTROLLER_PRESET_STATE)];
  longer.splice(13, 9, ...nameBytes("LONGER"));
  longer.splice(-1, 0, 1, 2, 3, 4);
  await q(`__pedal.inject(${J(longer)})`);
  await nameIs("LONGER");
  check("a preset with bytes after its link is read", (await ui.chosen(link, "Quick link")) === "None" && (await t.text(ui.select(m(1), "Type:"))) === "None");

  // ---- and the editor still works ---------------------------------------------
  await t.type(ui.input(null, "Short name:"), "STILL OK");
  const before = await pedal.count();
  await ui.save();
  check("after all that a preset can be saved", (await pedal.since(before)).length === 1 && (await t.says("Saved")) && (await pedal.name("presets[0].slice(0, 9)")) === "STILL OK");
});
