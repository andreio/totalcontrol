import {
  CONTROLLER_FIRMWARE_UPDATE_ACK_CODE,
  DEFAULT_LOOP_NAMES,
  EMPTY_CONTROLLER_STATE,
  EMPTY_PRESET_IDS,
  EMPTY_RACK_STATE,
  IControllerState,
  IRackState,
  IStateContext,
} from "@/consts";
import { StateContext } from "@/hooks/useStateContext";
import React from "react";

export const StateProvider = ({ children }: React.PropsWithChildren) => {
  const [controllerState, setControllerState] =
    React.useState<IControllerState>(EMPTY_CONTROLLER_STATE);
  const [rackState, setRackState] =
    React.useState<IRackState>(EMPTY_RACK_STATE);
  const [controllerPresetIds, setControllerPresetIds] =
    React.useState(EMPTY_PRESET_IDS);
  const [rackLoopNames, setRackLoopNames] = React.useState(DEFAULT_LOOP_NAMES);
  const [rackPresetIds, setRackPresetIds] = React.useState(EMPTY_PRESET_IDS);
  const [firmwareUpdateState, setFirmwareUpdateState] = React.useState(
    CONTROLLER_FIRMWARE_UPDATE_ACK_CODE.STEP_FIRMWARE_READY
  );

  const context = React.useMemo<IStateContext>(() => {
    return {
      getControllerState() {
        return controllerState;
      },
      getAllControllerPresetIds() {
        return controllerPresetIds;
      },
      setControllerState(state) {
        setControllerState(state);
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
      getDisplayFirmwareUpdateState() {
        return firmwareUpdateState;
      },
      setDisplayFirmwareUpdateState(state) {
        setFirmwareUpdateState(state);
      },
    };
  }, [
    controllerPresetIds,
    controllerState,
    firmwareUpdateState,
    rackLoopNames,
    rackPresetIds,
    rackState,
  ]);
  return (
    <StateContext.Provider value={context}>{children}</StateContext.Provider>
  );
};
