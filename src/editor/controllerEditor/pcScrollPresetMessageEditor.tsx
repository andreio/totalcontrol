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

// PC Scroll: pcNumber is the lowest PC, rackPreset the highest, omni Up or
// Down.
export const PCScrollPresetMessageEditor = ({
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
        <Field label="Low PC:">
          <NumberSelect
            min={0}
            max={127}
            value={state.pcNumber.toString()}
            onValueChange={(val) =>
              setMessage(presetIndex, { ...state, pcNumber: +val })
            }
          ></NumberSelect>
        </Field>
        <Field label="High PC:">
          <NumberSelect
            min={0}
            max={127}
            value={state.rackPreset.toString()}
            onValueChange={(val) =>
              setMessage(presetIndex, { ...state, rackPreset: +val })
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
        Up sends the PC after the last one sent on this channel, Down the one
        before. Past the end, or with none sent since power-on, Up sends Low
        and Down sends High.
      </Hint>
      {state.pcNumber > state.rackPreset && (
        <Hint warn>Low is above High: there is nothing to scroll through.</Hint>
      )}
    </>
  );
};
