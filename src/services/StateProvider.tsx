import {
  CONTROLLER_FIRMWARE_UPDATE_ACK_CODE,
  DEFAULT_LOOP_NAMES,
  EMPTY_CONTROLLER_STATE,
  EMPTY_PRESET_IDS,
  EMPTY_RACK_STATE,
  IControllerMessageState,
  IControllerState,
  IPresetCopy,
  IRackState,
  IStateContext,
  SaveStatus,
  UNREAD_VIEWS,
} from "@/consts";
import { StateContext } from "@/hooks/useStateContext";
import {
  makeControllerPresetData,
  makeRackPresetData,
  sameData,
} from "@/lib/utils";
import React from "react";

export const StateProvider = ({ children }: React.PropsWithChildren) => {
  const [controllerState, setControllerState] =
    React.useState<IControllerState>(EMPTY_CONTROLLER_STATE);
  const [rackState, setRackState] =
    React.useState<IRackState>(EMPTY_RACK_STATE);
  // The presets as the pedal has them: what it sent, or the last write it
  // confirmed. The shown preset is dirty while it would write other bytes.
  const [savedControllerState, setSavedControllerState] =
    React.useState<IControllerState>(EMPTY_CONTROLLER_STATE);
  const [savedRackState, setSavedRackState] =
    React.useState<IRackState>(EMPTY_RACK_STATE);
  const [controllerSaveStatus, setControllerSaveStatus] =
    React.useState<SaveStatus>("idle");
  const [rackSaveStatus, setRackSaveStatus] =
    React.useState<SaveStatus>("idle");
  const [messageCopy, setMessageCopy] =
    React.useState<IControllerMessageState>();
  const [presetCopy, setPresetCopy] = React.useState<IPresetCopy>();
  const [controllerPresetIds, setControllerPresetIds] =
    React.useState(EMPTY_PRESET_IDS);
  const [rackLoopNames, setRackLoopNames] = React.useState(DEFAULT_LOOP_NAMES);
  const [rackPresetIds, setRackPresetIds] = React.useState(EMPTY_PRESET_IDS);
  const [views, setViews] = React.useState(UNREAD_VIEWS);
  const [firmwareUpdateState, setFirmwareUpdateState] = React.useState(
    CONTROLLER_FIRMWARE_UPDATE_ACK_CODE.STEP_FIRMWARE_READY
  );

  const controllerDirty = React.useMemo(
    () =>
      controllerState !== savedControllerState &&
      !sameData(
        makeControllerPresetData(controllerState),
        makeControllerPresetData(savedControllerState)
      ),
    [controllerState, savedControllerState]
  );
  const rackDirty = React.useMemo(
    () =>
      rackState !== savedRackState &&
      !sameData(
        makeRackPresetData(rackState),
        makeRackPresetData(savedRackState)
      ),
    [rackState, savedRackState]
  );

  // Closing or reloading the page would lose the edits too.
  React.useEffect(() => {
    if (!controllerDirty && !rackDirty) {
      return;
    }
    const ask = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", ask);
    return () => window.removeEventListener("beforeunload", ask);
  }, [controllerDirty, rackDirty]);

  const context = React.useMemo<IStateContext>(() => {
    return {
      forgetPedal() {
        setControllerState(EMPTY_CONTROLLER_STATE);
        setSavedControllerState(EMPTY_CONTROLLER_STATE);
        setControllerSaveStatus("idle");
        setControllerPresetIds(EMPTY_PRESET_IDS);
        setRackState(EMPTY_RACK_STATE);
        setSavedRackState(EMPTY_RACK_STATE);
        setRackSaveStatus("idle");
        setRackPresetIds(EMPTY_PRESET_IDS);
        setRackLoopNames(DEFAULT_LOOP_NAMES);
        setViews(UNREAD_VIEWS);
      },
      getControllerState() {
        return controllerState;
      },
      getAllControllerPresetIds() {
        return controllerPresetIds;
      },
      setControllerState(state) {
        setControllerState(state);
        setSavedControllerState(state);
        setControllerSaveStatus("idle");
      },
      isControllerDirty() {
        return controllerDirty;
      },
      getControllerSaveStatus() {
        return controllerSaveStatus;
      },
      setControllerSaveStatus(status) {
        setControllerSaveStatus(status);
      },
      confirmControllerSaved(state) {
        setSavedControllerState(state);
        setControllerSaveStatus("saved");
      },
      getMessageCopy() {
        return messageCopy;
      },
      setMessageCopy(message) {
        setMessageCopy(message);
      },
      getPresetCopy() {
        return presetCopy;
      },
      setPresetCopy(preset) {
        setPresetCopy(preset);
      },
      // An edit like any other: the preset keeps its place and its bank.
      pasteControllerPreset(preset) {
        setControllerState({ ...controllerState, ...preset });
      },
      setControllerCurrent(index) {
        setControllerState({ ...EMPTY_CONTROLLER_STATE, index });
      },
      setControllerPresetName(name) {
        setControllerState({ ...controllerState, name });
      },
      setControllerTogglePresetName(toggleName) {
        setControllerState({ ...controllerState, toggleName });
      },
      setControllerPresetMode(mode) {
        setControllerState({ ...controllerState, mode });
      },
      setControllerLink(linkType, linkTarget, linkMomentary) {
        setControllerState({
          ...controllerState,
          linkType,
          linkTarget,
          linkMomentary,
        });
      },
      setControllerBankName(bankName) {
        setControllerState({ ...controllerState, bankName });
      },
      setControllerMessage(index, messageState) {
        const messages = controllerState.messages.slice();
        messages[index] = messageState;
        setControllerState({ ...controllerState, messages });
      },
      setAllControllerPresetIds(presetIds) {
        setControllerPresetIds(presetIds);
      },
      getRackState() {
        return rackState;
      },
      getAllRackPresetIds() {
        return rackPresetIds;
      },
      setRackState(state) {
        setRackState(state);
        setSavedRackState(state);
        setRackSaveStatus("idle");
      },
      isRackDirty() {
        return rackDirty;
      },
      getRackSaveStatus() {
        return rackSaveStatus;
      },
      setRackSaveStatus(status) {
        setRackSaveStatus(status);
      },
      confirmRackSaved(state) {
        setSavedRackState(state);
        setRackSaveStatus("saved");
      },
      setRackCurrent(index) {
        setRackState({
          ...EMPTY_RACK_STATE,
          index,
        });
      },
      setRackLoopNames(loopNames) {
        setRackLoopNames(loopNames);
      },
      getRackLoopNames() {
        return rackLoopNames;
      },
      setRackPresetLoops(loops) {
        setRackState({ ...rackState, loops });
      },
      setRackPresetName(name) {
        setRackState({ ...rackState, name });
      },
      setRackBankName(bankName) {
        setRackState({ ...rackState, bankName });
      },
      setAllRackPresetIds(presetIds) {
        setRackPresetIds(presetIds);
      },
      getViews() {
        return views;
      },
      // The pedal may send the three views one right after the other: each
      // one is put into the latest list.
      setView(view, slots) {
        setViews((current) =>
          current.map((old, index) => (index === view ? slots : old))
        );
      },
      getDisplayFirmwareUpdateState() {
        return firmwareUpdateState;
      },
      setDisplayFirmwareUpdateState(state) {
        setFirmwareUpdateState(state);
      },
    };
  }, [
    controllerDirty,
    controllerPresetIds,
    controllerSaveStatus,
    controllerState,
    firmwareUpdateState,
    messageCopy,
    presetCopy,
    rackDirty,
    rackLoopNames,
    rackPresetIds,
    rackSaveStatus,
    rackState,
    views,
  ]);
  return (
    <StateContext.Provider value={context}>{children}</StateContext.Provider>
  );
};
