// A stand-in for the pedal, for the editor tests. It is put into the page
// before the app's code (see vite.config.mjs) and replaces
// navigator.requestMIDIAccess with a port named "Total Control".
//
// It holds what the pedal holds (128 presets with options and links, 128 rack
// presets, the bank names, the loop names, 3 views) and answers every SysEx
// request as the firmware does. The layouts and the rules are taken from the
// firmware (src/sysex.cpp, src/types.h, src/links.cpp), not from the editor:
// keep it that way, or the tests only prove that the editor agrees with
// itself.
//
// For a test, as window.__pedal:
//   store           what the pedal holds (bytes)
//   config          which firmware it is, and whether it answers
//   sent            every message the app sent, in order
//   plug()          the pedal appears: until then MIDI has no such port
//   inject(bytes)   bytes from the pedal that no request asked for
//   errors          console.error calls and uncaught errors of the page
//   confirms        the questions the app asked with confirm()
(() => {
  "use strict";

  // src/sysex.cpp
  const SYSEX_START = 0xf0;
  const SYSEX_STOP = 0xf7;
  const SYSEX_DEV = 23;
  const SYSEX_FRAME_SIZE = 4; // F0, the device and the request; F7
  // The Teensy core hands a longer message to the firmware in pieces
  // (cores/teensy4/usb_midi.h), and the firmware drops pieces.
  const USB_MIDI_SYSEX_MAX = 290;

  // src/types.h
  const REQUEST = {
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
  const RESPONSE = {
    RECEIVE_CONTROLLER_PRESET_STATE: 0,
    RECEIVE_RACK_PRESET_STATE: 1,
    RECEIVE_CONTROLLER_PRESET_IDS: 2,
    RECEIVE_RACK_PRESET_IDS: 3,
    RECEIVE_RACK_LOOP_NAMES: 4,
    PONG: 5,
    RECEIVE_VIEW_STATE: 7,
  };
  const PRESET_COUNT = 128;
  const BANK_COUNT = 16;
  const PRESETS_PER_BANK = 8;
  const RACK_PRESET_COUNT = 128;
  const RACK_LOOP_COUNT = 9;
  const VIEW_COUNT = 3;
  const VIEW_SLOTS = 8;
  const VIEW_FUNCTION_COUNT = 5;
  const NAME_SIZE = 9; // PresetName: char[9]
  const MESSAGE_SIZE = 17; // Message
  const CONTROLLER_PRESET_SIZE = 2 * NAME_SIZE + 8 * MESSAGE_SIZE; // 154
  const CONTROLLER_STATE_SIZE = 1 + NAME_SIZE + CONTROLLER_PRESET_SIZE; // 164
  const RACK_PRESET_SIZE = NAME_SIZE + RACK_LOOP_COUNT; // 18
  const RACK_STATE_SIZE = 1 + NAME_SIZE + RACK_PRESET_SIZE; // 28
  const LINK_SIZE = 2;
  const VIEW_SIZE = VIEW_SLOTS * LINK_SIZE;
  const ON_OFF_OPTION = 1;
  const LINK = { NONE: 0, LOOP: 1, RACK: 2, PRESET: 3, BANK_PRESET: 4, FUNCTION: 5 };
  const LINK_MOMENTARY = 0x40;
  const LOOP_UNSET = 2;

  const name = (text) => {
    const bytes = Array.from({ length: NAME_SIZE }, () => 0);
    for (let i = 0; i < text.length && i < NAME_SIZE; i++) {
      bytes[i] = text.charCodeAt(i);
    }
    return bytes;
  };
  const text = (bytes) => {
    const end = bytes.indexOf(0);
    return String.fromCharCode(...(end < 0 ? bytes : bytes.slice(0, end)));
  };
  const zeros = (length) => Array.from({ length }, () => 0);
  const pad3 = (number) => number.toString().padStart(3, "0");

  // src/links.cpp: linkOfBytes, checkLink, linkTypeByte, setDefaultViews.
  const noLink = () => ({ type: LINK.NONE, momentary: 0, target: 0 });
  const linkTargetCount = (type) =>
    ({
      [LINK.LOOP]: RACK_LOOP_COUNT,
      [LINK.RACK]: RACK_PRESET_COUNT,
      [LINK.PRESET]: PRESET_COUNT,
      [LINK.BANK_PRESET]: PRESETS_PER_BANK,
      [LINK.FUNCTION]: VIEW_FUNCTION_COUNT,
    }[type] ?? 0);
  const linkOfBytes = (type, target) => {
    const kind = type & ~LINK_MOMENTARY;
    if (kind > LINK.FUNCTION) {
      return noLink();
    }
    return { type: kind, momentary: type & LINK_MOMENTARY ? 1 : 0, target };
  };
  const checkLink = (link, lastType) => {
    if (link.type > lastType || link.target >= linkTargetCount(link.type)) {
      return noLink();
    }
    const momentary =
      link.type === LINK.LOOP || link.type === LINK.RACK ? link.momentary : 0;
    return { type: link.type, momentary, target: link.target };
  };
  const linkTypeByte = (link) =>
    link.type | (link.momentary ? LINK_MOMENTARY : 0);
  const defaultViews = () =>
    Array.from({ length: VIEW_COUNT }, (_, view) =>
      Array.from({ length: VIEW_SLOTS }, (_, slot) => {
        if (view !== 0) {
          return noLink();
        }
        return slot < 4
          ? { type: LINK.BANK_PRESET, momentary: 0, target: slot }
          : { type: LINK.LOOP, momentary: 0, target: slot - 4 };
      })
    );

  // What a test starts from: every name tells which preset or bank it is, so
  // a mix-up shows. Loop 7 has no name (the editor then shows "L7").
  const LOOP_NAMES = ["COMP", "DRIVE", "FUZZ", "CHORUS", "DELAY", "REVERB", "", "CLEAN", "LEAD"];
  const freshStore = () => ({
    // ControllerPreset: presetName, toggleName, 8 messages.
    presets: Array.from({ length: PRESET_COUNT }, (_, index) => [
      ...name(`N${pad3(index)}`),
      ...zeros(NAME_SIZE + 8 * MESSAGE_SIZE),
    ]),
    bankNames: Array.from({ length: BANK_COUNT }, (_, bank) => name(`BANK ${bank}`)),
    options: zeros(PRESET_COUNT),
    links: Array.from({ length: PRESET_COUNT }, noLink),
    // RackPreset: presetName, 9 loops.
    rackPresets: Array.from({ length: RACK_PRESET_COUNT }, (_, index) => [
      ...name(`R${pad3(index)}`),
      ...Array.from({ length: RACK_LOOP_COUNT }, () => LOOP_UNSET),
    ]),
    rackBankNames: Array.from({ length: BANK_COUNT }, (_, bank) => name(`RB ${bank}`)),
    loopNames: LOOP_NAMES.map(name),
    views: defaultViews(),
  });

  const freshConfig = () => ({
    // "1.2": as src/sysex.cpp is now.
    // "1.1": before links and views. A preset is answered with its options
    //        byte and no link bytes, the link bytes of a write are ignored and
    //        the view requests are not answered.
    // "1.0": before "Press again" too: no options byte either.
    // "newer": as 1.2, but it keeps the type and target bytes of a link or
    //        of a slot as they are sent: a firmware with types this editor
    //        doesn't know.
    firmware: "1.2",
    // false: the pedal takes everything and answers nothing.
    answers: true,
    // Requests that get no answer (the others do), by number.
    mute: [],
    // How long an answer takes, in ms.
    delay: 5,
    // How long a factory reset keeps the pedal from reading anything, in ms.
    resetMs: 600,
  });

  const STORAGE_KEY = "fakePedal";
  let store = freshStore();
  let config = freshConfig();
  // A page opened with ?keep reads what the pedal held before the reload.
  if (/[?&]keep\b/.test(location.search)) {
    try {
      const kept = JSON.parse(sessionStorage.getItem(STORAGE_KEY));
      if (kept) {
        store = kept.store;
        config = kept.config;
      }
    } catch {
      // Nothing kept.
    }
  } else {
    sessionStorage.removeItem(STORAGE_KEY);
  }
  const keep = () =>
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ store, config }));

  const pedal = {
    REQUEST,
    RESPONSE,
    LINK,
    store,
    config,
    sent: [],
    // When each of them was sent (performance.now()).
    sentAt: [],
    // Messages the browser would have refused to send.
    refused: [],
    // Every answer, as the bytes that went to the app.
    answers: [],
    errors: [],
    confirms: [],
    confirmAnswer: true,
    // (bytes, response type) => bytes, or null for no answer: cuts or garbles
    // answers. Set by a test.
    mangle: null,
    name,
    text,
    keep,
  };

  // While the pedal is busy it reads nothing: messages wait their turn.
  let busyUntil = 0;

  // The answers, in the order the firmware sends them.
  const input = {
    id: "fake-pedal-in",
    name: "Total Control",
    manufacturer: "Fake",
    type: "input",
    state: "connected",
    connection: "open",
    onmidimessage: null,
  };
  const deliver = (bytes) => {
    setTimeout(() => {
      pedal.answers.push(bytes);
      input.onmidimessage?.({
        data: new Uint8Array(bytes),
        timeStamp: performance.now(),
        target: input,
      });
    }, config.delay);
  };
  pedal.inject = deliver;

  // sendResponse: usbMIDI.sendSysEx adds F0 and F7 around the device, the
  // response type and the data.
  const sendResponse = (data, responseType) => {
    let bytes = [SYSEX_START, SYSEX_DEV, responseType, ...data, SYSEX_STOP];
    if (pedal.mangle) {
      bytes = pedal.mangle(bytes, responseType);
      if (!bytes) {
        return;
      }
    }
    deliver(bytes);
  };

  const hasOptions = () => config.firmware !== "1.0";
  const hasLinks = () => config.firmware === "1.2" || config.firmware === "newer";
  // A firmware that knows more types keeps them.
  const stored = (link, lastType) =>
    config.firmware === "newer" ? link : checkLink(link, lastType);
  const rawLink = (type, target) =>
    config.firmware === "newer"
      ? { type: type & ~LINK_MOMENTARY, momentary: type & LINK_MOMENTARY ? 1 : 0, target }
      : linkOfBytes(type, target);

  const sendPresetIds = (presets, bankNames, responseType) => {
    const data = [];
    for (let index = 0; index < PRESET_COUNT; index++) {
      // PresetID: index, presetName, bankName.
      data.push(
        index,
        ...presets[index].slice(0, NAME_SIZE),
        ...bankNames[Math.floor(index / PRESETS_PER_BANK)]
      );
    }
    sendResponse(data, responseType);
  };
  const sendControllerPresetIds = () =>
    sendPresetIds(store.presets, store.bankNames, RESPONSE.RECEIVE_CONTROLLER_PRESET_IDS);
  const sendRackPresetIds = () =>
    sendPresetIds(store.rackPresets, store.rackBankNames, RESPONSE.RECEIVE_RACK_PRESET_IDS);

  // ControllerState (index, bankName, preset), then the options byte and the
  // two bytes of the link.
  const sendControllerState = (index) => {
    const data = [
      index,
      ...store.bankNames[Math.floor(index / PRESETS_PER_BANK)],
      ...store.presets[index],
    ];
    if (hasOptions()) {
      data.push(store.options[index] & ON_OFF_OPTION ? ON_OFF_OPTION : 0);
    }
    if (hasLinks()) {
      data.push(linkTypeByte(store.links[index]), store.links[index].target);
    }
    sendResponse(data, RESPONSE.RECEIVE_CONTROLLER_PRESET_STATE);
  };

  // RackState: index, bankName, preset.
  const sendRackState = (index) =>
    sendResponse(
      [
        index,
        ...store.rackBankNames[Math.floor(index / PRESETS_PER_BANK)],
        ...store.rackPresets[index],
      ],
      RESPONSE.RECEIVE_RACK_PRESET_STATE
    );

  const sendRackLoopNames = () =>
    sendResponse(store.loopNames.flat(), RESPONSE.RECEIVE_RACK_LOOP_NAMES);

  const sendViewState = (view) => {
    if (view >= VIEW_COUNT) {
      return;
    }
    sendResponse(
      [view, ...store.views[view].flatMap((link) => [linkTypeByte(link), link.target])],
      RESPONSE.RECEIVE_VIEW_STATE
    );
  };

  const reset = () => {
    for (let index = 0; index < PRESET_COUNT; index++) {
      const program = index % PRESETS_PER_BANK;
      store.presets[index] = [...name(`P${program}`), ...zeros(NAME_SIZE + 8 * MESSAGE_SIZE)];
      store.rackPresets[index] = [
        ...name(`RP${program}`),
        ...Array.from({ length: RACK_LOOP_COUNT }, () => LOOP_UNSET),
      ];
    }
    for (let bank = 0; bank < BANK_COUNT; bank++) {
      store.bankNames[bank] = name(`B${bank}`);
      store.rackBankNames[bank] = name(`RB${bank}`);
    }
    // clearPedalState: the options bytes go with the pedal state.
    if (hasOptions()) {
      store.options = zeros(PRESET_COUNT);
    }
    if (hasLinks()) {
      store.links = Array.from({ length: PRESET_COUNT }, noLink);
      store.views = defaultViews();
    }
  };

  // requestPayloadSize: how long the payload of a request has to be, or -1
  // for a request the firmware doesn't know.
  const requestPayloadSize = (request) => {
    switch (request) {
      case REQUEST.SEND_CONTROLLER_PRESET_STATE:
        return CONTROLLER_STATE_SIZE;
      case REQUEST.SEND_RACK_PRESET_STATE:
        return RACK_STATE_SIZE;
      case REQUEST.SEND_RACK_LOOP_NAMES:
        return NAME_SIZE * RACK_LOOP_COUNT;
      case REQUEST.SEND_VIEW_STATE:
        return hasLinks() ? 1 + VIEW_SIZE : -1;
      case REQUEST.REQUEST_VIEW_STATE:
        return hasLinks() ? 1 : -1;
      case REQUEST.REQUEST_CONTROLLER_PRESET_STATE:
      case REQUEST.REQUEST_RACK_PRESET_STATE:
        return 1;
      case REQUEST.REQUEST_RACK_LOOP_NAMES:
      case REQUEST.REQUEST_CONTROLLER_PRESET_IDS:
      case REQUEST.REQUEST_RACK_PRESET_IDS:
      case REQUEST.PING:
      case REQUEST.RESET:
        return 0;
    }
    return -1;
  };
  const hasPresetNumber = (request) =>
    request === REQUEST.SEND_CONTROLLER_PRESET_STATE ||
    request === REQUEST.REQUEST_CONTROLLER_PRESET_STATE ||
    request === REQUEST.SEND_RACK_PRESET_STATE ||
    request === REQUEST.REQUEST_RACK_PRESET_STATE;

  // onSysexUSB.
  const onSysex = (data, complete) => {
    const length = data.length;
    if (!complete || length < SYSEX_FRAME_SIZE || data[0] !== SYSEX_START || data[1] !== SYSEX_DEV) {
      return;
    }
    const size = length - SYSEX_FRAME_SIZE;
    const request = data[2];
    const needed = requestPayloadSize(request);
    if (needed < 0 || size < needed) {
      return;
    }
    if (hasPresetNumber(request) && data[3] >= PRESET_COUNT) {
      return;
    }
    const buffer = data.slice(3, length - 1);
    const answering = config.answers && !config.mute.includes(request);
    const answer = (send) => answering && send();

    switch (request) {
      case REQUEST.SEND_CONTROLLER_PRESET_STATE: {
        const index = buffer[0];
        store.bankNames[Math.floor(index / PRESETS_PER_BANK)] = buffer.slice(1, 1 + NAME_SIZE);
        store.presets[index] = buffer.slice(1 + NAME_SIZE, CONTROLLER_STATE_SIZE);
        answer(sendControllerPresetIds);
        // receivePresetOptions: the options byte, then the link. A message
        // without them leaves what is stored.
        if (hasOptions() && size > CONTROLLER_STATE_SIZE) {
          store.options[index] = buffer[CONTROLLER_STATE_SIZE] & ON_OFF_OPTION;
        }
        if (hasLinks() && size > CONTROLLER_STATE_SIZE + LINK_SIZE) {
          store.links[index] = stored(
            rawLink(buffer[CONTROLLER_STATE_SIZE + 1], buffer[CONTROLLER_STATE_SIZE + 2]),
            LINK.RACK
          );
        }
        break;
      }
      case REQUEST.REQUEST_CONTROLLER_PRESET_STATE:
        answer(() => sendControllerState(buffer[0]));
        break;
      case REQUEST.REQUEST_CONTROLLER_PRESET_IDS:
        answer(sendControllerPresetIds);
        break;
      case REQUEST.SEND_RACK_PRESET_STATE: {
        const index = buffer[0];
        store.rackBankNames[Math.floor(index / PRESETS_PER_BANK)] = buffer.slice(1, 1 + NAME_SIZE);
        store.rackPresets[index] = buffer.slice(1 + NAME_SIZE, RACK_STATE_SIZE);
        answer(sendRackPresetIds);
        break;
      }
      case REQUEST.REQUEST_RACK_PRESET_STATE:
        answer(() => sendRackState(buffer[0]));
        break;
      case REQUEST.REQUEST_RACK_PRESET_IDS:
        answer(sendRackPresetIds);
        break;
      case REQUEST.SEND_RACK_LOOP_NAMES:
        store.loopNames = Array.from({ length: RACK_LOOP_COUNT }, (_, index) =>
          buffer.slice(index * NAME_SIZE, (index + 1) * NAME_SIZE)
        );
        answer(sendRackLoopNames);
        break;
      case REQUEST.REQUEST_RACK_LOOP_NAMES:
        answer(sendRackLoopNames);
        break;
      case REQUEST.PING:
        answer(() => sendResponse([], RESPONSE.PONG));
        break;
      // The firmware is inside reset() until all is written: what comes in
      // meanwhile waits.
      case REQUEST.RESET:
        reset();
        busyUntil = performance.now() + config.resetMs;
        break;
      case REQUEST.REQUEST_VIEW_STATE:
        answer(() => sendViewState(buffer[0]));
        break;
      // receiveViewState: the answer is the view as it is stored.
      case REQUEST.SEND_VIEW_STATE: {
        const view = buffer[0];
        if (view >= VIEW_COUNT) {
          return;
        }
        store.views[view] = Array.from({ length: VIEW_SLOTS }, (_, slot) =>
          stored(
            rawLink(buffer[1 + slot * LINK_SIZE], buffer[2 + slot * LINK_SIZE]),
            LINK.FUNCTION
          )
        );
        answer(() => sendViewState(view));
        break;
      }
    }
    keep();
  };

  // What Chrome checks before a message leaves (MIDIOutput.send): every
  // value fits a byte, and a SysEx message holds data bytes only and is
  // complete. It throws a TypeError otherwise, and nothing is sent.
  const output = {
    id: "fake-pedal-out",
    name: "Total Control",
    manufacturer: "Fake",
    type: "output",
    state: "connected",
    connection: "open",
    send(data) {
      const bytes = Array.from(data, (value) => Number(value) >>> 0);
      const refuse = (why) => {
        pedal.refused.push(Array.from(data));
        throw new TypeError(`Failed to execute 'send' on 'MIDIOutput': ${why}`);
      };
      bytes.forEach((byte, index) => {
        if (byte > 0xff) {
          refuse(`The value at index ${index} (${byte}) is greater than 0xFF.`);
        }
      });
      if (bytes[0] !== SYSEX_START) {
        refuse("Only SysEx messages are expected here.");
      }
      const stop = bytes.indexOf(SYSEX_STOP);
      if (stop !== bytes.length - 1) {
        refuse("System exclusive message is not ended by end of system exclusive message.");
      }
      bytes.slice(1, -1).forEach((byte, index) => {
        if (byte > 0x7f) {
          refuse(`Unexpected status byte at index ${index + 1} (${byte}).`);
        }
      });
      pedal.sent.push(bytes);
      pedal.sentAt.push(performance.now());
      // The Teensy core hands over at most USB_MIDI_SYSEX_MAX bytes at once;
      // only the last piece is "complete".
      setTimeout(() => {
        for (let from = 0; from < bytes.length; from += USB_MIDI_SYSEX_MAX) {
          const piece = bytes.slice(from, from + USB_MIDI_SYSEX_MAX);
          onSysex(piece, from + USB_MIDI_SYSEX_MAX >= bytes.length);
        }
      }, Math.max(0, busyUntil - performance.now()));
    },
  };

  // The browser grants MIDI at once; the pedal's ports are there from the
  // moment it is plugged in.
  let plugged = false;
  pedal.plug = () => {
    keep();
    plugged = true;
  };
  Object.defineProperty(navigator, "requestMIDIAccess", {
    configurable: true,
    value: () =>
      Promise.resolve({
        sysexEnabled: true,
        inputs: new Map(plugged ? [[input.id, input]] : []),
        outputs: new Map(plugged ? [[output.id, output]] : []),
        onstatechange: null,
      }),
  });

  // The question before edits are dropped: answered as the test says.
  window.confirm = (question) => {
    pedal.confirms.push(question);
    return pedal.confirmAnswer;
  };

  // What a test must not see: errors on the console (React reports its
  // warnings there too) and errors nobody caught.
  const consoleError = console.error.bind(console);
  console.error = (...args) => {
    pedal.errors.push(args.map((arg) => (arg instanceof Error ? arg.stack ?? arg.message : String(arg))).join(" ").slice(0, 600));
    consoleError(...args);
  };
  window.addEventListener("error", (event) =>
    pedal.errors.push(`uncaught: ${event.message}`)
  );
  window.addEventListener("unhandledrejection", (event) =>
    pedal.errors.push(`unhandled rejection: ${event.reason?.message ?? event.reason}`)
  );

  window.__pedal = pedal;
})();
