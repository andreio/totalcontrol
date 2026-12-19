// Round trip: what the app writes, the fake pedal stores; the page is loaded
// again and must show the same, and write the same bytes back.
import { ACTION, LINK, LOOP, MOMENTARY, TYPE, loopNamesWrite, presetWrite, rackWrite, session, viewWrite } from "./lib.mjs";

const t = await session("roundtrip");
const { check, checkBytes, pedal, ui, q } = t;

const m = ui.msg;
const set = (number, label, option) => t.pick(ui.select(m(number), label), option);
const slide = (number, label, text) => t.slide(ui.slider(m(number), label), text);
const link = ui.quickLink();
const typeOf = (slot) => `__ui.all(${ui.slot(slot)}, "[role=combobox]")[0]`;
const targetOf = (slot) => `__ui.all(${ui.slot(slot)}, "[role=combobox]")[1]`;
const momentaryOf = (slot) => `${ui.slot(slot)}.querySelector("[role=switch]")`;
// Everything a pane shows that a user set: fields, selects, choices, switches.
const snapshot = () =>
  q(`(() => {
    const root = document.querySelector("#root");
    const list = (selector, read) => [...root.querySelectorAll(selector)].map(read);
    return [
      ...list("input", (e) => "input " + e.value),
      ...list("[role=combobox]", (e) => "select " + __ui.textOf(e)),
      ...list("[role=slider]", (e) => "slider " + e.getAttribute("aria-label") + "=" + e.getAttribute("aria-valuetext")),
      ...list("button[aria-pressed=true]", (e) => "chosen " + (e.closest("[role=group]")?.getAttribute("aria-label") ?? "") + "=" + __ui.textOf(e).slice(0, 12)),
      ...list("[role=switch]", (e) => "switch " + e.getAttribute("aria-checked")),
      ...list("[role=tab]", (e) => "tab " + __ui.textOf(e)),
    ];
  })()`);
const differences = (before, after) =>
  before.length !== after.length
    ? [`${before.length} things before, ${after.length} after`]
    : before.map((line, index) => (line === after[index] ? null : `${line} -> ${after[index]}`)).filter(Boolean);

const PRESET = {
  index: 20,
  bank: "RT BANK",
  name: "RT NAME",
  toggle: "RT ON",
  options: 1,
  linkType: LINK.loop | MOMENTARY,
  linkTarget: 7,
  messages: [
    { type: TYPE.cc, action: ACTION.press, ccNumber: 12, ccValue: 34, midiChannel: 5 },
    { type: TYPE.pc, action: ACTION.release, pcNumber: 99, omni: 1, midiChannel: 1 },
    { type: TYPE.loops, action: ACTION.secondPress, loops: [LOOP.on, LOOP.off, 0, 0, 0, 0, LOOP.on, 0, LOOP.off] },
    { type: TYPE.rack, action: ACTION.longPress, rackPreset: 100, omni: 2 },
    { type: TYPE.note, action: ACTION.doubleTap, ccNumber: 61, ccValue: 90, midiChannel: 8, omni: 1 },
    { type: TYPE.tae, action: ACTION.onLeave, ccNumber: 5, omni: 1, ccValue: 1 },
    { type: TYPE.mode, action: ACTION.press, omni: 4 },
    { type: TYPE.none, action: ACTION.tap, ccNumber: 80, midiChannel: 10 },
  ],
};
const RACK = { index: 100, bank: "RT RB", name: "RT RACK", loops: [LOOP.on, LOOP.off, LOOP.on, LOOP.off, LOOP.off, LOOP.off, LOOP.off, LOOP.on, LOOP.off] };
const LOOPS = ["COMP", "DRIVE", "WAH", "CHORUS", "DELAY", "REVERB", "", "CLEAN", "LEAD"];
const VIEW = [
  [LINK.loop | MOMENTARY, 2],
  [LINK.rack, 100],
  [LINK.preset, 20],
  [LINK.bankPreset, 4],
  [LINK.function, 4],
  [LINK.none, 0],
  [LINK.none, 0],
  [LINK.none, 0],
];

await t.run(async () => {
  await t.open();

  // ---- write: a preset ------------------------------------------------------
  await t.pick(ui.select(null, "Presets:"), "E.N020");
  await t.until(`__ui.input(null, "Short name:").value === "N020"`);
  await t.type(ui.input(null, "Short name:"), "RT NAME");
  await t.type(ui.input(null, "Bank name:"), "RT BANK");
  await t.click(`__ui.all(${ui.group(null, "Press again")}, "button")[1]`);
  await t.type(ui.input(null, "Name when on:"), "RT ON");
  await t.click(ui.choice(link, "Quick link", "Loop"));
  await t.pick(`${link}.querySelector("[role=combobox]")`, "S1.CLEAN");
  await t.click(`${link}.querySelector("[role=switch]")`);
  await ui.setType(1, "Control Change");
  await set(1, "CC Number:", "12");
  await slide(1, "CC Value:", "34");
  await set(1, "MIDI Channel:", "6");
  await ui.setType(2, "Program Change");
  await ui.setAction(2, "Release");
  await set(2, "PC Number:", "99");
  await t.click(ui.toggle(m(2), "Send to all channels:"));
  await set(2, "MIDI Channel:", "2");
  await ui.setType(3, "Loops");
  await ui.setAction(3, "2nd Press");
  await t.click(ui.choice(m(3), "COMP", "On"));
  await t.click(ui.choice(m(3), "DRIVE", "Off"));
  await t.click(ui.choice(m(3), "L7", "On"));
  await t.click(ui.choice(m(3), "Channel: LEAD", "Off"));
  await ui.setType(4, "Rack Preset");
  await ui.setAction(4, "Long Press");
  await set(4, "Rack preset:", "100 E.R100");
  await t.click(ui.choice(m(4), "Apply or toggle", "Toggle"));
  await ui.setType(5, "Note");
  await ui.setAction(5, "Double Tap");
  await set(5, "Note:", "61");
  await slide(5, "Velocity:", "90");
  await set(5, "MIDI Channel:", "9");
  await t.click(ui.choice(m(5), "Note On or Note Off", "Note Off"));
  await ui.setType(6, "BOSS TAE");
  await ui.setAction(6, "On Leave");
  await set(6, "Function:", "REVERB");
  await t.click(ui.choice(m(6), "Off, on or toggle", "On"));
  await ui.setType(7, "View");
  await t.click(ui.choice(m(7), "View", "View 2"));
  await ui.setAction(8, "Tap Tempo");
  await set(8, "CC Number:", "80");
  await set(8, "MIDI Channel:", "11");
  let mark = await pedal.count();
  await ui.save();
  const presetBytes = (await pedal.since(mark))[0];
  checkBytes("the preset is written", presetBytes, presetWrite(PRESET));

  // ---- write: a rack preset and the loop names ------------------------------
  await ui.pane("Rack unit");
  await t.pick(ui.select(null, "Presets:"), "100 E.R100");
  await t.until(`__ui.input(null, "Name:").value === "R100"`);
  await t.type(ui.input(null, "Name:"), "RT RACK");
  await t.type(ui.input(null, "Bank name:"), "RT RB");
  await t.click(ui.choice(null, "COMP", "On"));
  await t.click(ui.choice(null, "FUZZ", "On"));
  await t.click(ui.choice(null, "CLEAN", "On"));
  mark = await pedal.count();
  await t.click(ui.button(null, "Save preset"));
  await pedal.settle();
  const rackBytes = (await pedal.since(mark))[0];
  checkBytes("the rack preset is written", rackBytes, rackWrite(RACK));
  await t.click(ui.button(null, "Edit loop names"));
  await t.type(ui.input(null, "Loop 3"), "WAH");
  mark = await pedal.count();
  await t.click(ui.button(null, "Save names"));
  await pedal.settle();
  const loopBytes = (await pedal.since(mark))[0];
  checkBytes("the loop names are written", loopBytes, loopNamesWrite(LOOPS));
  const rackShown = await snapshot();
  // The preset names its loops and its rack preset: with their new names.
  await ui.pane("Control unit");
  const presetShown = await snapshot();

  // ---- write: a view ----------------------------------------------------------
  await ui.pane("Views");
  await pedal.settle();
  await t.click(ui.tab(2));
  await t.pick(typeOf(1), "Loop");
  await t.pick(targetOf(1), "L3.WAH");
  await t.click(momentaryOf(1));
  await t.pick(typeOf(2), "Rack preset");
  await t.pick(targetOf(2), "100 E.RT RACK");
  await t.pick(typeOf(3), "Preset");
  await t.pick(targetOf(3), "E.RT NAME");
  await t.pick(typeOf(4), "Bank preset");
  await t.pick(targetOf(4), "Preset 5 (E)");
  await t.pick(typeOf(5), "Function");
  await t.pick(targetOf(5), "Save");
  await pedal.settle();
  const viewBytes = await pedal.last(12);
  checkBytes("the view is written", viewBytes, viewWrite(2, VIEW));
  const viewShown = await snapshot();

  // ---- the page is loaded again: the pedal holds what it held ----------------
  await t.open({ keep: true });
  check("after the reload the tabs and the selector carry the new names", (await t.offered(ui.select(null, "Presets:")))[20] === "E.RT NAME");
  await t.pick(ui.select(null, "Presets:"), "E.RT NAME");
  await t.until(`__ui.input(null, "Short name:").value === "RT NAME"`);
  let now = await snapshot();
  check("the preset shows as it was written", differences(presetShown, now).length === 0, differences(presetShown, now));
  check(
    "name, bank, On/Off, toggle name, a momentary loop link",
    now.includes("input RT NAME") && now.includes("input RT BANK") && now.includes("input RT ON") && now.some((line) => line.startsWith("chosen Press again=On/Off")) && now.includes("chosen Quick link=Loop") && now.includes("select S1.CLEAN") && now.includes("switch true"),
    now.slice(0, 12)
  );
  check(
    "its messages: a toggling rack message, a Note Off, TAE REVERB On, View 2, a Tap",
    now.includes("select 100 E.RT RACK") && now.includes("chosen Apply or toggle=Toggle") && now.includes("chosen Note On or Note Off=Note Off") && now.includes("select REVERB") && now.includes("chosen Off, on or toggle=On") && now.includes("chosen View=View 2") && now.includes("select Tap Tempo") && now.includes("chosen L7=On"),
    now
  );
  mark = await pedal.count();
  await ui.save();
  checkBytes("saved again untouched, it is the same bytes", (await pedal.since(mark))[0], presetBytes);

  await ui.pane("Rack unit");
  await t.pick(ui.select(null, "Presets:"), "100 E.RT RACK");
  await t.until(`__ui.input(null, "Name:").value === "RT RACK"`);
  await t.click(ui.button(null, "Edit loop names"));
  now = await snapshot();
  check("the rack preset and the loop names show as they were written", differences(rackShown, now).length === 0, differences(rackShown, now));
  check("its name, its bank, its loops, the loop WAH", now.includes("input RT RACK") && now.includes("input RT RB") && now.includes("input WAH") && now.includes("chosen WAH=On") && now.includes("chosen DRIVE=Off"), now);
  mark = await pedal.count();
  await t.click(ui.button(null, "Save preset"));
  await pedal.settle();
  checkBytes("the rack preset saved again is the same bytes", (await pedal.since(mark))[0], rackBytes);
  mark = await pedal.count();
  await t.click(ui.button(null, "Save names"));
  await pedal.settle();
  checkBytes("the loop names saved again are the same bytes", (await pedal.since(mark))[0], loopBytes);

  await ui.pane("Views");
  await pedal.settle();
  await t.click(ui.tab(2));
  now = await snapshot();
  check("the view shows as it was written", differences(viewShown, now).length === 0, differences(viewShown, now));
  check(
    "a momentary loop, a rack preset, a preset, a bank preset, Save",
    now.includes("select L3.WAH") && now.includes("switch true") && now.includes("select 100 E.RT RACK") && now.includes("select E.RT NAME") && now.includes("select Preset 5 (E)") && now.includes("select Save") && now.includes("tab View 35 of 8 set"),
    now
  );
  await t.click(momentaryOf(1));
  await t.click(momentaryOf(1));
  await pedal.settle();
  checkBytes("the view written again is the same bytes", await pedal.last(12), viewBytes);
});
