import {
  BUTTON_LABELS,
  EDITOR_PANE,
  PRESET_OPTIONS,
  PRESETS_TO_BANK,
} from "@/consts";
import { useStateContext } from "@/hooks/useStateContext";
import { PresetSelector } from "../presetSelector";
import {
  Choice,
  Field,
  Hint,
  MessageEditorProps,
  MessageFields,
} from "./messageFields";

const PRESET_OPTION_HINTS = [
  "Engage: as a press of that preset's footswitch, except that an On/Off preset that is already on stays on.",
  "Toggle: exactly as a press of that preset's footswitch. An On/Off preset flips, a Scene fires.",
];

// Preset: fires another controller preset. rackPreset is the target (0-127),
// omni Engage or Toggle.
export const EngagePresetMessageEditor = ({
  state,
  presetIndex,
}: MessageEditorProps) => {
  const { setControllerMessage: setMessage, getControllerState } =
    useStateContext();
  const target = state.rackPreset;
  return (
    <>
      <MessageFields>
        <Field label="Preset:">
          <PresetSelector
            pane={EDITOR_PANE.CONTROL}
            onPresetSelect={(index) =>
              setMessage(presetIndex, { ...state, rackPreset: index })
            }
            presetIndex={target}
          />
          {/* As the pedal names it: bank and footswitch. */}
          <span className="text-sm text-slate-300">
            {`B${Math.floor(target / PRESETS_TO_BANK)
              .toString()
              .padStart(2, "0")} ${BUTTON_LABELS[target % PRESETS_TO_BANK]}`}
          </span>
        </Field>
        <Choice
          label="Engage or toggle"
          options={PRESET_OPTIONS}
          value={state.omni}
          onChange={(omni) => setMessage(presetIndex, { ...state, omni })}
        />
      </MessageFields>
      <Hint>
        {PRESET_OPTION_HINTS[state.omni]} Preset messages inside that preset
        are skipped.
      </Hint>
      {target === getControllerState().index && (
        <Hint warn>This is the preset you are editing.</Hint>
      )}
    </>
  );
};
