// Start-up: the app connects, reads preset 0, the preset ids, rack preset 0,
// the rack ids and the loop names, and shows them. Also an older firmware,
// and a pedal that is not there or doesn't answer.
import { REQUEST, nameBytes, request, session } from "./lib.mjs";

const t = await session("startup");
const { check, checkBytes, pedal, ui, q } = t;

const connected = () =>
  q(`document.querySelector("svg.lucide-circle")?.getAttribute("fill") === "green"`);
const tabNames = () => q(`__ui.tabs().map(__ui.textOf)`);

await t.run(async () => {
  // ---- no pedal yet -------------------------------------------------------
  await t.open({ plug: false });
  await t.sleep(1200);
  check("without a pedal the connection lamp is dark", !(await connected()));
  check("and nothing is sent", (await pedal.count()) === 0);
  await t.type(ui.input(null, "Short name:"), "NO PEDAL");
  await t.click(ui.button(null, "Save"));
  check('Save without a pedal: "Saving..."', await t.says("Saving..."));
  await t.sleep(3100);
  check("and after 3 s the page says it is not saved", await t.says("No answer from the pedal: not saved"));
  await t.open({ plug: false });
  await t.sleep(700);
  check(
    "the page stands with its placeholders",
    (await tabNames()).join() === "Preset 0,Preset 1,Preset 2,Preset 3,Preset 4,Preset 5,Preset 6,Preset 7",
    await tabNames()
  );

  // ---- the pedal appears --------------------------------------------------
  await q("__pedal.plug()");
  await t.started();
  check("with the pedal the connection lamp is green", await connected());
  const sent = await pedal.sent();
  check("the app sends five requests at start-up", sent.length === 5, sent.length);
  checkBytes("1: preset 0", sent[0], request(REQUEST.REQUEST_CONTROLLER_PRESET_STATE, 0));
  checkBytes("2: the preset ids", sent[1], request(REQUEST.REQUEST_CONTROLLER_PRESET_IDS));
  checkBytes("3: rack preset 0", sent[2], request(REQUEST.REQUEST_RACK_PRESET_STATE, 0));
  checkBytes("4: the rack preset ids", sent[3], request(REQUEST.REQUEST_RACK_PRESET_IDS));
  checkBytes("5: the loop names", sent[4], request(REQUEST.REQUEST_RACK_LOOP_NAMES));

  const sizes = (await q("__pedal.answers.map((bytes) => [bytes[2], bytes.length - 4])")).map((pair) => pair.join(":"));
  check(
    "the pedal's answers: a preset of 164 + 3 bytes, 128 ids of 19, a rack preset of 28, 9 loop names of 9",
    sizes.join() === "0:167,2:2432,1:28,3:2432,4:81",
    sizes
  );
  check(
    "the footswitch tabs show the names of bank 0",
    (await tabNames()).join() === "N000,N001,N002,N003,N004,N005,N006,N007",
    await tabNames()
  );
  check("tab A is the shown preset", (await q(`__ui.tab(0).dataset.state`)) === "active");
  check("the preset's name", (await t.value(ui.input(null, "Short name:"))) === "N000", await t.value(ui.input(null, "Short name:")));
  check("its bank's name", (await t.value(ui.input(null, "Bank name:"))) === "BANK 0", await t.value(ui.input(null, "Bank name:")));
  check("the preset select shows it", (await t.text(ui.select(null, "Presets:"))) === "A.N000", await t.text(ui.select(null, "Presets:")));
  check("Press again reads Scene", (await ui.chosen(null, "Press again"))?.startsWith("Scene"), await ui.chosen(null, "Press again"));
  check("no quick link", (await ui.chosen(ui.quickLink(), "Quick link")) === "None");
  check("eight messages, all None", (await q(`[1,2,3,4,5,6,7,8].map((n) => __ui.textOf(__ui.select(__ui.msg(n), "Type:"))).join()`)) === Array(8).fill("None").join());
  check("no unsaved mark, no save status", !(await t.says("Unsaved changes")) && !(await t.says("Saved")));

  const presets = await t.offered(ui.select(null, "Presets:"));
  check("the preset select lists all 128 presets", presets.length === 128, presets.length);
  check("with their letters and names", presets[0] === "A.N000" && presets[9] === "B.N009" && presets[127] === "H.N127", [presets[0], presets[9], presets[127]]);
  const banks = await (async () => {
    await t.click(ui.select(null, "Presets:"));
    await t.until("__ui.options().length > 0");
    const labels = await q(`__ui.all(null, "[role=listbox] [role=group] > div:first-child").map(__ui.textOf)`);
    await t.page.key("Escape");
    await t.until("__ui.options().length === 0");
    return labels;
  })();
  check("under their banks' numbers and names", banks.length === 16 && banks[0] === "00.BANK 0" && banks[15] === "15.BANK 15", banks);

  // ---- the rack pane shows what was read ----------------------------------
  await ui.pane("Rack unit");
  check("the rack pane shows rack preset 0", (await t.value(ui.input(null, "Name:"))) === "R000", await t.value(ui.input(null, "Name:")));
  check("and its bank", (await t.value(ui.input(null, "Bank name:"))) === "RB 0", await t.value(ui.input(null, "Bank name:")));
  const tiles = await q(`__ui.all(null, "[role=group]").map((group) => group.getAttribute("aria-label"))`);
  check(
    "its nine loops carry the loop names (L7 for the one without a name)",
    tiles.join() === "COMP,DRIVE,FUZZ,CHORUS,DELAY,REVERB,L7,CLEAN,LEAD",
    tiles
  );
  check("all off, as the pedal has them", (await q(`__ui.all(null, "[role=group]").map((group) => __ui.textOf(group.querySelector("button[aria-pressed=true]"))).join()`)) === Array(9).fill("Off").join());
  check("opening the rack pane sends nothing", (await pedal.count()) === 5, await pedal.count());

  // ---- Reset --------------------------------------------------------------
  // The editor holds what a reset wipes: an On/Off preset with a link, a
  // view with a slot, and an edit that is not saved.
  await ui.pane("Views");
  await pedal.settle();
  await pedal.set(`__pedal.store.options[0] = 1; __pedal.store.links[0] = { type: 1, momentary: 0, target: 3 }; __pedal.store.views[1][0] = { type: 1, momentary: 0, target: 2 }`);
  await ui.pane("Control unit");
  await t.click(ui.button(null, "Reload"));
  await t.until(`__ui.chosen(__ui.quickLink(), "Quick link") === "Loop"`);
  await t.sleep(700);
  await t.type(ui.input(null, "Short name:"), "STALE");
  check("before the reset: an On/Off preset with a link and an unsaved edit", (await ui.chosen(null, "Press again"))?.startsWith("On/Off") && (await t.says("Unsaved changes")));
  const beforeReset = await pedal.count();
  await pedal.confirms();
  await pedal.answerConfirm(false);
  await t.click(ui.button(null, "Reset"));
  const question = await pedal.confirms();
  check("Reset asks first", question.length === 1 && question[0] === "Are you sure?", question);
  check("answered no: nothing is sent, the edit stays", (await pedal.count()) === beforeReset && (await t.value(ui.input(null, "Short name:"))) === "STALE");
  await pedal.answerConfirm(true);
  await t.click(ui.button(null, "Reset"));
  await pedal.settle();
  checkBytes("answered yes: the reset request", (await pedal.sent())[beforeReset], request(REQUEST.RESET));
  check("nothing else is sent while the pedal rewrites its presets", (await pedal.count()) === beforeReset + 1, await pedal.count());
  const asked = await pedal.confirms();
  check("the unsaved edit raises no question of its own", asked.join() === "Are you sure?", asked);
  check(
    "at once the editor shows nothing of the old pedal: no names, no edit, no mark",
    (await tabNames())[0] === "Preset 0" && (await t.value(ui.input(null, "Short name:"))) === "" && !(await t.says("Unsaved changes")) && !(await q(`document.querySelector('[title="Unsaved changes"]') !== null`)) && (await ui.chosen(ui.quickLink(), "Quick link")) === "None",
    [await tabNames(), await t.value(ui.input(null, "Short name:"))]
  );
  check("the pedal is back to its factory names", (await pedal.name("presets[9].slice(0, 9)")) === "P1" && (await pedal.name("bankNames[1]")) === "B1" && (await pedal.name("rackPresets[9].slice(0, 9)")) === "RP1");
  // Then everything is read again, as at start-up, and the views.
  await t.until(`__pedal.sent.length >= ${beforeReset} + 10`, 9000);
  await pedal.settle();
  const reread = await pedal.since(beforeReset + 1);
  const wanted = [
    request(REQUEST.REQUEST_CONTROLLER_PRESET_STATE, 0),
    request(REQUEST.REQUEST_CONTROLLER_PRESET_IDS),
    request(REQUEST.REQUEST_RACK_PRESET_STATE, 0),
    request(REQUEST.REQUEST_RACK_PRESET_IDS),
    request(REQUEST.REQUEST_RACK_LOOP_NAMES),
    request(REQUEST.REQUEST_VIEW_STATE, 0),
    request(REQUEST.REQUEST_VIEW_STATE, 1),
    request(REQUEST.REQUEST_VIEW_STATE, 2),
    request(REQUEST.REQUEST_VIEW_STATE, 3),
  ];
  check("after the reset: preset 0, the ids, rack preset 0, the rack ids, the loop names, the four views", reread.length === 9 && reread.every((bytes, index) => bytes.join() === wanted[index].join()), reread.map((bytes) => bytes.slice(2, -1)));
  const waited = await q(`__pedal.sentAt[${beforeReset} + 1] - __pedal.sentAt[${beforeReset}]`);
  check("the pedal gets 2 s before it is asked for anything", waited >= 2000 && waited < 4000, Math.round(waited));
  check("every request was answered, but the NAMplifire view's: a firmware with three views", (await q(`__pedal.answers.slice(-8).map((bytes) => bytes[2]).join()`)) === "0,2,1,3,4,7,7,7", await q(`__pedal.answers.slice(-8).map((bytes) => bytes[2])`));
  check(
    "the editor shows the pedal as the reset left it: P0 to P7 in B0, a Scene without a link",
    (await tabNames()).join() === "P0,P1,P2,P3,P4,P5,P6,P7" && (await t.value(ui.input(null, "Short name:"))) === "P0" && (await t.value(ui.input(null, "Bank name:"))) === "B0" && (await ui.chosen(null, "Press again"))?.startsWith("Scene") && (await ui.chosen(ui.quickLink(), "Quick link")) === "None",
    [await tabNames(), await ui.chosen(null, "Press again"), await ui.chosen(ui.quickLink(), "Quick link")]
  );
  check("without a mark, and closing the page would not ask", !(await t.says("Unsaved changes")) && !(await q(`!window.dispatchEvent(new Event("beforeunload", { cancelable: true }))`)));
  // Saved now, it is what the pedal has.
  const afterReset = await pedal.count();
  await t.click(ui.button(null, "Save"));
  await pedal.settle();
  check("a Save after the reset writes the factory preset back, nothing stale", (await pedal.since(afterReset))[0]?.slice(13, 22).join() === nameBytes("P0").join() && (await pedal.since(afterReset))[0]?.slice(-4).join() === "0,0,0,247", (await pedal.since(afterReset))[0]?.slice(4, 22));
  await ui.pane("Rack unit");
  check("the Rack pane shows the factory rack preset", (await t.value(ui.input(null, "Name:"))) === "RP0" && (await t.value(ui.input(null, "Bank name:"))) === "RB0" && (await t.text(ui.select(null, "Presets:"))) === "000 A.RP0", [await t.value(ui.input(null, "Name:")), await t.text(ui.select(null, "Presets:"))]);
  await ui.pane("Views");
  await pedal.settle();
  check("the Views pane shows the factory views: View 2 empty again", (await t.text(`${ui.tab(0)}.querySelector("span")`)) === "8 of 8 set" && (await t.text(`${ui.tab(1)}.querySelector("span")`)) === "empty", await t.text(`${ui.tab(1)}.querySelector("span")`));

  // ---- firmware 1.1: no link bytes ----------------------------------------
  await t.open({
    setup: (pedal) => {
      pedal.config.firmware = "1.1";
      pedal.store.options[0] = 1;
      // A link the old firmware knows nothing about: it must not show.
      pedal.store.links[0] = { type: 1, momentary: 1, target: 3 };
    },
  });
  const answer = await q("__pedal.answers[0]");
  check("firmware 1.1 answers a preset with 165 bytes (no link)", answer.length === 4 + 165, answer.length);
  check("the editor reads it as no link", (await ui.chosen(ui.quickLink(), "Quick link")) === "None", await ui.chosen(ui.quickLink(), "Quick link"));
  check("and reads its options byte: On/Off", (await ui.chosen(null, "Press again"))?.startsWith("On/Off"), await ui.chosen(null, "Press again"));
  check("the names are there", (await tabNames())[7] === "N007");

  // ---- firmware 1.0: no options byte either -------------------------------
  await t.open({
    setup: (pedal) => {
      pedal.config.firmware = "1.0";
    },
  });
  const oldest = await q("__pedal.answers[0]");
  check("firmware 1.0 answers a preset with 164 bytes", oldest.length === 4 + 164, oldest.length);
  check("the editor reads it as a Scene without a link", (await ui.chosen(null, "Press again"))?.startsWith("Scene") && (await ui.chosen(ui.quickLink(), "Quick link")) === "None");

  // ---- a pedal that doesn't answer ----------------------------------------
  await t.open({
    setup: (pedal) => {
      pedal.config.answers = false;
    },
  });
  check("a silent pedal still gets the five requests", (await pedal.count()) === 5);
  check("the lamp is green: the port is there", await connected());
  check("the page keeps its placeholders", (await tabNames())[0] === "Preset 0", await tabNames());
});
