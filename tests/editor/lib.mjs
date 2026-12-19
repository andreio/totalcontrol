// What the editor tests share: a browser with the app and the fake pedal in
// it, the gestures of a user, the checks, and the bytes the firmware expects.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

// The headless-Chrome driver of the display tools, in the firmware's repo.
const DRIVER =
  process.env.CDP_DRIVER ??
  join(
    process.env.HOME,
    "projects/totalcontrol_teensy/Total Control/tools/nextion-hmi/dev/cdp.mjs"
  );
const APP = process.env.EDITOR_URL ?? "http://localhost:5311/";
const { launch } = await import(pathToFileURL(DRIVER).href);

const J = JSON.stringify;

// ---- The bytes, from the firmware's src/types.h and src/sysex.cpp ----------

export const REQUEST = {
  REQUEST_CONTROLLER_PRESET_STATE: 0,
  SEND_CONTROLLER_PRESET_STATE: 1,
  REQUEST_RACK_PRESET_STATE: 2,
  SEND_RACK_PRESET_STATE: 3,
  REQUEST_RACK_LOOP_NAMES: 4,
  SEND_RACK_LOOP_NAMES: 5,
  REQUEST_CONTROLLER_PRESET_IDS: 6,
  REQUEST_RACK_PRESET_IDS: 7,
  PING: 8,
  RESET: 9,
  REQUEST_VIEW_STATE: 11,
  SEND_VIEW_STATE: 12,
};
export const RESPONSE = {
  RECEIVE_CONTROLLER_PRESET_STATE: 0,
  RECEIVE_RACK_PRESET_STATE: 1,
  RECEIVE_CONTROLLER_PRESET_IDS: 2,
  RECEIVE_RACK_PRESET_IDS: 3,
  RECEIVE_RACK_LOOP_NAMES: 4,
  PONG: 5,
  RECEIVE_VIEW_STATE: 7,
};
// MSG_TYPE and MSG_ACTION.
export const TYPE = {
  none: 0,
  pc: 1,
  cc: 2,
  loops: 3,
  rack: 4,
  note: 5,
  realtime: 6,
  delay: 7,
  bank: 8,
  preset: 9,
  pcScroll: 10,
  ccScroll: 11,
  tae: 12,
  mode: 13,
};
export const ACTION = {
  none: 0,
  press: 1,
  release: 2,
  longPress: 3,
  longPressRelease: 4,
  tap: 5,
  secondPress: 6,
  doubleTap: 7,
  onLeave: 8,
};
// LOOP_TOGGLE.
export const LOOP = { keep: 0, on: 1, off: 2, toggle: 3 };
// LINK_TYPE, and LINK_MOMENTARY in the same byte.
export const LINK = {
  none: 0,
  loop: 1,
  rack: 2,
  preset: 3,
  bankPreset: 4,
  function: 5,
};
export const MOMENTARY = 0x40;

const sysex = (request, payload) => [0xf0, 23, request, ...payload, 0xf7];

// PresetName: 8 characters and a zero, char[9].
export const nameBytes = (name) => {
  const bytes = Array.from({ length: 9 }, () => 0);
  for (let i = 0; i < name.length && i < 8; i++) {
    bytes[i] = name.charCodeAt(i);
  }
  return bytes;
};

// Message: 17 bytes, in the order of the struct.
export const messageBytes = ({
  type = 0,
  action = 0,
  ccNumber = 0,
  pcNumber = 0,
  ccValue = 0,
  midiChannel = 0,
  omni = 0,
  rackPreset = 0,
  loops = [0, 0, 0, 0, 0, 0, 0, 0, 0],
} = {}) => [
  type,
  action,
  ccNumber,
  pcNumber,
  ccValue,
  midiChannel,
  omni,
  rackPreset,
  ...loops,
];

// SEND_CONTROLLER_PRESET_STATE: ControllerState (index, bankName, presetName,
// toggleName, 8 messages: 164 bytes), the options byte, the link's type byte
// and its target.
export const presetWrite = ({
  index,
  bank,
  name,
  toggle = "",
  messages = [],
  options = 0,
  linkType = 0,
  linkTarget = 0,
}) =>
  sysex(REQUEST.SEND_CONTROLLER_PRESET_STATE, [
    index,
    ...nameBytes(bank),
    ...nameBytes(name),
    ...nameBytes(toggle),
    ...Array.from({ length: 8 }, (_, slot) =>
      messageBytes(messages[slot])
    ).flat(),
    options,
    linkType,
    linkTarget,
  ]);

// SEND_RACK_PRESET_STATE: RackState (index, bankName, presetName, 9 loops).
export const rackWrite = ({ index, bank, name, loops }) =>
  sysex(REQUEST.SEND_RACK_PRESET_STATE, [
    index,
    ...nameBytes(bank),
    ...nameBytes(name),
    ...loops,
  ]);

// SEND_RACK_LOOP_NAMES: 9 names.
export const loopNamesWrite = (names) =>
  sysex(REQUEST.SEND_RACK_LOOP_NAMES, names.map(nameBytes).flat());

// SEND_VIEW_STATE: the view, then type and target of its 8 slots.
export const viewWrite = (view, slots) =>
  sysex(REQUEST.SEND_VIEW_STATE, [view, ...slots.flat()]);

export const request = (type, ...payload) => sysex(type, payload);

export const hex = (bytes) =>
  bytes.map((byte) => byte.toString(16).padStart(2, "0")).join(" ");

// Where two messages differ, for the line of a failed check.
export const difference = (got, want) => {
  if (!got) {
    return "nothing was sent";
  }
  if (got.length !== want.length) {
    return `${got.length} bytes, expected ${want.length}: ${hex(got)}`;
  }
  const at = got.findIndex((byte, index) => byte !== want[index]);
  return at < 0
    ? ""
    : `byte ${at} is ${got[at]}, expected ${want[at]} (payload byte ${at - 3})`;
};
export const same = (got, want) =>
  !!got && got.length === want.length && difference(got, want) === "";

// ---- A test: one browser, one line per check -------------------------------

export async function session(name) {
  const profile = mkdtempSync(join(tmpdir(), "editor-test-"));
  const page = await launch("about:blank", profile, [1500, 1000]);
  const state = { failed: 0, passed: 0, loads: 0, errors: [] };
  console.log(`== ${name}`);

  const check = (what, ok, detail) => {
    if (ok) {
      state.passed++;
    } else {
      state.failed++;
    }
    const shown =
      ok || detail === undefined
        ? ""
        : "  " + (typeof detail === "string" ? detail : J(detail));
    console.log(`${ok ? "ok  " : "FAIL"} ${what}${shown}`);
    return !!ok;
  };
  // A check of bytes: says where they differ.
  const checkBytes = (what, got, want) =>
    check(what, same(got, want), difference(got, want));

  const q = (js) => page.eval(js);
  const until = async (js, timeout = 8000) => {
    const start = Date.now();
    while (Date.now() - start < timeout) {
      const value = await q(js);
      if (value) {
        return value;
      }
      await page.sleep(25);
    }
    throw new Error(`timeout waiting for ${js}`);
  };

  // The errors of the page shown now, before it goes.
  const harvest = async () => {
    const errors = (await q("window.__pedal ? __pedal.errors.splice(0) : []")) ?? [];
    state.errors.push(...errors);
    return errors;
  };

  // The errors of the page since the last look, for a check of its own:
  // they don't count again at the end.
  const takeErrors = async () =>
    (await q("window.__pedal ? __pedal.errors.splice(0) : []")) ?? [];

  // ---- the pedal ----
  const pedal = {
    // Every message the app sent.
    sent: () => q("__pedal.sent"),
    count: () => q("__pedal.sent.length"),
    // What the app sent after the first `from` messages.
    since: (from) => q(`__pedal.sent.slice(${from})`),
    // The last message of a request type.
    last: (type) =>
      q(`__pedal.sent.filter((bytes) => bytes[2] === ${type}).at(-1) ?? null`),
    store: (path) => q(`__pedal.store.${path}`),
    // A stored name as text.
    name: (path) => q(`__pedal.text(__pedal.store.${path})`),
    set: (js) => q(`(() => { ${js}; __pedal.keep(); })()`),
    confirms: () => q("__pedal.confirms.splice(0)"),
    answerConfirm: (answer) => q(`__pedal.confirmAnswer = ${answer}`),
    // Waits for the answers to what was sent to arrive.
    settle: async () => {
      await page.sleep(80);
    },
  };

  // ---- opening the app ----
  // setup: a function of the pedal, run in the page before the pedal is
  // plugged in. keep: the pedal holds what it held before (a reload).
  const open = async ({ setup, keep = false, plug = true, ready = true } = {}) => {
    await harvest();
    const token = ++state.loads;
    const url = `${APP}?${keep ? "keep" : "fresh"}&t=${token}`;
    await q(`location.href = ${J(url)}`);
    await until(
      `location.search.includes("t=${token}") && document.readyState === "complete" && window.__pedal !== undefined && document.querySelector("[role=tab]") !== null`
    );
    if (setup) {
      await q(`(${setup})(window.__pedal)`);
    }
    if (plug) {
      await q("__pedal.plug()");
    }
    if (plug && ready) {
      await started();
    }
  };
  // The app's start-up reads: five requests, half a second apart.
  const started = async () => {
    await until("__pedal.sent.length >= 5", 10000);
    await pedal.settle();
  };

  // ---- gestures ----
  const rectOf = async (expr) => {
    const rect = await q(
      `(() => { const e = ${expr}; if (!e) return null; e.scrollIntoView({ block: "center", inline: "nearest" }); const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; })()`
    );
    if (!rect) {
      throw new Error(`not on the page: ${expr}`);
    }
    return rect;
  };
  // Waits until the element stays where it is (a list fades in and grows).
  const settledRect = async (expr) => {
    let before = await rectOf(expr);
    for (let i = 0; i < 80; i++) {
      await page.sleep(30);
      const now = await rectOf(expr);
      if (J(now) === J(before) && now.w > 0 && now.y >= 0) {
        return now;
      }
      before = now;
    }
    throw new Error(`never came to rest: ${expr}`);
  };
  const clickRect = async (rect) => {
    const x = rect.x + rect.w / 2;
    const y = rect.y + rect.h / 2;
    await page.mouse("mouseMoved", x, y, { buttons: 0 });
    await page.click(x, y);
  };
  const click = async (expr) => {
    await clickRect(await rectOf(expr));
    await page.sleep(40);
  };
  // Opens a select and answers what it offers.
  const openSelect = async (expr) => {
    await click(expr);
    try {
      await until("__ui.options().length > 0", 3000);
    } catch {
      throw new Error(`the select did not open: ${expr}`);
    }
    return q("__ui.optionTexts()");
  };
  const closeSelect = async () => {
    await page.key("Escape");
    await until("__ui.options().length === 0");
    await page.sleep(60);
  };
  // Chooses an option of a select by what it reads.
  const pick = async (expr, option) => {
    const offered = await openSelect(expr);
    if (!offered.includes(option)) {
      await closeSelect();
      throw new Error(`${expr} has no option ${J(option)}: ${J(offered)}`);
    }
    await clickRect(await settledRect(`__ui.option(${J(option)})`));
    await until("__ui.options().length === 0");
    await page.sleep(60);
  };
  // What a select offers, without choosing.
  const offered = async (expr) => {
    const texts = await openSelect(expr);
    await closeSelect();
    return texts;
  };
  // Replaces what an input holds.
  const type = async (expr, text) => {
    await click(expr);
    await q(
      `(() => { const e = ${expr}; e.focus(); e.select(); document.execCommand("delete"); })()`
    );
    if (text) {
      await page.type(text);
    }
    await page.sleep(40);
  };
  // Sets a slider the way a user types a value: a click on the value beside
  // the track, the text, Enter.
  const slide = async (expr, text) => {
    const box = `${expr}.parentElement`;
    await click(`${box}.querySelector("button")`);
    await until(`${box}.querySelector("input") === document.activeElement`, 3000);
    await q(`${box}.querySelector("input").select()`);
    await page.type(text);
    await page.key("Enter");
    await until(`${box}.querySelector("input") === null`, 3000);
    await page.sleep(40);
  };
  // A press at a place on a slider's track (0 its low end, 1 its high end),
  // dragged to another; the rail is the track's first child.
  const drag = async (expr, from, to) => {
    const rail = await rectOf(`${expr}.firstElementChild`);
    const y = rail.y + rail.h / 2;
    await page.drag(rail.x + rail.w * from, y, rail.x + rail.w * to, y);
    await page.sleep(40);
  };
  // What a slider reads, as the value beside it shows.
  const reads = (expr) => q(`(${expr})?.getAttribute("aria-valuetext") ?? null`);
  const text = (expr) => q(`(() => { const e = ${expr}; return e ? __ui.textOf(e) : null; })()`);
  const value = (expr) => q(`(${expr})?.value ?? null`);
  const exists = (expr) => q(`(${expr}) != null`);
  const says = (words) => q(`__ui.says(${J(words)})`);

  // ---- the editor's places ----
  const ui = {
    // The Editor select at the top: "Control unit", "Rack unit", "Views".
    pane: (label) => pick(`__ui.select(null, "Editor:")`, label),
    // A message of the shown preset, 1-8.
    msg: (number) => `__ui.msg(${number})`,
    select: (scope, label) => `__ui.select(${scope}, ${J(label)})`,
    slider: (scope, label) => `__ui.slider(${scope}, ${J(label)})`,
    input: (scope, label) => `__ui.input(${scope}, ${J(label)})`,
    toggle: (scope, label) => `__ui.toggle(${scope}, ${J(label)})`,
    button: (scope, label) => `__ui.button(${scope}, ${J(label)})`,
    group: (scope, label) => `__ui.group(${scope}, ${J(label)})`,
    choice: (scope, label, option) =>
      `__ui.choice(${scope}, ${J(label)}, ${J(option)})`,
    chosen: (scope, label) => q(`__ui.chosen(${scope}, ${J(label)})`),
    quickLink: () => "__ui.quickLink()",
    slot: (number) => `__ui.slot(${number})`,
    tab: (index) => `__ui.tab(${index})`,
    // Sets the type of a message, and its action when one is given.
    setType: async (number, typeLabel) =>
      pick(ui.select(ui.msg(number), "Type:"), typeLabel),
    setAction: async (number, actionLabel) =>
      pick(ui.select(ui.msg(number), "Action:"), actionLabel),
    // Save of the Control pane, and the pedal's answer.
    save: async () => {
      await click(ui.button(null, "Save"));
      await pedal.settle();
    },
  };

  const done = async () => {
    await harvest();
    const exceptions = page.logs.filter((line) => line.startsWith("EXCEPTION"));
    const errors = [...state.errors, ...exceptions];
    check(
      `no errors on the console (${state.loads} page loads)`,
      errors.length === 0,
      [...new Set(errors)].slice(0, 5)
    );
    await page.close();
    // Chrome is still writing its profile while it goes.
    try {
      rmSync(profile, { recursive: true, force: true, maxRetries: 20, retryDelay: 150 });
    } catch {
      // Left in the temporary folder.
    }
    console.log(
      `-- ${name}: ${state.passed} passed, ${state.failed} failed`
    );
    process.exit(state.failed ? 1 : 0);
  };

  // A test that throws (something was not on the page) fails with a line,
  // and still closes its browser.
  const run = async (body) => {
    try {
      await body();
    } catch (error) {
      check(`the test ran to its end`, false, error.message);
      // The page as it stood, when EDITOR_TEST_SHOTS names a folder.
      if (process.env.EDITOR_TEST_SHOTS) {
        await page.shot(join(process.env.EDITOR_TEST_SHOTS, `${name}-failed.png`));
      }
    }
    await done();
  };

  return {
    page,
    q,
    until,
    check,
    checkBytes,
    pedal,
    open,
    started,
    harvest,
    takeErrors,
    click,
    pick,
    offered,
    type,
    slide,
    drag,
    reads,
    text,
    value,
    exists,
    says,
    ui,
    run,
    sleep: page.sleep,
  };
}
