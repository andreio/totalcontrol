import {
  EDITOR_PANE,
  IControllerMessageState,
  RACK_OPTION_TOGGLE,
  RACK_OPTIONS,
} from "@/consts";
import { PresetSelector } from "../presetSelector";
import { useStateContext } from "@/hooks/useStateContext";
import { Choice, Field, Hint, MessageFields } from "./messageFields";

export const TCPCPresetMessageEditor = ({
  state,
  presetIndex,
}: {
  state: IControllerMessageState;
  presetIndex: number;
}) => {
  const { setControllerMessage: setMessage } = useStateContext();
  return (
    <>
      <MessageFields>
        <Field label="Rack preset:">
          <PresetSelector
            pane={EDITOR_PANE.RACK}
            onPresetSelect={(index) =>
              setMessage(presetIndex, { ...state, rackPreset: index })
            }
            presetIndex={state.rackPreset}
          />
        </Field>
        <Choice
          label="Apply or toggle"
          options={RACK_OPTIONS}
          value={state.omni === RACK_OPTION_TOGGLE ? 1 : 0}
          onChange={(choice) =>
            setMessage(presetIndex, {
              ...state,
              omni: choice ? RACK_OPTION_TOGGLE : 0,
            })
          }
        />
      </MessageFields>
      <Hint>
        Apply sets all 9 loops as the rack preset has them. Toggle does the
        same on the first fire, and puts the loops back as they were when it
        fires again.
      </Hint>
    </>
  );
};
