import { ValueSlider } from "@/components/ui/valueSlider";
import { DELAY_STEP_MS } from "@/consts";
import { useStateContext } from "@/hooks/useStateContext";
import {
  Field,
  Hint,
  MessageEditorProps,
  MessageFields,
} from "./messageFields";

// Delay: ccValue is the time in steps of 10 ms, 1-127 (10-1270 ms).

// A time typed in ms ("350", "350 ms") or seconds ("0.35 s"), to the nearest
// step.
const delayStepsOf = (text: string) => {
  const m = /^(\d+(?:\.\d*)?|\.\d+)\s*(ms|s)?$/i.exec(text.trim());
  if (!m) return undefined;
  const ms = Number(m[1]) * (m[2]?.toLowerCase() === "s" ? 1000 : 1);
  return Math.round(ms / DELAY_STEP_MS);
};
export const DelayPresetMessageEditor = ({
  state,
  presetIndex,
}: MessageEditorProps) => {
  const { setControllerMessage: setMessage } = useStateContext();
  return (
    <>
      <MessageFields>
        <Field label="Time:">
          <ValueSlider
            label="Time"
            min={1}
            max={127}
            className="w-96"
            format={(steps) => `${steps * DELAY_STEP_MS} ms`}
            parse={delayStepsOf}
            value={state.ccValue}
            onChange={(ccValue) =>
              setMessage(presetIndex, { ...state, ccValue })
            }
          />
        </Field>
      </MessageFields>
      <Hint>
        The messages after this one with the same action are sent this much
        later. The footswitches keep working meanwhile.
      </Hint>
    </>
  );
};
