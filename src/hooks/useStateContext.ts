import {
  CONTROLLER_FIRMWARE_UPDATE_ACK_CODE,
  DEFAULT_LOOP_NAMES,
  EMPTY_CONTROLLER_STATE,
  EMPTY_PRESET_IDS,
  EMPTY_RACK_STATE,
  IStateContext,
} from "@/consts";
import React from "react";

export const useStateContext = () => React.useContext(StateContext);

export const defaultContext: IStateContext = {
  getControllerState() {
    return EMPTY_CONTROLLER_STATE;
  },
  setControllerCurrent() {},
  setControllerMessage() {},
  setControllerPresetName() {},
  setControllerTogglePresetName() {},
  setControllerPresetMode() {},
  setControllerState() {},
  setRackState() {},
  getRackState() {
    return EMPTY_RACK_STATE;
  },
  setRackCurrent() {},
  setRackPresetName() {},
  setRackPresetLoops() {},
  getAllControllerPresetIds() {
    return EMPTY_PRESET_IDS;
  },
  getAllRackPresetIds() {
    return EMPTY_PRESET_IDS;
  },
  setAllControllerPresetIds() {},
  setAllRackPresetIds() {},
  setControllerBankName() {},
  setRackLoopNames() {},
  getRackLoopNames() {
    return DEFAULT_LOOP_NAMES;
  },
  setRackBankName() {},
  getDisplayFirmwareUpdateState() {
    return CONTROLLER_FIRMWARE_UPDATE_ACK_CODE.STEP_FIRMWARE_READY;
  },
  setDisplayFirmwareUpdateState() {},
};

export const StateContext = React.createContext<IStateContext>(defaultContext);
