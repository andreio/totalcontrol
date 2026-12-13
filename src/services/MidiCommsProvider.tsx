import {
  IControllerState,
  IMidiCommsContext,
  IRackState,
  SaveStatus,
  SYSEX_RESPONSES,
  VIEWS,
} from "@/consts";
import { MidiCommsContext } from "@/hooks/useMidiComms";
import { useMidiContext } from "@/hooks/useMidiContext";
import { useStateContext } from "@/hooks/useStateContext";
import { FirmwareUpdater } from "@/lib/firmwareUpdater";
import {
  makeControllerPresetData,
  makeControllerPresetIdsRequestData,
  makeControllerPresetRequestData,
  makeFactoryResetRequestData,
  makeRackLoopNamesData,
  makeRackLoopNamesRequestData,
  makeRackPresetData,
  makeRackPresetIdsRequestData,
  makeRackPresetRequestData,
  makeViewData,
  makeViewRequestData,
  parseControllerPresetData,
  parsePresetIdsData,
  parseRackLoopNamesData,
  parseRackPresetData,
  parseResponse,
  parseViewData,
  pingRequest,
  waitChain,
} from "@/lib/utils";
import React from "react";

// How long the pedal gets to answer a preset write.
const SAVE_ANSWER_MS = 3000;

// How long the pedal gets after a factory reset before it is asked for
// anything: it rewrites its 128 presets and 128 rack presets first.
const RESET_MS = 2000;

const UNSAVED_QUESTION = "This preset has unsaved changes. Discard them?";

// A preset write the pedal hasn't answered yet. It answers a write with the
// list of preset ids: that is the confirmation.
type PendingSave<T> = { state: T; timer: ReturnType<typeof setTimeout> };
type PendingSaveRef<T> = React.MutableRefObject<PendingSave<T> | undefined>;

const startSave = <T,>(
  pending: PendingSaveRef<T>,
  state: T,
  setStatus: (status: SaveStatus) => void
) => {
  clearTimeout(pending.current?.timer);
  setStatus("saving");
  pending.current = {
    state,
    timer: setTimeout(() => {
      pending.current = undefined;
      setStatus("noAnswer");
    }, SAVE_ANSWER_MS),
  };
};

const finishSave = <T,>(
  pending: PendingSaveRef<T>,
  confirmSaved: (state: T) => void
) => {
  if (!pending.current) {
    return;
  }
  clearTimeout(pending.current.timer);
  confirmSaved(pending.current.state);
  pending.current = undefined;
};

// Another preset came in before the answer: nothing is left to confirm.
const dropSave = <T,>(pending: PendingSaveRef<T>) => {
  clearTimeout(pending.current?.timer);
  pending.current = undefined;
};

export const MidiCommsContextProvider = ({
  children,
}: React.PropsWithChildren) => {
  const initialized = React.useRef(false);
  const midi = useMidiContext();
  const state = useStateContext();
  const send = React.useCallback(
    (data: number[]) => {
      midi.output?.send(data);
    },
    [midi.output]
  );

  const firmwareUpdaterRef = React.useRef(new FirmwareUpdater());
  const pendingControllerSave = React.useRef<PendingSave<IControllerState>>();
  const pendingRackSave = React.useRef<PendingSave<IRackState>>();
  const resetTimer = React.useRef<ReturnType<typeof setTimeout>>();

  // Everything the editor shows, half a second apart as at start-up, and the
  // views. Nothing is asked about unsaved edits: this is for when there are
  // none to keep.
  const readAll = React.useCallback(() => {
    waitChain(500)(() => send(makeControllerPresetRequestData(0)))(() =>
      send(makeControllerPresetIdsRequestData())
    )(() => send(makeRackPresetRequestData(0)))(() =>
      send(makeRackPresetIdsRequestData())
    )(() => send(makeRackLoopNamesRequestData()))(() => {
      for (let view = 0; view < VIEWS; view++) {
        send(makeViewRequestData(view));
      }
    });
  }, [send]);

  React.useEffect(() => {
    if (!midi.input) {
      console.warn("Midi input is null");
      return;
    }
    midi.input.onmidimessage = (event) => {
      if (!event.data) {
        console.warn("Midi response is null");
        return;
      }
      const answer = parseResponse(Array.from(event.data));
      if (!answer) {
        return;
      }
      const { type, response } = answer;
      switch (type) {
        case SYSEX_RESPONSES.RECEIVE_CONTROLLER_PRESET_STATE:
          dropSave(pendingControllerSave);
          state.setControllerState(parseControllerPresetData(response));
          break;
        case SYSEX_RESPONSES.RECEIVE_CONTROLLER_PRESET_IDS:
          state.setAllControllerPresetIds(parsePresetIdsData(response));
          finishSave(pendingControllerSave, state.confirmControllerSaved);
          break;
        case SYSEX_RESPONSES.RECEIVE_RACK_PRESET_STATE:
          dropSave(pendingRackSave);
          state.setRackState(parseRackPresetData(response));
          break;
        case SYSEX_RESPONSES.RECEIVE_RACK_LOOP_NAMES:
          state.setRackLoopNames(parseRackLoopNamesData(response));
          break;
        case SYSEX_RESPONSES.RECEIVE_RACK_PRESET_IDS:
          state.setAllRackPresetIds(parsePresetIdsData(response));
          finishSave(pendingRackSave, state.confirmRackSaved);
          break;
        // The answer to a request, and to a view the editor sent.
        case SYSEX_RESPONSES.RECEIVE_VIEW_STATE: {
          const viewState = parseViewData(response);
          if (viewState) {
            state.setView(viewState.view, viewState.slots);
          }
          break;
        }
        case SYSEX_RESPONSES.PONG:
          break;
      }
    };
    return () => {
      if (!midi.input) {
        return;
      }
      midi.input.onmidimessage = null;
    };
  }, [midi, state]);
  const context = React.useMemo<IMidiCommsContext>(
    () => ({
      // Reading a preset replaces the shown one: ask before its edits go.
      requestControllerPreset: (presetIndex: number) => {
        if (state.isControllerDirty() && !confirm(UNSAVED_QUESTION)) {
          return;
        }
        send(makeControllerPresetRequestData(presetIndex));
      },
      requestRackLoopNames: () => send(makeRackLoopNamesRequestData()),
      requestRackPreset: (presetIndex: number) => {
        if (state.isRackDirty() && !confirm(UNSAVED_QUESTION)) {
          return;
        }
        send(makeRackPresetRequestData(presetIndex));
      },
      requestControllerPresetIds: () =>
        send(makeControllerPresetIdsRequestData()),
      requestRackPresetIds: () => send(makeRackPresetIdsRequestData()),
      // The names may have changed on the pedal too: they are read after the
      // preset, half a second apart as at start-up.
      reloadControllerPreset: () => {
        if (state.isControllerDirty() && !confirm(UNSAVED_QUESTION)) {
          return;
        }
        send(
          makeControllerPresetRequestData(state.getControllerState().index)
        );
        waitChain(500)(() => send(makeControllerPresetIdsRequestData()));
      },
      reloadRackPreset: () => {
        if (state.isRackDirty() && !confirm(UNSAVED_QUESTION)) {
          return;
        }
        send(makeRackPresetRequestData(state.getRackState().index));
        waitChain(500)(() => send(makeRackPresetIdsRequestData()));
      },
      sendControllerPreset: () => {
        const controllerState = state.getControllerState();
        startSave(
          pendingControllerSave,
          controllerState,
          state.setControllerSaveStatus
        );
        send(makeControllerPresetData(controllerState));
      },
      sendRackLoopNames: () =>
        send(makeRackLoopNamesData(state.getRackLoopNames())),
      sendRackPreset: () => {
        const rackState = state.getRackState();
        startSave(pendingRackSave, rackState, state.setRackSaveStatus);
        send(makeRackPresetData(rackState));
      },
      // A firmware from before the NAMplifire view doesn't answer for it:
      // that view stays unread, and nothing else is the matter.
      requestViews: () => {
        for (let view = 0; view < VIEWS; view++) {
          send(makeViewRequestData(view));
        }
      },
      sendView: (view, slots) => send(makeViewData(view, slots)),
      ping: () => {
        send(pingRequest());
      },
      requestFactoryReset: () => {
        if (confirm("Are you sure?")) {
          send(makeFactoryResetRequestData());
          // The pedal has none of what is shown any more, and nothing of it
          // must be saved back: the editor starts again, and reads the pedal
          // when it has had its time.
          dropSave(pendingControllerSave);
          dropSave(pendingRackSave);
          state.forgetPedal();
          clearTimeout(resetTimer.current);
          resetTimer.current = setTimeout(readAll, RESET_MS);
        }
      },
      init: () => {
        if (!midi.input || !midi.output || initialized.current) {
          return false;
        }
        initialized.current = true;
        waitChain(500)(context.requestControllerPreset.bind(context, 0))(
          context.requestControllerPresetIds
        )(context.requestRackPreset.bind(context, 0))(
          context.requestRackPresetIds
        )(context.requestRackLoopNames);
        return true;
      },
      updateDisplayFirmware: async (file: File) => {
        const fileBuffer = await file.arrayBuffer();
        firmwareUpdaterRef.current.upload(fileBuffer);
      },
    }),
    [send, state, midi.input, midi.output, readAll]
  );
  // React.useEffect(() => {
  //   const intervalHandle = setInterval(context.ping, 1000);
  //   return () => clearInterval(intervalHandle);
  // }, [context.ping]);
  return (
    <MidiCommsContext.Provider value={context}>
      {children}
    </MidiCommsContext.Provider>
  );
};
