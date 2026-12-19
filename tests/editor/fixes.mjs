// The fixes of the review round (CONTRACT-LINKS.md, 11.4): names outside
// ASCII, Bank up and down, Copy / Paste / Clear, the unsaved mark and the
// question before leaving, "Saved" and "no answer", Reload, a new message's
// action, the numbers of the rack presets.
import { ACTION, LINK, LOOP, MOMENTARY, REQUEST, TYPE, loopNamesWrite, presetWrite, rackWrite, request, session } from "./lib.mjs";

const t = await session("fixes");
const { check, checkBytes, pedal, ui, q } = t;

const m = ui.msg;
const QUESTION = "This preset has unsaved changes. Discard them?";
const status = () => q(`__ui.button(null, "Save").parentElement.querySelector("span")?.textContent ?? ""`);
const nameIs = (name) => t.until(`__ui.input(null, "Short name:").value === ${JSON.stringify(name)}`);
const shownName = () => t.value(ui.input(null, "Short name:"));
const activeTab = () => q(`__ui.tabs().findIndex((tab) => tab.dataset.state === "active")`);
const dots = () => q(`__ui.tabs().map((tab) => (tab.querySelector('[title="Unsaved changes"]') ? 1 : 0)).join("")`);
const disabled = (expr) => q(`${expr}.disabled`);
// What leaving the page would do: the browser asks when the event is refused.
const pageWouldAsk = () => q(`!window.dispatchEvent(new Event("beforeunload", { cancelable: true }))`);
const saved = async () => {
  const before = await pedal.count();
  await ui.save();
  return (await pedal.since(before))[0];
};

await t.run(async () => {
  await t.open();

  // ---- a name outside ASCII -------------------------------------------------
  await t.type(ui.input(null, "Short name:"), "Café ăb");
  await t.type(ui.input(null, "Bank name:"), "Zoë 🎸");
  await t.click(`__ui.all(${ui.group(null, "Press again")}, "button")[1]`);
  await t.type(ui.input(null, "Name when on:"), "naïve~");
  let sent = await saved();
  checkBytes('"Café ăb", "Zoë 🎸", "naïve~" are sent with "?" for what the pedal can\'t show', sent, presetWrite({ index: 0, bank: "Zo? ?", name: "Caf? ?b", toggle: "na?ve~", options: 1 }));
  check("the browser took the message", (await q("__pedal.refused.length")) === 0, await q("__pedal.refused"));
  check('the save goes through: "Saved"', (await status()) === "Saved", await status());
  check("the tab shows the name as the pedal has it", (await t.text(ui.tab(0))) === "Caf? ?b", await t.text(ui.tab(0)));
  await ui.pane("Rack unit");
  await t.type(ui.input(null, "Name:"), "Crème");
  let mark = await pedal.count();
  await t.click(ui.button(null, "Save preset"));
  await pedal.settle();
  checkBytes('a rack preset named "Crème" is sent as "Cr?me"', (await pedal.since(mark))[0], rackWrite({ index: 0, bank: "RB 0", name: "Cr?me", loops: Array(9).fill(LOOP.off) }));
  check('and "Saved" shows', await t.says("Saved"));
  await t.click(ui.button(null, "Edit loop names"));
  await t.type(ui.input(null, "Loop 2"), "Überdrv");
  mark = await pedal.count();
  await t.click(ui.button(null, "Save names"));
  await pedal.settle();
  checkBytes('a loop named "Überdrv" is sent as "?berdrv"', (await pedal.since(mark))[0], loopNamesWrite(["COMP", "?berdrv", "FUZZ", "CHORUS", "DELAY", "REVERB", "", "CLEAN", "LEAD"]));
  check("nothing was refused by the browser", (await q("__pedal.refused.length")) === 0);

  // ---- Bank up and down ------------------------------------------------------
  await t.open();
  await t.click(ui.tab(3));
  await nameIs("N003");
  mark = await pedal.count();
  await t.click(ui.button(null, "Bank up"));
  await nameIs("N011");
  checkBytes("Bank up from preset 3 asks for preset 11: 8 further", (await pedal.since(mark))[0], request(REQUEST.REQUEST_CONTROLLER_PRESET_STATE, 11));
  check("the same footswitch of the next bank shows", (await activeTab()) === 3 && (await t.text(ui.tab(3))) === "N011" && (await t.text(ui.select(null, "Presets:"))) === "D.N011", [await activeTab(), await t.text(ui.tab(3))]);
  check("with its bank's name", (await t.value(ui.input(null, "Bank name:"))) === "BANK 1");
  await t.click(ui.button(null, "Bank up"));
  await nameIs("N019");
  await t.click(ui.button(null, "Bank down"));
  await nameIs("N011");
  await t.click(ui.button(null, "Bank down"));
  await nameIs("N003");
  sent = await pedal.since(mark);
  check("up, up, down, down: presets 11, 19, 11, 3", sent.map((bytes) => bytes[3]).join() === "11,19,11,3", sent.map((bytes) => bytes[3]));
  mark = await pedal.count();
  await t.click(ui.button(null, "Bank down"));
  await t.sleep(200);
  check("Bank down in bank 0 does nothing", (await pedal.since(mark)).length === 0 && (await shownName()) === "N003");
  await t.pick(ui.select(null, "Presets:"), "H.N127");
  await nameIs("N127");
  mark = await pedal.count();
  await t.click(ui.button(null, "Bank up"));
  await t.sleep(200);
  check("Bank up in bank 15 does nothing", (await pedal.since(mark)).length === 0 && (await shownName()) === "N127");
  await t.click(ui.button(null, "Bank down"));
  await nameIs("N119");
  check("Bank down from preset 127 shows preset 119", (await pedal.since(mark))[0]?.[3] === 119 && (await activeTab()) === 7);

  // ---- a new message's action ------------------------------------------------
  await t.open();
  check("an empty message has no action", (await t.text(ui.select(m(1), "Action:"))) === "None");
  await ui.setType(1, "Control Change");
  check("choosing its type gives it Press", (await t.text(ui.select(m(1), "Action:"))) === "Press", await t.text(ui.select(m(1), "Action:")));
  await ui.setAction(2, "Release");
  await ui.setType(2, "Program Change");
  check("a message that has an action keeps it", (await t.text(ui.select(m(2), "Action:"))) === "Release");
  await ui.setType(2, "Note");
  check("also when its type changes again", (await t.text(ui.select(m(2), "Action:"))) === "Release");

  // ---- Copy, Paste and Clear on a message -------------------------------------
  check("Paste is off until something was copied", (await disabled(ui.button(m(1), "Paste"))) && (await disabled(ui.button(m(8), "Paste"))));
  await t.pick(ui.select(m(1), "CC Number:"), "20");
  await t.slide(ui.slider(m(1), "CC Value:"), "30");
  await t.pick(ui.select(m(1), "MIDI Channel:"), "5");
  await ui.setAction(1, "Long Press");
  await t.click(ui.button(m(1), "Copy"));
  check("after Copy every message can Paste", !(await disabled(ui.button(m(3), "Paste"))) && !(await disabled(ui.button(m(8), "Paste"))));
  await t.click(ui.button(m(3), "Paste"));
  check(
    "Paste shows the copied message",
    (await t.text(ui.select(m(3), "Action:"))) === "Long Press" &&
      (await t.text(ui.select(m(3), "Type:"))) === "Control Change" &&
      (await t.text(ui.select(m(3), "CC Number:"))) === "20" &&
      (await t.reads(ui.slider(m(3), "CC Value:"))) === "30" &&
      (await t.text(ui.select(m(3), "MIDI Channel:"))) === "5"
  );
  await t.click(ui.button(m(1), "Clear"));
  check("Clear empties a message", (await t.text(ui.select(m(1), "Action:"))) === "None" && (await t.text(ui.select(m(1), "Type:"))) === "None" && !(await t.exists(ui.select(m(1), "CC Number:"))));
  // A copy is a copy: changing the pasted message changes neither the
  // copied one nor the next paste.
  await ui.setType(4, "Loops");
  await t.click(ui.choice(m(4), "COMP", "On"));
  await t.click(ui.button(m(4), "Copy"));
  await t.click(ui.button(m(5), "Paste"));
  await t.click(ui.choice(m(5), "COMP", "Off"));
  await t.click(ui.choice(m(5), "DRIVE", "On"));
  await t.click(ui.button(m(6), "Paste"));
  await t.click(ui.button(m(4), "Clear"));
  await t.click(ui.button(m(7), "Paste"));
  const copied = { type: TYPE.cc, action: ACTION.longPress, ccNumber: 20, ccValue: 30, midiChannel: 4 };
  const loopsOn = { type: TYPE.loops, action: ACTION.press, loops: [LOOP.on, 0, 0, 0, 0, 0, 0, 0, 0] };
  sent = await saved();
  checkBytes(
    "Copy, Paste, Clear: what is saved",
    sent,
    presetWrite({
      index: 0,
      bank: "BANK 0",
      name: "N000",
      messages: [
        {},
        { type: TYPE.note, action: ACTION.release, ccValue: 100 },
        copied,
        {},
        { type: TYPE.loops, action: ACTION.press, loops: [LOOP.off, LOOP.on, 0, 0, 0, 0, 0, 0, 0] },
        loopsOn,
        loopsOn,
        {},
      ],
    })
  );

  // ---- Copy and Paste of a preset ---------------------------------------------
  check("Paste preset is off until a preset was copied", await disabled(ui.button(null, "Paste preset")));
  await t.type(ui.input(null, "Short name:"), "SOLO");
  await t.click(`__ui.all(${ui.group(null, "Press again")}, "button")[1]`);
  await t.type(ui.input(null, "Name when on:"), "SOLO ON");
  await t.click(ui.choice(ui.quickLink(), "Quick link", "Rack preset"));
  await t.pick(`${ui.quickLink()}.querySelector("[role=combobox]")`, "033 B.R033");
  await t.click(`${ui.quickLink()}.querySelector("[role=switch]")`);
  await saved();
  await t.click(ui.button(null, "Copy preset"));
  check("after Copy preset, Paste preset is on", !(await disabled(ui.button(null, "Paste preset"))));
  await t.pick(ui.select(null, "Presets:"), "C.N010");
  await nameIs("N010");
  check("the copy outlives a change of preset", !(await disabled(ui.button(null, "Paste preset"))));
  await t.click(ui.button(null, "Paste preset"));
  check("Paste preset shows the copied name, in the bank it is pasted into", (await shownName()) === "SOLO" && (await t.value(ui.input(null, "Bank name:"))) === "BANK 1", [await shownName(), await t.value(ui.input(null, "Bank name:"))]);
  check("and marks the preset unsaved", (await status()) === "Unsaved changes" && (await dots()) === "00100000", [await status(), await dots()]);
  check("nothing went to the pedal yet", (await pedal.last(REQUEST.SEND_CONTROLLER_PRESET_STATE))[3] === 0);
  sent = await saved();
  checkBytes(
    "Paste preset, then Save: all of the preset but its place and its bank's name",
    sent,
    presetWrite({
      index: 10,
      bank: "BANK 1",
      name: "SOLO",
      toggle: "SOLO ON",
      options: 1,
      linkType: LINK.rack | MOMENTARY,
      linkTarget: 33,
      messages: [
        {},
        { type: TYPE.note, action: ACTION.release, ccValue: 100 },
        copied,
        {},
        { type: TYPE.loops, action: ACTION.press, loops: [LOOP.off, LOOP.on, 0, 0, 0, 0, 0, 0, 0] },
        loopsOn,
        loopsOn,
        {},
      ],
    })
  );
  check("the pedal has it in preset 10", (await pedal.name("presets[10].slice(0, 9)")) === "SOLO" && (await pedal.store("links[10]")).target === 33);
  check("the copied preset on the pedal is as it was", (await pedal.name("presets[0].slice(0, 9)")) === "SOLO" && (await pedal.name("bankNames[0]")) === "BANK 0");

  // ---- the unsaved mark, and the question before leaving ----------------------
  await t.open();
  await pedal.confirms();
  check("a preset as the pedal has it: no mark", (await dots()) === "00000000" && (await status()) === "" && !(await pageWouldAsk()));
  await t.type(ui.input(null, "Short name:"), "EDIT");
  check("an edit: a dot on its tab and \"Unsaved changes\"", (await dots()) === "10000000" && (await status()) === "Unsaved changes", [await dots(), await status()]);
  check("closing the page would ask", await pageWouldAsk());
  await t.type(ui.input(null, "Short name:"), "N000");
  check("the edit taken back: the mark goes", (await dots()) === "00000000" && (await status()) === "" && !(await pageWouldAsk()), [await dots(), await status()]);
  await ui.setType(8, "Delay");
  check("a message edit marks it too", (await dots()) === "10000000");

  await pedal.answerConfirm(false);
  mark = await pedal.count();
  const leave = async (what, act) => {
    await act();
    await t.sleep(150);
    const asked = await pedal.confirms();
    check(`${what} with unsaved edits: the question`, asked.length === 1 && asked[0] === QUESTION, asked);
    check(`${what}, answered no: the pedal is not asked and the edit stays`, (await pedal.since(mark)).length === 0 && (await t.text(ui.select(m(8), "Type:"))) === "Delay" && (await activeTab()) === 0);
  };
  await leave("another footswitch tab", () => t.click(ui.tab(2)));
  await leave("the preset select", () => t.pick(ui.select(null, "Presets:"), "D.N011"));
  await leave("Bank up", () => t.click(ui.button(null, "Bank up")));
  await leave("Reload", () => t.click(ui.button(null, "Reload")));
  // Another pane keeps the preset: nothing to ask.
  await ui.pane("Rack unit");
  await ui.pane("Control unit");
  check("the Rack pane and back: no question, the edit is still there", (await pedal.confirms()).length === 0 && (await t.text(ui.select(m(8), "Type:"))) === "Delay" && (await dots()) === "10000000");

  await pedal.answerConfirm(true);
  await t.click(ui.tab(2));
  await nameIs("N002");
  check("answered yes: the other preset is read", (await pedal.confirms()).length === 1 && (await pedal.since(mark))[0]?.[3] === 2 && (await activeTab()) === 2);
  check("and it has no mark", (await dots()) === "00000000" && (await status()) === "");
  await t.click(ui.tab(0));
  await nameIs("N000");
  check("a preset without edits is left without a question", (await pedal.confirms()).length === 0);
  check("the dropped edit is gone", (await t.text(ui.select(m(8), "Type:"))) === "None");

  // ---- the hint of a preset that leaves the loops alone ------------------------
  // As isUtilityPreset in the firmware's presets.cpp decides it.
  const leavesLoops = "this preset leaves the loops alone and doesn't become the active preset";
  check("a Scene with no messages is a scene, with all loops off: no hint", !(await t.says(leavesLoops)) && !(await t.says("No messages")));
  await ui.setAction(1, "Press");
  check("a message with an action and no type is still no message: no hint", !(await t.says(leavesLoops)));
  await ui.setAction(1, "Tap Tempo");
  check("a Tap message alone: the hint, and it names Tap Tempo", await t.says(`Only View, Bank, Preset, Delay or Tap Tempo messages: ${leavesLoops}`));
  await ui.setAction(1, "None");
  check("the Tap taken back: no hint", !(await t.says(leavesLoops)));
  for (const type of ["Delay", "Bank", "Preset", "View"]) {
    await ui.setType(2, type);
    check(`a ${type} message alone: the hint`, await t.says(leavesLoops));
  }
  await ui.setAction(2, "None");
  check("a View message whose action is None still counts: the hint", await t.says(leavesLoops));
  await ui.setAction(1, "Tap Tempo");
  await ui.setType(2, "Delay");
  await ui.setType(3, "Bank");
  await ui.setType(4, "Preset");
  await ui.setType(5, "View");
  check("with Tap, Delay, Bank, Preset and View messages: the hint stays", await t.says(`Only View, Bank, Preset, Delay or Tap Tempo messages: ${leavesLoops}`));
  await ui.setType(6, "Control Change");
  check("a CC message on Press: the hint goes", !(await t.says(leavesLoops)));
  await ui.setAction(6, "Tap Tempo");
  check("the same CC message as a Tap: the hint is back, whatever its type", await t.says(leavesLoops));
  await ui.setAction(6, "Release");
  check("on Release it counts again: the hint goes", !(await t.says(leavesLoops)));
  await t.click(ui.button(m(6), "Clear"));
  check("cleared: the hint is back", await t.says(leavesLoops));
  for (const type of ["Program Change", "Note", "Start / Stop", "Loops", "Rack Preset", "PC Scroll", "CC Scroll", "BOSS TAE"]) {
    await ui.setType(6, type);
    check(`a ${type} message: no hint`, !(await t.says(leavesLoops)));
  }
  await t.click(ui.button(m(6), "Clear"));
  await t.click(`__ui.all(${ui.group(null, "Press again")}, "button")[1]`);
  check("an On/Off preset: no hint", !(await t.says(leavesLoops)));
  await t.click(`__ui.all(${ui.group(null, "Press again")}, "button")[0]`);
  await t.click(ui.choice(ui.quickLink(), "Quick link", "Loop"));
  check("a linked preset: no hint", !(await t.says(leavesLoops)));
  await t.click(ui.choice(ui.quickLink(), "Quick link", "None"));
  check("a Scene without a link again: the hint", await t.says(leavesLoops));
  await t.click(ui.button(null, "Reload"));
  await nameIs("N000");
  await pedal.confirms();
  await t.sleep(700);

  // ---- "Saved", and no answer ---------------------------------------------------
  await t.type(ui.input(null, "Short name:"), "TIMING");
  await q("__pedal.config.delay = 400");
  await t.click(ui.button(null, "Save"));
  check('until the pedal answers: "Saving..."', (await status()) === "Saving...", await status());
  await t.until(`__ui.says("Saved")`, 3000);
  check('with the pedal\'s answer: "Saved", and the mark goes', (await status()) === "Saved" && (await dots()) === "00000000", [await status(), await dots()]);
  await q("__pedal.config.delay = 5");
  await t.type(ui.input(null, "Short name:"), "TIMING 2");
  check('a new edit: "Unsaved changes" again', (await status()) === "Unsaved changes");
  await q("__pedal.config.answers = false");
  const started = Date.now();
  await t.click(ui.button(null, "Save"));
  await t.sleep(2400);
  check("2.5 s without an answer: still \"Saving...\"", (await status()) === "Saving...", await status());
  await t.until(`__ui.says("No answer from the pedal: not saved")`, 3000);
  const waited = Date.now() - started;
  check("after 3 s: \"No answer from the pedal: not saved\"", waited > 2900 && waited < 4000, waited);
  check("the preset keeps its mark", (await dots()) === "10000000" && (await pageWouldAsk()));
  await q("__pedal.config.answers = true");
  await ui.save();
  check('saved again with the pedal answering: "Saved"', (await status()) === "Saved" && (await dots()) === "00000000", await status());
  // Edits made while the pedal was asked are not confirmed by its answer.
  await q("__pedal.config.delay = 400");
  await t.type(ui.input(null, "Short name:"), "FIRST");
  await t.click(ui.button(null, "Save"));
  await t.type(ui.input(null, "Short name:"), "SECOND");
  await t.sleep(700);
  check("an edit made before the answer came stays unsaved", (await status()) === "Unsaved changes" && (await dots()) === "10000000" && (await pedal.name("presets[0].slice(0, 9)")) === "FIRST", await status());
  await q("__pedal.config.delay = 5");

  // ---- Reload -------------------------------------------------------------------
  mark = await pedal.count();
  await t.click(ui.button(null, "Reload"));
  await nameIs("FIRST");
  checkBytes("Reload asks for the shown preset", (await pedal.since(mark))[0], request(REQUEST.REQUEST_CONTROLLER_PRESET_STATE, 0));
  check("it shows the preset as the pedal has it, without a mark", (await dots()) === "00000000" && (await status()) === "", [await dots(), await status()]);
  await pedal.confirms();
  await t.sleep(700);
  checkBytes("and then for the names of all presets", (await pedal.since(mark))[1], request(REQUEST.REQUEST_CONTROLLER_PRESET_IDS));
  check("two requests, no more", (await pedal.since(mark)).length === 2, (await pedal.since(mark)).length);
  // Changed on the pedal itself meanwhile.
  await pedal.set(`__pedal.store.presets[0].splice(0, 9, ...__pedal.name("ON PEDAL")); __pedal.store.options[0] = 1`);
  await t.click(ui.button(null, "Reload"));
  await nameIs("ON PEDAL");
  check("Reload shows what was changed on the pedal", (await ui.chosen(null, "Press again"))?.startsWith("On/Off") && (await pedal.confirms()).length === 0);
  await t.until(`__ui.textOf(__ui.tab(0)) === "ON PEDAL"`, 3000).catch(() => {});
  check("and the name it has there now: on the tab and in the preset select", (await t.text(ui.tab(0))) === "ON PEDAL" && (await t.text(ui.select(null, "Presets:"))) === "A.ON PEDAL", [await t.text(ui.tab(0)), await t.text(ui.select(null, "Presets:"))]);

  // ---- rack presets show their number --------------------------------------------
  await t.click(ui.choice(ui.quickLink(), "Quick link", "Rack preset"));
  check("a quick link's rack preset shows its number", (await t.text(`${ui.quickLink()}.querySelector("[role=combobox]")`)) === "000 A.R000");
  await ui.setType(1, "Rack Preset");
  check("a Rack message's rack preset shows its number", (await t.text(ui.select(m(1), "Rack preset:"))) === "000 A.R000");
  await ui.setType(2, "Preset");
  check("a controller preset has no number: bank and letter", (await t.text(ui.select(m(2), "Preset:"))) === "A.ON PEDAL" && (await q(`__ui.textOf(${m(2)}).includes("B00 A")`)));
  await ui.pane("Rack unit");
  check("the Rack pane's select shows the number", (await t.text(ui.select(null, "Presets:"))) === "000 A.R000");
});
