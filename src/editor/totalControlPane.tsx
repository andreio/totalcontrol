import { Button } from "@/components/ui/button";
import {
  ArrowBigDown,
  ArrowBigUp,
  ClipboardCheckIcon,
  ClipboardPasteIcon,
  MonitorDownIcon,
  MonitorUpIcon,
} from "lucide-react";
import { PresetPage } from "./controllerEditor/presetPage";
import { useMidiCommsContext } from "@/hooks/useMidiComms";
import { useStateContext } from "@/hooks/useStateContext";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { BANKS, BUTTON_LABELS, EDITOR_PANE, PRESETS_TO_BANK } from "@/consts";
import { presetCopyOf } from "@/lib/utils";
import { PresetSelector } from "./presetSelector";
import { SaveStatusText } from "./saveStatusText";

export const TotalControlPane = () => {
  const state = useStateContext();
  const {
    sendControllerPreset,
    requestControllerPreset,
    reloadControllerPreset,
  } = useMidiCommsContext();
  const presetCopy = state.getPresetCopy();
  // The same footswitch, one bank up or down. Nothing past the last bank.
  const stepBank = (banks: number) => {
    const index = state.getControllerState().index + banks * PRESETS_TO_BANK;
    if (index >= 0 && index < BANKS * PRESETS_TO_BANK) {
      requestControllerPreset(index);
    }
  };
  return (
    <Tabs
      defaultValue="A"
      activationMode="manual"
      className="items-center flex flex-col w-fit"
      value={BUTTON_LABELS[state.getControllerState().index % 8]}
      onValueChange={(val) => {
        requestControllerPreset(
          Math.floor(state.getControllerState().index / 8) * 8 +
            val.charCodeAt(0) -
            65
        );
      }}
    >
      <div className="grid grid-cols-3 w-full">
        <div className="flex flex-col gap-4">
          <Button
            className="w-full"
            size="sm"
            variant="ghost"
            onClick={() => stepBank(1)}
          >
            Bank up
            <ArrowBigUp />
          </Button>
          <div className="flex justify-start items-center gap-4">
            <span>Presets:</span>
            <PresetSelector pane={EDITOR_PANE.CONTROL} />
          </div>
          <Button
            className="w-full"
            size="sm"
            variant="ghost"
            onClick={() => stepBank(-1)}
          >
            Bank down
            <ArrowBigDown />
          </Button>
        </div>
        <div className="flex flex-row justify-center">
          <TabsList className="grid w-fit grid-cols-4 grid-rows-2 h-30 items-center">
            {BUTTON_LABELS.map((preset, index) => (
              <TabsTrigger
                className="w-28 h-14 transition-colors duration-300"
                key={`tab-${preset}`}
                value={preset}
              >
                {
                  state.getAllControllerPresetIds()[
                    Math.floor(state.getControllerState().index / 8) * 8 +
                      (index % 8)
                  ].presetName
                }
                {state.isControllerDirty() &&
                  index === state.getControllerState().index % 8 && (
                    <span
                      title="Unsaved changes"
                      className="ml-2 size-2 shrink-0 rounded-full bg-amber-400"
                    />
                  )}
              </TabsTrigger>
            ))}
          </TabsList>
        </div>
        <div className="flex flex-col items-end justify-center gap-2">
          <div className="flex items-center gap-3">
            <SaveStatusText
              dirty={state.isControllerDirty()}
              status={state.getControllerSaveStatus()}
            />
            <Button onClick={sendControllerPreset}>
              <MonitorUpIcon />
              Save
            </Button>
          </div>
          <div className="flex items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              title="Read this preset and the names from the pedal again"
              onClick={reloadControllerPreset}
            >
              <MonitorDownIcon />
              Reload
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() =>
                state.setPresetCopy(presetCopyOf(state.getControllerState()))
              }
            >
              <ClipboardCheckIcon />
              Copy preset
            </Button>
            <Button
              variant="secondary"
              size="sm"
              disabled={!presetCopy}
              title="Replaces all of this preset but its bank name. Save sends it to the pedal."
              onClick={() =>
                presetCopy && state.pasteControllerPreset(presetCopy)
              }
            >
              <ClipboardPasteIcon />
              Paste preset
            </Button>
          </div>
        </div>
        {/* <div>State: {JSON.stringify(state.get())}</div> */}
      </div>

      {...BUTTON_LABELS.map((preset) => (
        <TabsContent
          key={`content-${preset}`}
          value={preset}
          className="w-full"
        >
          <PresetPage key={preset} />
        </TabsContent>
      ))}
    </Tabs>
  );
};
