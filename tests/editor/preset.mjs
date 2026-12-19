// A preset: its name, its bank's name, Press again, and each of the 14
// message types before the NAMplifire's (its bytes are in nam.test.ts) with
// every field and every action. Each Save must send
// exactly the bytes the firmware expects.
import { ACTION, LOOP, REQUEST, TYPE, presetWrite, session } from "./lib.mjs";

const t = await session("preset");
const { check, checkBytes, pedal, ui, q } = t;

const m = ui.msg;
const set = (number, label, option) => t.pick(ui.select(m(number), label), option);
const slide = (number, label, text) => t.slide(ui.slider(m(number), label), text);
const choose = (number, group, option) => t.click(ui.choice(m(number), group, option));
const status = () => q(`__ui.button(null, "Save").parentElement.querySelector("span")?.textContent ?? ""`);

// Shows another preset of the bank, by its footswitch tab (0-7).
const showTab = async (index, name) => {
  await t.click(ui.tab(index));
  await t.until(`__ui.input(null, "Short name:").value === ${JSON.stringify(name)}`);
};

// Saves, and compares what was sent and what the pedal then holds.
const save = async (what, expected) => {
  const before = await pedal.count();
  await ui.save();
  const sent = await pedal.since(before);
  const want = presetWrite(expected);
  check(`${what}: Save sends one message`, sent.length === 1, sent.length);
  checkBytes(`${what}: the bytes`, sent[0], want);
  const held = await pedal.store(`presets[${expected.index}]`);
  checkBytes(`${what}: the pedal holds it`, [...held], want.slice(13, 13 + 154));
  check(`${what}: "Saved"`, (await status()) === "Saved", await status());
};

await t.run(async () => {
  await t.open();

  // ---- the name, the bank's name, Press again -----------------------------
  check("Name when on is off for a Scene", await q(`__ui.input(null, "Name when on:").disabled`));
  await t.type(ui.input(null, "Short name:"), "LEAD 1");
  check("an edit marks the preset: Unsaved changes", (await status()) === "Unsaved changes", await status());
  await t.type(ui.input(null, "Bank name:"), "SONGS");
  await t.click(`__ui.all(${ui.group(null, "Press again")}, "button")[1]`);
  check("On/Off is chosen", (await ui.chosen(null, "Press again"))?.startsWith("On/Off"));
  check("Name when on is open for an On/Off preset", !(await q(`__ui.input(null, "Name when on:").disabled`)));
  await t.type(ui.input(null, "Name when on:"), "LEAD ON");
  const first = await pedal.count();
  await ui.save();
  const written = (await pedal.since(first))[0];
  const expected = presetWrite({ index: 0, bank: "SONGS", name: "LEAD 1", toggle: "LEAD ON", options: 1 });
  checkBytes("name, bank, toggle name, On/Off: the bytes", written, expected);
  check("the message is F0, 23, 1, 164 state bytes, options, link type, link target, F7", written?.length === 3 + 164 + 3 + 1, written?.length);
  check("the pedal holds the options byte", (await pedal.store("options[0]")) === 1);
  check("the pedal holds the bank's name", (await pedal.name("bankNames[0]")) === "SONGS");
  check("the pedal answered with the preset ids", (await q("__pedal.answers.at(-1)[2]")) === 2);
  check('"Saved" after the pedal\'s answer', (await status()) === "Saved", await status());
  check("the tab shows the new name", (await t.text(ui.tab(0))) === "LEAD 1", await t.text(ui.tab(0)));
  check("the preset select shows the new name", (await t.text(ui.select(null, "Presets:"))) === "A.LEAD 1", await t.text(ui.select(null, "Presets:")));

  await t.click(`__ui.all(${ui.group(null, "Press again")}, "button")[0]`);
  await t.type(ui.input(null, "Short name:"), "ABCDEFGHIJKL");
  check("a name holds 8 characters", (await t.value(ui.input(null, "Short name:"))) === "ABCDEFGH", await t.value(ui.input(null, "Short name:")));
  // The toggle name stays in the preset: a Scene just doesn't use it.
  await save("back to Scene, an 8 character name", { index: 0, bank: "SONGS", name: "ABCDEFGH", toggle: "LEAD ON", options: 0 });

  // ---- preset B: PC, CC, Loops, Rack, Note, Delay, Preset -----------------
  await showTab(1, "N001");
  const actions = await t.offered(ui.select(m(1), "Action:"));
  check(
    "a Scene's actions: no 2nd Press",
    actions.join() === "None,Press,Release,Long Press,Long Press Release,Tap Tempo,Double Tap,On Leave",
    actions
  );
  const types = await t.offered(ui.select(m(1), "Type:"));
  check(
    "the 15 message types",
    types.join() === "None,Control Change,Program Change,Note,PC Scroll,CC Scroll,Start / Stop,BOSS TAE,Loops,Rack Preset,Delay,Bank,Preset,View,NAMplifire",
    types
  );
  const B = ["Program Change", "Control Change", "Loops", "Rack Preset", "Note", "Delay", "Preset", "Rack Preset"];
  for (let i = 0; i < 8; i++) {
    await ui.setType(i + 1, B[i]);
  }
  check("a new message gets the action Press", (await t.text(ui.select(m(1), "Action:"))) === "Press", await t.text(ui.select(m(1), "Action:")));
  const press = ACTION.press;
  await save("the defaults of PC, CC, Loops, Rack, Note, Delay, Preset", {
    index: 1,
    bank: "SONGS",
    name: "N001",
    messages: [
      { type: TYPE.pc, action: press },
      { type: TYPE.cc, action: press },
      { type: TYPE.loops, action: press },
      { type: TYPE.rack, action: press },
      { type: TYPE.note, action: press, ccValue: 100 },
      { type: TYPE.delay, action: press, ccValue: 25 },
      { type: TYPE.preset, action: press },
      { type: TYPE.rack, action: press },
    ],
  });

  // PC
  await set(1, "PC Number:", "101");
  await t.click(ui.toggle(m(1), "Send to all channels:"));
  await set(1, "MIDI Channel:", "10");
  // CC: first one the rack link also reads.
  await set(2, "CC Number:", "8");
  await set(2, "MIDI Channel:", "15");
  check("CC 8 on channel 15: the rack link warning", await t.says("CC 8 on channel 15 is also used by the rack link"));
  await set(2, "CC Number:", "77");
  check("CC 77 on channel 15: no warning", !(await t.says("is also used by the rack link")));
  // An amount is a slider: a press on the track puts the value there, a drag
  // moves it, keys step it, the value beside it can be typed.
  const ccValue = ui.slider(m(2), "CC Value:");
  const reads = () => t.reads(ccValue);
  await t.drag(ccValue, 0.5, 1);
  check("a drag to the end of the CC Value slider reaches 127", (await reads()) === "127", await reads());
  await t.drag(ccValue, 0, 0);
  check("a press at its start is 0", (await reads()) === "0", await reads());
  await t.drag(ccValue, 0.5, 0.5);
  const middle = +(await reads());
  check("a press in its middle is 63 or 64", middle === 63 || middle === 64, middle);
  await t.page.key("ArrowRight");
  check("an arrow key moves it one step", +(await reads()) === middle + 1, await reads());
  await t.page.key("PageUp");
  check("Page Up moves it a tenth of the way", +(await reads()) === middle + 14, await reads());
  await t.page.key("End");
  const atEnd = await reads();
  await t.page.key("Home");
  check("End and Home: 127 and 0", atEnd === "127" && (await reads()) === "0", [atEnd, await reads()]);
  await t.slide(ccValue, "300");
  check("a typed value past the end stops at 127", (await reads()) === "127", await reads());
  await t.slide(ccValue, "abc");
  check("text that is no number leaves it", (await reads()) === "127", await reads());
  await t.slide(ccValue, "41");
  check("a typed value shows beside the track", (await t.text(`${ccValue}.parentElement.querySelector("button")`)) === "41");
  await slide(2, "CC Value:", "127");
  await set(2, "MIDI Channel:", "16");
  // Loops
  const tiles = await q(`__ui.all(${m(3)}, "[role=group]").map((group) => group.getAttribute("aria-label"))`);
  check(
    "a Loops message has the nine loops by name",
    tiles.join() === "COMP,DRIVE,FUZZ,CHORUS,DELAY,REVERB,L7,Channel: CLEAN,Channel: LEAD",
    tiles
  );
  check(
    "each offers Keep, On, Off, and starts at Keep",
    (await q(`__ui.all(${ui.group(m(3), "COMP")}, "button").map(__ui.textOf).join()`)) === "Keep,On,Off" &&
      (await ui.chosen(m(3), "COMP")) === "Keep"
  );
  const loopStates = ["On", "Off", "Keep", "On", "Keep", "Off", "On", "On", "Off"];
  for (let i = 0; i < 9; i++) {
    if (loopStates[i] !== "Keep") {
      await t.click(ui.choice(m(3), tiles[i], loopStates[i]));
    }
  }
  // Keep can be chosen again.
  await t.click(ui.choice(m(3), "FUZZ", "On"));
  await t.click(ui.choice(m(3), "FUZZ", "Keep"));
  // Rack: Toggle, and Apply after Toggle.
  const rackPresets = await t.offered(ui.select(m(4), "Rack preset:"));
  check("rack presets show their number", rackPresets[12] === "012 E.R012" && rackPresets[127] === "127 H.R127", [rackPresets[12], rackPresets[127]]);
  await set(4, "Rack preset:", "012 E.R012");
  await choose(4, "Apply or toggle", "Toggle");
  await set(8, "Rack preset:", "127 H.R127");
  await choose(8, "Apply or toggle", "Toggle");
  await choose(8, "Apply or toggle", "Apply");
  // Note: first one the rack link also reads.
  await set(5, "Note:", "23");
  await set(5, "MIDI Channel:", "15");
  check("Note 23 on channel 15: the rack link warning", await t.says("Note 23 on channel 15 is also used by the rack link"));
  await set(5, "Note:", "60");
  await slide(5, "Velocity:", "64");
  await set(5, "MIDI Channel:", "3");
  check("Note 60 on channel 3: no warning", !(await t.says("is also used by the rack link")));
  // A PC on channel 15 never clashes.
  await set(1, "PC Number:", "8");
  await set(1, "MIDI Channel:", "15");
  check("PC 8 on channel 15: no warning", !(await t.says("is also used by the rack link")));
  await set(1, "PC Number:", "101");
  await set(1, "MIDI Channel:", "10");
  await choose(5, "Note On or Note Off", "Note Off");
  check("a Note Off has no velocity to set", (await q(`${ui.slider(m(5), "Velocity:")}.getAttribute("aria-disabled")`)) === "true");
  // Delay: the time typed in ms or seconds, to the nearest 10 ms.
  await slide(6, "Time:", "0.35 s");
  check("a delay of 0.35 s reads 350 ms", (await t.reads(ui.slider(m(6), "Time:"))) === "350 ms");
  await slide(6, "Time:", "124");
  check("124 ms is held to 120 ms", (await t.reads(ui.slider(m(6), "Time:"))) === "120 ms");
  await slide(6, "Time:", "1270 ms");
  // Preset
  await set(7, "Preset:", "F.N077");
  check("a Preset message names its target as the pedal does", await q(`__ui.textOf(${m(7)}).includes("B09 F")`));
  await choose(7, "Engage or toggle", "Toggle");
  await save("every field of PC, CC, Loops, Rack, Note, Delay, Preset", {
    index: 1,
    bank: "SONGS",
    name: "N001",
    messages: [
      { type: TYPE.pc, action: press, pcNumber: 101, omni: 1, midiChannel: 9 },
      { type: TYPE.cc, action: press, ccNumber: 77, ccValue: 127, midiChannel: 15 },
      { type: TYPE.loops, action: press, loops: [LOOP.on, LOOP.off, LOOP.keep, LOOP.on, LOOP.keep, LOOP.off, LOOP.on, LOOP.on, LOOP.off] },
      { type: TYPE.rack, action: press, rackPreset: 12, omni: 2 },
      { type: TYPE.note, action: press, ccNumber: 60, ccValue: 64, midiChannel: 2, omni: 1 },
      { type: TYPE.delay, action: press, ccValue: 127 },
      { type: TYPE.preset, action: press, rackPreset: 77, omni: 1 },
      { type: TYPE.rack, action: press, rackPreset: 127, omni: 0 },
    ],
  });

  // A new type keeps the action and, when it has one, the channel; the
  // option and the numbers start again.
  await ui.setType(1, "Note");
  await ui.setType(2, "Delay");
  await ui.setType(3, "None");
  await choose(7, "Engage or toggle", "Engage");
  await set(7, "Preset:", "B.N001");
  check("a Preset message that fires its own preset says so", await t.says("This is the preset you are editing."));
  await save("a changed type starts from its defaults", {
    index: 1,
    bank: "SONGS",
    name: "N001",
    messages: [
      { type: TYPE.note, action: press, ccValue: 100, midiChannel: 9 },
      { type: TYPE.delay, action: press, ccValue: 25 },
      { type: TYPE.none, action: press },
      { type: TYPE.rack, action: press, rackPreset: 12, omni: 2 },
      { type: TYPE.note, action: press, ccNumber: 60, ccValue: 64, midiChannel: 2, omni: 1 },
      { type: TYPE.delay, action: press, ccValue: 127 },
      { type: TYPE.preset, action: press, rackPreset: 1, omni: 0 },
      { type: TYPE.rack, action: press, rackPreset: 127, omni: 0 },
    ],
  });

  // ---- preset C: Start / Stop, Bank, PC Scroll, CC Scroll ------------------
  await showTab(2, "N002");
  const C = ["Start / Stop", "Start / Stop", "Start / Stop", "Bank", "Bank", "Bank", "PC Scroll", "CC Scroll"];
  for (let i = 0; i < 8; i++) {
    await ui.setType(i + 1, C[i]);
  }
  await save("the defaults of Start / Stop, Bank, PC Scroll, CC Scroll", {
    index: 2,
    bank: "SONGS",
    name: "N002",
    messages: [
      { type: TYPE.realtime, action: press },
      { type: TYPE.realtime, action: press },
      { type: TYPE.realtime, action: press },
      { type: TYPE.bank, action: press },
      { type: TYPE.bank, action: press },
      { type: TYPE.bank, action: press },
      { type: TYPE.pcScroll, action: press, pcNumber: 0, rackPreset: 127 },
      { type: TYPE.ccScroll, action: press, pcNumber: 0, rackPreset: 127, ccValue: 1 },
    ],
  });
  await choose(1, "Start, Stop or Continue", "Stop");
  await choose(1, "Start, Stop or Continue", "Start");
  await choose(2, "Start, Stop or Continue", "Stop");
  await choose(3, "Start, Stop or Continue", "Continue");
  check("Bank Up has no bank to choose", !(await t.exists(ui.select(m(4), "Bank:"))));
  await choose(4, "Bank up, down or jump", "Jump");
  await set(4, "Bank:", "09.BANK 9");
  // Up after Jump: the bank goes.
  await choose(4, "Bank up, down or jump", "Up");
  await choose(5, "Bank up, down or jump", "Down");
  await choose(6, "Bank up, down or jump", "Jump");
  const bankList = await t.offered(ui.select(m(6), "Bank:"));
  check("Bank Jump lists the 16 banks by number and name", bankList.length === 16 && bankList[0] === "00.SONGS" && bankList[15] === "15.BANK 15", bankList);
  await set(6, "Bank:", "15.BANK 15");
  await choose(7, "Scroll up or down", "Down");
  await set(7, "Low PC:", "5");
  await set(7, "High PC:", "20");
  await set(7, "MIDI Channel:", "2");
  await choose(8, "Scroll up or down", "Down");
  await set(8, "CC Number:", "24");
  await set(8, "MIDI Channel:", "15");
  check("CC Scroll of CC 24 on channel 15: the rack link warning", await t.says("CC 24 on channel 15 is also used by the rack link"));
  await set(8, "CC Number:", "11");
  await slide(8, "Low:", "10");
  await slide(8, "High:", "90");
  await slide(8, "Step:", "64");
  await set(8, "MIDI Channel:", "16");
  await save("every field of Start / Stop, Bank, PC Scroll, CC Scroll", {
    index: 2,
    bank: "SONGS",
    name: "N002",
    messages: [
      { type: TYPE.realtime, action: press, omni: 0 },
      { type: TYPE.realtime, action: press, omni: 1 },
      { type: TYPE.realtime, action: press, omni: 2 },
      { type: TYPE.bank, action: press, omni: 0, ccValue: 0 },
      { type: TYPE.bank, action: press, omni: 1 },
      { type: TYPE.bank, action: press, omni: 2, ccValue: 15 },
      { type: TYPE.pcScroll, action: press, omni: 1, pcNumber: 5, rackPreset: 20, midiChannel: 1 },
      { type: TYPE.ccScroll, action: press, omni: 1, ccNumber: 11, pcNumber: 10, rackPreset: 90, ccValue: 64, midiChannel: 15 },
    ],
  });
  await set(7, "Low PC:", "21");
  check("Low above High: a warning", await t.says("Low is above High"));

  // ---- preset D: the View message, all seven options ----------------------
  await showTab(3, "N003");
  for (let i = 1; i <= 7; i++) {
    await ui.setType(i, "View");
  }
  const views = await q(`__ui.all(${ui.group(m(1), "View")}, "button").map(__ui.textOf)`);
  check("a View message offers the seven views", views.join() === "Presets,Loops,Rack,View 1,View 2,View 3,NAMplifire", views);
  check("and starts at Presets", (await ui.chosen(m(1), "View")) === "Presets");
  for (let i = 1; i <= 7; i++) {
    await choose(i, "View", views[i - 1]);
  }
  await save("the View message: Presets, Loops, Rack, View 1, View 2, View 3, NAMplifire", {
    index: 3,
    bank: "SONGS",
    name: "N003",
    messages: [0, 1, 2, 3, 4, 5, 6].map((omni) => ({ type: TYPE.mode, action: press, omni })),
  });
  check("only View messages: the hint that the preset leaves the loops alone", await t.says("this preset leaves the loops alone"));
  await ui.setType(7, "Control Change");
  check("with a CC message the hint goes", !(await t.says("this preset leaves the loops alone")));
  await ui.setType(7, "None");

  // ---- preset E: BOSS TAE, the 8 functions --------------------------------
  await showTab(4, "N004");
  for (let i = 1; i <= 8; i++) {
    await ui.setType(i, "BOSS TAE");
  }
  const tae = { type: TYPE.tae, action: press, ccNumber: 4, omni: 2, ccValue: 1 };
  await save("the defaults of TAE: DELAY, Toggle, RIG 1", {
    index: 4,
    bank: "SONGS",
    name: "N004",
    messages: Array.from({ length: 8 }, () => tae),
  });
  const functions = await t.offered(ui.select(m(1), "Function:"));
  check(
    "the 8 TAE functions",
    functions.join() === "RIG,FX LOOP,AMP CTL,COMP,DELAY,REVERB,SPEAKER OUT EQ,LINE OUT EQ",
    functions
  );
  check("the TAE note: its delay is on/off only over MIDI, its CC numbers are set on the pedal", (await t.says("Over MIDI its delay is on/off only")) && (await t.says("set on the pedal (MIDI > TAE)")));
  const states = ["", "Off", "On", "Toggle", "Off", "On", "Toggle", "Off"];
  for (let i = 0; i < 8; i++) {
    if (functions[i] !== "DELAY") {
      await set(i + 1, "Function:", functions[i]);
    }
    if (i === 0) {
      check("RIG has a number and no state", (await t.exists(ui.select(m(1), "RIG:"))) && !(await t.exists(ui.group(m(1), "Off, on or toggle"))));
      const rigs = await t.offered(ui.select(m(1), "RIG:"));
      check("RIG 1 to 10", rigs.join() === "1,2,3,4,5,6,7,8,9,10", rigs);
      await set(1, "RIG:", "10");
    } else {
      await choose(i + 1, "Off, on or toggle", states[i]);
    }
  }
  await save("every TAE function with a state, and RIG 10", {
    index: 4,
    bank: "SONGS",
    name: "N004",
    messages: [
      { type: TYPE.tae, action: press, ccNumber: 0, omni: 2, ccValue: 10 },
      { type: TYPE.tae, action: press, ccNumber: 1, omni: 0, ccValue: 1 },
      { type: TYPE.tae, action: press, ccNumber: 2, omni: 1, ccValue: 1 },
      { type: TYPE.tae, action: press, ccNumber: 3, omni: 2, ccValue: 1 },
      { type: TYPE.tae, action: press, ccNumber: 4, omni: 0, ccValue: 1 },
      { type: TYPE.tae, action: press, ccNumber: 5, omni: 1, ccValue: 1 },
      { type: TYPE.tae, action: press, ccNumber: 6, omni: 2, ccValue: 1 },
      { type: TYPE.tae, action: press, ccNumber: 7, omni: 0, ccValue: 1 },
    ],
  });

  // The TAE hint makes the pane as wide as the window: the logo in the
  // window's corner must not lie over the last message.
  const underLogo = () =>
    q(`(() => {
      window.scrollTo(0, document.documentElement.scrollHeight);
      const logo = document.querySelector('img[src="Logo2.png"]').getBoundingClientRect();
      const last = __ui.msg(8).getBoundingClientRect();
      return !(logo.right <= last.left || logo.left >= last.right || logo.bottom <= last.top || logo.top >= last.bottom);
    })()`);
  check("at the bottom of the page the logo lies clear of message 8", !(await underLogo()));

  // ---- preset F: the actions -----------------------------------------------
  await showTab(5, "N005");
  await t.click(`__ui.all(${ui.group(null, "Press again")}, "button")[1]`);
  const onOffActions = await t.offered(ui.select(m(1), "Action:"));
  check(
    "an On/Off preset's actions: with 2nd Press",
    onOffActions.join() === "None,Press,Release,Long Press,Long Press Release,Tap Tempo,2nd Press,Double Tap,On Leave",
    onOffActions
  );
  for (let i = 1; i <= 8; i++) {
    await ui.setType(i, "Control Change");
    await set(i, "CC Number:", String(i));
  }
  const F = ["None", "Release", "Long Press", "Long Press Release", "Tap Tempo", "2nd Press", "Double Tap", "On Leave"];
  for (let i = 0; i < 8; i++) {
    await ui.setAction(i + 1, F[i]);
  }
  check("a Tap Tempo message has no type to choose", !(await t.exists(ui.select(m(5), "Type:"))));
  check("it has a CC number and a channel", (await t.text(ui.select(m(5), "CC Number:"))) === "5" && (await t.text(ui.select(m(5), "MIDI Channel:"))) === "1");
  await set(5, "CC Number:", "64");
  await set(5, "MIDI Channel:", "4");
  check("Double Tap has its hint", await t.says("waits about 300 ms"));
  check("On Leave has its hint", await t.says("A bank change alone doesn't count."));
  const cc = (ccNumber, action) => ({ type: TYPE.cc, action, ccNumber });
  await save("every action", {
    index: 5,
    bank: "SONGS",
    name: "N005",
    options: 1,
    messages: [
      cc(1, ACTION.none),
      cc(2, ACTION.release),
      cc(3, ACTION.longPress),
      cc(4, ACTION.longPressRelease),
      { type: TYPE.cc, action: ACTION.tap, ccNumber: 64, midiChannel: 3 },
      cc(6, ACTION.secondPress),
      cc(7, ACTION.doubleTap),
      cc(8, ACTION.onLeave),
    ],
  });
  // A Scene keeps a 2nd Press message it has, and says it never fires.
  await t.click(`__ui.all(${ui.group(null, "Press again")}, "button")[0]`);
  check("2nd Press on a Scene: kept, with a warning", (await t.text(ui.select(m(6), "Action:"))) === "2nd Press" && (await t.says("2nd Press only fires on On/Off presets")));

  // A NAMplifire message (its bytes are in nam.test.ts): a value on a slider
  // along the parameter's travel, typed with its unit; a step on a slider
  // with 0 in the middle.
  await ui.setType(2, "NAMplifire");
  await set(2, "Operation:", "Set value");
  await set(2, "Block:", "Delay");
  await set(2, "Parameter:", "Time");
  const time = ui.slider(m(2), "Value:");
  await t.drag(time, 0.5, 0.5);
  check("Delay Time (1-4000 ms, log) is 63 ms in the middle of its slider", (await t.reads(time)) === "63 ms", await t.reads(time));
  await t.slide(time, "0.35 s");
  check("a value typed with its unit: 0.35 s is 350 ms", (await t.reads(time)) === "350 ms" && (await t.says("Delay: Time 350 ms")), await t.reads(time));
  await set(2, "Operation:", "Step");
  const step = ui.slider(m(2), "Step:");
  await t.drag(step, 0.5, 0.5);
  const stepNow = () => q(`${step}.getAttribute("aria-valuenow")`);
  const stepMiddle = await stepNow();
  await t.drag(step, 0.5, 0.75);
  check("a step is 0 in the middle of its slider, a quarter of the range at three quarters", stepMiddle === "0" && (await stepNow()) === "1000", [stepMiddle, await stepNow()]);
  await t.slide(step, "-10");
  check("a step typed: -10 ms", (await t.reads(step)) === "-10 ms" && (await t.says("Delay: Time -10 ms")), await t.reads(step));

  check("every Save was a controller preset write", (await pedal.sent()).filter((bytes) => bytes[2] === REQUEST.SEND_CONTROLLER_PRESET_STATE).length === 11);
});
