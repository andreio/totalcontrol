import { NumberSelect } from "@/components/ui/numberSelect";
import { ValueSlider } from "@/components/ui/valueSlider";
import { SCROLL_OPTIONS } from "@/consts";
import { useStateContext } from "@/hooks/useStateContext";
import {
  ChannelField,
  Choice,
  Field,
  Hint,
  MessageEditorProps,
  MessageFields,
} from "./messageFields";

// CC Scroll: ccNumber is the CC, pcNumber the lowest value, rackPreset the
// highest, ccValue the step (1-64), omni Up or Down.
export const CCScrollPresetMessageEditor = ({
  state,
  presetIndex,
}: MessageEditorProps) => {
  const { setControllerMessage: setMessage } = useStateContext();
  return (
    <>
      <MessageFields>
        <Choice
          label="Scroll up or down"
          options={SCROLL_OPTIONS}
          value={state.omni}
          onChange={(omni) => setMessage(presetIndex, { ...state, omni })}
        />
        <Field label="CC Number:">
          <NumberSelect
            min={0}
            max={127}
            value={state.ccNumber.toString()}
            onValueChange={(val) =>
              setMessage(presetIndex, { ...state, ccNumber: +val })
            }
          ></NumberSelect>
        </Field>
        <Field label="Low:">
          <ValueSlider
            label="Low"
            min={0}
            max={127}
            value={state.pcNumber}
            onChange={(pcNumber) =>
              setMessage(presetIndex, { ...state, pcNumber })
            }
          />
        </Field>
        <Field label="High:">
          <ValueSlider
            label="High"
            min={0}
            max={127}
            value={state.rackPreset}
            onChange={(rackPreset) =>
              setMessage(presetIndex, { ...state, rackPreset })
            }
          />
        </Field>
        <Field label="Step:">
          <ValueSlider
            label="Step"
            min={1}
            max={64}
            value={state.ccValue}
            onChange={(ccValue) =>
              setMessage(presetIndex, { ...state, ccValue })
            }
          />
        </Field>
        <ChannelField
          value={state.midiChannel}
          onChange={(midiChannel) =>
            setMessage(presetIndex, { ...state, midiChannel })
          }
        />
      </MessageFields>
      <Hint>
        Up adds Step to the last value sent for this CC on this channel, Down
        takes it off, wrapping between Low and High. With none sent since
        power-on, Up sends Low and Down sends High.
      </Hint>
      {state.pcNumber > state.rackPreset && (
        <Hint warn>Low is above High: there is nothing to scroll through.</Hint>
      )}
    </>
  );
};
