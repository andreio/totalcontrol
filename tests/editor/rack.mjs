// The Rack pane and the loop names: read, edit, save, and the bytes.
import { LOOP, REQUEST, loopNamesWrite, rackWrite, request, session } from "./lib.mjs";

const t = await session("rack");
const { check, checkBytes, pedal, ui, q } = t;

const status = () => q(`__ui.button(null, "Save preset").parentElement.querySelector("span")?.textContent ?? ""`);
const tiles = () => q(`__ui.all(null, "[role=group]").map((group) => group.getAttribute("aria-label") + ":" + __ui.textOf(group.querySelector("button[aria-pressed=true]")))`);
const selector = ui.select(null, "Presets:");
const nameIs = (name) => t.until(`__ui.input(null, "Name:").value === ${JSON.stringify(name)}`);

await t.run(async () => {
  await t.open({
    setup: (pedal) => {
      // Rack preset 13 has loops on: COMP, FUZZ and the LEAD channel.
      pedal.store.rackPresets[13].splice(9, 9, 1, 2, 1, 2, 2, 2, 2, 2, 1);
    },
  });
  await ui.pane("Rack unit");

  // ---- reading -------------------------------------------------------------
  check("the selector shows rack preset 0 with its number", (await t.text(selector)) === "000 A.R000", await t.text(selector));
  const list = await t.offered(selector);
  check("it lists the 128 rack presets with their numbers", list.length === 128 && list[12] === "012 E.R012" && list[127] === "127 H.R127", [list.length, list[12], list[127]]);
  let mark = await pedal.count();
  await t.pick(selector, "013 F.R013");
  await nameIs("R013");
  checkBytes("choosing a rack preset asks the pedal for it", (await pedal.since(mark))[0], request(REQUEST.REQUEST_RACK_PRESET_STATE, 13));
  check("its bank's name shows", (await t.value(ui.input(null, "Bank name:"))) === "RB 1");
  check(
    "its loops show as the pedal has them",
    (await tiles()).join() === "COMP:On,DRIVE:Off,FUZZ:On,CHORUS:Off,DELAY:Off,REVERB:Off,L7:Off,CLEAN:Off,LEAD:On",
    await tiles()
  );
  check("a rack preset's loop is On or Off: no Keep", (await q(`__ui.all(${ui.group(null, "COMP")}, "button").map(__ui.textOf).join()`)) === "On,Off");

  // ---- editing and saving --------------------------------------------------
  await t.type(ui.input(null, "Name:"), "CRUNCH");
  check("an edit marks the rack preset: Unsaved changes", (await status()) === "Unsaved changes", await status());
  check("closing the page would ask", await q(`!window.dispatchEvent(new Event("beforeunload", { cancelable: true }))`));
  await t.type(ui.input(null, "Bank name:"), "RACK B");
  await t.click(ui.choice(null, "COMP", "Off"));
  await t.click(ui.choice(null, "DRIVE", "On"));
  await t.click(ui.choice(null, "L7", "On"));
  await t.click(ui.choice(null, "CLEAN", "On"));
  await t.click(ui.choice(null, "LEAD", "Off"));
  mark = await pedal.count();
  await t.click(ui.button(null, "Save preset"));
  await pedal.settle();
  let sent = await pedal.since(mark);
  const want = rackWrite({
    index: 13,
    bank: "RACK B",
    name: "CRUNCH",
    loops: [LOOP.off, LOOP.on, LOOP.on, LOOP.off, LOOP.off, LOOP.off, LOOP.on, LOOP.on, LOOP.off],
  });
  check("Save preset sends one message", sent.length === 1, sent.length);
  checkBytes("the bytes: index, bank name, name, 9 loops", sent[0], want);
  check("28 state bytes", sent[0]?.length === 4 + 28, sent[0]?.length);
  checkBytes("the pedal holds the rack preset", [...(await pedal.store("rackPresets[13]"))], want.slice(13, 13 + 18));
  check("and its bank's name", (await pedal.name("rackBankNames[1]")) === "RACK B");
  check("the pedal answered with the rack preset ids", (await q("__pedal.answers.at(-1)[2]")) === 3);
  check('"Saved" after the pedal\'s answer', (await status()) === "Saved", await status());
  check("the selector shows the new name", (await t.text(selector)) === "013 F.CRUNCH", await t.text(selector));

  // ---- leaving unsaved edits, Reload ---------------------------------------
  await t.type(ui.input(null, "Name:"), "EDITED");
  await pedal.confirms();
  await pedal.answerConfirm(false);
  mark = await pedal.count();
  await t.pick(selector, "000 A.R000");
  let asked = await pedal.confirms();
  check("another rack preset with unsaved edits: the question", asked.length === 1 && asked[0] === "This preset has unsaved changes. Discard them?", asked);
  check("answered no: nothing is asked of the pedal, the edit stays", (await pedal.since(mark)).length === 0 && (await t.value(ui.input(null, "Name:"))) === "EDITED");
  await t.click(ui.button(null, "Reload"));
  asked = await pedal.confirms();
  check("Reload with unsaved edits asks too", asked.length === 1 && (await pedal.since(mark)).length === 0, asked);
  await pedal.answerConfirm(true);
  await t.click(ui.button(null, "Reload"));
  await nameIs("CRUNCH");
  checkBytes("Reload reads the shown rack preset again", (await pedal.since(mark))[0], request(REQUEST.REQUEST_RACK_PRESET_STATE, 13));
  check("the edit is gone, and so is the mark", (await status()) === "", await status());
  await pedal.confirms();
  await t.click(ui.button(null, "Reload"));
  check("Reload without edits asks nothing", (await pedal.confirms()).length === 0);
  await t.sleep(700);
  // Renamed on the pedal itself meanwhile.
  await pedal.set(`__pedal.store.rackPresets[13].splice(0, 9, ...__pedal.name("ON PEDAL"))`);
  mark = await pedal.count();
  await t.click(ui.button(null, "Reload"));
  await nameIs("ON PEDAL");
  await t.until(`__pedal.sent.length >= ${mark} + 2`, 3000).catch(() => {});
  await pedal.settle();
  sent = await pedal.since(mark);
  check("Reload asks for the rack preset, then for the names of all of them", sent.length === 2 && sent[0].join() === request(REQUEST.REQUEST_RACK_PRESET_STATE, 13).join() && sent[1].join() === request(REQUEST.REQUEST_RACK_PRESET_IDS).join(), sent);
  check("the selector shows the name the pedal has now", (await t.text(selector)) === "013 F.ON PEDAL", await t.text(selector));

  // ---- no answer -----------------------------------------------------------
  await t.type(ui.input(null, "Name:"), "LOST");
  await q("__pedal.config.answers = false");
  await t.click(ui.button(null, "Save preset"));
  check('while the pedal is asked: "Saving..."', (await status()) === "Saving...", await status());
  await t.sleep(3200);
  check("no answer after 3 s: the page says it is not saved", (await status()) === "No answer from the pedal: not saved", await status());
  await q("__pedal.config.answers = true");
  await t.click(ui.button(null, "Save preset"));
  await pedal.settle();
  check('saved again with the pedal answering: "Saved"', (await status()) === "Saved", await status());

  // ---- the loop names ------------------------------------------------------
  await t.click(ui.button(null, "Edit loop names"));
  const names = [];
  for (const label of ["Loop 1", "Loop 2", "Loop 3", "Loop 4", "Loop 5", "Loop 6", "Loop 7", "Channel 1", "Channel 2"]) {
    names.push(await t.value(ui.input(null, label)));
  }
  check("the loop names as the pedal has them", names.join() === "COMP,DRIVE,FUZZ,CHORUS,DELAY,REVERB,,CLEAN,LEAD", names);
  check("a loop without a name shows its place as a hint", (await q(`${ui.input(null, "Loop 7")}.placeholder`)) === "L7");
  await t.type(ui.input(null, "Loop 1"), "BOOST");
  await t.type(ui.input(null, "Loop 7"), "TREMOLO");
  await t.type(ui.input(null, "Channel 2"), "");
  mark = await pedal.count();
  await t.click(ui.button(null, "Save names"));
  await pedal.settle();
  sent = await pedal.since(mark);
  const wantNames = ["BOOST", "DRIVE", "FUZZ", "CHORUS", "DELAY", "REVERB", "TREMOLO", "CLEAN", ""];
  check("Save names sends one message", sent.length === 1, sent.length);
  checkBytes("the bytes: nine names of 9 bytes", sent[0], loopNamesWrite(wantNames));
  check("81 bytes", sent[0]?.length === 4 + 81, sent[0]?.length);
  check("the pedal holds the names", (await q(`__pedal.store.loopNames.map(__pedal.text).join()`)) === wantNames.join());
  check("the pedal answered with the loop names", (await q("__pedal.answers.at(-1)[2]")) === 4);
  const after = (await tiles()).map((tile) => tile.split(":")[0]);
  check("the rack preset's loops carry the new names (S2 for the one without)", after.join() === "BOOST,DRIVE,FUZZ,CHORUS,DELAY,REVERB,TREMOLO,CLEAN,S2", after);

  // ---- the names in the Control pane ---------------------------------------
  await ui.pane("Control unit");
  await t.click(ui.choice(ui.quickLink(), "Quick link", "Loop"));
  const loops = await t.offered(`${ui.quickLink()}.querySelector("[role=combobox]")`);
  check("the Control pane lists the loops by their new names", loops.join() === "L1.BOOST,L2.DRIVE,L3.FUZZ,L4.CHORUS,L5.DELAY,L6.REVERB,L7.TREMOLO,S1.CLEAN,S2", loops);
});
