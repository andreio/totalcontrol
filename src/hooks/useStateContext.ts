import {
  CONTROLLER_FIRMWARE_UPDATE_ACK_CODE,
  DEFAULT_LOOP_NAMES,
  EMPTY_CONTROLLER_STATE,
  EMPTY_PRESET_IDS,
  EMPTY_RACK_STATE,
  IStateContext,
  UNREAD_VIEWS,
} from "@/consts";
import React from "react";

export const useStateContext = () => React.useContext(StateContext);

export const defaultContext: IStateContext = {
  forgetPedal() {},
  getControllerState() {
    return EMPTY_CONTROLLER_STATE;
  },
  setControllerCurrent() {},
  setControllerMessage() {},
  setControllerPresetName() {},
  setControllerTogglePresetName() {},
  setControllerPresetMode() {},
  setControllerLink() {},
  isControllerDirty() {
    return false;
  },
  getControllerSaveStatus() {
    return "idle";
  },
  setControllerSaveStatus() {},
  confirmControllerSaved() {},
  getMessageCopy() {
    return undefined;
  },
  setMessageCopy() {},
  getPresetCopy() {
    return undefined;
  },
  setPresetCopy() {},
  pasteControllerPreset() {},
  isRackDirty() {
    return false;
  },
  getRackSaveStatus() {
    return "idle";
  },
  setRackSaveStatus() {},
  confirmRackSaved() {},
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
  getViews() {
    return UNREAD_VIEWS;
  },
  setView() {},
  getDisplayFirmwareUpdateState() {
    return CONTROLLER_FIRMWARE_UPDATE_ACK_CODE.STEP_FIRMWARE_READY;
  },
  setDisplayFirmwareUpdateState() {},
};

export const StateContext = React.createContext<IStateContext>(defaultContext);
