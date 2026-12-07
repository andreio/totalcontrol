import { Input } from "@/components/ui/input";
import { PresetMessage } from "./presetMessage";
import { useStateContext } from "@/hooks/useStateContext";
import { PresetMode, PresetModeToHint, PresetModeToText } from "@/consts";
import { cn, isUtilityPreset } from "@/lib/utils";
import { InfoIcon } from "lucide-react";
import { QuickLink } from "./quickLink";

const PRESET_MODES = [PresetMode.scene, PresetMode.onOff];

export const PresetPage = () => {
  const state = useStateContext();
  const currentState = state.getControllerState();
  const isOnOff = currentState.mode === PresetMode.onOff;
  return (
    <div>
      <div className="p-3 flex flex-col gap-3 bg-slate-800 rounded-sm my-3">
        <div className="flex gap-3 items-center">
          <span>Short name:</span>
          <Input
            type="text"
            className="bg-slate-900 w-40"
            placeholder="Name..."
            value={currentState.name}
            maxLength={8}
            onChange={({ target: { value } }) =>
              state.setControllerPresetName(value)
            }
          ></Input>
          <span>Bank name:</span>
          <Input
            type="text"
            className="bg-slate-900 w-40"
            placeholder="Bank name..."
            value={currentState.bankName}
            onChange={({ target: { value } }) =>
              state.setControllerBankName(value)
            }
            maxLength={8}
          ></Input>
        </div>
        <div className="flex gap-3 items-start">
          <span className="h-9 flex items-center">Press again:</span>
          <div className="flex gap-2" role="group" aria-label="Press again">
            {PRESET_MODES.map((mode) => (
              <button
                key={mode}
                type="button"
                aria-pressed={currentState.mode === mode}
                onClick={() => state.setControllerPresetMode(mode)}
                className={cn(
                  "w-72 rounded-md px-3 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring",
                  currentState.mode === mode
                    ? "bg-sky-700"
                    : "bg-slate-900 hover:bg-slate-700"
                )}
              >
                <div className="text-sm font-medium">
                  {PresetModeToText[mode]}
                </div>
                <div className="text-xs text-slate-300">
                  {PresetModeToHint[mode]}
                </div>
              </button>
            ))}
          </div>
          <div className="flex flex-col gap-1 ml-3">
            <div
              className={cn(
                "flex gap-3 items-center",
                !isOnOff && "text-slate-500"
              )}
            >
              <span>Name when on:</span>
              <Input
                type="text"
                className="bg-slate-900 w-40"
                placeholder={isOnOff ? "Name when on..." : ""}
                value={currentState.toggleName}
                disabled={!isOnOff}
                onChange={({ target: { value } }) =>
                  state.setControllerTogglePresetName(value)
                }
                maxLength={8}
              ></Input>
            </div>
            <span className="text-xs text-slate-400">
              {isOnOff
                ? "Shown on the pedal while it is on. Empty: the short name."
                : "Only used by On/Off presets."}
            </span>
          </div>
        </div>
        <QuickLink />
        {isUtilityPreset(currentState) && (
          <p className="flex items-center gap-2 text-sm text-slate-300">
            <InfoIcon className="size-4 shrink-0" />
            Only View, Bank, Preset, Delay or Tap Tempo messages: this preset
            leaves the loops alone and doesn't become the active preset.
          </p>
        )}
      </div>
      {Array.from({ length: 8 }).map((_, index) => {
        return <PresetMessage key={index} index={index} />;
      })}
    </div>
  );
};
