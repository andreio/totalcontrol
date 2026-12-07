import { IMidiCommsContext } from "@/consts";
import React from "react";

export const useMidiCommsContext = () => React.useContext(MidiCommsContext);
export const defaultContext: IMidiCommsContext = {
  requestControllerPreset() {},
  requestRackLoopNames() {},
  requestRackPreset() {},
  sendControllerPreset() {},
  sendRackLoopNames() {},
  sendRackPreset() {},
  reloadControllerPreset() {},
  reloadRackPreset() {},
  requestControllerPresetIds() {},
  requestRackPresetIds() {},
  requestViews() {},
  sendView() {},
  ping() {},
  requestFactoryReset() {},
  init() {
    return false;
  },
  updateDisplayFirmware() {},
};

export const MidiCommsContext =
  React.createContext<IMidiCommsContext>(defaultContext);
