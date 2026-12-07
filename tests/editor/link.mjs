// The quick link of a preset: None, Loop, Rack preset, Momentary. Changing
// it leaves the messages alone. An older firmware has no links.
import { ACTION, LINK, LOOP, MOMENTARY, TYPE, messageBytes, presetWrite, session } from "./lib.mjs";

const t = await session("link");
const { check, checkBytes, pedal, ui, q } = t;

const link = ui.quickLink();
const target = `${link}.querySelector("[role=combobox]")`;
const momentary = `${link}.querySelector("[role=switch]")`;
const isMomentary = () => q(`${momentary}?.getAttribute("aria-checked") ?? null`);

// The two messages preset 0 holds on the pedal: the link must not touch them.
const MESSAGES = [
  { type: TYPE.cc, action: ACTION.press, ccNumber: 7, ccValue: 100, midiChannel: 3 },
  { type: TYPE.loops, action: ACTION.secondPress, loops: [LOOP.on, LOOP.off, 0, 0, 0, 0, 0, LOOP.on, 0] },
];

const save = async (what, linkType, linkTarget) => {
  const before = await pedal.count();
  await ui.save();
  const sent = await pedal.since(before);
  checkBytes(
    `${what}: the bytes, messages untouched`,
    sent[0],
    presetWrite({ index: 0, bank: "BANK 0", name: "N000", messages: MESSAGES, linkType, linkTarget })
  );
  const held = await pedal.store("links[0]");
  check(
    `${what}: the pedal holds the link`,
    held.type === (linkType & ~MOMENTARY) && !!held.momentary === !!(linkType & MOMENTARY) && held.target === linkTarget,
    held
  );
};

await t.run(async () => {
  await t.open({
    setup: `(pedal) => {
      pedal.store.presets[0].splice(18, 34, ...${JSON.stringify(MESSAGES.map(messageBytes).flat())});
      pedal.store.links[9] = { type: 2, momentary: 1, target: 45 };
      pedal.store.links[10] = { type: 1, momentary: 0, target: 6 };
    }`,
  });

  // ---- None ---------------------------------------------------------------
  check("the link choices are None, Loop, Rack preset", (await q(`__ui.all(${ui.group(link, "Quick link")}, "button").map(__ui.textOf).join()`)) === "None,Loop,Rack preset");
  check("no link: None is chosen, no target, no Momentary", (await ui.chosen(link, "Quick link")) === "None" && !(await t.exists(target)) && !(await t.exists(momentary)));
  check("a Scene without a link offers no 2nd Press, but keeps the one it has", !(await t.offered(ui.select(ui.msg(1), "Action:"))).includes("2nd Press") && (await t.text(ui.select(ui.msg(2), "Action:"))) === "2nd Press");

  // ---- Loop ---------------------------------------------------------------
  await t.click(ui.choice(link, "Quick link", "Loop"));
  check("Loop: the first loop is the target", (await t.text(target)) === "L1.COMP", await t.text(target));
  check("Loop: its icon shows", await t.exists(`${link}.querySelector("svg.lucide-repeat")`));
  check("Loop: Momentary is offered, off", (await isMomentary()) === "false", await isMomentary());
  check("a linked preset offers 2nd Press", (await t.offered(ui.select(ui.msg(1), "Action:"))).includes("2nd Press"));
  check("the preset is marked unsaved", await t.says("Unsaved changes"));
  const loops = await t.offered(target);
  check(
    "the nine loops by name",
    loops.join() === "L1.COMP,L2.DRIVE,L3.FUZZ,L4.CHORUS,L5.DELAY,L6.REVERB,L7,S1.CLEAN,S2.LEAD",
    loops
  );
  await save("Loop L1", LINK.loop, 0);
  for (const [label, index] of [["L7", 6], ["S1.CLEAN", 7], ["S2.LEAD", 8]]) {
    await t.pick(target, label);
    await save(`Loop ${label}`, LINK.loop, index);
  }

  // ---- Momentary ----------------------------------------------------------
  await t.click(momentary);
  check("Momentary is on", (await isMomentary()) === "true");
  check("its hint shows", await t.says("the release toggles it back"));
  await save("Loop S2, momentary: bit 6 of the type byte", LINK.loop | MOMENTARY, 8);

  // ---- Rack preset --------------------------------------------------------
  await t.click(ui.choice(link, "Quick link", "Rack preset"));
  check("Rack preset: the target starts at rack preset 0, with its number", (await t.text(target)) === "000 A.R000", await t.text(target));
  check("Rack preset: its icon shows", await t.exists(`${link}.querySelector("svg.lucide-speaker")`));
  check("Momentary stays on from Loop to Rack preset", (await isMomentary()) === "true");
  await save("Rack preset 0, momentary", LINK.rack | MOMENTARY, 0);
  await t.pick(target, "127 H.R127");
  await save("Rack preset 127, momentary", LINK.rack | MOMENTARY, 127);
  await t.click(momentary);
  await t.pick(target, "045 F.R045");
  await save("Rack preset 45", LINK.rack, 45);

  // ---- back to None -------------------------------------------------------
  await t.click(momentary);
  await t.click(ui.choice(link, "Quick link", "None"));
  check("None: the target and Momentary go", !(await t.exists(target)) && !(await t.exists(momentary)));
  await save("None", LINK.none, 0);
  await t.click(ui.choice(link, "Quick link", "Loop"));
  check("a link chosen after None is not momentary", (await isMomentary()) === "false");
  await save("Loop L1 again", LINK.loop, 0);
  check(
    "through all of it the messages show as they were",
    (await t.text(ui.select(ui.msg(1), "Type:"))) === "Control Change" &&
      (await t.text(ui.select(ui.msg(1), "CC Number:"))) === "7" &&
      (await t.text(ui.select(ui.msg(2), "Type:"))) === "Loops" &&
      (await ui.chosen(ui.msg(2), "Channel: CLEAN")) === "On"
  );

  // ---- links the pedal has ------------------------------------------------
  await t.pick(ui.select(null, "Presets:"), "B.N009");
  await t.until(`__ui.input(null, "Short name:").value === "N009"`);
  check(
    "a momentary rack link is read from the pedal",
    (await ui.chosen(link, "Quick link")) === "Rack preset" && (await t.text(target)) === "045 F.R045" && (await isMomentary()) === "true",
    [await ui.chosen(link, "Quick link"), await t.text(target), await isMomentary()]
  );
  await t.pick(ui.select(null, "Presets:"), "C.N010");
  await t.until(`__ui.input(null, "Short name:").value === "N010"`);
  check(
    "a loop link is read from the pedal",
    (await ui.chosen(link, "Quick link")) === "Loop" && (await t.text(target)) === "L7" && (await isMomentary()) === "false",
    [await ui.chosen(link, "Quick link"), await t.text(target), await isMomentary()]
  );

  // ---- firmware 1.1: the link bytes are ignored ----------------------------
  await t.open({
    setup: (pedal) => {
      pedal.config.firmware = "1.1";
    },
  });
  check("firmware 1.1: no link", (await ui.chosen(link, "Quick link")) === "None");
  await t.click(ui.choice(link, "Quick link", "Loop"));
  const before = await pedal.count();
  await ui.save();
  checkBytes("firmware 1.1: Save still sends the link bytes after the options byte", (await pedal.since(before))[0], presetWrite({ index: 0, bank: "BANK 0", name: "N000", linkType: LINK.loop, linkTarget: 0 }));
  check("firmware 1.1 takes the write and answers", await t.says("Saved"));
  await t.click(ui.button(null, "Reload"));
  await pedal.settle();
  check("read again from firmware 1.1 it is no link", (await ui.chosen(link, "Quick link")) === "None", await ui.chosen(link, "Quick link"));
});
