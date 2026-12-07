import { NumberSelect } from "@/components/ui/numberSelect";
import { DELAY_STEP_MS } from "@/consts";
import { useStateContext } from "@/hooks/useStateContext";
import {
  Field,
  Hint,
  MessageEditorProps,
  MessageFields,
} from "./messageFields";

// Delay: ccValue is the time in steps of 10 ms, 1-127 (10-1270 ms).
export const DelayPresetMessageEditor = ({
  state,
  presetIndex,
}: MessageEditorProps) => {
  const { setControllerMessage: setMessage } = useStateContext();
  return (
    <>
      <MessageFields>
        <Field label="Time:">
          <NumberSelect
            min={1}
            max={127}
            className="w-28"
            format={(steps) => `${steps * DELAY_STEP_MS} ms`}
            value={state.ccValue.toString()}
            onValueChange={(val) =>
              setMessage(presetIndex, { ...state, ccValue: +val })
            }
          ></NumberSelect>
        </Field>
      </MessageFields>
      <Hint>
        The messages after this one with the same action are sent this much
        later. The footswitches keep working meanwhile.
      </Hint>
    </>
  );
};
