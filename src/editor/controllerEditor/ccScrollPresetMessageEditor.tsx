import { NumberSelect } from "@/components/ui/numberSelect";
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
          <NumberSelect
            min={0}
            max={127}
            value={state.pcNumber.toString()}
            onValueChange={(val) =>
              setMessage(presetIndex, { ...state, pcNumber: +val })
            }
          ></NumberSelect>
        </Field>
        <Field label="High:">
          <NumberSelect
            min={0}
            max={127}
            value={state.rackPreset.toString()}
            onValueChange={(val) =>
              setMessage(presetIndex, { ...state, rackPreset: +val })
            }
          ></NumberSelect>
        </Field>
        <Field label="Step:">
          <NumberSelect
            min={1}
            max={64}
            value={state.ccValue.toString()}
            onValueChange={(val) =>
              setMessage(presetIndex, { ...state, ccValue: +val })
            }
          ></NumberSelect>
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
